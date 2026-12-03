import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../app.js';

async function withServer(t, database = null) {
  const server = createApp({ database, clientDirectory: 'nonexistent-test-client' }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())));
  return `http://127.0.0.1:${server.address().port}`;
}

test('preview explicitly reports a missing database', async t => {
  const url = await withServer(t);
  const response = await fetch(`${url}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', database: 'not_configured' });
});
test('database failure does not leak connection details', async t => {
  const url = await withServer(t, { query: async () => { throw new Error('secret connection details'); } });
  const response = await fetch(`${url}/api/health`);
  assert.deepEqual(await response.json(), { status: 'ok', database: 'unavailable' });
});
test('unknown API endpoints return JSON 404 instead of React HTML', async t => {
  const url = await withServer(t);
  const response = await fetch(`${url}/api/missing`, { headers: { Accept: 'text/html' } });
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'API endpoint not found.' });
});
