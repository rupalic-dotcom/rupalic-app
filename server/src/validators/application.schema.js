import { z } from 'zod';
import {
  CATEGORIES,
  EXP_DESIGNATIONS,
  EXP_ORG_TYPES,
  EXP_TYPES,
  NET_SET_STATUSES,
  PATENT_ORIGINS,
  PATENT_STATUSES,
  PATENT_TYPES,
  PG_DEGREES,
  PHD_STATUSES,
  POSTS,
  PROJECT_LEVELS,
  PROJECT_ROLES,
  RELIGIONS,
  UG_DEGREES,
  findDept,
  isHidden,
} from '../config/catalog.js';
import {
  activeCustom,
  docHidden,
  fieldHidden,
  fieldLabel,
  fieldRequired,
} from '../services/formConfig.service.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const AADHAAR_RE = /^\d{12}$/;
export const MOBILE_RE = /^[6-9]\d{9}$/;

export const REQUIRED_DOCS = ['resume', 'ssc', 'hsc', 'ug', 'pg', 'aadhaar', 'pan', 'photo'];
export const ALL_DOCS = [
  ...REQUIRED_DOCS,
  'phd',
  'experience',
  'net_set',
  'publications',
  'projects',
  'patents',
  'caste_certificate',
  'caste_validity',
  'non_creamy_layer',
];
export const MULTI_DOCS = ['experience', 'publications', 'projects', 'patents'];

export function allDocKeys(cfg) {
  return [...ALL_DOCS, ...(cfg.customDocs || []).map((d) => d.key)];
}

export function requiredDocsFor(a, cfg) {
  const r = [...REQUIRED_DOCS];
  const p = a?.publications || {};
  const j = p.journal || {};
  const c = p.conference || {};

  if (a?.education?.phd?.status && a.education.phd.status !== 'None') r.push('phd');
  if (Array.isArray(a?.experience) && a.experience.length > 0) r.push('experience');
  if (a?.education?.netSet?.status && a.education.netSet.status !== 'None') r.push('net_set');
  if (
    ['scopus', 'wos', 'ugc', 'nonIndexed'].some((k) => Number(j[k]) > 0) ||
    Number(c.intl?.count) > 0 ||
    Number(c.national?.count) > 0
  ) {
    r.push('publications');
  }
  if (Array.isArray(a?.projects) && a.projects.length > 0 && !cfg.sections?.projects?.hidden) {
    r.push('projects');
  }
  if (Array.isArray(a?.patents) && a.patents.length > 0 && !cfg.sections?.patents?.hidden) {
    r.push('patents');
  }
  const cat = CATEGORIES.find((x) => x.name === a?.personal?.category);
  if (cat?.caste) r.push('caste_certificate', 'caste_validity');
  for (const d of cfg.customDocs || []) {
    if (d.required && !d.removed) r.push(d.key);
  }
  return r.filter((k) => !docHidden(k, cfg));
}

function isBlank(v) {
  return v === undefined || v === null || String(v).trim() === '';
}

function isValidUrl(v) {
  try {
    const u = new URL(String(v));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function isValidDateStr(v) {
  if (isBlank(v)) return false;
  const d = new Date(String(v));
  return !Number.isNaN(d.getTime());
}

const getByPath = (o, p) => p.split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), o);
const todayIso = () => new Date().toISOString().slice(0, 10);
const currentYear = () => new Date().getFullYear();

// Coarse Zod v4 structural schema so malformed payloads / wrong types never crash handlers
const scalarOrBlank = z.union([z.string(), z.number(), z.boolean(), z.null()]).optional();
const eduLevelShape = z.looseObject({
  degree: scalarOrBlank,
  discipline: scalarOrBlank,
  institute: scalarOrBlank,
  university: scalarOrBlank,
  board: scalarOrBlank,
  year: scalarOrBlank,
  marks: scalarOrBlank,
  outOf: scalarOrBlank,
  percentage: scalarOrBlank,
  class: scalarOrBlank,
});

const confItemShape = z.looseObject({
  count: scalarOrBlank,
  scopus: z.boolean().optional(),
  scopusCount: scalarOrBlank,
});

const applicationShape = z.looseObject({
  school: z.string().optional(),
  department: z.string().optional(),
  specialization: z.string().optional(),
  post: z.string().optional(),
  personal: z.looseObject({
    firstName: scalarOrBlank,
    middleName: scalarOrBlank,
    surname: scalarOrBlank,
    fullName: scalarOrBlank,
    dob: scalarOrBlank,
    mobile1: scalarOrBlank,
    mobile2: scalarOrBlank,
    email: scalarOrBlank,
    religion: scalarOrBlank,
    category: scalarOrBlank,
    caste: scalarOrBlank,
    pan: scalarOrBlank,
    aadhaar: scalarOrBlank,
    addressCorr: scalarOrBlank,
    addressPerm: scalarOrBlank,
  }),
  education: z.looseObject({
    ssc: eduLevelShape,
    hsc: eduLevelShape,
    ug: eduLevelShape,
    pg: eduLevelShape,
    phd: z.looseObject({
      status: scalarOrBlank,
      subject: scalarOrBlank,
      institute: scalarOrBlank,
      university: scalarOrBlank,
      awardDate: scalarOrBlank,
      thesisTitle: scalarOrBlank,
    }).optional(),
    netSet: z.looseObject({
      status: scalarOrBlank,
      year: scalarOrBlank,
    }).optional(),
  }),
  experience: z.array(z.looseObject({})).max(50).optional(),
  publications: z
    .looseObject({
      journal: z.looseObject({}).optional(),
      conference: z
        .looseObject({
          intl: confItemShape.optional(),
          national: confItemShape.optional(),
        })
        .optional(),
      quartile: z.looseObject({}).optional(),
      uniqueQualifyingJournals: scalarOrBlank,
      citations: scalarOrBlank,
      hIndex: scalarOrBlank,
      i10Index: scalarOrBlank,
      scholarLink: scalarOrBlank,
      wosLink: scalarOrBlank,
      scopusLink: scalarOrBlank,
    })
    .optional(),
  projects: z.array(z.looseObject({})).max(50).optional(),
  patents: z.array(z.looseObject({})).max(50).optional(),
  responsibilities: z.array(z.looseObject({})).max(50).optional(),
  custom: z.record(z.string(), z.unknown()).optional(),
});

// Returns { valid, data, errors: string[], errorSteps: number[] }
export function validateApplication(raw, cfg) {
  const issues = [];
  const add = (step, message) => issues.push({ step, message });

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      data: null,
      errors: ['Malformed form data'],
      errorSteps: [0],
    };
  }

  const parsed = applicationShape.safeParse(raw);
  if (!parsed.success) {
    for (const iss of parsed.error.issues) {
      const rootKey = iss.path[0];
      const step =
        rootKey === 'personal'
          ? 1
          : rootKey === 'education'
            ? 2
            : rootKey === 'experience'
              ? 3
              : rootKey === 'publications'
                ? 4
                : ['projects', 'patents', 'responsibilities'].includes(rootKey)
                  ? 5
                  : 0;
      add(step, `${iss.path.join('.') || 'Form'}: ${iss.message}`);
    }
    return {
      valid: false,
      data: null,
      errors: issues.map((x) => x.message),
      errorSteps: issues.map((x) => x.step),
    };
  }

  const a = parsed.data;
  const reqField = (fieldPath, step) => {
    if (fieldRequired(fieldPath, cfg) && !fieldHidden(fieldPath, cfg) && isBlank(getByPath(a, fieldPath))) {
      add(step, `${fieldLabel(fieldPath, cfg)} is required`);
    }
  };
  const need = (v, step, msg) => {
    if (isBlank(v)) add(step, msg);
  };

  // --- Step 0: Post & Department ---
  need(a.school, 0, 'School is required');
  need(a.department, 0, 'Department is required');
  need(a.post, 0, 'Post is required');
  const { school, dept } = findDept(a.school, a.department, cfg.depts);
  if (a.school && a.department) {
    if (!school || !dept) add(0, 'Invalid school/department');
    else if (isHidden(a.school, a.department, cfg.depts)) {
      add(0, 'Applications are not open for this department');
    }
  }
  if (a.post && !POSTS.includes(a.post)) add(0, 'Invalid post');
  if (dept?.specializations?.length && !dept.specializations.includes(a.specialization)) {
    add(0, 'Specialization is required for this department');
  }

  // --- Step 1: Personal details ---
  const p = a.personal || {};
  need(p.firstName, 1, 'First name is required');
  need(p.surname, 1, 'Surname is required');
  need(p.fullName, 1, 'Full name is required');
  need(p.dob, 1, 'Date of birth is required');
  if (!isBlank(p.dob)) {
    if (!isValidDateStr(p.dob)) {
      add(1, 'Date of birth is invalid');
    } else {
      const age = (Date.now() - new Date(p.dob).getTime()) / (365.25 * 86400000);
      if (!(age >= 21 && age <= 75)) {
        add(1, 'Date of birth looks invalid (age must be 21–75)');
      }
    }
  }
  const panClean = String(p.pan || '').trim().toUpperCase();
  if (!PAN_RE.test(panClean)) add(1, 'PAN must be in format ABCDE1234F');
  const aadhaarClean = String(p.aadhaar || '').replace(/\s/g, '');
  if (!AADHAAR_RE.test(aadhaarClean)) add(1, 'Aadhaar must be 12 digits');
  if (!MOBILE_RE.test(String(p.mobile1 || '').trim())) {
    add(1, 'Primary mobile must be a valid 10-digit Indian number');
  }
  if (!isBlank(p.mobile2) && !MOBILE_RE.test(String(p.mobile2).trim())) {
    add(1, 'Alternate mobile is invalid (10 digits, starting with 6-9)');
  }
  if (!EMAIL_RE.test(String(p.email || '').trim())) add(1, 'A valid email is required');
  if (fieldRequired('personal.religion', cfg) && !fieldHidden('personal.religion', cfg) && !RELIGIONS.includes(p.religion)) {
    add(1, `${fieldLabel('personal.religion', cfg)} is required`);
  } else if (!isBlank(p.religion) && !RELIGIONS.includes(p.religion)) {
    add(1, 'Religion is invalid');
  }
  const cat = CATEGORIES.find((x) => x.name === p.category);
  if (!cat) add(1, 'Category is required');
  else if (cat.caste && isBlank(p.caste)) add(1, 'Caste is required for the selected category');
  reqField('personal.addressCorr', 1);
  reqField('personal.addressPerm', 1);

  // --- Step 2: Education ---
  const ed = a.education || {};
  const thisYear = currentYear();
  for (const k of ['ssc', 'hsc', 'ug', 'pg']) {
    const x = ed[k] || {};
    const U = k.toUpperCase();
    for (const f of ['institute', k === 'ssc' || k === 'hsc' ? 'board' : 'university', 'year', 'class']) {
      reqField(`education.${k}.${f}`, 2);
    }
    if (!isBlank(x.year)) {
      const y = Number(x.year);
      if (!Number.isInteger(y) || y < 1950 || y > thisYear) {
        add(2, `${U}: year of passing must be between 1950 and ${thisYear}`);
      }
    }
    if (k === 'ug') {
      need(x.degree, 2, `${fieldLabel('education.ug.degree', cfg)} is required`);
      if (!isBlank(x.degree) && !UG_DEGREES.includes(x.degree)) add(2, 'UG: invalid degree');
      reqField('education.ug.discipline', 2);
    }
    if (k === 'pg') {
      need(x.degree, 2, `${fieldLabel('education.pg.degree', cfg)} is required`);
      if (!isBlank(x.degree) && !PG_DEGREES.includes(x.degree)) add(2, 'PG: invalid degree');
      reqField('education.pg.discipline', 2);
    }
    if (!isBlank(x.marks) || !isBlank(x.outOf)) {
      const m = Number(x.marks);
      const o = Number(x.outOf);
      if (!Number.isFinite(m) || m < 0) add(2, `${U}: marks obtained must be a non-negative number`);
      if (!Number.isFinite(o) || o <= 0) add(2, `${U}: "Out of" marks must be greater than 0`);
      if (Number.isFinite(m) && Number.isFinite(o) && o > 0 && m > o) {
        add(2, `${U}: marks obtained cannot exceed "Out of" marks`);
      }
    }
    need(x.percentage, 2, `${U}: percentage is required`);
    if (!isBlank(x.percentage)) {
      const pct = Number(x.percentage);
      if (!Number.isFinite(pct) || !(pct > 0 && pct <= 100)) {
        add(2, `${U}: percentage must be between 0 and 100`);
      }
    }
  }

  const phd = ed.phd || { status: 'None' };
  const phdStatus = isBlank(phd.status) ? 'None' : phd.status;
  if (!PHD_STATUSES.includes(phdStatus)) {
    add(2, 'PhD: invalid status');
  } else if (phdStatus !== 'None') {
    for (const f of ['subject', 'university']) reqField(`education.phd.${f}`, 2);
    if (phdStatus === 'Awarded') {
      reqField('education.phd.institute', 2);
      need(phd.awardDate, 2, 'PhD: award date is required');
      if (!isBlank(phd.awardDate) && (!isValidDateStr(phd.awardDate) || String(phd.awardDate) > todayIso())) {
        add(2, 'PhD: award date must be a valid date in the past or today');
      }
    }
  }

  const netSet = ed.netSet || { status: 'None' };
  const nsStatus = isBlank(netSet.status) ? 'None' : netSet.status;
  if (!NET_SET_STATUSES.includes(nsStatus)) {
    add(2, 'NET/SET/SLET: invalid status');
  } else if (nsStatus !== 'None') {
    need(netSet.year, 2, 'NET / SET / SLET: year of qualifying is required');
    if (!isBlank(netSet.year)) {
      const y = Number(netSet.year);
      if (!Number.isInteger(y) || y < 1980 || y > thisYear) {
        add(2, `NET / SET / SLET: year must be between 1980 and ${thisYear}`);
      }
    }
  }

  // --- Step 3: Experience ---
  const today = todayIso();
  const experiences = a.experience || [];
  experiences.forEach((x, i) => {
    const idx = i + 1;
    if (!EXP_TYPES.includes(x.type)) add(3, `Experience ${idx}: invalid type`);
    if (!EXP_DESIGNATIONS.includes(x.designation)) add(3, `Experience ${idx}: invalid designation`);
    if (isBlank(x.organization)) add(3, `Experience ${idx}: organization is required`);
    if (!EXP_ORG_TYPES.includes(x.orgType)) add(3, `Experience ${idx}: invalid organization type`);
    if (!isValidDateStr(x.from) || String(x.from) > today) {
      add(3, `Experience ${idx}: valid "From" date (not in future) is required`);
    }
    if (!x.current) {
      if (!isValidDateStr(x.to) || String(x.to) > today) {
        add(3, `Experience ${idx}: valid "To" date (not in future) is required`);
      } else if (isValidDateStr(x.from) && String(x.to) < String(x.from)) {
        add(3, `Experience ${idx}: "To" date cannot be before "From" date`);
      }
    }
  });

  // --- Step 4: Research publications ---
  const pub = a.publications || {};
  const checkNonNegInt = (v, label) => {
    if (isBlank(v)) return;
    const n = Number(v);
    if (!Number.isInteger(n) || n < 0 || n > 100000) {
      add(4, `${label} must be a non-negative whole number`);
    }
  };
  for (const [k, label] of [
    ['scopus', 'Journal Scopus'],
    ['wos', 'Journal Web of Science'],
    ['ugc', 'Journal UGC CARE'],
    ['nonIndexed', 'Journal Non-indexed'],
  ]) {
    checkNonNegInt(pub.journal?.[k], label);
  }
  for (const [k, label] of [
    ['q1', 'Q1'],
    ['q2', 'Q2'],
    ['q3', 'Q3'],
    ['q4', 'Q4'],
  ]) {
    checkNonNegInt(pub.quartile?.[k], `Quartile ${label}`);
  }
  checkNonNegInt(pub.uniqueQualifyingJournals, 'Unique qualifying journal papers');
  checkNonNegInt(pub.citations, 'Citations');
  checkNonNegInt(pub.hIndex, 'h-index');
  checkNonNegInt(pub.i10Index, 'i10-index');

  for (const [k, label] of [
    ['intl', 'International'],
    ['national', 'National'],
  ]) {
    const c = pub.conference?.[k];
    checkNonNegInt(c?.count, `${label} conference papers`);
    if (c?.scopus) {
      const sc = Number(c.scopusCount);
      if (!Number.isInteger(sc) || sc <= 0) {
        add(4, `${label} conference: enter how many papers are Scopus indexed`);
      } else if (sc > Number(c.count || 0)) {
        add(4, `${label} conference: Scopus-indexed count cannot exceed total`);
      }
    }
  }
  for (const [k, label] of [
    ['scholarLink', 'Google Scholar link'],
    ['wosLink', 'Web of Science link'],
    ['scopusLink', 'Scopus link'],
  ]) {
    if (!isBlank(pub[k]) && !isValidUrl(pub[k])) {
      add(4, `${label} must be a valid http:// or https:// URL`);
    }
  }

  // --- Step 5: Projects, Patents, Responsibilities ---
  if (!cfg.sections?.projects?.hidden) {
    (a.projects || []).forEach((x, i) => {
      const idx = i + 1;
      if (isBlank(x.title)) add(5, `Project ${idx}: title is required`);
      if (isBlank(x.organization)) add(5, `Project ${idx}: funding organization is required`);
      if (!PROJECT_LEVELS.includes(x.level)) add(5, `Project ${idx}: invalid level`);
      if (isBlank(x.amount) || !Number.isFinite(Number(x.amount)) || Number(x.amount) < 0) {
        add(5, `Project ${idx}: amount must be a non-negative number`);
      }
      if (isBlank(x.durationMonths) || !Number.isInteger(Number(x.durationMonths)) || Number(x.durationMonths) < 1) {
        add(5, `Project ${idx}: duration (months) must be at least 1`);
      }
      if (!isBlank(x.role) && !PROJECT_ROLES.includes(x.role)) add(5, `Project ${idx}: invalid role`);
    });
  }

  if (!cfg.sections?.patents?.hidden) {
    (a.patents || []).forEach((x, i) => {
      const idx = i + 1;
      if (isBlank(x.title)) add(5, `Patent ${idx}: title is required`);
      if (!PATENT_TYPES.includes(x.type)) add(5, `Patent ${idx}: invalid type`);
      if (x.type === 'Other' && isBlank(x.typeOther)) add(5, `Patent ${idx}: please specify the type`);
      if (!PATENT_ORIGINS.includes(x.origin)) add(5, `Patent ${idx}: invalid origin`);
      if (!PATENT_STATUSES.includes(x.status)) add(5, `Patent ${idx}: invalid status`);
      if (x.commercialized === 'Yes' && isBlank(x.commercializationDetails)) {
        add(5, `Patent ${idx}: commercialisation details are required`);
      }
    });
  }

  if (!cfg.sections?.responsibilities?.hidden) {
    (a.responsibilities || []).forEach((x, i) => {
      const idx = i + 1;
      if (isBlank(x.portfolio)) add(5, `Responsibility ${idx}: portfolio is required`);
      if (isBlank(x.organization)) add(5, `Responsibility ${idx}: organization is required`);
    });
  }

  // --- Dynamic custom fields defined by administrator ---
  for (const f of activeCustom(cfg)) {
    const v = String(a.custom?.[f.id] ?? '').trim();
    if (!v) {
      if (f.required) add(f.step, `Additional information – ${f.label} is required`);
      continue;
    }
    if (v.length > 2000) add(f.step, `Additional information – ${f.label} is too long`);
    if (f.type === 'number' && !Number.isFinite(Number(v))) {
      add(f.step, `Additional information – ${f.label} must be a number`);
    }
    if (f.type === 'date' && !isValidDateStr(v)) {
      add(f.step, `Additional information – ${f.label} must be a valid date`);
    }
    if (f.type === 'select' && !f.options.includes(v)) {
      add(f.step, `Additional information – ${f.label}: choose one of the listed options`);
    }
    if (f.type === 'yesno' && !['Yes', 'No'].includes(v)) {
      add(f.step, `Additional information – ${f.label}: choose Yes or No`);
    }
  }

  return {
    valid: issues.length === 0,
    data: a,
    errors: issues.map((x) => x.message),
    errorSteps: issues.map((x) => x.step),
  };
}
