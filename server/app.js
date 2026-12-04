import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createAuthRouter } from './auth-routes.js';
import { getDatabaseStatus } from './db.js';
import { createRequestRouter } from './request-routes.js';

export function createApp({ database = null, clientDirectory = fileURLToPath(new URL('../client/dist/', import.meta.url)) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'ok', database: await getDatabaseStatus(database) });
  });

  app.use('/api/auth', createAuthRouter(database));
  app.use('/api/requests', createRequestRouter(database));

  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));

  if (existsSync(clientDirectory)) {
    app.use(express.static(clientDirectory));
    app.get('/{*path}', (req, res, next) => {
      if (!req.accepts('html') || req.path.includes('.')) return next();
      res.sendFile('index.html', { root: clientDirectory });
    });
  }
  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
    console.error('Unhandled request error:', err.name);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });
  return app;
}
