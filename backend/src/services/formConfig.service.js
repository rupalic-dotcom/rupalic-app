// Administrator-editable form configuration (labels, visibility, required flags, extra fields, documents, departments).
// Stored as JSONB in PostgreSQL `settings` table; every change is also recorded in `form_config_log`.
import crypto from 'node:crypto';
import { getOne, query, withTransaction } from '../db/pool.js';
import { SCHOOLS, UGC_ONLY_SCHOOL_IDS, allSchools } from '../config/catalog.js';

const F = (path, label, section, prot = false, req = false) => ({
  path,
  label,
  section,
  protected: prot,
  req,
});

const level = (k, board) => [
  F(`education.${k}.institute`, board ? 'School / college' : 'Institute', 'Education', false, true),
  F(`education.${k}.${board ? 'board' : 'university'}`, board ? 'Board' : 'University', 'Education', false, true),
  F(`education.${k}.year`, 'Year of passing', 'Education', false, true),
  F(`education.${k}.percentage`, 'Percentage', 'Education', true, true),
  F(`education.${k}.class`, 'Class / grade', 'Education', false, true),
];

const LV = { ssc: 'SSC', hsc: 'HSC', ug: 'UG', pg: 'PG' };

export const REGISTRY = [
  F('personal.firstName', 'First name', 'Basic details', true, true),
  F('personal.middleName', 'Middle name', 'Basic details'),
  F('personal.surname', 'Surname', 'Basic details', true, true),
  F('personal.dob', 'Date of birth', 'Basic details', true, true),
  F('personal.mobile1', 'Mobile number (primary)', 'Basic details', true, true),
  F('personal.mobile2', 'Mobile number (alternate)', 'Basic details'),
  F('personal.email', 'Email (verified)', 'Basic details', true, true),
  F('personal.religion', 'Religion', 'Basic details', false, true),
  F('personal.category', 'Category', 'Basic details', true, true),
  F('personal.caste', 'Caste', 'Basic details', true, true),
  F('personal.pan', 'PAN number', 'Basic details', true, true),
  F('personal.aadhaar', 'Aadhaar number', 'Basic details', true, true),
  F('personal.addressCorr', 'Address for correspondence', 'Basic details', false, true),
  F('personal.addressPerm', 'Permanent address', 'Basic details', false, true),
  ...['ssc', 'hsc'].flatMap((k) =>
    level(k, true).map((f) => ({ ...f, label: `${LV[k]} – ${f.label}` }))
  ),
  ...['ug', 'pg'].flatMap((k) => [
    F(`education.${k}.degree`, `${LV[k]} – Degree`, 'Education', true, true),
    F(`education.${k}.discipline`, `${LV[k]} – Discipline / specialization`, 'Education', false, true),
    ...level(k, false).map((f) => ({ ...f, label: `${LV[k]} – ${f.label}` })),
  ]),
  F('education.phd.status', 'Ph.D. status', 'Education', true, true),
  F('education.phd.subject', 'Ph.D. – Subject / area', 'Education', false, true),
  F('education.phd.institute', 'Ph.D. – Institute', 'Education', false, true),
  F('education.phd.university', 'Ph.D. – University', 'Education', false, true),
  F('education.phd.awardDate', 'Ph.D. – Date of award', 'Education', true, true),
  F('education.phd.thesisTitle', 'Ph.D. – Thesis title', 'Education'),
  F('education.netSet.status', 'NET / SET / SLET', 'Education', true),
  F('education.netSet.year', 'NET / SET / SLET – Year', 'Education'),
  F('publications.quartile.q1', 'Journal quartile Q1', 'Research'),
  F('publications.quartile.q2', 'Journal quartile Q2', 'Research'),
  F('publications.quartile.q3', 'Journal quartile Q3', 'Research'),
  F('publications.quartile.q4', 'Journal quartile Q4', 'Research'),
  F('publications.citations', 'Total citations', 'Research'),
  F('publications.hIndex', 'h-index', 'Research'),
  F('publications.i10Index', 'i10-index', 'Research'),
  F('publications.scholarLink', 'Google Scholar link', 'Research'),
  F('publications.wosLink', 'Web of Science link', 'Research'),
  F('publications.scopusLink', 'Scopus link', 'Research'),
];

export const SECTIONS = [
  ['projects', 'Funded projects'],
  ['patents', 'Patents'],
  ['responsibilities', 'Responsibilities / portfolios'],
];

export const DOC_META = [
  ['resume', 'Resume / CV', true, false],
  ['photo', 'Passport photo (JPG/PNG)', true, false],
  ['ssc', 'SSC mark-sheet', true, false],
  ['hsc', 'HSC mark-sheet', true, false],
  ['ug', 'UG degree + mark-sheets', true, false],
  ['pg', 'PG degree + mark-sheets', true, false],
  ['phd', 'PhD degree / provisional certificate (registration proof if pursuing)', false, false],
  ['caste_certificate', 'Caste certificate', false, false],
  ['caste_validity', 'Caste validity certificate', false, false],
  ['non_creamy_layer', 'Non-creamy layer certificate', false, false],
  ['aadhaar', 'Aadhaar card', true, false],
  ['pan', 'PAN card', true, false],
  ['experience', 'Experience certificates (up to 10)', false, true],
  ['net_set', 'NET / SET / SLET certificate', false, false],
  ['publications', 'Publication list with indexing proof (up to 10)', false, true],
  ['projects', 'Project sanction letters / completion certificates (up to 10)', false, true],
  ['patents', 'Patent filing / grant certificates (up to 10)', false, true],
].map(([key, label, prot, multi]) => ({ key, label, protected: prot, multi }));

export const CUSTOM_TYPES = ['text', 'textarea', 'number', 'date', 'select', 'yesno'];
export const CUSTOM_STEPS = {
  1: 'Basic details',
  2: 'Education',
  3: 'Experience',
  4: 'Research',
  5: 'Projects & patents',
};

export function emptyFormConfig() {
  return {
    fields: {},
    sections: {},
    custom: [],
    docs: {},
    customDocs: [],
    depts: { add: [], hide: [] },
  };
}

let cache = null;
let cachedVersion = null;

function mergeConfig(value) {
  const base = emptyFormConfig();
  if (!value || typeof value !== 'object') return base;
  const validSchoolIds = new Set(SCHOOLS.map((s) => s.id));
  const rawAdd = Array.isArray(value.depts?.add) ? value.depts.add : [];
  const rawHide = Array.isArray(value.depts?.hide) ? value.depts.hide : [];
  return {
    fields: value.fields || {},
    sections: value.sections || {},
    custom: Array.isArray(value.custom) ? value.custom : [],
    docs: value.docs || {},
    customDocs: Array.isArray(value.customDocs) ? value.customDocs : [],
    depts: {
      add: rawAdd
        .filter((d) => d && validSchoolIds.has(d.school))
        .map((d) =>
          UGC_ONLY_SCHOOL_IDS.includes(d.school) ? { ...d, track: 'general' } : d
        ),
      hide: rawHide.filter((k) => {
        const sid = String(k || '').split('|')[0];
        return validSchoolIds.has(sid);
      }),
    },
  };
}

export function invalidateFormConfigCache() {
  cache = null;
  cachedVersion = null;
}

// DB-synced cache: cheap indexed PK check keeps all replicas immediately consistent
export async function getConfig(client = null) {
  if (!client && cache) {
    const meta = await getOne("SELECT updated_at FROM settings WHERE key = 'form_config'");
    const ver = meta?.updated_at ? new Date(meta.updated_at).toISOString() : 'none';
    if (ver === cachedVersion) return cache;
  }

  const row = await getOne("SELECT value, updated_at FROM settings WHERE key = 'form_config'", [], client);
  const cfg = mergeConfig(row?.value);
  if (!client) {
    cache = cfg;
    cachedVersion = row?.updated_at ? new Date(row.updated_at).toISOString() : 'none';
  }
  return cfg;
}

const reg = (p) => REGISTRY.find((x) => x.path === p);
const str = (v, max) => String(v ?? '').trim().slice(0, max);
const rid = (prefix) => prefix + crypto.randomBytes(4).toString('hex');
const allSchoolDeptKeys = (add) => [
  ...SCHOOLS.flatMap((s) => s.departments.map((d) => `${s.id}|${d.name}`)),
  ...add.map((d) => `${d.school}|${d.name}`),
];

export function sanitizeConfig(input) {
  const c = emptyFormConfig();
  for (const [fieldPath, o] of Object.entries(input?.fields || {})) {
    const r = reg(fieldPath);
    if (!r || !o || typeof o !== 'object') continue;
    const x = {};
    const label = str(o.label, 120);
    if (label && label !== r.label) x.label = label;
    if (!r.protected) {
      if (o.hidden === true) x.hidden = true;
      if (typeof o.required === 'boolean' && o.required !== r.req) x.required = o.required;
    }
    if (Object.keys(x).length) c.fields[fieldPath] = x;
  }

  for (const [k] of SECTIONS) {
    if (input?.sections?.[k]?.hidden === true) c.sections[k] = { hidden: true };
  }

  const seen = new Set();
  for (const f of Array.isArray(input?.custom) ? input.custom : []) {
    const label = str(f?.label, 120);
    if (!label) return { error: 'Every additional field needs a label.' };
    if (!CUSTOM_TYPES.includes(f.type)) return { error: `Field "${label}": invalid type.` };
    const options =
      f.type === 'select'
        ? [...new Set((Array.isArray(f.options) ? f.options : []).map((o) => str(o, 80)).filter(Boolean))].slice(0, 40)
        : [];
    if (f.type === 'select' && options.length < 2) {
      return { error: `Field "${label}": a drop-down needs at least two options.` };
    }
    const id = /^c_[a-f0-9]{8}$/.test(f.id || '') && !seen.has(f.id) ? f.id : rid('c_');
    seen.add(id);
    const step = Number(f.step);
    if (!CUSTOM_STEPS[step]) return { error: `Field "${label}": choose where it appears.` };
    c.custom.push({
      id,
      label,
      type: f.type,
      options,
      step,
      required: !!f.required,
      help: str(f.help, 200),
      removed: !!f.removed,
    });
  }

  for (const [k, o] of Object.entries(input?.docs || {})) {
    const m = DOC_META.find((d) => d.key === k);
    if (!m || !o || typeof o !== 'object') continue;
    const x = {};
    const label = str(o.label, 150);
    if (label && label !== m.label) x.label = label;
    if (!m.protected && o.hidden === true) x.hidden = true;
    if (Object.keys(x).length) c.docs[k] = x;
  }

  const dk = new Set();
  for (const d of Array.isArray(input?.customDocs) ? input.customDocs : []) {
    const label = str(d?.label, 150);
    if (!label) return { error: 'Every additional document needs a name.' };
    const key = /^x_[a-f0-9]{8}$/.test(d.key || '') && !dk.has(d.key) ? d.key : rid('x_');
    dk.add(key);
    c.customDocs.push({
      key,
      label,
      required: !!d.required,
      multi: !!d.multi,
      removed: !!d.removed,
    });
  }

  const names = new Set();
  for (const d of Array.isArray(input?.depts?.add) ? input.depts.add : []) {
    const name = str(d?.name, 80);
    if (name.length < 2) return { error: 'Department name is too short.' };
    const school = SCHOOLS.find((s) => s.id === d.school);
    if (!school) return { error: `Department "${name}": choose a school.` };
    const k = `${d.school}|${name.toLowerCase()}`;
    if (names.has(k) || school.departments.some((x) => x.name.toLowerCase() === name.toLowerCase())) {
      return { error: `Department "${name}" already exists in that school.` };
    }
    names.add(k);
    const specializations = [
      ...new Set(
        (Array.isArray(d.specializations) ? d.specializations : [])
          .map((x) => str(x, 80))
          .filter(Boolean)
      ),
    ].slice(0, 20);
    c.depts.add.push({
      school: d.school,
      name,
      // SSM, SHSS, and SDA are strictly UGC-only (general track)
      track:
        !UGC_ONLY_SCHOOL_IDS.includes(d.school) && d.track === 'engineering'
          ? 'engineering'
          : 'general',
      specializations,
    });
  }

  const valid = new Set(allSchoolDeptKeys(c.depts.add));
  c.depts.hide = [
    ...new Set((Array.isArray(input?.depts?.hide) ? input.depts.hide : []).filter((x) => valid.has(x))),
  ];
  return { config: c };
}

export async function saveConfig(c, user) {
  const row = await withTransaction(async (client) => {
    const res = await query(
      `INSERT INTO settings(key, value, updated_at)
       VALUES('form_config', $1::jsonb, NOW())
       ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
       RETURNING updated_at`,
      [JSON.stringify(c)],
      client
    );
    await query(
      'INSERT INTO form_config_log(by_user, config) VALUES($1, $2::jsonb)',
      [user, JSON.stringify(c)],
      client
    );
    await query(
      `DELETE FROM form_config_log
       WHERE id NOT IN (SELECT id FROM form_config_log ORDER BY id DESC LIMIT 50)`,
      [],
      client
    );
    return res.rows[0];
  });

  cache = mergeConfig(c);
  cachedVersion = row?.updated_at ? new Date(row.updated_at).toISOString() : 'none';
  return cache;
}

// ---- pure helpers ----
export const fieldHidden = (fieldPath, cfg) => !reg(fieldPath)?.protected && !!cfg.fields[fieldPath]?.hidden;

export function fieldRequired(fieldPath, cfg) {
  const r = reg(fieldPath);
  if (!r) return false;
  if (r.protected) return r.req;
  const o = cfg.fields[fieldPath];
  if (o?.hidden) return false;
  return o && typeof o.required === 'boolean' ? o.required : r.req;
}

export const fieldLabel = (fieldPath, cfg) => cfg.fields[fieldPath]?.label || reg(fieldPath)?.label || fieldPath;
export const activeCustom = (cfg) => (cfg.custom || []).filter((f) => !f.removed);
export const docHidden = (key, cfg) => !!cfg.docs[key]?.hidden;
export const customDocKeys = (cfg) => (cfg.customDocs || []).map((d) => d.key);
export const docLabels = (cfg) => ({
  ...Object.fromEntries(DOC_META.map((d) => [d.key, cfg.docs[d.key]?.label || d.label])),
  ...Object.fromEntries((cfg.customDocs || []).map((d) => [d.key, d.label])),
});

export function publicForm(cfg) {
  return {
    fields: cfg.fields,
    sections: cfg.sections,
    custom: activeCustom(cfg),
    docs: [
      ...DOC_META.filter((d) => !cfg.docs[d.key]?.hidden).map((d) => ({
        key: d.key,
        label: cfg.docs[d.key]?.label || d.label,
        multi: d.multi,
      })),
      ...(cfg.customDocs || [])
        .filter((d) => !d.removed)
        .map((d) => ({
          key: d.key,
          label: d.label,
          multi: d.multi,
          custom: true,
          required: d.required,
        })),
    ],
  };
}

export function adminView(cfg) {
  const mergedSchools = allSchools(cfg.depts, true);
  return {
    config: cfg,
    registry: REGISTRY,
    sections: SECTIONS,
    docMeta: DOC_META,
    customTypes: CUSTOM_TYPES,
    customSteps: CUSTOM_STEPS,
    schools: SCHOOLS.map((s) => ({
      id: s.id,
      name: s.name,
      departments: mergedSchools
        .find((x) => x.id === s.id)
        .departments.map((d) => ({ name: d.name, added: !!d.added, track: d.track })),
    })),
  };
}
