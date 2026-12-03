import { createApp } from './app.js';
import { createDatabase } from './db.js';

const database = createDatabase(process.env.DATABASE_URL);
database?.on('error', () => console.error('An idle database connection failed.'));
const port = Number(process.env.PORT || 3001);
const server = createApp({ database }).listen(port, () => {
  console.log(`Service Tracker: http://localhost:${port}`);
  if (!database) console.log('DATABASE_URL is not configured; running the foundation preview.');
});

function shutdown() {
  server.close(async () => {
    await database?.end();
    process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
