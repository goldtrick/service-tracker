import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { createDatabase } from '../db.js';
import { hashSessionToken } from '../auth.js';
import { getTestDatabaseUrl } from './test-database.js';

const requesterOne = { email: 'alex.requester@example.test', password: 'RequesterDemo1!' };
const requesterTwo = { email: 'jamie.requester@example.test', password: 'RequesterDemo2!' };
const agent = { email: 'morgan.agent@example.test', password: 'AgentDemo1!' };

test('requesters create and view only their own requests while agents see all', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  const database = createDatabase(getTestDatabaseUrl());
  const requestIds = [];
  const sessionHashes = [];
  const server = createApp({ database, clientDirectory: 'nonexistent-test-client' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (requestIds.length) {
      await database.query('DELETE FROM requests WHERE id = ANY($1::bigint[])', [requestIds]);
    }
    if (sessionHashes.length) {
      await database.query('DELETE FROM app_sessions WHERE token_hash = ANY($1::text[])', [sessionHashes]);
    }
    await database.end();
  });

  async function signIn(account) {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(account),
    });
    assert.equal(response.status, 200);
    const setCookie = response.headers.get('set-cookie');
    assert.ok(setCookie);
    const cookie = setCookie.split(';', 1)[0];
    sessionHashes.push(hashSessionToken(cookie.slice(cookie.indexOf('=') + 1)));
    return cookie;
  }

  const requesterCookie = await signIn(requesterOne);
  const createResponse = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { Cookie: requesterCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: `Automated request ${Date.now()}`,
      description: 'Created by the API integration test.',
      category: 'Software',
      priority: 'Low',
    }),
  });
  assert.equal(createResponse.status, 201);
  const { request } = await createResponse.json();
  requestIds.push(request.id);
  assert.equal(request.state, 'New');

  const invalidResponse = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { Cookie: requesterCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: ' ', description: ' ', category: 'Invalid', priority: 'Urgent' }),
  });
  assert.equal(invalidResponse.status, 400);

  const ownerResponse = await fetch(`${baseUrl}/api/requests/${request.id}`, {
    headers: { Cookie: requesterCookie },
  });
  assert.equal(ownerResponse.status, 200);

  const otherRequesterCookie = await signIn(requesterTwo);
  const privateResponse = await fetch(`${baseUrl}/api/requests/${request.id}`, {
    headers: { Cookie: otherRequesterCookie },
  });
  assert.equal(privateResponse.status, 404);
  const otherList = await fetch(`${baseUrl}/api/requests`, { headers: { Cookie: otherRequesterCookie } });
  assert.equal((await otherList.json()).requests.some(item => item.id === request.id), false);

  const agentCookie = await signIn(agent);
  const agentResponse = await fetch(`${baseUrl}/api/requests/${request.id}`, { headers: { Cookie: agentCookie } });
  assert.equal(agentResponse.status, 200);
  const agentList = await fetch(`${baseUrl}/api/requests`, { headers: { Cookie: agentCookie } });
  assert.equal((await agentList.json()).requests.some(item => item.id === request.id), true);

  const agentCreateResponse = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { Cookie: agentCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Agent cannot submit',
      description: 'This should be rejected.',
      category: 'Software',
      priority: 'Low',
    }),
  });
  assert.equal(agentCreateResponse.status, 403);

  async function changeState(cookie, state, note) {
    return fetch(`${baseUrl}/api/requests/${request.id}/state`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, note }),
    });
  }

  const invalidAgentTransition = await changeState(agentCookie, 'Resolved', 'Not started');
  assert.equal(invalidAgentTransition.status, 409);
  const requesterCannotStartWork = await changeState(requesterCookie, 'In Progress');
  assert.equal(requesterCannotStartWork.status, 403);

  const startResponse = await changeState(agentCookie, 'In Progress');
  assert.equal(startResponse.status, 200);
  assert.equal((await startResponse.json()).request.assigned_agent_name, 'Morgan Lee');

  const missingHoldNote = await changeState(agentCookie, 'On Hold');
  assert.equal(missingHoldNote.status, 400);
  const holdResponse = await changeState(agentCookie, 'On Hold', 'Waiting for a replacement device.');
  assert.equal(holdResponse.status, 200);
  assert.equal((await holdResponse.json()).request.state, 'On Hold');

  const resolveWhileOnHold = await changeState(agentCookie, 'Resolved', 'A fix is ready.');
  assert.equal(resolveWhileOnHold.status, 409);
  assert.match((await resolveWhileOnHold.json()).error, /cannot move from On Hold to Resolved/);

  const resumeResponse = await changeState(agentCookie, 'In Progress');
  assert.equal(resumeResponse.status, 200);
  const missingResolutionNote = await changeState(agentCookie, 'Resolved');
  assert.equal(missingResolutionNote.status, 400);
  const resolutionResponse = await changeState(agentCookie, 'Resolved', 'Installed the required update.');
  assert.equal(resolutionResponse.status, 200);

  const missingReopenNote = await changeState(requesterCookie, 'In Progress');
  assert.equal(missingReopenNote.status, 400);
  const reopenResponse = await changeState(requesterCookie, 'In Progress', 'The issue is still happening.');
  assert.equal(reopenResponse.status, 200);
  assert.equal((await changeState(agentCookie, 'Resolved', 'Applied the final fix.')).status, 200);
  assert.equal((await changeState(agentCookie, 'Closed')).status, 200);

  assert.equal((await changeState(agentCookie, 'In Progress')).status, 409);
  assert.equal((await changeState(requesterCookie, 'In Progress', 'Reopen')).status, 409);
  const historyResponse = await fetch(`${baseUrl}/api/requests/${request.id}`, {
    headers: { Cookie: requesterCookie },
  });
  assert.equal(historyResponse.status, 200);
  const { request: closedRequest, history } = await historyResponse.json();
  assert.equal(closedRequest.state, 'Closed');
  assert.deepEqual(history.map(entry => entry.new_state), [
    'New',
    'In Progress',
    'On Hold',
    'In Progress',
    'Resolved',
    'In Progress',
    'Resolved',
    'Closed',
  ]);
  assert.equal(history[2].note, 'Waiting for a replacement device.');
  assert.equal(history[5].note, 'The issue is still happening.');

  const secondCreateResponse = await fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { Cookie: requesterCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: 'Requester closes resolved request',
      description: 'Check the requester confirmation path.',
      category: 'Software',
      priority: 'Low',
    }),
  });
  assert.equal(secondCreateResponse.status, 201);
  const secondRequest = (await secondCreateResponse.json()).request;
  requestIds.push(secondRequest.id);

  async function changeSecondRequest(cookie, state, note) {
    return fetch(`${baseUrl}/api/requests/${secondRequest.id}/state`, {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ state, note }),
    });
  }

  assert.equal((await changeSecondRequest(agentCookie, 'In Progress')).status, 200);
  assert.equal((await changeSecondRequest(agentCookie, 'Resolved', 'Issue fixed.')).status, 200);
  assert.equal((await changeSecondRequest(otherRequesterCookie, 'Closed')).status, 404);
  assert.equal((await changeSecondRequest(requesterCookie, 'Closed')).status, 200);
  assert.equal((await changeSecondRequest(requesterCookie, 'In Progress', 'Too late')).status, 409);
  const secondHistoryResponse = await fetch(`${baseUrl}/api/requests/${secondRequest.id}`, {
    headers: { Cookie: requesterCookie },
  });
  assert.deepEqual((await secondHistoryResponse.json()).history.map(entry => entry.new_state), [
    'New', 'In Progress', 'Resolved', 'Closed',
  ]);
});
