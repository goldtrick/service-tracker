import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../auth.js';

test('demo passwords are stored as verifiable scrypt hashes', async () => {
  const hash = await hashPassword('RequesterDemo1!');
  assert.notEqual(hash, 'RequesterDemo1!');
  assert.equal(await verifyPassword('RequesterDemo1!', hash), true);
  assert.equal(await verifyPassword('wrong-password', hash), false);
  assert.equal(await verifyPassword('anything', 'invalid-hash'), false);
});
