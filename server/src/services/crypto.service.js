import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { CONFIG } from '../config/env.js';

const scryptAsync = promisify(crypto.scrypt);

export class DecryptionError extends Error {
  constructor(message = 'Failed to decrypt protected data') {
    super(message);
    this.name = 'DecryptionError';
  }
}

function getKey() {
  if (!/^[0-9a-fA-F]{64}$/.test(CONFIG.dataKey)) {
    throw new Error('DATA_KEY must be a 64-character hex string');
  }
  return Buffer.from(CONFIG.dataKey, 'hex');
}

export function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}

export function decrypt(blob) {
  if (blob === '' || blob === null || blob === undefined) return '';
  if (typeof blob !== 'string') throw new DecryptionError('Encrypted payload must be a string');
  const parts = blob.split(':');
  if (parts.length !== 3 || parts.some((p) => !/^[0-9a-fA-F]*$/.test(p))) {
    throw new DecryptionError('Encrypted payload format is invalid');
  }
  try {
    const [iv, tag, enc] = parts.map((h) => Buffer.from(h, 'hex'));
    if (iv.length !== 12 || tag.length !== 16) {
      throw new DecryptionError('Encrypted payload IV or auth tag length is invalid');
    }
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch (err) {
    if (err instanceof DecryptionError) throw err;
    throw new DecryptionError(`AES-GCM decryption failed: ${err.message}`);
  }
}

export const maskAadhaar = (a) => (a ? 'XXXX XXXX ' + String(a).slice(-4) : '');
export const maskPan = (p) => (p ? String(p).slice(0, 2) + 'XXXXX' + String(p).slice(-3) : '');
export const randomToken = (bytes = 18) => crypto.randomBytes(bytes).toString('base64url');

export function fmtDate(d) {
  if (!d) return '';
  const x = d instanceof Date ? d : new Date(d);
  return Number.isNaN(x.getTime())
    ? String(d)
    : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ---- async scrypt password hashing (compatible with v1 "salt:hex" hashes) ----
export async function hashPw(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(String(pw), salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

export async function checkPw(pw, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  if (!salt || !hexKey || !/^[0-9a-fA-F]+$/.test(hexKey)) return false;
  try {
    const expected = Buffer.from(hexKey, 'hex');
    const derived = await scryptAsync(String(pw), salt, expected.length);
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// ---- email one-time codes (candidates) ----
export function newCode() {
  if (CONFIG.isTest) return '123456';
  return String(crypto.randomInt(100000, 1000000));
}

export function hashCode(email, code) {
  return crypto
    .createHash('sha256')
    .update(`${email}|${code}|${CONFIG.jwtSecret}`)
    .digest('hex');
}

export function sameHash(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
