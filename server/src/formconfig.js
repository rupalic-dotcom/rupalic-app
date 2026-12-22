// Administrator-editable form configuration (labels, visibility, required flags, extra fields, documents, departments).
// Stored as one JSON document in the `settings` table; every change is also kept in `form_config_log`.
import crypto from 'node:crypto';
import { q } from './db.js';
import { SCHOOLS, allSchools, setDeptConfig } from './catalog.js';

// Core fields the administrator may rename, hide or make optional. `protected` fields can only be renamed:
// the eligibility check, duplicate detection or legal identification depends on them.
const F = (path, label, section, prot = false, req = false) => ({ path, label, section, protected: prot, req });
const level = (k, board) => [
  F(`education.${k}.institute`, board ? 'School / college' : 'Institute', 'Education', false, true),
  F(`education.${k}.${board ? 'board' : 'university'}`, board ? 'Board' : 'University', 'Education', false, true),
  F(`education.${k}.year`, 'Year of passing', 'Education', false, true),
  F(`education.${k}.class`, 'Class / grade', 'Education', false, true),
];
const LV = { ssc: 'SSC', hsc: 'HSC', ug: 'UG', pg: 'PG' };
export const REGISTRY = [
  F('personal.firstName', 'First name', 'Basic details', true, true), F('personal.middleName', 'Middle name', 'Basic details'),
  F('personal.surname', 'Surname', 'Basic details', true, true), F('personal.dob', 'Date of birth', 'Basic details', true, true),
  F('personal.mobile1', 'Mobile number (primary)', 'Basic details', true, true), F('personal.mobile2', 'Mobile number (alternate)', 'Basic details'),
  F('personal.email', 'Email (verified)', 'Basic details', true, true), F('personal.religion', 'Religion', 'Basic details', false, true),
  F('personal.category', 'Category', 'Basic details', true, true), F('personal.caste', 'Caste', 'Basic details', true, true),
  F('personal.pan', 'PAN number', 'Basic details', true, true), F('personal.aadhaar', 'Aadhaar number', 'Basic details', true, true),
  F('personal.addressCorr', 'Address for correspondence', 'Basic details', false, true), F('personal.addressPerm', 'Permanent address', 'Basic details', false, true),
  ...['ssc', 'hsc'].flatMap((k) => level(k, true).map((f) => ({ ...f, label: `${LV[k]} – ${f.label}` }))),
  ...['ug', 'pg'].flatMap((k) => [F(`education.${k}.degree`, `${LV[k]} – Degree`, 'Education', true, true), F(`education.${k}.discipline`, `${LV[k]} – Discipline / specialization`, 'Education', false, true), ...level(k, false).map((f) => ({ ...f, label: `${LV[k]} – ${f.label}` }))]),
  F('education.phd.status', 'Ph.D. status', 'Education', true, true), F('education.phd.subject', 'Ph.D. – Subject / area', 'Education', false, true),
  F('education.phd.institute', 'Ph.D. – Institute', 'Education', false, true), F('education.phd.university', 'Ph.D. – University', 'Education', false, true),
  F('education.phd.awardDate', 'Ph.D. – Date of award', 'Education', true, true), F('education.phd.thesisTitle', 'Ph.D. – Thesis title', 'Education'),
  F('education.netSet.status', 'NET / SET / SLET', 'Education', true), F('education.netSet.year', 'NET / SET / SLET – Year', 'Education'),
  F('publications.quartile.q1', 'Journal quartile Q1', 'Research'), F('publications.quartile.q2', 'Journal quartile Q2', 'Research'),
  F('publications.quartile.q3', 'Journal quartile Q3', 'Research'), F('publications.quartile.q4', 'Journal quartile Q4', 'Research'),
  F('publications.citations', 'Total citations', 'Research'), F('publications.hIndex', 'h-index', 'Research'), F('publications.i10Index', 'i10-index', 'Research'),
  F('publications.scholarLink', 'Google Scholar link', 'Research'), F('publications.wosLink', 'Web of Science link', 'Research'), F('publications.scopusLink', 'Scopus link', 'Research'),
];
export const SECTIONS = [['projects', 'Funded projects'], ['patents', 'Patents'], ['responsibilities', 'Responsibilities / portfolios']];
export const DOC_META = [
  ['resume', 'Resume / CV', true, false], ['photo', 'Passport photo (JPG/PNG)', true, false], ['ssc', 'SSC mark-sheet', true, false], ['hsc', 'HSC mark-sheet', true, false],
  ['ug', 'UG degree + mark-sheets', true, false], ['pg', 'PG degree + mark-sheets', true, false],
  ['phd', 'PhD degree / provisional certificate (registration proof if pursuing)', false, false],
  ['caste_certificate', 'Caste certificate', false, false], ['caste_validity', 'Caste validity certificate', false, false],
  ['non_creamy_layer', 'Non-creamy layer certificate', false, false],
  ['aadhaar', 'Aadhaar card', true, false], ['pan', 'PAN card', true, false],
  ['experience', 'Experience certificates (up to 10)', false, true], ['net_set', 'NET / SET / SLET certificate', false, false],
  ['publications', 'Publication list with indexing proof (up to 10)', false, true], ['projects', 'Project sanction letters / completion certificates (up to 10)', false, true],
  ['patents', 'Patent filing / grant certificates (up to 10)', false, true],
].map(([key, label, prot, multi]) => ({ key, label, protected: prot, multi }));
export const CUSTOM_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'yesno'];
export const CUSTOM_STEPS = { 1: 'Basic details', 2: 'Education', 3: 'Experience', 4: 'Research', 5: 'Projects & patents' };

const EMPTY = { fields: {}, sections: {}, custom: [], docs: {}, customDocs: [], depts: { add: [], hide: [] } };
let cache = null;
export function getConfig() {
  if (!cache) {
    const r = q.get("SELECT value FROM settings WHERE key='form_config'");
    cache = { ...EMPTY, ...(r ? JSON.parse(r.value) : {}) };
    setDeptConfig(cache.depts);
  }
  return cache;
}
const reg = (p) => REGISTRY.find((x) => x.path === p);

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const rid = (p) => p + crypto.randomBytes(4).toString('hex');
// Validate + normalise whatever the admin UI sends. Returns { config } or { error }.
export function sanitize(input) {
  const c = { fields: {}, sections: {}, custom: [], docs: {}, customDocs: [], depts: { add: [], hide: [] } };
  for (const [path, o] of Object.entries(input?.fields || {})) {
    const r = reg(path); if (!r) continue;
    const x = {};
    if (str(o.label, 120) && str(o.label, 120) !== r.label) x.label = str(o.label, 120);
    if (!r.protected) {
      if (o.hidden === true) x.hidden = true;
      if (typeof o.required === 'boolean' && o.required !== r.req) x.required = o.required;
    }
    if (Object.keys(x).length) c.fields[path] = x;
  }
  for (const [k] of SECTIONS) if (input?.sections?.[k]?.hidden === true) c.sections[k] = { hidden: true };
  const seen = new Set();
  for (const f of input?.custom || []) {
    const label = str(f.label, 120); if (!label) return { error: 'Every additional field needs a label.' };
    if (!CUSTOM_TYPES.includes(f.type)) return { error: `Field "${label}": invalid type.` };
    const options = f.type === 'select' ? [...new Set((f.options || []).map((o) => str(o, 80)).filter(Boolean))].slice(0, 40) : [];
    if (f.type === 'select' && options.length < 2) return { error: `Field "${label}": a drop-down needs at least two options.` };
    const id = /^c_[a-f0-9]{8}$/.test(f.id || '') && !seen.has(f.id) ? f.id : rid('c_'); seen.add(id);
    const step = Number(f.step); if (!CUSTOM_STEPS[step]) return { error: `Field "${label}": choose where it appears.` };
    c.custom.push({ id, label, type: f.type, options, step, required: !!f.required, help: str(f.help, 200), removed: !!f.removed });
  }
  for (const [k, o] of Object.entries(input?.docs || {})) {
    const m = DOC_META.find((d) => d.key === k); if (!m) continue;
    const x = {};
    if (str(o.label, 150) && str(o.label, 150) !== m.label) x.label = str(o.label, 150);
    if (!m.protected && o.hidden === true) x.hidden = true;
    if (Object.keys(x).length) c.docs[k] = x;
  }
  const dk = new Set();
  for (const d of input?.customDocs || []) {
    const label = str(d.label, 150); if (!label) return { error: 'Every additional document needs a name.' };
    const key = /^x_[a-f0-9]{8}$/.test(d.key || '') && !dk.has(d.key) ? d.key : rid('x_'); dk.add(key);
    c.customDocs.push({ key, label, required: !!d.required, multi: !!d.multi, removed: !!d.removed });
  }
  const names = new Set();
  for (const d of input?.depts?.add || []) {
    const name = str(d.name, 80);
    if (name.length < 2) return { error: 'Department name is too short.' };
    if (!SCHOOLS.find((s) => s.id === d.school)) return { error: `Department "${name}": choose a school.` };
    const k = `${d.school}|${name.toLowerCase()}`;
    if (names.has(k) || SCHOOLS.find((s) => s.id === d.school).departments.some((x) => x.name.toLowerCase() === name.toLowerCase())) return { error: `Department "${name}" already exists in that school.` };
    names.add(k);
    c.depts.add.push({ school: d.school, name, track: d.track === 'engineering' ? 'engineering' : 'general', specializations: [...new Set((d.specializations || []).map((x) => str(x, 80)).filter(Boolean))].slice(0, 20) });
  }
  const valid = new Set(allSchoolsWith(c.depts.add));
  c.depts.hide = [...new Set((input?.depts?.hide || []).filter((x) => valid.has(x)))];
  return { config: c };
}
const allSchoolsWith = (add) => [...SCHOOLS.flatMap((s) => s.departments.map((d) => `${s.id}|${d.name}`)), ...add.map((d) => `${d.school}|${d.name}`)];

export function saveConfig(c, user) {
  q.run("INSERT INTO settings(key,value) VALUES('form_config',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(c));
  q.run('INSERT INTO form_config_log(by_user,config) VALUES(?,?)', user, JSON.stringify(c));
  q.run('DELETE FROM form_config_log WHERE id NOT IN (SELECT id FROM form_config_log ORDER BY id DESC LIMIT 50)');
  cache = { ...EMPTY, ...c }; setDeptConfig(cache.depts);
}

// ---- helpers used by validation / uploads / exports ----
export const fieldHidden = (path, cfg = getConfig()) => !reg(path)?.protected && !!cfg.fields[path]?.hidden;
export function fieldRequired(path, cfg = getConfig()) {
  const r = reg(path); if (!r) return false;
  if (r.protected) return r.req;
  const o = cfg.fields[path];
  if (o?.hidden) return false;
  return o && typeof o.required === 'boolean' ? o.required : r.req;
}
export const fieldLabel = (path, cfg = getConfig()) => cfg.fields[path]?.label || reg(path)?.label || path;
export const activeCustom = (cfg = getConfig()) => cfg.custom.filter((f) => !f.removed);
export const docHidden = (key, cfg = getConfig()) => !!cfg.docs[key]?.hidden;
export const customDocKeys = (cfg = getConfig()) => cfg.customDocs.map((d) => d.key);
export const docLabels = (cfg = getConfig()) => ({ ...Object.fromEntries(DOC_META.map((d) => [d.key, cfg.docs[d.key]?.label || d.label])), ...Object.fromEntries(cfg.customDocs.map((d) => [d.key, d.label])) });

// What the candidate form needs (no admin-only data)
export function publicForm(cfg = getConfig()) {
  return {
    fields: cfg.fields, sections: cfg.sections, custom: activeCustom(cfg),
    docs: [...DOC_META.filter((d) => !cfg.docs[d.key]?.hidden).map((d) => ({ key: d.key, label: cfg.docs[d.key]?.label || d.label, multi: d.multi })),
      ...cfg.customDocs.filter((d) => !d.removed).map((d) => ({ key: d.key, label: d.label, multi: d.multi, custom: true, required: d.required }))],
  };
}
export const adminView = (cfg = getConfig()) => ({
  config: cfg, registry: REGISTRY, sections: SECTIONS, docMeta: DOC_META, customTypes: CUSTOM_TYPES, customSteps: CUSTOM_STEPS,
  schools: SCHOOLS.map((s) => ({ id: s.id, name: s.name, departments: allSchools(true).find((x) => x.id === s.id).departments.map((d) => ({ name: d.name, added: !!d.added, track: d.track })) })),
});
