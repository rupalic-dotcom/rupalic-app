import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';

for (const d of ['db', 'uploads', 'pdf', 'excel', 'outbox', 'letters']) fs.mkdirSync(path.join(CONFIG.storageDir, d), { recursive: true });

export const db = new DatabaseSync(path.join(CONFIG.storageDir, 'db', 'recruitment.sqlite'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_no TEXT UNIQUE NOT NULL,
  school TEXT, department TEXT, specialization TEXT, post TEXT,
  name TEXT, email TEXT, mobile TEXT,
  pan_enc TEXT, aadhaar_enc TEXT,
  dedupe_key TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'Submitted',      -- Submitted | Shortlisted | On Hold | Rejected
  elig_status TEXT, elig_json TEXT, metrics_json TEXT,
  data TEXT NOT NULL,                            -- full form JSON (PAN/Aadhaar removed)
  pdf_path TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  doc_type TEXT, filename TEXT, path TEXT, mime TEXT, size INTEGER
);
CREATE TABLE IF NOT EXISTS interviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER UNIQUE NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  token TEXT UNIQUE,
  scheduled_at TEXT, venue TEXT, mode TEXT, reporting_time TEXT, instructions TEXT, demo_topic TEXT,
  call_letter_sent_at TEXT, call_letter_path TEXT,
  response TEXT DEFAULT 'Pending',               -- Pending | Accepted | Declined | Reschedule Requested
  response_note TEXT, responded_at TEXT,
  demo_marks REAL, interview_marks REAL, remarks TEXT, total REAL,
  decision TEXT,                                 -- Selected | Waitlisted | Not Selected
  decision_at TEXT, offer_sent_at TEXT
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER, channel TEXT, to_addr TEXT, subject TEXT, body TEXT,
  status TEXT, error TEXT, created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS otp (email TEXT PRIMARY KEY, code_hash TEXT, expires_at INTEGER, attempts INTEGER DEFAULT 0, sent_at INTEGER);
CREATE TABLE IF NOT EXISTS drafts (email TEXT PRIMARY KEY, data TEXT, step INTEGER DEFAULT 0, updated_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, name TEXT, pass_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'recruiter', active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS form_config_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT DEFAULT (datetime('now')), by_user TEXT, config TEXT);
CREATE INDEX IF NOT EXISTS idx_app_email ON applications(email);
CREATE INDEX IF NOT EXISTS idx_app_filter ON applications(school, department, post, elig_status, status);
`);

export const q = {
  all: (sql, ...p) => db.prepare(sql).all(...p),
  get: (sql, ...p) => db.prepare(sql).get(...p),
  run: (sql, ...p) => db.prepare(sql).run(...p),
};

// Upgrade records saved by older versions of the form so every screen/export keeps working.
function normalize(d) {
  if (!Array.isArray(d.patents)) d.patents = [];
  for (const k of ['projects', 'experience', 'responsibilities']) if (!Array.isArray(d[k])) d[k] = [];
  const pub = (d.publications ||= {});
  const blank = () => ({ count: '', scopus: false, scopusCount: '' });
  if (!pub.conference?.intl) pub.conference = { intl: blank(), national: blank() };
  pub.journal ||= {}; pub.quartile ||= {};
  d.personal ||= {}; d.custom ||= {};
  return d;
}

export function hydrate(row) {
  if (!row) return null;
  return { ...row, data: normalize(JSON.parse(row.data)), elig: row.elig_json ? JSON.parse(row.elig_json) : null, metrics: row.metrics_json ? JSON.parse(row.metrics_json) : null };
}
