import crypto from 'node:crypto';
import { CONFIG } from './config.js';
import { CATEGORIES, RELIGIONS } from './catalog.js';
import { getConfig, fieldRequired, fieldHidden, fieldLabel, activeCustom, docHidden, customDocKeys } from './formconfig.js';

const key = Buffer.from(CONFIG.dataKey, 'hex');
export function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return `${iv.toString('hex')}:${c.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}
export function decrypt(blob) {
  if (!blob) return '';
  try {
    const [iv, tag, enc] = blob.split(':').map((h) => Buffer.from(h, 'hex'));
    const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return ''; }
}
export const maskAadhaar = (a) => (a ? 'XXXX XXXX ' + String(a).slice(-4) : '');
export const maskPan = (p) => (p ? String(p).slice(0, 2) + 'XXXXX' + String(p).slice(-3) : '');
export const token = () => crypto.randomBytes(18).toString('base64url');

export const fmtDate = (d) => {
  if (!d) return '';
  const x = new Date(d);
  return isNaN(x) ? String(d) : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

// ---------- validation ----------
const RE = { pan: /^[A-Z]{5}[0-9]{4}[A-Z]$/, aadhaar: /^\d{12}$/, mobile: /^[6-9]\d{9}$/, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ };

export function validateApplication(a, cfg = getConfig()) {
  const e = [];
  const get = (o, p) => p.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
  const reqField = (path) => { if (fieldRequired(path, cfg) && !fieldHidden(path, cfg) && String(get(a, path) ?? '').trim() === '') e.push(`${fieldLabel(path, cfg)} is required`); };
  const need = (v, msg) => { if (v === undefined || v === null || String(v).trim() === '') e.push(msg); };
  need(a.school, 'School is required'); need(a.department, 'Department is required'); need(a.post, 'Post is required');
  const p = a.personal || {};
  need(p.firstName, 'First name is required'); need(p.surname, 'Surname is required'); need(p.fullName, 'Full name is required'); need(p.dob, 'Date of birth is required');
  if (p.dob) {
    const age = (Date.now() - new Date(p.dob)) / (365.25 * 86400000);
    if (!(age >= 21 && age <= 75)) e.push('Date of birth looks invalid (age must be 21–75)');
  }
  if (!RE.pan.test((p.pan || '').toUpperCase())) e.push('PAN must be in format ABCDE1234F');
  if (!RE.aadhaar.test((p.aadhaar || '').replace(/\s/g, ''))) e.push('Aadhaar must be 12 digits');
  if (!RE.mobile.test(p.mobile1 || '')) e.push('Primary mobile must be a valid 10-digit Indian number');
  if (p.mobile2 && !RE.mobile.test(p.mobile2)) e.push('Alternate mobile is invalid (10 digits, starting with 6-9)');
  if (!RE.email.test(p.email || '')) e.push('A valid email is required');
  if (fieldRequired('personal.religion', cfg) && !RELIGIONS.includes(p.religion)) e.push(`${fieldLabel('personal.religion', cfg)} is required`);
  else if (p.religion && !RELIGIONS.includes(p.religion)) e.push('Religion is invalid');
  const cat = CATEGORIES.find((x) => x.name === p.category);
  if (!cat) e.push('Category is required');
  else if (cat.caste && !String(p.caste || '').trim()) e.push('Caste is required for the selected category');
  reqField('personal.addressCorr'); reqField('personal.addressPerm');
  const ed = a.education || {};
  for (const k of ['ssc', 'hsc', 'ug', 'pg']) {
    const x = ed[k] || {}, U = k.toUpperCase();
    for (const f of ['institute', k === 'ssc' || k === 'hsc' ? 'board' : 'university', 'year', 'class']) reqField(`education.${k}.${f}`);
    if (k === 'ug' || k === 'pg') reqField(`education.${k}.discipline`);
    need(x.percentage, `${U}: percentage is required`);
    if (x.percentage !== '' && x.percentage != null && !(Number(x.percentage) > 0 && Number(x.percentage) <= 100)) e.push(`${U}: percentage must be between 0 and 100`);
  }
  for (const [k, l] of [['intl', 'International'], ['national', 'National']]) { const c = a.publications?.conference?.[k]; if (c?.scopus && !(Number(c.scopusCount) > 0)) e.push(`${l} conference: enter how many papers are Scopus indexed`); if (c?.scopus && Number(c.scopusCount) > Number(c.count || 0)) e.push(`${l} conference: Scopus-indexed count cannot exceed total`); }
  (Array.isArray(a.patents) ? a.patents : []).forEach((x, i) => { if (!x.title) e.push(`Patent ${i + 1}: title is required`); if (x.type === 'Other' && !x.typeOther) e.push(`Patent ${i + 1}: please specify the type`); });
  if (ed.phd?.status === 'Awarded') { reqField('education.phd.institute'); need(ed.phd.awardDate, 'PhD: award date is required'); }
  if (ed.phd?.status && ed.phd.status !== 'None') for (const f of ['subject', 'university']) reqField(`education.phd.${f}`);
  // additional fields defined by the administrator
  for (const f of activeCustom(cfg)) {
    const v = String(a.custom?.[f.id] ?? '').trim(), tag = `${f.label}`;
    if (!v) { if (f.required) e.push(`Additional information – ${tag} is required`); continue; }
    if (v.length > 2000) e.push(`Additional information – ${tag} is too long`);
    if (f.type === 'number' && isNaN(Number(v))) e.push(`Additional information – ${tag} must be a number`);
    if (f.type === 'date' && isNaN(new Date(v))) e.push(`Additional information – ${tag} must be a valid date`);
    if (f.type === 'select' && !f.options.includes(v)) e.push(`Additional information – ${tag}: choose one of the listed options`);
    if (f.type === 'yesno' && !['Yes', 'No'].includes(v)) e.push(`Additional information – ${tag}: choose Yes or No`);
  }
  if (['Associate Professor', 'Professor'].includes(a.post) && ed.phd?.status !== 'Awarded') { /* not a validation error: eligibility engine reports it */ }
  return e;
}

export function patentStats(list) {
  const l = Array.isArray(list) ? list : [];
  const c = (f) => l.filter(f).length;
  return { total: l.length, indian: c((x) => x.origin === 'Indian'), international: c((x) => x.origin === 'International'),
    design: c((x) => x.type === 'Design'), product: c((x) => x.type === 'Product'), other: c((x) => x.type === 'Other'),
    commercialized: c((x) => x.commercialized === 'Yes'), granted: c((x) => x.status === 'Granted') };
}
export const REQUIRED_DOCS = ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'photo'];
export const ALL_DOCS = [...REQUIRED_DOCS, 'phd', 'experience', 'net_set', 'publications', 'projects', 'patents', 'caste_certificate', 'caste_validity', 'non_creamy_layer'];
export const MULTI_DOCS = ['experience', 'publications', 'projects', 'patents'];
export const allDocKeys = (cfg = getConfig()) => [...ALL_DOCS, ...customDocKeys(cfg)];
// Documents that become mandatory depending on what the candidate entered (keep in sync with client DOCS)
export function requiredDocsFor(a, cfg = getConfig()) {
  const r = [...REQUIRED_DOCS], p = a.publications || {}, j = p.journal || {}, c = p.conference || {};
  if (a.education?.phd?.status && a.education.phd.status !== 'None') r.push('phd');
  if ((a.experience || []).length) r.push('experience');
  if (a.education?.netSet?.status && a.education.netSet.status !== 'None') r.push('net_set');
  if (['scopus', 'wos', 'ugc', 'nonIndexed'].some((k) => Number(j[k]) > 0) || Number(c.intl?.count) > 0 || Number(c.national?.count) > 0) r.push('publications');
  if ((a.projects || []).length && !cfg.sections.projects?.hidden) r.push('projects');
  if ((a.patents || []).length && !cfg.sections.patents?.hidden) r.push('patents');
  const cat = CATEGORIES.find((x) => x.name === a.personal?.category);
  if (cat?.caste) r.push('caste_certificate', 'caste_validity');
  // non-creamy layer certificate is optional: it can be uploaded but is never mandatory
  for (const d of cfg.customDocs) if (d.required && !d.removed) r.push(d.key);
  return r.filter((k) => !docHidden(k, cfg));
}
