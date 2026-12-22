import express from 'express';
import cors from 'cors';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from './config.js';
import { POSTS, RELIGIONS, CATEGORIES, findDept, allSchools, isHidden } from './catalog.js';
import { getConfig, sanitize, saveConfig, publicForm, adminView, docLabels } from './formconfig.js';
import { db, q, hydrate } from './db.js';
import { checkEligibility } from './eligibility.js';
import { validateApplication, requiredDocsFor, allDocKeys, MULTI_DOCS, encrypt, decrypt, token, maskAadhaar, fmtDate } from './util.js';
import { applicationPdf, summaryPdf } from './pdf.js';
import { refreshMasterExcel, buildWorkbook } from './excel.js';
import { sendEmail } from './notify.js';
import crypto from 'node:crypto';
import { EMAIL_RE, sign, hashPw, checkPw, seedAdmin, allow, newCode, hashCode, sameHash, IS_TEST, candidateAuth, staffAuth, adminOnly } from './auth.js';
seedAdmin();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TMP_DIR = path.join(CONFIG.storageDir, 'tmp');
const app = express();
app.set('trust proxy', 1);
app.use(cors());
app.use(express.json({ limit: '1mb' }));

fs.mkdirSync(TMP_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({ destination: TMP_DIR, filename: (_q, _f, cb) => cb(null, token()) }),
  limits: { fileSize: 5 * 1024 * 1024, files: 25 },
  fileFilter: (_req, f, cb) => cb(null, ['application/pdf', 'image/jpeg', 'image/png'].includes(f.mimetype)),
});
// document fields are read per request, because the administrator can add document types
const uploadDocs = (req, res, next) => { const cfg = getConfig(); upload.fields(allDocKeys(cfg).map((n) => ({ name: n, maxCount: MULTI_DOCS.includes(n) || cfg.customDocs.find((d) => d.key === n)?.multi ? 10 : 1 })))(req, res, next); };
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error(e); res.status(500).json({ error: 'Server error: ' + (e.message || e), errors: ['Server error: ' + (e.message || e)] }); });

// ---------- healthcheck & public ----------
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.get('/api/catalog', (_req, res) => res.json({ schools: allSchools(), posts: POSTS, religions: RELIGIONS, categories: CATEGORIES, form: publicForm(), university: CONFIG.university.name, contactEmail: CONFIG.university.email }));

const moveFile = (from, to) => { try { fs.renameSync(from, to); } catch { fs.copyFileSync(from, to); fs.unlinkSync(from); } };
const dropTemp = (files) => Object.values(files || {}).flat().forEach((f) => fs.rm(f.path, () => {}));

app.post('/api/applications', candidateAuth, uploadDocs, wrap(async (req, res) => {
  res.on('close', () => dropTemp(req.files)); // temp files that were not moved (validation failures) are removed
  let a;
  try { a = JSON.parse(req.body.data); } catch { return res.status(400).json({ errors: ['Malformed form data'] }); }
  if (a.personal) a.personal.email = req.candidate.email; // always the verified address
  const errors = validateApplication(a);
  const { school, dept } = findDept(a.school, a.department);
  if (!school || !dept) errors.push('Invalid school/department');
  else if (isHidden(a.school, a.department)) errors.push('Applications are not open for this department');
  if (!POSTS.includes(a.post)) errors.push('Invalid post');
  if (dept?.specializations && !dept.specializations.includes(a.specialization)) errors.push('Specialization is required for this department');
  const files = req.files || {};
  for (const d of requiredDocsFor(a)) if (!files[d]?.length) errors.push(`Document missing: ${d}`);
  if (errors.length) return res.status(400).json({ errors });

  const pan = a.personal.pan.toUpperCase().replace(/\s/g, '');
  const aadhaar = a.personal.aadhaar.replace(/\s/g, '');
  const dedupe = [pan, a.school, a.department, a.specialization || '', a.post].join('|');
  if (q.get('SELECT id FROM applications WHERE dedupe_key=?', dedupe)) return res.status(409).json({ errors: ['An application with this PAN already exists for the same post and department.'] });

  if (q.get('SELECT id FROM applications WHERE email=? AND school=? AND department=? AND specialization=? AND post=?', a.personal.email, a.school, a.department, a.specialization || '', a.post)) return res.status(409).json({ errors: ['You have already applied for this post and department with this email address.'] });
  delete a.personal.pan; delete a.personal.aadhaar;
  const elig = checkEligibility(a);
  const r = q.run(`INSERT INTO applications(app_no,school,department,specialization,post,name,email,mobile,pan_enc,aadhaar_enc,dedupe_key,elig_status,elig_json,metrics_json,data)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, 'TMP-' + token(), a.school, a.department, a.specialization || '', a.post, a.personal.fullName, a.personal.email, a.personal.mobile1,
    encrypt(pan), encrypt(aadhaar), dedupe, elig.status, JSON.stringify(elig), JSON.stringify(elig.metrics), JSON.stringify(a));
  const id = Number(r.lastInsertRowid);
  const appNo = `DESPU/FR/${new Date().getFullYear()}/${String(id).padStart(4, '0')}`;
  q.run('UPDATE applications SET app_no=? WHERE id=?', appNo, id);

  // store documents
  const dir = path.join(CONFIG.storageDir, 'uploads', String(id));
  fs.mkdirSync(dir, { recursive: true });
  let photoPath = null;
  for (const [type, list] of Object.entries(files)) {
    list.forEach((f, i) => {
      const ext = f.mimetype === 'application/pdf' ? '.pdf' : f.mimetype === 'image/png' ? '.png' : '.jpg';
      const p = path.join(dir, `${type}-${i + 1}${ext}`);
      moveFile(f.path, p);
      q.run('INSERT INTO documents(application_id,doc_type,filename,path,mime,size) VALUES(?,?,?,?,?,?)', id, type, path.basename(f.originalname || p), p, f.mimetype, f.size);
      if (type === 'photo') photoPath = p;
    });
  }

  // generate & store PDF
  const row = hydrate(q.get('SELECT * FROM applications WHERE id=?', id));
  row.data.personal.pan = pan; row._aadhaar = aadhaar;
  const pdf = await applicationPdf(row, photoPath);
  const pdfPath = path.join(CONFIG.storageDir, 'pdf', `${appNo.replaceAll('/', '-')}.pdf`);
  fs.writeFileSync(pdfPath, pdf);
  q.run('UPDATE applications SET pdf_path=? WHERE id=?', pdfPath, id);

  q.run('DELETE FROM drafts WHERE email=?', a.personal.email);
  refreshMasterExcel(); // debounced; does not block the candidate

  // confirmation email (does not block / fail the submission)
  const p = a.personal;
  const MSG = 'Your application is successfully submitted. We will contact you shortly. Thank You.';
  const body = `${MSG}\n\nApplication No: ${appNo}\nPost: ${a.post} (${a.department}${a.specialization ? ' – ' + a.specialization : ''})\n\nA copy of your application form is attached. You can also sign in at ${CONFIG.publicUrl} with this email address at any time to download it.\n\nFor any query, reply to this email or write to ${CONFIG.university.email}.\n\n${CONFIG.university.name}`;
  sendEmail(id, p.email, `Application submitted – ${appNo}`, body, [{ filename: `${appNo.replaceAll('/', '-')}.pdf`, content: pdf }]);

  res.json({ appNo, eligibilityNote: 'Eligibility is assessed by the university after submission.' });
}));

// ---------- candidate login (email one-time code) ----------
app.post('/api/auth/request-code', wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const fail = (code, m) => res.status(code).json({ error: m, errors: [m] });
  if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address');
  if (!allow('ip:' + req.ip, Number(process.env.AUTH_IP_LIMIT || 200), 3600e3) || !allow('em:' + email, 6, 3600e3)) return fail(429, 'Too many attempts. Please try again after some time.');
  const old = q.get('SELECT sent_at FROM otp WHERE email=?', email);
  if (old && Date.now() - old.sent_at < (IS_TEST ? 0 : 45000)) return fail(429, 'Please wait 45 seconds before requesting another code.');
  const code = newCode();
  q.run('INSERT OR REPLACE INTO otp(email,code_hash,expires_at,attempts,sent_at) VALUES(?,?,?,?,?)', email, hashCode(email, code), Date.now() + 10 * 60e3, 0, Date.now());
  const ok = await sendEmail(null, email, 'Your verification code – DES Pune University, Pune', `Your verification code is ${code}\n\nEnter this code on the sign-in page (${CONFIG.publicUrl}) to continue your application. It is valid for 10 minutes and can be used once. Do not share it with anyone.\n\nIf you did not request it, please ignore this email.\n\n${CONFIG.university.name}\nRecruitment cell: ${CONFIG.university.email}`);
  if (!CONFIG.mail.host && !IS_TEST) console.log(`[DEV] verification code for ${email}: ${code}`);
  if (!ok) return fail(502, 'We could not send the email right now. Please try again later.');
  res.json({ ok: true });
}));
app.post('/api/auth/verify', wrap(async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase(), code = String(req.body?.code || '').trim();
  const fail = (m) => res.status(400).json({ error: m, errors: [m] });
  if (!allow('v:' + req.ip, Number(process.env.AUTH_IP_LIMIT || 300), 3600e3)) return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
  const row = q.get('SELECT * FROM otp WHERE email=?', email);
  if (!row || row.expires_at < Date.now()) return fail('The code has expired. Please request a new one.');
  if (row.attempts >= 5) { q.run('DELETE FROM otp WHERE email=?', email); return fail('Too many wrong attempts. Please request a new code.'); }
  if (!sameHash(row.code_hash, hashCode(email, code))) { q.run('UPDATE otp SET attempts=attempts+1 WHERE email=?', email); return fail('Incorrect code'); }
  q.run('DELETE FROM otp WHERE email=?', email);
  res.json({ token: sign({ role: 'candidate', email }, '12h'), email });
}));

// ---------- candidate: draft + dashboard ----------
app.get('/api/me/draft', candidateAuth, wrap(async (req, res) => {
  const r = q.get('SELECT data, step, updated_at FROM drafts WHERE email=?', req.candidate.email);
  res.json(r ? { data: JSON.parse(decrypt(r.data)), step: r.step, updatedAt: r.updated_at } : null);
}));
app.put('/api/me/draft', candidateAuth, wrap(async (req, res) => {
  const { data, step } = req.body || {};
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Nothing to save' });
  q.run("INSERT INTO drafts(email,data,step,updated_at) VALUES(?,?,?,datetime('now')) ON CONFLICT(email) DO UPDATE SET data=excluded.data, step=excluded.step, updated_at=excluded.updated_at", req.candidate.email, encrypt(JSON.stringify(data)), Number(step) || 0);
  res.json({ ok: true });
}));
app.delete('/api/me/draft', candidateAuth, wrap(async (req, res) => { q.run('DELETE FROM drafts WHERE email=?', req.candidate.email); res.json({ ok: true }); }));
app.get('/api/me/applications', candidateAuth, wrap(async (req, res) => {
  const rows = q.all('SELECT id, app_no, post, department, specialization, created_at FROM applications WHERE email=? ORDER BY id DESC', req.candidate.email);
  res.json(rows.map((r) => ({ id: r.id, appNo: r.app_no, post: r.post, department: r.department, specialization: r.specialization, submittedAt: r.created_at, status: 'Submitted' })));
}));
const ownApp = (req) => q.get('SELECT * FROM applications WHERE id=? AND email=?', req.params.id, req.candidate.email);
app.get('/api/me/applications/:id/form.pdf', candidateAuth, wrap(async (req, res) => { const a = ownApp(req); if (!a?.pdf_path) return res.status(404).end(); res.type('pdf').sendFile(path.resolve(a.pdf_path)); }));

// ---------- staff (recruiters) ----------
app.post('/api/admin/login', (req, res) => {
  const { user, pass, portal } = req.body || {};
  if (!allow('login:' + req.ip, 15, 600e3)) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  const u = q.get('SELECT * FROM users WHERE username=? AND active=1', String(user || '').trim());
  if (u && checkPw(String(pass || ''), u.pass_hash)) {
    if (portal === 'admin' && u.role !== 'admin') return res.status(403).json({ error: 'This account is a recruiter account. Please use the Recruiter login.' });
    if (portal === 'recruiter' && u.role !== 'recruiter') return res.status(403).json({ error: 'This is an administrator account. Please use the Admin login.' });
    return res.json({ token: sign({ role: u.role, uid: u.id, user: u.username }, '10h'), role: u.role, name: u.name || u.username });
  }
  res.status(401).json({ error: 'Invalid username or password' });
});
app.use('/api/admin', (req, res, next) => (req.path === '/login' ? next() : staffAuth(req, res, next)));

app.get('/api/admin/users', adminOnly, wrap(async (_req, res) => res.json(q.all('SELECT id, username, name, role, active, created_at FROM users ORDER BY id'))));
app.post('/api/admin/users', adminOnly, wrap(async (req, res) => {
  const { username, name, password, role } = req.body || {};
  if (!/^[A-Za-z0-9._-]{3,30}$/.test(username || '')) return res.status(400).json({ error: 'Username: 3-30 letters, digits, . _ -' });
  if (String(password || '').length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (q.get('SELECT id FROM users WHERE username=?', username)) return res.status(409).json({ error: 'Username already exists' });
  q.run('INSERT INTO users(username,name,pass_hash,role) VALUES(?,?,?,?)', username, name || username, hashPw(password), role === 'admin' ? 'admin' : 'recruiter');
  res.json({ ok: true });
}));
app.patch('/api/admin/users/:id', adminOnly, wrap(async (req, res) => {
  const { active, password, role } = req.body || {}; const id = Number(req.params.id);
  if (id === req.user.uid && (active === false || role === 'recruiter')) return res.status(400).json({ error: 'You cannot disable or demote your own account' });
  if (password !== undefined) { if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' }); q.run('UPDATE users SET pass_hash=? WHERE id=?', hashPw(password), id); }
  if (active !== undefined) q.run('UPDATE users SET active=? WHERE id=?', active ? 1 : 0, id);
  if (role) q.run('UPDATE users SET role=? WHERE id=?', role === 'admin' ? 'admin' : 'recruiter', id);
  res.json({ ok: true });
}));

// ---------- recruiter / admin: applications (read-only summary) ----------
function filtered(qs) {
  const where = [], args = [];
  for (const [k, col] of [['school', 'school'], ['department', 'department'], ['post', 'post'], ['elig', 'elig_status']]) if (qs[k]) { where.push(`a.${col}=?`); args.push(qs[k]); }
  if (qs.q) { where.push('(a.name LIKE ? OR a.app_no LIKE ? OR a.email LIKE ?)'); args.push(...Array(3).fill(`%${qs.q}%`)); }
  const rows = q.all(`SELECT a.* FROM applications a ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC`, ...args);
  return rows.filter((r) => {
    const m = JSON.parse(r.metrics_json), d = JSON.parse(r.data);
    if (qs.minPubs && m.qualifyingJournals < +qs.minPubs) return false;
    if (qs.minExp && m.academicYears < +qs.minExp) return false;
    if (qs.minHIndex && m.hIndex < +qs.minHIndex) return false;
    if (qs.phd === 'yes' && d.education?.phd?.status !== 'Awarded') return false;
    if (qs.patents === 'yes' && m.patents < 1) return false;
    if (qs.netSet === 'yes' && !['NET', 'SET', 'SLET'].includes(d.education?.netSet?.status)) return false;
    return true;
  });
}

app.get('/api/admin/applications', wrap(async (req, res) => {
  res.json(filtered(req.query).map((r) => {
    const m = JSON.parse(r.metrics_json);
    return { id: r.id, appNo: r.app_no, name: r.name, school: r.school, department: r.department, specialization: r.specialization, post: r.post, elig: r.elig_status,
      academicYears: m.academicYears, postPhdYears: m.postPhdYears, pubs: m.qualifyingJournals, hIndex: m.hIndex, patents: m.patents, createdAt: r.created_at };
  }));
}));

app.get('/api/admin/stats', wrap(async (_req, res) => {
  res.json({ byPostElig: q.all('SELECT post, elig_status, COUNT(*) n FROM applications GROUP BY post, elig_status') });
}));

app.get('/api/admin/applications/:id', wrap(async (req, res) => {
  const row = q.get('SELECT * FROM applications WHERE id=?', req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  const a = hydrate(row);
  a.data.personal.pan = decrypt(a.pan_enc); a.data.personal.aadhaar = maskAadhaar(decrypt(a.aadhaar_enc));
  const { pan_enc, aadhaar_enc, elig_json, metrics_json, dedupe_key, ...safe } = a;
  const cfg = getConfig();
  res.json({ ...safe, documents: q.all('SELECT id,doc_type,filename,mime,size FROM documents WHERE application_id=?', a.id),
    docLabels: docLabels(cfg), custom: cfg.custom.map((f) => ({ id: f.id, label: f.label })) });
}));

app.get('/api/admin/documents/:id', wrap(async (req, res) => {
  const d = q.get('SELECT * FROM documents WHERE id=?', req.params.id);
  if (!d) return res.status(404).end();
  res.type(d.mime).sendFile(path.resolve(d.path));
}));
app.get('/api/admin/applications/:id/form.pdf', wrap(async (req, res) => {
  const a = q.get('SELECT pdf_path FROM applications WHERE id=?', req.params.id);
  if (!a?.pdf_path) return res.status(404).end();
  res.type('pdf').sendFile(path.resolve(a.pdf_path));
}));
app.get('/api/admin/applications/:id/summary.pdf', wrap(async (req, res) => {
  const a = hydrate(q.get('SELECT * FROM applications WHERE id=?', req.params.id));
  if (!a) return res.status(404).end();
  res.type('pdf').send(await summaryPdf(a, null));
}));
app.get('/api/admin/master.xlsx', wrap(async (_req, res) => {
  const wb = await buildWorkbook(q.all('SELECT * FROM applications ORDER BY id')); // always built fresh from the database
  res.setHeader('Content-Disposition', 'attachment; filename="applications.xlsx"');
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  await wb.xlsx.write(res); res.end();
}));

// ---------- administrator only: application form settings ----------
app.get('/api/admin/form-config', adminOnly, wrap(async (_req, res) => {
  res.json({ ...adminView(), history: q.all('SELECT id, at, by_user FROM form_config_log ORDER BY id DESC LIMIT 15') });
}));
app.put('/api/admin/form-config', adminOnly, wrap(async (req, res) => {
  const r = sanitize(req.body?.config);
  if (r.error) return res.status(400).json({ error: r.error, errors: [r.error] });
  saveConfig(r.config, req.user.user);
  refreshMasterExcel();
  res.json({ ...adminView(), history: q.all('SELECT id, at, by_user FROM form_config_log ORDER BY id DESC LIMIT 15') });
}));
app.get('/api/admin/form-config/history/:id', adminOnly, wrap(async (req, res) => {
  const r = q.get('SELECT config FROM form_config_log WHERE id=?', req.params.id);
  if (!r) return res.status(404).json({ error: 'Not found' });
  res.json(JSON.parse(r.config));
}));

// serve built client in production
const dist = path.resolve(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(dist)) { app.use(express.static(dist)); app.get(/^\/(?!api).*/, (_q, r) => r.sendFile(path.join(dist, 'index.html'))); }

// any error that escapes a route (e.g. upload errors) -> readable JSON, and log it in the server window
app.use((err, _req, res, _next) => {
  console.error('[error]', err);
  const msg = err.code === 'LIMIT_FILE_SIZE' ? 'A file is larger than 5 MB' : err.code === 'LIMIT_UNEXPECTED_FILE' ? 'Unexpected file field: ' + err.field : err.message || 'Server error';
  res.status(err.status || 400).json({ error: msg, errors: [msg] });
});
process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));
process.on('uncaughtException', (e) => console.error('[uncaughtException]', e));

if (process.env.NODE_ENV === 'production') {
  if (CONFIG.jwtSecret === 'change-me-in-production') console.warn('[security] JWT_SECRET is using the default value. Set JWT_SECRET in Railway Variables.');
  if (CONFIG.dataKey === '0'.repeat(64)) console.warn('[security] DATA_KEY is using the default zero key. Set a 64-hex-char DATA_KEY in Railway Variables.');
  if (CONFIG.admin.pass === 'admin123') console.warn('[security] ADMIN_PASS is using the default password. Set ADMIN_PASS in Railway Variables before first boot.');
  if (!process.env.STORAGE_DIR && !process.env.RAILWAY_VOLUME_MOUNT_PATH) console.warn('[storage] No STORAGE_DIR or Railway Volume detected; data is stored on ephemeral disk.');
}

app.listen(CONFIG.port, '0.0.0.0', () => console.log(`DES recruitment API on 0.0.0.0:${CONFIG.port}`));
