import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { createDatabase } from '../db.js';
import { hashSessionToken } from '../auth.js';

const requesterOne = { email: 'alex.requester@example.test', password: 'RequesterDemo1!' };
const requesterTwo = { email: 'jamie.requester@example.test', password: 'RequesterDemo2!' };
const agent = { email: 'morgan.agent@example.test', password: 'AgentDemo1!' };

test('requesters create and view only their own requests while agents see all', {
  skip: !process.env.DATABASE_URL,
}, async t => {
  const database = createDatabase(process.env.DATABASE_URL);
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
});
