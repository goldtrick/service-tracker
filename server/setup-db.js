import { readFile } from 'node:fs/promises';
import { hashPassword } from './auth.js';
import { createDatabase } from './db.js';
import { getTestDatabaseUrl } from './tests/test-database.js';

const demoAccounts = [
  { displayName: 'Alex Rivera', email: 'alex.requester@example.test', role: 'requester', password: 'RequesterDemo1!' },
  { displayName: 'Jamie Chen', email: 'jamie.requester@example.test', role: 'requester', password: 'RequesterDemo2!' },
  { displayName: 'Morgan Lee', email: 'morgan.agent@example.test', role: 'agent', password: 'AgentDemo1!' },
];

const isTestSetup = process.argv.includes('--test');
const connectionString = isTestSetup ? getTestDatabaseUrl() : process.env.DATABASE_URL;

if (!connectionString) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env and add your connection string.');
  process.exitCode = 1;
} else {
  const database = createDatabase(connectionString);
  try {
    const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
    await database.query(schema);
    for (const account of demoAccounts) {
      const passwordHash = await hashPassword(account.password);
      await database.query(
        `INSERT INTO users (display_name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE
         SET display_name = EXCLUDED.display_name,
             password_hash = EXCLUDED.password_hash,
             role = EXCLUDED.role`,
        [account.displayName, account.email, passwordHash, account.role],
      );
    }
    await database.query('ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL');
    console.log(`${isTestSetup ? 'Test' : 'Application'} database schema and fictional demo users are ready.`);
  } catch (error) {
    console.error('Database setup failed:', error.message);
    process.exitCode = 1;
  } finally {
    await database.end();
  }
}
