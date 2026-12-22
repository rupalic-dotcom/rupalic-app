import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// Configure test env BEFORE importing app/config modules
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.DATA_KEY = crypto.randomBytes(32).toString('hex');
process.env.ADMIN_USER = 'hr';
process.env.ADMIN_PASS = 'AdminTestPass123';
process.env.RATE_LIMIT_STORE = 'postgres';
process.env.EXCEL_INCLUDE_FULL_PAN = 'false';

const DATABASE_URL = process.env.DATABASE_URL;
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'despu-v2-test-'));
process.env.STORAGE_DIR = tmpDir;

const { initPool, closePool, query, getAll, getOne } = await import('../../src/db/pool.js');
const { migrate } = await import('../../src/db/migrate.js');
const { initStorage } = await import('../../src/services/storage.service.js');
const { seedAdmin } = await import('../../src/middleware/auth.js');
const { invalidateFormConfigCache } = await import('../../src/services/formConfig.service.js');
const { createApp } = await import('../../src/app.js');

const PDF_BYTES = Buffer.from('%PDF-1.4\n%test-pdf\n');
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const pdfBlob = () => new Blob([PDF_BYTES], { type: 'application/pdf' });
const pngBlob = () => new Blob([PNG_BYTES], { type: 'image/png' });

const edu = (p, deg = 'M.Tech.') => ({
  degree: deg,
  discipline: 'CSE',
  institute: 'COEP',
  university: 'SPPU',
  board: 'Board',
  year: '2008',
  marks: p,
  outOf: 100,
  percentage: p,
  class: 'First Class',
});

const mkApp = (post = 'Associate Professor', over = {}) => ({
  school: 'SET',
  department: 'Computer Science',
  post,
  personal: {
    firstName: 'Test',
    middleName: 'X',
    surname: 'Candidate',
    fullName: 'Test X Candidate',
    dob: '1980-05-10',
    mobile1: '9876543210',
    mobile2: '',
    email: 'test@example.com',
    religion: 'Hindu',
    category: 'Open',
    caste: '',
    pan: 'ABCDE1234F',
    aadhaar: '123412341234',
    addressCorr: 'Pune',
    addressPerm: 'Pune',
  },
  education: {
    ssc: edu(85),
    hsc: edu(80),
    ug: edu(70, 'B.Tech.'),
    pg: edu(75, 'M.Tech.'),
    phd: { status: 'Awarded', subject: 'CS', institute: 'IIT', university: 'IIT', awardDate: '2015-06-01' },
    netSet: { status: 'None', year: '' },
  },
  experience: [
    { type: 'Teaching', designation: 'Assistant Professor', organization: 'COEP', orgType: 'College', from: '2008-07-01', to: '2016-06-30', current: false },
    { type: 'Teaching', designation: 'Associate Professor', organization: 'COEP', orgType: 'College', from: '2016-07-01', current: true },
  ],
  publications: {
    journal: { scopus: 12, wos: 6, ugc: 2, nonIndexed: 1 },
    conference: { intl: { count: 5, scopus: true, scopusCount: 4 }, national: { count: 3, scopus: false, scopusCount: '' } },
    quartile: { q1: 2, q2: 4, q3: 3, q4: 1 },
    uniqueQualifyingJournals: 14,
    citations: 420,
    hIndex: 11,
    i10Index: 13,
    scholarLink: 'https://scholar.google.com/x',
  },
  projects: [{ title: 'AI grid', organization: 'DST', level: 'National', amount: 1200000, durationMonths: 36, role: 'PI' }],
  patents: [{ title: 'Grid AI', type: 'Product', origin: 'Indian', status: 'Granted', number: 'IN123', commercialized: 'No' }],
  responsibilities: [{ portfolio: 'HoD', organization: 'COEP', from: '2019', to: '2022' }],
  custom: {},
  ...over,
});

function buildFormData(payload, overrideFiles = {}) {
  const fd = new FormData();
  fd.append('data', JSON.stringify(payload));
  for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'phd', 'experience', 'publications', 'projects', 'patents']) {
    if (overrideFiles[k] === null) continue;
    fd.append(k, overrideFiles[k] || pdfBlob(), `${k}.pdf`);
  }
  if (overrideFiles.photo !== null) {
    fd.append('photo', overrideFiles.photo || pngBlob(), 'photo.png');
  }
  return fd;
}

let server;
let baseUrl;

async function candToken(email) {
  let r = await fetch(`${baseUrl}/api/auth/request-code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(r.status, 200, `request-code failed for ${email}`);
  r = await fetch(`${baseUrl}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, code: '123456' }),
  });
  assert.equal(r.status, 200, `verify failed for ${email}`);
  return (await r.json()).token;
}

async function adminLogin(user = 'hr', pass = 'AdminTestPass123', portal = 'admin') {
  const r = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user, pass, portal }),
  });
  return { status: r.status, body: await r.json() };
}

before(async () => {
  if (!DATABASE_URL) {
    throw new Error('DATABASE_URL must be set to run PostgreSQL integration tests');
  }
  initPool(DATABASE_URL);
  await initStorage();
  await migrate();
  // Clean slate
  await query(
    'TRUNCATE applications, documents, notifications, otp, drafts, users, settings, form_config_log, audit_logs, rate_limits RESTART IDENTITY CASCADE'
  );
  invalidateFormConfigCache();
  await seedAdmin();

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closePool();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('health endpoint confirms postgres connectivity', async () => {
  const r = await fetch(`${baseUrl}/api/health`);
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.db, 'postgres');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('rejects spoofed MIME uploads (magic-byte check)', async () => {
  const tok = await candToken('spoof@example.com');
  const fakePdf = new Blob(['<html><script>alert(1)</script></html>'], { type: 'application/pdf' });
  const fd = buildFormData(
    mkApp('Associate Professor', { personal: { ...mkApp().personal, email: 'spoof@example.com', pan: 'SSSSS1234S' } }),
    { resume: fakePdf }
  );
  const r = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tok}` },
    body: fd,
  });
  assert.equal(r.status, 400);
  const body = await r.json();
  assert.match(body.error, /valid PDF, JPG, or PNG/i);
});

test('submits application, blocks duplicates (including concurrent race), and serves PDFs without ?token=', async () => {
  const tok = await candToken('test@example.com');
  const payload = mkApp('Associate Professor');

  // Fire two identical requests concurrently -> exactly one 200 and one 409
  const [r1, r2] = await Promise.all([
    fetch(`${baseUrl}/api/applications`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tok}` },
      body: buildFormData(payload),
    }),
    fetch(`${baseUrl}/api/applications`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tok}` },
      body: buildFormData(payload),
    }),
  ]);
  const statuses = [r1.status, r2.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const mine = await (await fetch(`${baseUrl}/api/me/applications`, {
    headers: { authorization: `Bearer ${tok}` },
  })).json();
  assert.equal(mine.length, 1);

  // ?token= query param MUST be rejected with 401
  const qResp = await fetch(`${baseUrl}/api/me/applications/${mine[0].id}/form.pdf?token=${tok}`);
  assert.equal(qResp.status, 401);

  // Bearer header succeeds with nosniff
  const okPdf = await fetch(`${baseUrl}/api/me/applications/${mine[0].id}/form.pdf`, {
    headers: { authorization: `Bearer ${tok}` },
  });
  assert.equal(okPdf.status, 200);
  assert.equal(okPdf.headers.get('x-content-type-options'), 'nosniff');
  assert.match(okPdf.headers.get('content-type'), /pdf/);
});

test('corrupt draft returns 422 instead of 500 and can be discarded', async () => {
  const tok = await candToken('corrupt@example.com');
  await query(
    `INSERT INTO drafts(email, data, step) VALUES('corrupt@example.com', 'bad:corrupt:blob', 2)
     ON CONFLICT(email) DO UPDATE SET data = EXCLUDED.data`
  );
  const r = await fetch(`${baseUrl}/api/me/draft`, {
    headers: { authorization: `Bearer ${tok}` },
  });
  assert.equal(r.status, 422);
  assert.equal((await r.json()).corrupted, true);

  const del = await fetch(`${baseUrl}/api/me/draft`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${tok}` },
  });
  assert.equal(del.status, 200);
});

test('admin login, JSONB filtering, pagination, streaming Excel, summary PDF, token_version revocation, and audit logs', async () => {
  const tok2 = await candToken('prof@example.com');
  const submitProf = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tok2}` },
    body: buildFormData(
      mkApp('Professor', {
        personal: { ...mkApp().personal, email: 'prof@example.com', pan: 'PPPPP9999P', fullName: 'Prof Quantum' },
      })
    ),
  });
  assert.equal(submitProf.status, 200);

  const adm = await adminLogin();
  assert.equal(adm.status, 200);
  const admHeaders = { authorization: `Bearer ${adm.body.token}`, 'content-type': 'application/json' };

  // ?token= query param on admin endpoint MUST be rejected
  assert.equal((await fetch(`${baseUrl}/api/admin/master.xlsx?token=${adm.body.token}`)).status, 401);

  // Paginated JSONB filter
  const listRes = await fetch(
    `${baseUrl}/api/admin/applications?post=Professor&minPubs=10&minExp=8&phd=yes&patents=yes&q=quantum&page=1&limit=10`,
    { headers: admHeaders }
  );
  assert.equal(listRes.status, 200);
  const pageData = await listRes.json();
  assert.equal(pageData.total, 1);
  assert.equal(pageData.page, 1);
  assert.equal(pageData.items[0].name, 'Prof Quantum');

  const appId = pageData.items[0].id;

  // Detail view decrypts PAN and masks Aadhaar
  const detail = await (await fetch(`${baseUrl}/api/admin/applications/${appId}`, { headers: admHeaders })).json();
  assert.equal(detail.data.personal.pan, 'PPPPP9999P');
  assert.equal(detail.data.personal.aadhaar, 'XXXX XXXX 1234');

  // 1-page summary PDF
  const sumRes = await fetch(`${baseUrl}/api/admin/applications/${appId}/summary.pdf`, { headers: admHeaders });
  assert.equal(sumRes.status, 200);
  const sumBuf = Buffer.from(await sumRes.arrayBuffer());
  const pages = (sumBuf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  assert.equal(pages, 1, `summary PDF spilled to ${pages} pages`);

  // Streaming Master Excel
  const xlRes = await fetch(`${baseUrl}/api/admin/master.xlsx`, { headers: admHeaders });
  assert.equal(xlRes.status, 200);
  assert.ok((await xlRes.arrayBuffer()).byteLength > 4000);

  // Document download serves attachment + nosniff
  const docId = detail.documents[0].id;
  const docRes = await fetch(`${baseUrl}/api/admin/documents/${docId}`, { headers: admHeaders });
  assert.equal(docRes.status, 200);
  assert.equal(docRes.headers.get('x-content-type-options'), 'nosniff');
  assert.match(docRes.headers.get('content-disposition'), /^attachment;/);

  // Create recruiter, sign in, reset password -> old recruiter JWT MUST immediately return 401 (token_version)
  const createRec = await fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: admHeaders,
    body: JSON.stringify({ username: 'rec_v2', name: 'Recruiter V2', password: 'InitialPassword1', role: 'recruiter' }),
  });
  assert.equal(createRec.status, 200);
  const recId = (await createRec.json()).id;

  const recLogin = await adminLogin('rec_v2', 'InitialPassword1', 'recruiter');
  assert.equal(recLogin.status, 200);
  const recHeaders = { authorization: `Bearer ${recLogin.body.token}` };
  assert.equal((await fetch(`${baseUrl}/api/admin/applications`, { headers: recHeaders })).status, 200);
  // Recruiter cannot view audit logs
  assert.equal((await fetch(`${baseUrl}/api/admin/audit-logs`, { headers: recHeaders })).status, 403);

  // Reset password -> bumps token_version
  await fetch(`${baseUrl}/api/admin/users/${recId}`, {
    method: 'PATCH',
    headers: admHeaders,
    body: JSON.stringify({ password: 'RotatedPassword2' }),
  });
  assert.equal((await fetch(`${baseUrl}/api/admin/applications`, { headers: recHeaders })).status, 401);

  // Audit logs captured key events
  const audit = await (await fetch(`${baseUrl}/api/admin/audit-logs`, { headers: admHeaders })).json();
  const actions = new Set(audit.items.map((x) => x.action));
  assert.ok(actions.has('view_application'));
  assert.ok(actions.has('download_document'));
  assert.ok(actions.has('export_master_excel'));
  assert.ok(actions.has('create_user'));
  assert.ok(actions.has('update_user'));
});

test('dynamic form config validates and persists in PostgreSQL', async () => {
  const adm = await adminLogin();
  const headers = { authorization: `Bearer ${adm.body.token}`, 'content-type': 'application/json' };
  const save = await fetch(`${baseUrl}/api/admin/form-config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      config: {
        fields: { 'personal.religion': { required: false, label: 'Faith' } },
        custom: [{ label: 'Languages', type: 'text', step: 1, required: true }],
        depts: { add: [{ school: 'SET', name: 'Civil Engineering', track: 'engineering' }], hide: [] },
      },
    }),
  });
  assert.equal(save.status, 200);

  const cat = await (await fetch(`${baseUrl}/api/catalog`)).json();
  assert.equal(cat.form.fields['personal.religion'].label, 'Faith');
  assert.equal(cat.form.custom.length, 1);
  assert.ok(cat.schools.find((s) => s.id === 'SET').departments.some((d) => d.name === 'Civil Engineering'));

  // Missing required custom field returns structured errorSteps including step 1
  const tok = await candToken('cfg@example.com');
  const badRes = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${tok}` },
    body: buildFormData(
      mkApp('Associate Professor', {
        personal: { ...mkApp().personal, email: 'cfg@example.com', pan: 'CCCCC1234C', religion: '' },
        custom: {},
      })
    ),
  });
  assert.equal(badRes.status, 400);
  const badBody = await badRes.json();
  assert.ok(badBody.errorSteps.includes(1));

  // Reset form config
  await fetch(`${baseUrl}/api/admin/form-config`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ config: {} }),
  });
});

test('SQLite -> PostgreSQL migration script preserves records and resets sequences', async () => {
  const sqliteFile = path.join(tmpDir, 'legacy.sqlite');
  const sdb = new DatabaseSync(sqliteFile);
  sdb.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, name TEXT, pass_hash TEXT, role TEXT, active INTEGER, created_at TEXT);
    CREATE TABLE applications (id INTEGER PRIMARY KEY AUTOINCREMENT, app_no TEXT UNIQUE, school TEXT, department TEXT, specialization TEXT, post TEXT, name TEXT, email TEXT, mobile TEXT, pan_enc TEXT, aadhaar_enc TEXT, dedupe_key TEXT UNIQUE, status TEXT, elig_status TEXT, elig_json TEXT, metrics_json TEXT, data TEXT, pdf_path TEXT, created_at TEXT);
    CREATE TABLE documents (id INTEGER PRIMARY KEY AUTOINCREMENT, application_id INTEGER, doc_type TEXT, filename TEXT, path TEXT, mime TEXT, size INTEGER);
    CREATE TABLE drafts (email TEXT PRIMARY KEY, data TEXT, step INTEGER, updated_at TEXT);
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE form_config_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, by_user TEXT, config TEXT);
    CREATE TABLE notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, application_id INTEGER, channel TEXT, to_addr TEXT, subject TEXT, body TEXT, status TEXT, error TEXT, created_at TEXT);
    INSERT INTO users(id, username, name, pass_hash, role, active, created_at) VALUES(10, 'legacy_admin', 'Legacy Admin', 'salt:abcd', 'admin', 1, '2026-01-01 00:00:00');
    INSERT INTO applications(id, app_no, school, department, specialization, post, name, email, mobile, pan_enc, aadhaar_enc, dedupe_key, status, elig_status, elig_json, metrics_json, data, pdf_path, created_at)
      VALUES(42, 'DESPU/FR/2026/0042', 'SET', 'Computer Science', '', 'Professor', 'Legacy User', 'legacy@example.com', '9876543210', '', '', 'LEG|SET|CS||Prof', 'Submitted', 'Eligible', '{"status":"Eligible","criteria":[]}', '{"academicYears":12,"qualifyingJournals":11}', '{"school":"SET","personal":{"fullName":"Legacy User"}}', '/app/server/storage/pdf/DESPU-FR-2026-0042.pdf', '2026-01-02 10:00:00');
    INSERT INTO documents(id, application_id, doc_type, filename, path, mime, size)
      VALUES(77, 42, 'resume', 'cv.pdf', '/app/server/storage/uploads/42/resume-1.pdf', 'application/pdf', 1024);
  `);
  sdb.close();

  const { execFileSync } = await import('node:child_process');
  const scriptPath = path.resolve('scripts/migrate-sqlite-to-pg.js');
  execFileSync(process.execPath, [scriptPath, '--sqlite', sqliteFile], {
    env: { ...process.env, DATABASE_URL },
    stdio: 'pipe',
  });

  const appRow = await getOne('SELECT id, app_no, pdf_key FROM applications WHERE id = 42');
  assert.equal(appRow.app_no, 'DESPU/FR/2026/0042');
  assert.equal(appRow.pdf_key, 'pdf/DESPU-FR-2026-0042.pdf');

  const docRow = await getOne('SELECT storage_key FROM documents WHERE id = 77');
  assert.equal(docRow.storage_key, 'uploads/42/resume-1.pdf');

  const userRow = await getOne('SELECT username, active FROM users WHERE id = 10');
  assert.equal(userRow.username, 'legacy_admin');
  assert.equal(userRow.active, true);

  // Verify sequence moved past 42
  const nextId = (await getAll("SELECT nextval(pg_get_serial_sequence('applications', 'id'))::int AS n"))[0].n;
  assert.ok(nextId > 42, `expected sequence > 42, got ${nextId}`);
});
