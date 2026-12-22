import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { CONFIG } from './config.js';
import { q } from './db.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const sign = (payload, expiresIn) => jwt.sign(payload, CONFIG.jwtSecret, { expiresIn });
const verify = (req) => { const t = (req.headers.authorization || '').replace('Bearer ', '') || req.query.token; return jwt.verify(t, CONFIG.jwtSecret); };

// ---- passwords (recruiters) ----
export const hashPw = (pw) => { const s = crypto.randomBytes(16).toString('hex'); return `${s}:${crypto.scryptSync(pw, s, 64).toString('hex')}`; };
export const checkPw = (pw, h) => { const [s, k] = String(h).split(':'); return crypto.timingSafeEqual(crypto.scryptSync(pw, s, 64), Buffer.from(k, 'hex')); };
export function seedAdmin() {
  if (!q.get('SELECT id FROM users LIMIT 1')) q.run('INSERT INTO users(username,name,pass_hash,role) VALUES(?,?,?,?)', CONFIG.admin.user, 'Administrator', hashPw(CONFIG.admin.pass), 'admin');
}

// ---- simple in-memory rate limiter ----
const hits = new Map();
export function allow(key, max, windowMs) {
  const now = Date.now(), arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (arr.length >= max) { hits.set(key, arr); return false; }
  arr.push(now); hits.set(key, arr); return true;
}

// ---- email one-time codes (candidates) ----
export const IS_TEST = process.env.NODE_ENV === 'test'; // test mode uses the fixed code 123456 - never set in production
export const newCode = () => (IS_TEST ? '123456' : String(crypto.randomInt(100000, 1000000)));
export const hashCode = (email, code) => crypto.createHash('sha256').update(`${email}|${code}|${CONFIG.jwtSecret}`).digest('hex');
export const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---- middleware ----
export const candidateAuth = (req, res, next) => {
  try { const u = verify(req); if (u.role !== 'candidate') throw new Error('role'); req.candidate = u; next(); } catch { res.status(401).json({ error: 'Please sign in with your email to continue.', errors: ['Please sign in with your email to continue.'] }); }
};
export const staffAuth = (req, res, next) => {
  try {
    const u = verify(req); if (!['admin', 'recruiter'].includes(u.role)) throw new Error('role');
    const row = q.get('SELECT active FROM users WHERE id=?', u.uid); if (!row?.active) throw new Error('disabled');
    req.user = u; next();
  } catch { res.status(401).json({ error: 'Unauthorized' }); }
};
export const adminOnly = (req, res, next) => (req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator access required' }));
