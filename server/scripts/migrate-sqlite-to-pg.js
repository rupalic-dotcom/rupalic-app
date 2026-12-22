// One-time data migration script: v1 SQLite (recruitment.sqlite) -> v2 PostgreSQL
// Usage:
//   DATABASE_URL=postgresql://... node scripts/migrate-sqlite-to-pg.js --sqlite ./storage/db/recruitment.sqlite
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '../src/config/env.js';
import { closePool, initPool, query, withTransaction } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 ? process.argv[idx + 1] : null;
}

function toIsoUtc(val) {
  if (!val) return new Date().toISOString();
  if (typeof val === 'number') return new Date(val).toISOString();
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    return new Date(s.replace(' ', 'T') + 'Z').toISOString();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function toStorageKey(rawPath, kind) {
  if (!rawPath) return null;
  const normalized = String(rawPath).replace(/\\/g, '/');
  const marker = `/${kind}/`;
  const idx = normalized.lastIndexOf(marker);
  if (idx !== -1) return normalized.slice(idx + 1);
  if (normalized.startsWith(`${kind}/`)) return normalized;
  return `${kind}/${path.basename(normalized)}`;
}

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'object') return val;
  return JSON.parse(val);
}

function tableExists(sqlite, name) {
  return Boolean(
    sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)
  );
}

async function resetSequence(client, tableName) {
  await query(
    `SELECT setval(
       pg_get_serial_sequence($1, 'id'),
       COALESCE((SELECT MAX(id) FROM ${tableName}), 0) + 1,
       false
     )`,
    [tableName],
    client
  );
}

async function run() {
  const sqlitePath = path.resolve(
    getArg('--sqlite') ||
      process.env.SQLITE_PATH ||
      path.join(CONFIG.storageDir, 'db', 'recruitment.sqlite')
  );

  if (!CONFIG.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }
  if (!fs.existsSync(sqlitePath)) {
    throw new Error(`SQLite database file not found: ${sqlitePath}`);
  }

  console.log(`[migrate] source SQLite: ${sqlitePath}`);
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });

  initPool(CONFIG.databaseUrl);
  await migrate();

  const summary = {
    users: 0,
    settings: 0,
    form_config_log: 0,
    applications: 0,
    documents: 0,
    drafts: 0,
    notifications: 0,
  };

  try {
    await withTransaction(async (client) => {
      // 1. Users
      if (tableExists(sqlite, 'users')) {
        const users = sqlite.prepare('SELECT * FROM users ORDER BY id').all();
        for (const u of users) {
          const res = await query(
            `INSERT INTO users(id, username, name, pass_hash, role, active, token_version, created_at)
             OVERRIDING SYSTEM VALUE
             VALUES($1, $2, $3, $4, $5, $6, 1, $7::timestamptz)
             ON CONFLICT(id) DO NOTHING`,
            [
              u.id,
              u.username,
              u.name || u.username,
              u.pass_hash,
              u.role === 'admin' ? 'admin' : 'recruiter',
              Boolean(u.active),
              toIsoUtc(u.created_at),
            ],
            client
          );
          summary.users += res.rowCount;
        }
        await resetSequence(client, 'users');
      }

      // 2. Settings
      if (tableExists(sqlite, 'settings')) {
        const settings = sqlite.prepare('SELECT * FROM settings').all();
        for (const s of settings) {
          const res = await query(
            `INSERT INTO settings(key, value, updated_at)
             VALUES($1, $2::jsonb, NOW())
             ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
            [s.key, JSON.stringify(parseJson(s.value, {}))],
            client
          );
          summary.settings += res.rowCount;
        }
      }

      // 3. Form config history
      if (tableExists(sqlite, 'form_config_log')) {
        const logs = sqlite.prepare('SELECT * FROM form_config_log ORDER BY id').all();
        for (const l of logs) {
          const res = await query(
            `INSERT INTO form_config_log(id, at, by_user, config)
             OVERRIDING SYSTEM VALUE
             VALUES($1, $2::timestamptz, $3, $4::jsonb)
             ON CONFLICT(id) DO NOTHING`,
            [l.id, toIsoUtc(l.at), l.by_user || 'unknown', JSON.stringify(parseJson(l.config, {}))],
            client
          );
          summary.form_config_log += res.rowCount;
        }
        await resetSequence(client, 'form_config_log');
      }

      // 4. Applications
      const migratedAppIds = new Set();
      if (tableExists(sqlite, 'applications')) {
        const apps = sqlite.prepare('SELECT * FROM applications ORDER BY id').all();
        for (const a of apps) {
          const res = await query(
            `INSERT INTO applications(
               id, app_no, school, department, specialization, post,
               name, email, mobile, pan_enc, aadhaar_enc, dedupe_key,
               elig_status, elig, metrics, data, pdf_key, created_at
             ) OVERRIDING SYSTEM VALUE
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15::jsonb,$16::jsonb,$17,$18::timestamptz)
             ON CONFLICT(id) DO NOTHING`,
            [
              a.id,
              a.app_no,
              a.school || '',
              a.department || '',
              a.specialization || '',
              a.post || '',
              a.name || '',
              a.email || '',
              a.mobile || '',
              a.pan_enc || '',
              a.aadhaar_enc || '',
              a.dedupe_key || `migrated|${a.id}`,
              a.elig_status || 'Review',
              JSON.stringify(parseJson(a.elig_json, { status: a.elig_status || 'Review', criteria: [] })),
              JSON.stringify(parseJson(a.metrics_json, {})),
              JSON.stringify(parseJson(a.data, {})),
              toStorageKey(a.pdf_path, 'pdf'),
              toIsoUtc(a.created_at),
            ],
            client
          );
          summary.applications += res.rowCount;
          migratedAppIds.add(a.id);
        }
        await resetSequence(client, 'applications');
      }

      // 5. Documents
      if (tableExists(sqlite, 'documents')) {
        const docs = sqlite.prepare('SELECT * FROM documents ORDER BY id').all();
        for (const d of docs) {
          const res = await query(
            `INSERT INTO documents(id, application_id, doc_type, filename, storage_key, mime, size)
             OVERRIDING SYSTEM VALUE
             VALUES($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT(id) DO NOTHING`,
            [
              d.id,
              d.application_id,
              d.doc_type || 'other',
              d.filename || path.basename(d.path || 'file'),
              toStorageKey(d.path, 'uploads') || `uploads/${d.application_id}/${d.id}`,
              d.mime || 'application/octet-stream',
              Number(d.size) || 0,
            ],
            client
          );
          summary.documents += res.rowCount;
        }
        await resetSequence(client, 'documents');
      }

      // 6. Drafts
      if (tableExists(sqlite, 'drafts')) {
        const drafts = sqlite.prepare('SELECT * FROM drafts').all();
        for (const d of drafts) {
          const res = await query(
            `INSERT INTO drafts(email, data, step, updated_at)
             VALUES($1, $2, $3, $4::timestamptz)
             ON CONFLICT(email) DO NOTHING`,
            [d.email, d.data || '', Number(d.step) || 0, toIsoUtc(d.updated_at)],
            client
          );
          summary.drafts += res.rowCount;
        }
      }

      // 7. Notifications
      if (tableExists(sqlite, 'notifications')) {
        const notes = sqlite.prepare('SELECT * FROM notifications ORDER BY id').all();
        for (const n of notes) {
          const appId = n.application_id && migratedAppIds.has(n.application_id) ? n.application_id : null;
          const res = await query(
            `INSERT INTO notifications(id, application_id, channel, to_addr, subject, body, status, error, created_at)
             OVERRIDING SYSTEM VALUE
             VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
             ON CONFLICT(id) DO NOTHING`,
            [
              n.id,
              appId,
              n.channel || 'email',
              n.to_addr || '',
              n.subject || '',
              n.body || '',
              n.status || 'unknown',
              n.error || null,
              toIsoUtc(n.created_at),
            ],
            client
          );
          summary.notifications += res.rowCount;
        }
        await resetSequence(client, 'notifications');
      }
    });

    console.log('[migrate] completed successfully:', summary);
  } finally {
    sqlite.close();
    await closePool();
  }
}

run().catch((err) => {
  console.error('[migrate] FAILED:', err);
  process.exit(1);
});
