import { CONFIG } from '../config/env.js';
import { query, withTransaction } from '../db/pool.js';

// Bounded in-memory sliding-window limiter (used when RATE_LIMIT_STORE=memory or in unit tests)
const MAX_MEMORY_KEYS = 10000;
const memHits = new Map();

function pruneMemory(now) {
  for (const [k, entry] of memHits.entries()) {
    if (entry.expiresAt <= now) memHits.delete(k);
  }
  if (memHits.size >= MAX_MEMORY_KEYS) {
    const toDrop = Math.ceil(MAX_MEMORY_KEYS * 0.2);
    let dropped = 0;
    for (const k of memHits.keys()) {
      memHits.delete(k);
      dropped += 1;
      if (dropped >= toDrop) break;
    }
  }
}

function allowMemory(key, max, windowMs) {
  const now = Date.now();
  if (memHits.size >= MAX_MEMORY_KEYS) pruneMemory(now);
  const cutoff = now - windowMs;
  const entry = memHits.get(key);
  const hits = (entry ? entry.hits : []).filter((t) => t > cutoff);
  if (hits.length >= max) {
    memHits.set(key, { hits, expiresAt: now + windowMs });
    return false;
  }
  hits.push(now);
  memHits.set(key, { hits, expiresAt: now + windowMs });
  return true;
}

// Race-free PostgreSQL sliding-window limiter shared across multiple server replicas
async function allowPostgres(key, max, windowMs) {
  const now = Date.now();
  const cutoff = now - windowMs;
  const expiresAt = new Date(now + windowMs);

  return withTransaction(async (client) => {
    await query(
      `INSERT INTO rate_limits(key, hits, expires_at)
       VALUES($1, '[]'::jsonb, $2::timestamptz)
       ON CONFLICT(key) DO NOTHING`,
      [key, expiresAt],
      client
    );
    const res = await query(
      'SELECT hits FROM rate_limits WHERE key = $1 FOR UPDATE',
      [key],
      client
    );
    const rawHits = Array.isArray(res.rows[0]?.hits) ? res.rows[0].hits : [];
    const hits = rawHits.map(Number).filter((t) => Number.isFinite(t) && t > cutoff);
    if (hits.length >= max) {
      await query(
        'UPDATE rate_limits SET hits = $1::jsonb, expires_at = $2::timestamptz WHERE key = $3',
        [JSON.stringify(hits), expiresAt, key],
        client
      );
      return false;
    }
    hits.push(now);
    await query(
      'UPDATE rate_limits SET hits = $1::jsonb, expires_at = $2::timestamptz WHERE key = $3',
      [JSON.stringify(hits), expiresAt, key],
      client
    );
    return true;
  });
}

export async function allow(key, max, windowMs) {
  if (CONFIG.rateLimitStore === 'memory') {
    return allowMemory(key, max, windowMs);
  }
  return allowPostgres(key, max, windowMs);
}

export async function pruneExpiredRateLimits() {
  if (CONFIG.rateLimitStore === 'memory') {
    pruneMemory(Date.now());
    return;
  }
  try {
    await query('DELETE FROM rate_limits WHERE expires_at <= NOW()');
  } catch (err) {
    console.warn('[rateLimit] prune failed:', err.message);
  }
}

export function resetMemoryRateLimits() {
  memHits.clear();
}
