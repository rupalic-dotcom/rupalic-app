import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.DATA_KEY = crypto.randomBytes(32).toString('hex');
process.env.ADMIN_USER = 'hr';
process.env.ADMIN_PASS = 'AdminTestPass123';
process.env.RATE_LIMIT_STORE = 'postgres';
process.env.EXCEL_INCLUDE_FULL_PAN = 'false';

const DATABASE_URL = process.env.DATABASE_URL;
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'despu-scrutiny-it-'));
process.env.STORAGE_DIR = tmpDir;

const { initPool, closePool, query, getAll } = await import('../../src/db/pool.js');
const { migrate } = await import('../../src/db/migrate.js');
const { initStorage, getTempDir } = await import('../../src/services/storage.service.js');
const { seedAdmin } = await import('../../src/middleware/auth.js');
const { encrypt, hashPw } = await import('../../src/services/crypto.service.js');
const { invalidateFormConfigCache } = await import('../../src/services/formConfig.service.js');
const { createApp } = await import('../../src/app.js');

let server;
let baseUrl;
let adminToken;
let recruiterToken;

async function login(user, pass, portal) {
  const r = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user, pass, portal }),
  });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}

async function buildXlsx(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Applications');
  ws.addRow(['App No', 'School', 'Department', 'Post', 'Eligibility', 'Failed criteria']);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

before(async () => {
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL must be set to run PostgreSQL scrutiny integration tests');
  }
  initPool(DATABASE_URL);
  await initStorage();
  await migrate();
  await query(
    'TRUNCATE applications, documents, notifications, otp, drafts, users, settings, form_config_log, audit_logs, rate_limits RESTART IDENTITY CASCADE'
  );
  invalidateFormConfigCache();
  await seedAdmin();

  const recHash = await hashPw('RecruiterPass123');
  await query(
    `INSERT INTO users(username, name, pass_hash, role, active, token_version)
     VALUES('rec1', 'Recruiter One', $1, 'recruiter', TRUE, 1)`,
    [recHash]
  );

  // Seed one synthetic Mathematics Associate Professor row directly (read-only test)
  const mathData = {
    school: 'SET',
    department: 'Mathematics',
    post: 'Associate Professor',
    personal: { firstName: 'Maya', surname: 'Rao', fullName: 'Maya Rao', category: 'Open' },
    education: {
      pg: { degree: 'M.Sc.', percentage: 65 },
      phd: { status: 'Pursuing' },
      netSet: { status: 'None' },
    },
    experience: [],
    publications: { uniqueQualifyingJournals: 0, journal: { scopus: 0, wos: 0, ugc: 0 } },
  };
  await query(
    `INSERT INTO applications(
       app_no, school, department, specialization, post,
       name, email, mobile, pan_enc, aadhaar_enc, dedupe_key,
       elig_status, elig, metrics, data
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15::jsonb)`,
    [
      'DESPU/FR/2026/0001',
      'SET',
      'Mathematics',
      '',
      'Associate Professor',
      'Maya Rao',
      'maya@example.com',
      '9876543210',
      encrypt('ABCDE1234F'),
      encrypt('123412341234'),
      'ABCDE1234F|SET|Mathematics||Associate Professor',
      'Not Eligible',
      JSON.stringify({
        status: 'Not Eligible',
        track: 'general',
        criteria: [
          { key: 'phd', label: 'Ph.D. awarded', required: true, pass: false, actual: 'Pursuing', needed: 'Awarded' },
          { key: 'postPhd', label: '≥ 2 years experience after Ph.D. (recognized institutions)', required: true, pass: false, actual: '0 yrs', needed: '2 yrs' },
        ],
      }),
      JSON.stringify({ academicYears: 0, postPhdYears: 0, qualifyingJournals: 0 }),
      JSON.stringify(mathData),
    ]
  );

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  adminToken = await login('hr', 'AdminTestPass123', 'admin');
  recruiterToken = await login('rec1', 'RecruiterPass123', 'recruiter');
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closePool();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('scrutiny endpoint enforces admin-only access, validates inputs, preserves DB, logs safe audit, and cleans temp files', async () => {
  const xlsx = await buildXlsx([
    ['DESPU/FR/2026/0001', 'SET', 'Mathematics', 'Associate Professor', 'Not Eligible', 'Ph.D. awarded ; ≥ 2 years experience after Ph.D. (recognized institutions)'],
    ['DESPU/FR/2026/9999', 'SET', 'Mathematics', 'Associate Professor', 'Not Eligible', 'Ph.D. awarded'],
  ]);

  const makeFd = (buf = xlsx, cutoff = '2026-12-01', name = 'export.xlsx') => {
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), name);
    if (cutoff !== null) fd.append('cutoffDate', cutoff);
    return fd;
  };

  // Anonymous -> 401
  const anon = await fetch(`${baseUrl}/api/admin/scrutiny/preview`, { method: 'POST', body: makeFd() });
  assert.equal(anon.status, 401);

  // Recruiter -> 403
  const rec = await fetch(`${baseUrl}/api/admin/scrutiny/preview`, {
    method: 'POST',
    headers: { authorization: `Bearer ${recruiterToken}` },
    body: makeFd(),
  });
  assert.equal(rec.status, 403);

  // Invalid cutoff -> 400
  const badDate = await fetch(`${baseUrl}/api/admin/scrutiny/preview`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminToken}` },
    body: makeFd(xlsx, '2026-02-30'),
  });
  assert.equal(badDate.status, 400);

  // Snapshot applications table before preview
  const beforeApps = await getAll('SELECT * FROM applications ORDER BY id ASC');

  // Admin valid request -> 200 + Cache-Control: no-store
  const ok = await fetch(`${baseUrl}/api/admin/scrutiny/preview`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminToken}` },
    body: makeFd(),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  const body = await ok.json();

  assert.equal(body.summary.rows, 2);
  assert.equal(body.summary.matched, 1);
  assert.equal(body.summary.unavailable, 1);
  assert.equal(body.summary.failureCategories.UGC_ONLY, 1);
  assert.equal(body.rows[0].preview.frameworks.AICTE.status, 'NOT_APPLICABLE');
  assert.equal(body.rows[1].match, 'unmatched');

  // Must NOT leak raw application data or sensitive PII
  const rawJson = JSON.stringify(body);
  assert.ok(!rawJson.includes('ABCDE1234F'));
  assert.ok(!rawJson.includes('maya@example.com'));
  assert.ok(!rawJson.includes('9876543210'));

  // Applications table completely unchanged!
  const afterApps = await getAll('SELECT * FROM applications ORDER BY id ASC');
  assert.deepEqual(afterApps, beforeApps);

  // Audit log recorded scrutiny_preview without uploaded rows
  const audits = await getAll("SELECT action, meta FROM audit_logs WHERE action = 'scrutiny_preview'");
  assert.ok(audits.length >= 1);
  assert.ok(!JSON.stringify(audits[0].meta).includes('DESPU/FR/2026/0001'));
  assert.ok(!JSON.stringify(audits[0].meta).includes('Maya'));

  // No leftover temp files in storage/tmp/scrutiny!
  await new Promise((r) => setTimeout(r, 100));
  const files = await fs.readdir(path.join(getTempDir(), 'scrutiny')).catch(() => []);
  assert.equal(files.length, 0, `Leftover temp files found: ${files.join(', ')}`);
});
