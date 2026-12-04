import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionToken, hashPassword, hashSessionToken, verifyPassword } from '../auth.js';

test('session tokens are random and only their hashes need to be stored', () => {
  const first = createSessionToken();
  const second = createSessionToken();
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.match(hashSessionToken(first), /^[a-f0-9]{64}$/);
  assert.notEqual(hashSessionToken(first), hashSessionToken(second));
  assert.notEqual(hashSessionToken(first), first);
});

test('password verification rejects malformed stored hashes', async () => {
  const valid = await hashPassword('example-password');
  assert.equal(await verifyPassword('example-password', valid), true);
  for (const malformed of [null, '', 'plain-text', 'scrypt$not-hex$00', `${valid}$extra`]) {
    assert.equal(await verifyPassword('example-password', malformed), false);
  }
});
