import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Writable } from 'node:stream';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
process.env.DATA_KEY = crypto.randomBytes(32).toString('hex');
process.env.ADMIN_USER = 'hr';
process.env.ADMIN_PASS = 'AdminTestPass123';
process.env.RATE_LIMIT_STORE = 'memory';
process.env.STORAGE_BACKEND = 'cloudinary';
process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
process.env.CLOUDINARY_API_KEY = '1234567890';
process.env.CLOUDINARY_API_SECRET = 'test-secret-not-real';
process.env.CLOUDINARY_SIGNED_URL_TTL_SEC = '120';

const DATABASE_URL = process.env.DATABASE_URL;
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'despu-cloud-test-'));
process.env.STORAGE_DIR = tmpDir;

const { initPool, closePool, query, getOne } = await import('../../src/db/pool.js');
const { migrate } = await import('../../src/db/migrate.js');
const { initStorage } = await import('../../src/services/storage.service.js');
const { seedAdmin } = await import('../../src/middleware/auth.js');
const { invalidateFormConfigCache } = await import('../../src/services/formConfig.service.js');
const { setCloudinaryClientForTest } = await import('../../src/services/cloudinary.service.js');
const { createApp } = await import('../../src/app.js');

const PDF_BYTES = Buffer.from('%PDF-1.4\n%synthetic-cloudinary-pdf\n');
const PDF_BYTES_V2 = Buffer.from('%PDF-1.4\n%synthetic-replacement-pdf-v2\n');
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const cloudStore = new Map();
let forceUploadFailure = false;
let server;
let baseUrl;

function installMockCloudinary() {
  const client = {
    uploader: {
      upload_stream(options, cb) {
        const chunks = [];
        return new Writable({
          write(chunk, _enc, next) {
            chunks.push(chunk);
            next();
          },
          final(next) {
            if (forceUploadFailure) {
              const err = new Error('Simulated Cloudinary outage');
              err.http_code = 503;
              cb(err);
              return next();
            }
            const buf = Buffer.concat(chunks);
            const publicId = `${options.folder}/${options.public_id}`;
            const record = {
              asset_id: crypto.randomBytes(16).toString('hex'),
              public_id: publicId,
              resource_type: options.resource_type,
              type: options.type,
              format: options.resource_type === 'raw' ? 'pdf' : 'png',
              bytes: buf.length,
              version: 1700000001,
              etag: crypto.createHash('md5').update(buf).digest('hex'),
              created_at: new Date().toISOString(),
            };
            cloudStore.set(publicId, { record, buf });
            cb(null, record);
            next();
          },
        });
      },
      async destroy(publicId) {
        const existed = cloudStore.delete(publicId);
        return { result: existed ? 'ok' : 'not found' };
      },
    },
    api: {
      async resource(publicId) {
        const hit = cloudStore.get(publicId);
        if (!hit) {
          const err = new Error('Not found');
          err.http_code = 404;
          throw err;
        }
        return hit.record;
      },
    },
    utils: {
      private_download_url(publicId, format, options) {
        const sig = crypto
          .createHmac('sha256', process.env.CLOUDINARY_API_SECRET)
          .update(`${publicId}|${options.expires_at}|${options.type}`)
          .digest('hex');
        const params = new URLSearchParams({
          public_id: publicId,
          format,
          type: options.type,
          attachment: String(options.attachment),
          expires_at: String(options.expires_at),
          signature: sig,
        });
        return `https://api.cloudinary.com/v1_1/test-cloud/${options.resource_type}/download?${params.toString()}`;
      },
    },
  };

  const mockFetch = async (url) => {
    const parsed = new URL(String(url));
    const expiresAt = Number(parsed.searchParams.get('expires_at'));
    if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(Date.now() / 1000)) {
      return new Response('Expired signed URL', { status: 401 });
    }
    const publicId = parsed.searchParams.get('public_id');
    const hit = cloudStore.get(publicId);
    if (!hit) return new Response('Not found', { status: 404 });
    return new Response(hit.buf, {
      status: 200,
      headers: {
        'content-type': hit.record.resource_type === 'raw' ? 'application/pdf' : 'image/png',
      },
    });
  };

  setCloudinaryClientForTest(client, mockFetch);
  return { mockFetch };
}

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

const mkApp = (email, pan, over = {}) => ({
  school: 'SET',
  department: 'Computer Science',
  post: 'Associate Professor',
  personal: {
    firstName: 'Cloud',
    middleName: '',
    surname: 'Tester',
    fullName: 'Cloud Tester',
    dob: '1980-05-10',
    mobile1: '9876543210',
    mobile2: '',
    email,
    religion: 'Hindu',
    category: 'Open',
    caste: '',
    pan,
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
    journal: { scopus: 10, wos: 2, ugc: 1, nonIndexed: 0 },
    conference: { intl: { count: 2, scopus: false, scopusCount: '' }, national: { count: 1, scopus: false, scopusCount: '' } },
    quartile: { q1: 1, q2: 2, q3: 2, q4: 1 },
    uniqueQualifyingJournals: 10,
    citations: 100,
    hIndex: 6,
    i10Index: 5,
  },
  projects: [],
  patents: [],
  responsibilities: [],
  custom: {},
  ...over,
});

function buildFormData(payload, extra = {}) {
  const fd = new FormData();
  fd.append('data', JSON.stringify(payload));
  for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'phd', 'experience', 'publications']) {
    fd.append(k, extra[k] || new Blob([PDF_BYTES], { type: 'application/pdf' }), `${k}.pdf`);
  }
  fd.append('photo', extra.photo || new Blob([PNG_BYTES], { type: 'image/png' }), 'photo.png');
  return fd;
}

async function candToken(email) {
  let r = await fetch(`${baseUrl}/api/auth/request-code`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email }),
  });
  assert.equal(r.status, 200);
  r = await fetch(`${baseUrl}/api/auth/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, code: '123456' }),
  });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}

async function login(user, pass, portal) {
  const r = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ user, pass, portal }),
  });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}

let mockFetch;

before(async () => {
  if (!DATABASE_URL) throw new Error('DATABASE_URL must be set');
  ({ mockFetch } = installMockCloudinary());
  initPool(DATABASE_URL);
  await initStorage();
  await migrate();
  await query(
    'TRUNCATE applications, documents, notifications, otp, drafts, users, settings, form_config_log, audit_logs, rate_limits, storage_cleanup_queue RESTART IDENTITY CASCADE'
  );
  invalidateFormConfigCache();
  await seedAdmin();

  const app = createApp();
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  setCloudinaryClientForTest(null, null);
  if (server) await new Promise((resolve) => server.close(resolve));
  await closePool();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('full Cloudinary flow: upload, RBAC, preview/download, signed URL expiry, replace, delete, and outage safety', async () => {
  const aliceTok = await candToken('alice@example.com');
  const bobTok = await candToken('bob@example.com');

  // 1. Reject invalid extension even with PDF MIME
  const badExtFd = buildFormData(mkApp('alice@example.com', 'AAAAA1234A'));
  badExtFd.set('resume', new Blob([PDF_BYTES], { type: 'application/pdf' }), 'resume.exe');
  const badExtRes = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${aliceTok}` },
    body: badExtFd,
  });
  assert.equal(badExtRes.status, 400);

  // 2. Submit Alice's application -> all docs + generated PDF stored in Cloudinary as authenticated
  const subRes = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${aliceTok}` },
    body: buildFormData(mkApp('alice@example.com', 'AAAAA1234A')),
  });
  assert.equal(subRes.status, 200);

  const aliceApps = await (await fetch(`${baseUrl}/api/me/applications`, {
    headers: { authorization: `Bearer ${aliceTok}` },
  })).json();
  assert.equal(aliceApps.length, 1);
  const appId = aliceApps[0].id;

  const dbApp = await getOne('SELECT * FROM applications WHERE id = $1', [appId]);
  assert.equal(dbApp.pdf_storage_provider, 'cloudinary');
  assert.equal(dbApp.pdf_delivery_type, 'authenticated');
  assert.equal(dbApp.pdf_resource_type, 'raw');
  assert.match(dbApp.pdf_cloudinary_public_id, /^recruitment\/other\//);

  const resumeRow = await getOne(
    `SELECT * FROM documents WHERE application_id = $1 AND doc_type = 'resume'`,
    [appId]
  );
  assert.equal(resumeRow.storage_provider, 'cloudinary');
  assert.equal(resumeRow.delivery_type, 'authenticated');
  assert.equal(resumeRow.resource_type, 'raw');
  assert.equal(resumeRow.folder, 'recruitment/resumes');
  assert.ok(!resumeRow.cloudinary_public_id.includes('alice'));
  assert.ok(!resumeRow.cloudinary_public_id.includes('AAAAA1234A'));

  const photoRow = await getOne(
    `SELECT * FROM documents WHERE application_id = $1 AND doc_type = 'photo'`,
    [appId]
  );
  assert.equal(photoRow.folder, 'recruitment/profile-photos');
  assert.equal(photoRow.resource_type, 'image');

  // Verify no temp files left behind
  const leftoverTmp = await fs.readdir(path.join(tmpDir, 'tmp'));
  assert.equal(leftoverTmp.length, 0);

  // 3. RBAC: Bob cannot list or download Alice's documents or signed URLs
  assert.equal(
    (await fetch(`${baseUrl}/api/me/applications/${appId}/documents`, {
      headers: { authorization: `Bearer ${bobTok}` },
    })).status,
    404
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/me/applications/${appId}/documents/${resumeRow.id}/url`, {
      headers: { authorization: `Bearer ${bobTok}` },
    })).status,
    404
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/me/applications/${appId}/form.pdf/url`, {
      headers: { authorization: `Bearer ${bobTok}` },
    })).status,
    404
  );

  // Alice can access her own documents & signed URL
  const aliceSignedRes = await fetch(
    `${baseUrl}/api/me/applications/${appId}/documents/${resumeRow.id}/url?disposition=inline`,
    { headers: { authorization: `Bearer ${aliceTok}` } }
  );
  assert.equal(aliceSignedRes.status, 200);
  const aliceSigned = await aliceSignedRes.json();
  assert.equal(aliceSigned.provider, 'cloudinary');
  assert.ok(aliceSigned.url.startsWith('https://api.cloudinary.com/'));

  // Valid signed URL downloads original bytes
  const okSignedFetch = await mockFetch(aliceSigned.url);
  assert.equal(okSignedFetch.status, 200);
  assert.deepEqual(Buffer.from(await okSignedFetch.arrayBuffer()), PDF_BYTES);

  // Expired signed URL is rejected with 401
  const expiredUrl = new URL(aliceSigned.url);
  expiredUrl.searchParams.set('expires_at', String(Math.floor(Date.now() / 1000) - 60));
  const expiredFetch = await mockFetch(expiredUrl.toString());
  assert.equal(expiredFetch.status, 401);

  // 4. Admin login + recruiter creation; recruiter can preview/download but CANNOT replace/delete
  const admTok = await login('hr', 'AdminTestPass123', 'admin');
  const admHeaders = { authorization: `Bearer ${admTok}`, 'content-type': 'application/json' };
  const recCreate = await fetch(`${baseUrl}/api/admin/users`, {
    method: 'POST',
    headers: admHeaders,
    body: JSON.stringify({ username: 'rec_cloud', name: 'Rec Cloud', password: 'RecPassword123', role: 'recruiter' }),
  });
  assert.equal(recCreate.status, 200);
  const recTok = await login('rec_cloud', 'RecPassword123', 'recruiter');

  // Recruiter preview stream (inline) works
  const recPrev = await fetch(`${baseUrl}/api/admin/documents/${photoRow.id}?disposition=inline`, {
    headers: { authorization: `Bearer ${recTok}` },
  });
  assert.equal(recPrev.status, 200);
  assert.equal(recPrev.headers.get('x-content-type-options'), 'nosniff');
  assert.match(recPrev.headers.get('content-disposition'), /^inline;/);
  assert.deepEqual(Buffer.from(await recPrev.arrayBuffer()), PNG_BYTES);

  // Recruiter cannot replace or delete
  const recReplaceFd = new FormData();
  recReplaceFd.append('file', new Blob([PDF_BYTES_V2], { type: 'application/pdf' }), 'new.pdf');
  assert.equal(
    (await fetch(`${baseUrl}/api/admin/documents/${resumeRow.id}`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${recTok}` },
      body: recReplaceFd,
    })).status,
    403
  );
  assert.equal(
    (await fetch(`${baseUrl}/api/admin/documents/${resumeRow.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${recTok}` },
    })).status,
    403
  );

  // 5. Admin cannot delete sole required document (retention protection)
  assert.equal(
    (await fetch(`${baseUrl}/api/admin/documents/${resumeRow.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${admTok}` },
    })).status,
    409
  );

  // 6. Admin replaces resume -> new asset uploaded, DB updated, old asset deleted AFTER commit
  const oldPublicId = resumeRow.cloudinary_public_id;
  const repFd = new FormData();
  repFd.append('file', new Blob([PDF_BYTES_V2], { type: 'application/pdf' }), 'resume-v2.pdf');
  const repRes = await fetch(`${baseUrl}/api/admin/documents/${resumeRow.id}`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${admTok}` },
    body: repFd,
  });
  assert.equal(repRes.status, 200);
  const repBody = await repRes.json();
  assert.equal(repBody.previousAssetCleanup.deleted, true);

  const resumeAfter = await getOne('SELECT * FROM documents WHERE id = $1', [resumeRow.id]);
  assert.notEqual(resumeAfter.cloudinary_public_id, oldPublicId);
  assert.equal(cloudStore.has(oldPublicId), false);
  assert.equal(cloudStore.has(resumeAfter.cloudinary_public_id), true);

  const replacedBytes = await fetch(`${baseUrl}/api/admin/documents/${resumeRow.id}`, {
    headers: { authorization: `Bearer ${admTok}` },
  }).then((r) => r.arrayBuffer());
  assert.deepEqual(Buffer.from(replacedBytes), PDF_BYTES_V2);

  // 7. Admin can delete optional document (phd) and cloud asset is destroyed
  const phdRow = await getOne(
    `SELECT * FROM documents WHERE application_id = $1 AND doc_type = 'phd'`,
    [appId]
  );
  const delRes = await fetch(`${baseUrl}/api/admin/documents/${phdRow.id}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${admTok}` },
  });
  assert.equal(delRes.status, 200);
  assert.equal(cloudStore.has(phdRow.cloudinary_public_id), false);

  // 8. Cloudinary outage during submission returns 503 without corrupting database
  const beforeAppsCount = (await getOne('SELECT COUNT(*)::int AS n FROM applications')).n;
  const beforeCloudCount = cloudStore.size;
  forceUploadFailure = true;
  const failRes = await fetch(`${baseUrl}/api/applications`, {
    method: 'POST',
    headers: { authorization: `Bearer ${bobTok}` },
    body: buildFormData(mkApp('bob@example.com', 'BBBBB1234B')),
  });
  forceUploadFailure = false;
  assert.equal(failRes.status, 503);
  const failBody = await failRes.json();
  assert.ok(!failBody.error.includes('test-secret-not-real'));
  assert.equal((await getOne('SELECT COUNT(*)::int AS n FROM applications')).n, beforeAppsCount);
  assert.equal(cloudStore.size, beforeCloudCount);
});

test('legacy local documents remain accessible and migration script dry-run works safely', async () => {
  const localDir = path.join(tmpDir, 'uploads', '999');
  await fs.mkdir(localDir, { recursive: true });
  const localFile = path.join(localDir, 'legacy-resume.pdf');
  await fs.writeFile(localFile, PDF_BYTES);

  const insertedApp = await getOne(
    `INSERT INTO applications(
       app_no, school, department, specialization, post,
       name, email, mobile, pan_enc, aadhaar_enc, dedupe_key,
       elig_status, elig, metrics, data, pdf_storage_provider
     ) VALUES(
       'DESPU/FR/2026/0999', 'SET', 'Computer Science', '', 'Professor',
       'Legacy Local', 'legacy-local@example.com', '9876543210', '', '', 'LEGLOC|SET|CS||Prof',
       'Eligible', '{"status":"Eligible","criteria":[]}'::jsonb, '{}'::jsonb, '{}'::jsonb, 'local'
     ) RETURNING id`
  );
  const insertedDoc = await getOne(
    `INSERT INTO documents(
       application_id, doc_type, filename, storage_key, mime, size, storage_provider
     ) VALUES($1, 'resume', 'legacy.pdf', 'uploads/999/legacy-resume.pdf', 'application/pdf', $2, 'local')
     RETURNING id`,
    [insertedApp.id, PDF_BYTES.length]
  );

  const admTok = await login('hr', 'AdminTestPass123', 'admin');

  // Legacy local doc /url returns null url + proxyPath fallback
  const urlMeta = await (
    await fetch(`${baseUrl}/api/admin/documents/${insertedDoc.id}/url`, {
      headers: { authorization: `Bearer ${admTok}` },
    })
  ).json();
  assert.equal(urlMeta.provider, 'local');
  assert.equal(urlMeta.url, null);
  assert.equal(urlMeta.proxyPath, `/admin/documents/${insertedDoc.id}`);

  // Proxy stream reads legacy local file cleanly
  const localBytes = await fetch(`${baseUrl}/api/admin/documents/${insertedDoc.id}`, {
    headers: { authorization: `Bearer ${admTok}` },
  }).then((r) => r.arrayBuffer());
  assert.deepEqual(Buffer.from(localBytes), PDF_BYTES);

  // Dry-run migration script identifies legacy local file without modifying DB or deleting local file
  const scriptPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../scripts/migrate-local-to-cloudinary.js'
  );
  const out = execFileSync(process.execPath, [scriptPath, '--dry-run'], {
    env: { ...process.env, DATABASE_URL, STORAGE_DIR: tmpDir },
    encoding: 'utf8',
  });
  assert.match(out, /\[DRY-RUN\] document #/);
  assert.match(out, /"localFilesPreserved": true/);

  const stillLocal = await getOne('SELECT storage_provider FROM documents WHERE id = $1', [insertedDoc.id]);
  assert.equal(stillLocal.storage_provider, 'local');
  const localStillExists = await fs.stat(localFile).then(() => true).catch(() => false);
  assert.equal(localStillExists, true);
});
