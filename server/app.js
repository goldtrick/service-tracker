import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  createSessionToken,
  findSessionUser,
  getSessionToken,
  hashPassword,
  hashSessionToken,
  requireAuth,
  sessionDurationMs,
  setSessionCookie,
  verifyPassword,
} from './auth.js';
import { getDatabaseStatus } from './db.js';

const categories = ['Hardware', 'Software', 'Account & Access', 'Network', 'Other'];
const priorities = ['Low', 'Medium', 'High'];
const states = ['New', 'In Progress', 'On Hold', 'Resolved', 'Closed'];

const requestSelect = `
  SELECT r.id, r.title, r.description, r.category, r.priority, r.state,
         r.created_at, r.updated_at,
         requester.id AS requester_id, requester.display_name AS requester_name,
         requester.email AS requester_email,
         agent.id AS assigned_agent_id, agent.display_name AS assigned_agent_name
  FROM requests r
  JOIN users requester ON requester.id = r.requester_id
  LEFT JOIN users agent ON agent.id = r.assigned_agent_id
`;

export function createApp({ database = null, clientDirectory = fileURLToPath(new URL('../client/dist/', import.meta.url)) } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'ok', database: await getDatabaseStatus(database) });
  });

  app.get('/api/auth/me', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = getSessionToken(req);
    const user = database ? await findSessionUser(database, token) : null;
    if (token && !user) setSessionCookie(res, '', 0);
    res.json({ user });
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!database) return res.status(503).json({ error: 'Database is not configured.' });
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password || email.length > 254 || password.length > 128) {
      return res.status(400).json({ error: 'Enter a valid demo email and password.' });
    }

    const result = await database.query(
      'SELECT id, display_name AS "displayName", email, role, password_hash FROM users WHERE lower(email) = $1',
      [email],
    );
    const account = result.rows[0];
    if (!account || !await verifyPassword(password, account.password_hash)) {
      return res.status(401).json({ error: 'Email or password is incorrect.' });
    }

    const token = createSessionToken();
    const expiresAt = new Date(Date.now() + sessionDurationMs);
    await database.query('DELETE FROM app_sessions WHERE expires_at <= now()');
    await database.query(
      'INSERT INTO app_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
      [hashSessionToken(token), account.id, expiresAt],
    );
    setSessionCookie(res, token);
    res.set('Cache-Control', 'no-store');
    res.json({
      user: { id: account.id, displayName: account.displayName, email: account.email, role: account.role },
    });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = getSessionToken(req);
    if (database && token) {
      await database.query('DELETE FROM app_sessions WHERE token_hash = $1', [hashSessionToken(token)]);
    }
    setSessionCookie(res, '', 0);
    res.status(204).end();
  });

  const requireUser = requireAuth(database);

  app.get('/api/requests', requireUser, async (req, res) => {
    const filters = [];
    const values = [];
    if (req.user.role === 'requester') {
      values.push(req.user.id);
      filters.push(`r.requester_id = $${values.length}`);
    }
    if (req.query.state !== undefined) {
      if (req.user.role !== 'agent' || !states.includes(req.query.state)) {
        return res.status(400).json({ error: 'Choose a valid state filter.' });
      }
      values.push(req.query.state);
      filters.push(`r.state = $${values.length}`);
    }
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const result = await database.query(
      `${requestSelect} ${where} ORDER BY r.created_at DESC, r.id DESC`,
      values,
    );
    res.json({ requests: result.rows });
  });

  app.get('/api/requests/:id', requireUser, async (req, res) => {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Request not found.' });
    const values = [req.params.id];
    let where = 'WHERE r.id = $1';
    if (req.user.role === 'requester') {
      values.push(req.user.id);
      where += ` AND r.requester_id = $${values.length}`;
    }
    const result = await database.query(`${requestSelect} ${where}`, values);
    if (!result.rows[0]) return res.status(404).json({ error: 'Request not found.' });
    res.json({ request: result.rows[0] });
  });

  app.post('/api/requests', requireUser, async (req, res) => {
    if (req.user.role !== 'requester') {
      return res.status(403).json({ error: 'Only requesters can submit requests.' });
    }

    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const category = req.body?.category;
    const priority = req.body?.priority;
    const errors = [];
    if (!title || title.length > 120) errors.push('Title must be between 1 and 120 characters.');
    if (!description || description.length > 5000) errors.push('Description must be between 1 and 5000 characters.');
    if (!categories.includes(category)) errors.push('Choose a valid category.');
    if (!priorities.includes(priority)) errors.push('Choose a valid priority.');
    if (errors.length) return res.status(400).json({ error: errors.join(' ') });

    const client = await database.connect();
    let transactionStarted = false;
    try {
      await client.query('BEGIN');
      transactionStarted = true;
      const requestResult = await client.query(
        `INSERT INTO requests (title, description, category, priority, requester_id)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, title, description, category, priority, state, created_at, updated_at`,
        [title, description, category, priority, req.user.id],
      );
      const request = requestResult.rows[0];
      await client.query(
        `INSERT INTO request_history (request_id, changed_by_user_id, previous_state, new_state, note)
         VALUES ($1, $2, NULL, 'New', 'Request submitted')`,
        [request.id, req.user.id],
      );
      await client.query('COMMIT');
      transactionStarted = false;
      res.status(201).json({ request });
    } catch (error) {
      if (transactionStarted) await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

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
