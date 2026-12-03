// Integration tests create and delete rows, so they must use a separate database.
export function getTestDatabaseUrl() {
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) throw new Error('TEST_DATABASE_URL is required for database integration tests.');
  const testDatabase = new URL(testUrl);
  const appDatabase = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null;
  if (appDatabase &&
      testDatabase.hostname === appDatabase.hostname &&
      (testDatabase.port || '5432') === (appDatabase.port || '5432') &&
      testDatabase.pathname === appDatabase.pathname) {
    throw new Error('TEST_DATABASE_URL must point to a different database than DATABASE_URL.');
  }
  return testUrl;
}
