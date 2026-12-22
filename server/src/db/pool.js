import pg from 'pg';
import { CONFIG } from '../config/env.js';

const { Pool } = pg;

let pool = null;

export function createPool(connectionString = CONFIG.databaseUrl) {
  return new Pool({
    connectionString,
    max: CONFIG.dbPoolMax,
    ssl: CONFIG.dbSsl,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
}

export function initPool(connectionString = CONFIG.databaseUrl) {
  if (pool) return pool;
  pool = createPool(connectionString);
  pool.on('error', (err) => {
    console.error('[db] unexpected idle client error:', err);
  });
  return pool;
}

export function getPool() {
  if (!pool) initPool();
  return pool;
}

export async function query(text, params = [], client = null) {
  const runner = client || getPool();
  return runner.query(text, params);
}

export async function getOne(text, params = [], client = null) {
  const res = await query(text, params, client);
  return res.rows[0] || null;
}

export async function getAll(text, params = [], client = null) {
  const res = await query(text, params, client);
  return res.rows;
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      console.error('[db] rollback failed:', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (!pool) return;
  const current = pool;
  pool = null;
  await current.end();
}
