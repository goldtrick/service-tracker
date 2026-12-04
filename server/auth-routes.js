import express from 'express';
import {
  createSessionToken,
  findSessionUser,
  getSessionToken,
  hashSessionToken,
  sessionDurationMs,
  setSessionCookie,
  verifyPassword,
} from './auth.js';

export function createAuthRouter(database) {
  const router = express.Router();

  router.get('/me', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const token = getSessionToken(req);
    const user = database ? await findSessionUser(database, token) : null;
    if (token && !user) setSessionCookie(res, '', 0);
    res.json({ user });
  });

  router.post('/login', async (req, res) => {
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

  router.post('/logout', async (req, res) => {
    const token = getSessionToken(req);
    if (database && token) {
      await database.query('DELETE FROM app_sessions WHERE token_hash = $1', [hashSessionToken(token)]);
    }
    setSessionCookie(res, '', 0);
    res.status(204).end();
  });

  return router;
}
