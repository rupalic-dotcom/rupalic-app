// End-to-end smoke test. Start the server first (STORAGE_DIR=/tmp/despu-test npm start), then: node test/smoke.js
const B = process.env.API || 'http://localhost:4000';
const pdf = () => new Blob(['%PDF-1.4\n%test\n'], { type: 'application/pdf' });
const png = () => new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')], { type: 'image/png' });
const edu = (p, c) => ({ degree: 'M.Tech.', discipline: 'CSE', institute: 'COEP', university: 'SPPU', board: 'Board', year: '2005', marks: p, outOf: 100, percentage: p, class: c });
const mk = (post, over = {}) => ({
  school: 'SET', department: 'Computer Science', post,
  personal: { firstName: 'Test', middleName: 'X', surname: 'Candidate', fullName: 'Test X Candidate', dob: '1980-05-10', mobile1: '9876543210', mobile2: '9123456780', email: 'test@example.com', religion: 'Hindu', category: 'Open', caste: '', pan: 'ABCDE1234F', aadhaar: '123412341234', addressCorr: 'Pune', addressPerm: 'Pune' },
  education: { ssc: edu(85, 'Distinction'), hsc: edu(80, 'Distinction'), ug: edu(70, 'First'), pg: edu(72, 'First'), phd: { status: 'Awarded', subject: 'CS', institute: 'IIT', university: 'IIT', awardDate: '2015-06-01' }, netSet: { status: 'None' } },
  experience: [
    { type: 'Teaching', designation: 'Assistant Professor', organization: 'COEP', orgType: 'College', from: '2008-07-01', to: '2016-06-30' },
    { type: 'Teaching', designation: 'Associate Professor', organization: 'COEP', orgType: 'College', from: '2016-07-01', current: true },
    { type: 'Industry', designation: 'Engineer', organization: 'TCS', orgType: 'Industry', from: '2004-01-01', to: '2008-06-01' }],
  publications: { journal: { scopus: 12, wos: 6, ugc: 2, nonIndexed: 1 }, conference: { intl: { count: 5, scopus: true, scopusCount: 4 }, national: { count: 3, scopus: false, scopusCount: '' } }, quartile: { q1: 2, q2: 4, q3: 3, q4: 1 }, uniqueQualifyingJournals: 14, citations: 420, hIndex: 11, i10Index: 13, scholarLink: 'https://scholar.google.com/x', wosLink: '', scopusLink: '' },
  projects: [{ title: 'AI grid', organization: 'DST', level: 'National', amount: 1200000, durationMonths: 36, role: 'PI' }],
  patents: [{ title: 'Grid AI', type: 'Product', typeOther: '', origin: 'Indian', status: 'Granted', number: 'IN123', commercialized: 'No' }, { title: 'Chair', type: 'Other', typeOther: 'Utility model', origin: 'International', status: 'Filed', number: '', commercialized: 'Yes', commercializationDetails: 'Licensed' }],
  responsibilities: [{ portfolio: 'HoD', organization: 'COEP', from: '2019', to: '2022' }], ...over });
async function submit(d) {
  const f = new FormData(); f.append('data', JSON.stringify(d));
  for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'phd', 'experience', 'publications', 'projects', 'patents']) f.append(k, pdf(), k + '.pdf');
  f.append('photo', png(), 'p.png');
  const r = await fetch(B + '/api/applications', { method: 'POST', body: f, headers: { authorization: 'Bearer ' + await candToken(d.personal?.email || 'x@example.com') } }); return [r.status, await r.json()];
}
const tokens = {};
async function candToken(email) {
  if (tokens[email]) return tokens[email];
  let r = await fetch(B + '/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) }); if (!r.ok) throw new Error('request-code ' + r.status);
  r = await fetch(B + '/api/auth/verify', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code: '123456' }) }); return (tokens[email] = (await r.json()).token);
}
const J = (t) => ({ 'content-type': 'application/json', authorization: 'Bearer ' + t });
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } console.log('ok  ', m); };

let [s, r] = await submit(mk('Associate Professor')); assert(s === 200 && r.appNo, 'submit assoc prof ' + JSON.stringify(r));
[s, r] = await submit(mk('Associate Professor')); assert(s === 409, 'duplicate rejected');
let [s2, r2] = await submit(mk('Professor', { personal: { ...mk('x').personal, pan: 'ZZZZZ9999Z', email: 'b@example.com' } })); assert(s2 === 200, 'submit professor');
let [s3] = await submit(mk('Assistant Professor', { department: 'Mechanical Engineering', personal: { ...mk('x').personal, pan: 'QQQQQ1111Q' }, education: { ...mk('x').education, pg: { ...edu(70, 'First'), degree: 'M.Sc.' } } })); assert(s3 === 200, 'submit asst prof non-ME');
const bad = await submit({ ...mk('Professor'), personal: { ...mk('x').personal, pan: 'bad' } }); assert(bad[0] === 400, 'validation rejects bad PAN');

const t = (await (await fetch(B + '/api/admin/login', { method: 'POST', headers: J(''), body: JSON.stringify({ user: 'hr', pass: 'admin123', portal: 'admin' }) })).json()).token; assert(t, 'login');
const list = await (await fetch(B + '/api/admin/applications', { headers: J(t) })).json();
console.log(list.map((x) => `${x.appNo} ${x.post} ${x.department} -> ${x.elig} (pubs ${x.pubs}, acad ${x.academicYears}y, postPhd ${x.postPhdYears}y)`).join('\n'));
assert(list.find((x) => x.post === 'Associate Professor').elig === 'Eligible', 'assoc prof eligible');
assert(list.find((x) => x.post === 'Professor').elig === 'Eligible', 'professor eligible (18y exp, 10y as assoc? ' + ')');
assert(list.find((x) => x.post === 'Assistant Professor').elig === 'Not Eligible', 'engineering asst prof w/o ME/MTech not eligible');
const id = list.find((x) => x.post === 'Associate Professor').id;
const sum = await fetch(B + `/api/admin/applications/${id}/summary.pdf`, { headers: J(t) }); assert(sum.headers.get('content-type').includes('pdf'), 'summary pdf');
const buf = Buffer.from(await sum.arrayBuffer()); const pages = (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length; assert(pages === 1, 'summary is one page (pages=' + pages + ')');
for (const gone of ['/api/admin/interviews', '/api/admin/call-letters', '/api/admin/applications/status']) { const r0 = await fetch(B + gone, { headers: J(t) }); assert(r0.status === 404, 'removed feature is gone: ' + gone); }
const x = await fetch(B + '/api/admin/master.xlsx', { headers: J(t) }); assert(x.ok && (await x.arrayBuffer()).byteLength > 5000, 'master excel');
console.log('ALL PASSED');
// missing conditional documents are rejected with readable errors
{ const f = new FormData(); f.append('data', JSON.stringify(mk('Associate Professor', { personal: { ...mk('x').personal, pan: 'MMMMM1234M' } })));
  for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan']) f.append(k, pdf(), k + '.pdf'); f.append('photo', png(), 'p.png');
  const r = await fetch(B + '/api/applications', { method: 'POST', body: f, headers: { authorization: 'Bearer ' + await candToken('test@example.com') } }); const j = await r.json();
  assert(r.status === 400 && j.errors.includes('Document missing: phd') && j.errors.includes('Document missing: experience'), 'conditional documents enforced: ' + j.errors.join(', ')); }
console.log('ALL PASSED (2)');

// category-based documents
for (const [cat, expect, forbid] of [['OBC', ['caste_certificate', 'caste_validity'], ['non_creamy_layer']], ['SC', ['caste_certificate', 'caste_validity'], ['non_creamy_layer']], ['Open', [], ['caste_certificate', 'caste_validity', 'non_creamy_layer']]]) {
  const f = new FormData(); f.append('data', JSON.stringify(mk('Associate Professor', { personal: { ...mk('x').personal, category: cat, caste: cat === 'Open' ? '' : 'Test caste', pan: 'CCCCC1234C' } })));
  for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'phd', 'experience', 'publications', 'projects', 'patents']) f.append(k, pdf(), k + '.pdf'); f.append('photo', png(), 'p.png');
  const r = await fetch(B + '/api/applications', { method: 'POST', body: f, headers: { authorization: 'Bearer ' + await candToken('test@example.com') } }); const j = await r.json(); const errs = (j.errors || []).join(' ');
  assert(expect.every((d) => errs.includes('Document missing: ' + d)) && forbid.every((d) => !errs.includes(d)), `category ${cat}: required docs correct (${errs || 'accepted'})`);
}
console.log('ALL PASSED (3)');

// ---- login, drafts, dashboard, staff accounts ----
{
  const post = (path, body, t) => fetch(B + path, { method: 'POST', headers: J(t || ''), body: JSON.stringify(body) });
  let r = await fetch(B + '/api/applications', { method: 'POST', body: new FormData() }); assert(r.status === 401, 'submit without login rejected');
  await post('/api/auth/request-code', { email: 'wrong@example.com' }); r = await post('/api/auth/verify', { email: 'wrong@example.com', code: '000000' }); assert(r.status === 400, 'wrong code rejected');
  r = await post('/api/auth/request-code', { email: 'not-an-email' }); assert(r.status === 400, 'bad email rejected');
  const ct = await candToken('draft@example.com');
  r = await fetch(B + '/api/me/draft', { method: 'PUT', headers: J(ct), body: JSON.stringify({ data: { school: 'SET', personal: { pan: 'SECRET1234X' } }, step: 3 }) }); assert(r.ok, 'draft saved');
  const d = await (await fetch(B + '/api/me/draft', { headers: J(ct) })).json(); assert(d.step === 3 && d.data.personal.pan === 'SECRET1234X', 'draft restored');
  const raw = new (await import('node:sqlite')).DatabaseSync((process.env.STORAGE_DIR || 'storage') + '/db/recruitment.sqlite').prepare("SELECT data FROM drafts WHERE email='draft@example.com'").get().data; assert(!raw.includes('SECRET1234X'), 'draft is encrypted at rest');
  const mine = await (await fetch(B + '/api/me/applications', { headers: J(await candToken('test@example.com')) })).json(); assert(mine.length >= 1 && mine[0].appNo, 'dashboard lists own applications');
  const other = await (await fetch(B + '/api/me/applications', { headers: J(ct) })).json(); assert(other.length === 0, 'candidate sees only own applications');
  r = await fetch(B + `/api/me/applications/${mine[0].id}/form.pdf`, { headers: J(ct) }); assert(r.status === 404, "cannot download someone else's PDF");
  const adm = (await (await post('/api/admin/login', { user: 'hr', pass: 'admin123', portal: 'admin' })).json()).token;
  r = await post('/api/admin/users', { username: 'rec1', name: 'Recruiter One', password: 'longpassword1', role: 'recruiter' }, adm); assert(r.ok, 'admin creates recruiter');
  let pr = await post('/api/admin/login', { user: 'hr', pass: 'admin123', portal: 'recruiter' }); assert(pr.status === 403, 'admin account cannot use the recruiter portal');
  pr = await post('/api/admin/login', { user: 'rec1', pass: 'longpassword1', portal: 'admin' }); assert(pr.status === 403, 'recruiter account cannot use the admin portal');
  const rec = await (await post('/api/admin/login', { user: 'rec1', pass: 'longpassword1', portal: 'recruiter' })).json(); assert(rec.role === 'recruiter', 'recruiter signs in');
  r = await fetch(B + '/api/admin/applications', { headers: J(rec.token) }); assert(r.ok, 'recruiter can use console');
  r = await post('/api/admin/users', { username: 'x1', password: 'longpassword1' }, rec.token); assert(r.status === 403, 'recruiter cannot manage users');
  r = await fetch(B + '/api/admin/form-config', { headers: J(rec.token) }); assert(r.status === 403, 'recruiter cannot open form settings');
  r = await fetch(B + '/api/admin/form-config', { method: 'PUT', headers: J(rec.token), body: '{}' }); assert(r.status === 403, 'recruiter cannot change form settings');
  r = await fetch(B + '/api/admin/applications', { headers: J(ct) }); assert(r.status === 401, 'candidate token cannot open recruiter console');
  const uid = (await (await fetch(B + '/api/admin/users', { headers: J(adm) })).json()).find((u) => u.username === 'rec1').id;
  await fetch(B + '/api/admin/users/' + uid, { method: 'PATCH', headers: J(adm), body: JSON.stringify({ active: false }) });
  r = await fetch(B + '/api/admin/applications', { headers: J(rec.token) }); assert(r.status === 401, 'disabled recruiter is locked out immediately');
  console.log('ALL PASSED (4)');
}

// ---- administrator form settings ----
{
  const put = (cfg, tk) => fetch(B + '/api/admin/form-config', { method: 'PUT', headers: J(tk), body: JSON.stringify({ config: cfg }) });
  const adm = (await (await fetch(B + '/api/admin/login', { method: 'POST', headers: J(''), body: JSON.stringify({ user: 'hr', pass: 'admin123', portal: 'admin' }) })).json()).token;
  let r = await fetch(B + '/api/admin/form-config', { headers: J(adm) }); const v = await r.json(); assert(r.ok && v.registry.length > 30, 'admin reads form settings');
  const cat0 = await (await fetch(B + '/api/catalog')).json(); assert(cat0.form.custom.length === 0, 'default form has no extra fields');
  // 1. hide/optional fields, rename, protected stay protected, extra field + extra document + new department
  r = await put({ fields: { 'personal.mobile2': { hidden: true }, 'personal.religion': { required: false, label: 'Faith' }, 'personal.pan': { hidden: true, required: false, label: 'PAN card number' } },
    custom: [{ label: 'Languages known', type: 'text', step: 1, required: true }, { label: 'Preferred city', type: 'select', options: ['Pune', 'Mumbai'], step: 1, required: false }],
    customDocs: [{ label: 'No-objection certificate', required: true }], depts: { add: [{ school: 'SET', name: 'Civil Engineering', track: 'engineering', specializations: [] }], hide: ['SSM|Biotechnology'] } }, adm);
  const nv = await r.json(); assert(r.ok, 'admin saves settings ' + JSON.stringify(nv).slice(0, 200));
  const cat = await (await fetch(B + '/api/catalog')).json();
  assert(cat.form.fields['personal.religion'].label === 'Faith' && cat.form.fields['personal.religion'].required === false, 'rename + optional applied');
  assert(!cat.form.fields['personal.pan'].hidden && !('required' in cat.form.fields['personal.pan']), 'protected field cannot be hidden or made optional');
  assert(cat.form.custom.length === 2 && cat.form.custom[0].id.startsWith('c_'), 'extra fields get ids');
  assert(cat.schools.find((s) => s.id === 'SET').departments.some((d) => d.name === 'Civil Engineering'), 'new department visible');
  assert(!cat.schools.find((s) => s.id === 'SSM').departments.some((d) => d.name === 'Biotechnology'), 'closed department hidden');
  const cf = cat.form.custom[0], xdoc = cat.form.docs.find((d) => d.custom);
  // 2. submissions against the new settings
  const base = (over = {}) => mk('Associate Professor', { personal: { ...mk('x').personal, email: 'cfg@example.com', pan: 'KKKKK1234K', mobile2: '', religion: '', custom: undefined }, ...over });
  const go = async (data, withDoc = true, withCustomDoc = true) => {
    const f = new FormData(); f.append('data', JSON.stringify(data));
    for (const k of ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'phd', 'experience', 'publications', 'projects', 'patents']) f.append(k, pdf(), k + '.pdf'); f.append('photo', png(), 'p.png');
    if (withCustomDoc) f.append(xdoc.key, pdf(), 'noc.pdf');
    const rr = await fetch(B + '/api/applications', { method: 'POST', body: f, headers: { authorization: 'Bearer ' + await candToken('cfg@example.com') } }); return [rr.status, await rr.json()];
  };
  let [st, j] = await go({ ...base(), custom: {} }); assert(st === 400 && j.errors.some((e) => e.includes('Languages known')), 'required extra field enforced: ' + j.errors);
  [st, j] = await go({ ...base(), custom: { [cf.id]: 'English, Marathi' } }, true, false); assert(st === 400 && j.errors.some((e) => e.includes(xdoc.key)), 'required extra document enforced');
  [st, j] = await go({ ...base(), custom: { [cf.id]: 'English, Marathi', [cat.form.custom[1].id]: 'Delhi' } }); assert(st === 400 && j.errors.some((e) => e.includes('Preferred city')), 'drop-down value must be an option');
  [st, j] = await go({ ...base(), school: 'SSM', department: 'Biotechnology', custom: { [cf.id]: 'x' } }); assert(st === 400 && j.errors.some((e) => e.includes('not open')), 'closed department rejected');
  [st, j] = await go({ ...base(), custom: { [cf.id]: 'English, Marathi', [cat.form.custom[1].id]: 'Pune' } }); assert(st === 200, 'application accepted with optional religion, no mobile 2 and extra fields: ' + JSON.stringify(j));
  const adm2 = adm, list = await (await fetch(B + '/api/admin/applications', { headers: J(adm2) })).json(); const mine = list.find((x) => x.appNo === j.appNo);
  const det = await (await fetch(B + '/api/admin/applications/' + mine.id, { headers: J(adm2) })).json(); assert(det.data.custom[cf.id] === 'English, Marathi' && det.docLabels[xdoc.key] === 'No-objection certificate', 'extra answers stored and labelled');
  [st, j] = await go({ ...base(), department: 'Civil Engineering', personal: { ...base().personal, pan: 'LLLLL1234L' }, custom: { [cf.id]: 'x' } }); assert(st === 200, 'application to an admin-added department accepted');
  // 3. removing an extra field keeps old answers; restore history
  r = await put({ ...nv.config, custom: nv.config.custom.map((f) => ({ ...f, removed: f.id === cf.id })) }, adm); assert(r.ok, 'remove extra field');
  const cat2 = await (await fetch(B + '/api/catalog')).json(); assert(!cat2.form.custom.some((f) => f.id === cf.id), 'removed field no longer on the form');
  const x2 = await fetch(B + '/api/admin/master.xlsx', { headers: J(adm) }); assert(x2.ok && (await x2.arrayBuffer()).byteLength > 5000, 'master excel with extra columns');
  r = await put({ custom: [{ label: 'Bad', type: 'select', options: ['one'], step: 1 }] }, adm); assert(r.status === 400, 'drop-down with one option rejected');
  const hist = (await (await fetch(B + '/api/admin/form-config', { headers: J(adm) })).json()).history; assert(hist.length >= 2, 'history kept');
  // reset to defaults for the remaining tests
  r = await put({}, adm); assert(r.ok, 'reset to defaults');
  console.log('ALL PASSED (5)');
}
