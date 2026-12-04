import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';
import { createDatabase } from '../db.js';
import { hashSessionToken } from '../auth.js';
import { getTestDatabaseUrl } from './test-database.js';

const alex = { email: 'alex.requester@example.test', password: 'RequesterDemo1!' };
const jamie = { email: 'jamie.requester@example.test', password: 'RequesterDemo2!' };
const morgan = { email: 'morgan.agent@example.test', password: 'AgentDemo1!' };

async function startTestApp(t) {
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
    const cookie = response.headers.get('set-cookie')?.split(';', 1)[0];
    assert.ok(cookie);
    sessionHashes.push(hashSessionToken(cookie.slice(cookie.indexOf('=') + 1)));
    return cookie;
  }

  async function createRequest(cookie, title) {
    const response = await fetch(`${baseUrl}/api/requests`, {
      method: 'POST',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, description: 'Test request', category: 'Network', priority: 'Medium' }),
    });
    assert.equal(response.status, 201);
    const { request } = await response.json();
    requestIds.push(request.id);
    return request;
  }

  return { baseUrl, database, signIn, createRequest };
}

test('login creates a session and logout revokes it', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { baseUrl, database, signIn } = await startTestApp(t);
  const denied = await fetch(`${baseUrl}/api/requests`);
  assert.equal(denied.status, 401);

  const wrongPassword = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: alex.email, password: 'wrong' }),
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.headers.get('set-cookie'), null);

  const cookie = await signIn(alex);
  const token = cookie.slice(cookie.indexOf('=') + 1);
  assert.match(cookie, /^service_tracker\.sid=/);
  const savedSession = await database.query('SELECT token_hash FROM app_sessions WHERE token_hash = $1', [hashSessionToken(token)]);
  assert.equal(savedSession.rowCount, 1);
  assert.notEqual(savedSession.rows[0].token_hash, token);

  const me = await fetch(`${baseUrl}/api/auth/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).user.email, alex.email);
  const logout = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: { Cookie: cookie } });
  assert.equal(logout.status, 204);
  assert.equal((await database.query('SELECT 1 FROM app_sessions WHERE token_hash = $1', [hashSessionToken(token)])).rowCount, 0);
  const expired = await fetch(`${baseUrl}/api/requests`, { headers: { Cookie: cookie } });
  assert.equal(expired.status, 401);
});

test('request creation validates input and records the initial history entry', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { baseUrl, signIn, createRequest } = await startTestApp(t);
  const cookie = await signIn(alex);
  const submit = body => fetch(`${baseUrl}/api/requests`, {
    method: 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  for (const body of [
    { title: ' ', description: ' ', category: 'Network', priority: 'Medium' },
    { title: 'x'.repeat(121), description: 'Valid', category: 'Network', priority: 'Medium' },
    { title: 'Valid', description: 'x'.repeat(5001), category: 'Network', priority: 'Medium' },
    { title: 'Valid', description: 'Valid', category: 'Unknown', priority: 'Urgent' },
  ]) {
    const response = await submit(body);
    assert.equal(response.status, 400);
    assert.ok((await response.json()).error);
  }

  const request = await createRequest(cookie, `  Test request ${Date.now()}  `);
  assert.equal(request.title, request.title.trim());
  const detail = await fetch(`${baseUrl}/api/requests/${request.id}`, { headers: { Cookie: cookie } });
  assert.equal(detail.status, 200);
  const { history } = await detail.json();
  assert.equal(history.length, 1);
  assert.equal(history[0].previous_state, null);
  assert.equal(history[0].new_state, 'New');
  assert.equal(history[0].changed_by_name, 'Alex Rivera');
});

test('state filters enforce the agent role and failed updates leave history unchanged', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  const { baseUrl, signIn, createRequest } = await startTestApp(t);
  const requesterCookie = await signIn(jamie);
  const agentCookie = await signIn(morgan);
  const first = await createRequest(requesterCookie, `Filter first ${Date.now()}`);
  const second = await createRequest(requesterCookie, `Filter second ${Date.now()}`);
  const stateUrl = `${baseUrl}/api/requests/${first.id}/state`;
  const changeState = (state, note) => fetch(stateUrl, {
    method: 'PATCH',
    headers: { Cookie: agentCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ state, note }),
  });

  assert.equal((await changeState('In Progress')).status, 200);
  const newList = await fetch(`${baseUrl}/api/requests?state=New`, { headers: { Cookie: agentCookie } });
  const newIds = (await newList.json()).requests.map(request => request.id);
  assert.ok(newIds.includes(second.id));
  assert.ok(!newIds.includes(first.id));
  const workingList = await fetch(`${baseUrl}/api/requests?state=In%20Progress`, { headers: { Cookie: agentCookie } });
  assert.ok((await workingList.json()).requests.some(request => request.id === first.id));
  assert.equal((await fetch(`${baseUrl}/api/requests?state=New`, { headers: { Cookie: requesterCookie } })).status, 400);
  assert.equal((await fetch(`${baseUrl}/api/requests?state=Invalid`, { headers: { Cookie: agentCookie } })).status, 400);

  const before = await fetch(`${baseUrl}/api/requests/${first.id}`, { headers: { Cookie: agentCookie } });
  const beforeHistory = (await before.json()).history;
  for (const [state, note, expectedStatus] of [
    ['Closed', undefined, 409],
    ['On Hold', undefined, 400],
    ['On Hold', 42, 400],
    ['On Hold', 'x'.repeat(1001), 400],
    ['Invalid', undefined, 400],
  ]) {
    assert.equal((await changeState(state, note)).status, expectedStatus);
  }
  const after = await fetch(`${baseUrl}/api/requests/${first.id}`, { headers: { Cookie: agentCookie } });
  const { request, history } = await after.json();
  assert.equal(request.state, 'In Progress');
  assert.deepEqual(history, beforeHistory);
  assert.equal(history[1].previous_state, 'New');
  assert.equal(history[1].new_state, 'In Progress');
  assert.equal(history[1].changed_by_name, 'Morgan Lee');
});
