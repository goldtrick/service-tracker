import { createApp } from './server/app.js';
import { createDatabase } from './server/db.js';

// Vercel imports this Express app; local development uses server/index.js.
const database = createDatabase(process.env.DATABASE_URL);
database?.on('error', () => console.error('An idle database connection failed.'));

export default createApp({ database });
