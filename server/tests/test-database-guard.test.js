import test from 'node:test';
import assert from 'node:assert/strict';
import { getTestDatabaseUrl } from './test-database.js';

test('integration tests cannot use the application database', () => {
  const originalAppUrl = process.env.DATABASE_URL;
  const originalTestUrl = process.env.TEST_DATABASE_URL;
  try {
    process.env.DATABASE_URL = 'postgres://app:example@localhost/service_tracker';
    process.env.TEST_DATABASE_URL = 'postgres://test:example@localhost:5432/service_tracker?sslmode=require';
    assert.throws(() => getTestDatabaseUrl(), /different database/);
    process.env.TEST_DATABASE_URL = 'postgres://test:example@localhost/service_tracker_test';
    assert.equal(getTestDatabaseUrl(), process.env.TEST_DATABASE_URL);
  } finally {
    if (originalAppUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = originalAppUrl;
    if (originalTestUrl === undefined) delete process.env.TEST_DATABASE_URL;
    else process.env.TEST_DATABASE_URL = originalTestUrl;
  }
});
