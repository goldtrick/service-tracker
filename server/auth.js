import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const passwordKeyLength = 64;
export const sessionDurationMs = 8 * 60 * 60 * 1000;
const sessionCookieName = 'service_tracker.sid';

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, passwordKeyLength);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, encodedHash) {
  if (typeof encodedHash !== 'string') return false;
  const [algorithm, saltHex, keyHex, extra] = encodedHash.split('$');
  if (algorithm !== 'scrypt' || !saltHex || !keyHex || extra !== undefined) return false;
  if (!/^[\da-f]+$/i.test(saltHex) || !/^[\da-f]+$/i.test(keyHex)) return false;

  const salt = Buffer.from(saltHex, 'hex');
  const expectedKey = Buffer.from(keyHex, 'hex');
  if (salt.length !== 16 || expectedKey.length !== passwordKeyLength) return false;
  const actualKey = await scrypt(password, salt, expectedKey.length);
  return timingSafeEqual(actualKey, expectedKey);
}

export function createSessionToken() {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function getSessionToken(req) {
  const cookieHeader = req.get('cookie') || '';
  for (const cookie of cookieHeader.split(';')) {
    const [name, ...parts] = cookie.trim().split('=');
    if (name === sessionCookieName) return parts.join('=');
  }
  return null;
}

export function setSessionCookie(res, token, maxAgeSeconds = sessionDurationMs / 1000) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.set('Set-Cookie', `${sessionCookieName}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`);
}

export async function findSessionUser(database, token) {
  if (!token) return null;
  const result = await database.query(
    `SELECT u.id, u.display_name AS "displayName", u.email, u.role
     FROM app_sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashSessionToken(token)],
  );
  return result.rows[0] || null;
}

export function requireAuth(database) {
  return async (req, res, next) => {
    if (!database) return res.status(503).json({ error: 'Database is not configured.' });
    const token = getSessionToken(req);
    if (!token) return res.status(401).json({ error: 'Sign in to continue.' });
    const user = await findSessionUser(database, token);
    if (!user) {
      setSessionCookie(res, '', 0);
      return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
    }
    req.user = user;
    next();
  };
}
