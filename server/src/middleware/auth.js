import jwt from 'jsonwebtoken';
import { CONFIG } from '../config/env.js';
import { getOne, query } from '../db/pool.js';
import { hashPw } from '../services/crypto.service.js';

export function signJwt(payload, expiresIn) {
  return jwt.sign(payload, CONFIG.jwtSecret, { expiresIn, algorithm: 'HS256' });
}

function verifyBearer(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    throw new Error('missing bearer token');
  }
  const token = header.slice(7).trim();
  if (!token) throw new Error('empty bearer token');
  return jwt.verify(token, CONFIG.jwtSecret, { algorithms: ['HS256'] });
}

export async function seedAdmin() {
  const existing = await getOne('SELECT id FROM users LIMIT 1');
  if (existing) return false;

  if (CONFIG.isProd && (CONFIG.admin.pass === 'admin123' || CONFIG.admin.pass.length < 8)) {
    throw new Error(
      'Cannot seed default admin account in production: set ADMIN_PASS to a strong password (>= 8 chars).'
    );
  }

  const hash = await hashPw(CONFIG.admin.pass);
  await query(
    `INSERT INTO users(username, name, pass_hash, role, active, token_version)
     VALUES($1, $2, $3, 'admin', TRUE, 1)`,
    [CONFIG.admin.user, 'Administrator', hash]
  );
  console.log(`[auth] seeded initial administrator account: ${CONFIG.admin.user}`);
  return true;
}

export function candidateAuth(req, res, next) {
  try {
    const u = verifyBearer(req);
    if (u.role !== 'candidate' || !u.email) throw new Error('role');
    req.candidate = u;
    next();
  } catch {
    res.status(401).json({
      error: 'Please sign in with your email to continue.',
      errors: ['Please sign in with your email to continue.'],
    });
  }
}

export async function staffAuth(req, res, next) {
  try {
    const u = verifyBearer(req);
    if (!['admin', 'recruiter'].includes(u.role) || !u.uid) throw new Error('role');
    const row = await getOne('SELECT active, role, token_version FROM users WHERE id = $1', [u.uid]);
    if (!row || !row.active) throw new Error('disabled');
    if (row.role !== u.role || row.token_version !== u.tv) throw new Error('revoked');
    req.user = u;
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized' });
  }
}

export function adminOnly(req, res, next) {
  if (req.user?.role === 'admin') return next();
  return res.status(403).json({ error: 'Administrator access required' });
}
