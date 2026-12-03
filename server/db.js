import pg from 'pg';

// No connection is made until a query is requested. An unconfigured preview can run.
export function createDatabase(connectionString) {
  if (!connectionString) return null;
  return new pg.Pool({ connectionString, max: 5, connectionTimeoutMillis: 5000, query_timeout: 5000 });
}

export async function getDatabaseStatus(database) {
  if (!database) return 'not_configured';
  try {
    await database.query('SELECT 1');
    return 'connected';
  } catch {
    // Never expose connection strings or database errors to the browser.
    return 'unavailable';
  }
}
