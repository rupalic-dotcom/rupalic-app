import {
  EXCLUDED_RESEARCH_SCORE_NOTE,
  FULL_RULE_IDENTIFIER,
  POLICY_ID,
  POLICY_RULES,
} from '../config/scrutiny/policy.js';
import { resolveProgrammeMapping } from '../config/scrutiny/programmeMap.js';

const DAY_MS = 86400000;

export const FRAMEWORK_STATUS = Object.freeze({
  ELIGIBLE: 'ELIGIBLE',
  NOT_ELIGIBLE: 'NOT_ELIGIBLE',
  REVIEW: 'REVIEW',
  NOT_APPLICABLE: 'NOT_APPLICABLE',
});

export const FAILURE_CATEGORY = Object.freeze({
  UGC_ONLY: 'UGC_ONLY',
  AICTE_ONLY: 'AICTE_ONLY',
  BOTH: 'BOTH',
  NO_FAILURE: 'NO_FAILURE',
  PENDING_REVIEW: 'PENDING_REVIEW',
});

export const FAILURE_CATEGORY_LABEL = Object.freeze({
  UGC_ONLY: 'UGC only',
  AICTE_ONLY: 'AICTE only',
  BOTH: 'Both',
  NO_FAILURE: 'No failure',
  PENDING_REVIEW: 'Pending review',
});

// Strict YYYY-MM-DD UTC parser (rejects impossible calendar dates like 2026-02-30)
export function parseStrictIsoDate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return new Date(Date.UTC(raw.getUTCFullYear(), raw.getUTCMonth(), raw.getUTCDate()));
  }
  const s = String(raw).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt;
}

function isYearOnly(raw) {
  return /^\d{4}$/.test(String(raw ?? '').trim());
}

function addYearsUtc(dateUtc, years) {
  const y = dateUtc.getUTCFullYear() + years;
  const m = dateUtc.getUTCMonth();
  const d = dateUtc.getUTCDate();
  const candidate = new Date(Date.UTC(y, m, d));
  // Feb 29 -> Feb 28 in non-leap years
  if (candidate.getUTCMonth() !== m) {
    return new Date(Date.UTC(y, m, d - 1));
  }
  return candidate;
}

function daysBetween(startUtc, endUtc) {
  return Math.round((endUtc.getTime() - startUtc.getTime()) / DAY_MS);
}

// Strict numeric parser distinguishing explicit zero from missing/malformed values.
export function inspectNumber(raw) {
  if (raw === undefined || raw === null) return { state: 'missing', value: null };
  if (typeof raw === 'string' && raw.trim() === '') return { state: 'missing', value: null };
  if (typeof raw === 'boolean') return { state: 'malformed', value: null };
  const n = Number(raw);
  if (!Number.isFinite(n)) return { state: 'malformed', value: null };
  return { state: 'present', value: n };
}

function normDeg(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const ENG_UG_ALIASES = new Set(['be', 'btech', 'bs', 'b e', 'b tech', 'b s']);
const ENG_PG_ALIASES = new Set(['me', 'mtech', 'ms', 'm e', 'm tech', 'm s']);
const ENG_INTEGRATED_ALIASES = new Set([
  'integrated mtech',
  'mtech (integrated)',
  'integrated me',
  'me (integrated)',
  'bs-ms',
]);
const MGMT_PG_ALIASES = new Set(['mba', 'pgdm', 'ca', 'icwa', 'cma', 'mcom', 'm com']);
const NON_MASTER_EQUIV_ALIASES = new Set(['pgdm', 'ca', 'icwa', 'cma']);
const DESIGN_UG_ALIASES = new Set(['bdes', 'barch', 'bfa', 'be', 'btech']);
const DESIGN_PG_ALIASES = new Set(['mdes', 'march', 'mfa', 'me', 'mtech']);
const PHARM_UG_ALIASES = new Set(['bpharm', 'bpharmacy', 'b pharm']);
const PHARM_PG_ALIASES = new Set(['mpharm', 'mpharmacy', 'm pharm', 'pharmd']);
const MCA_PG_ALIASES = new Set(['mca', 'me', 'mtech', 'ms']);
const ARCH_UG_ALIASES = new Set(['barch', 'b arch']);
const ARCH_PG_ALIASES = new Set(['march', 'm arch']);
const FIRST_CLASS_LABELS = new Set(['first class', 'distinction', 'first class with distinction']);

const RECOGNIZED_ACADEMIC_ORGS = new Set([
  'University',
  'College',
  'Accredited Research Institution',
]);
const RECOGNIZED_UGC_ASSOC_ORGS = new Set([
  'University',
  'College',
  'Accredited Research Institution',
  'Industry',
]);

function makeCriterion({
  key,
  framework,
  route,
  source,
  label,
  actual,
  needed,
  units = '',
  evidenceOrigin = 'application',
  pass,
  required = true,
  shortfall = null,
  explanation = '',
  missingProof = null,
}) {
  return {
    key,
    framework,
    route,
    source,
    label,
    actual,
    needed,
    units,
    evidenceOrigin,
    pass, // true | false | null (Review)
    required,
    shortfall,
    explanation,
    missingProof,
  };
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

// Compute merged UTC-day intervals strictly clipped to [clipFrom, cutoffUtc].
// Uses half-open day ranges so adjacent intervals merge seamlessly without double counting.
function computeMergedDays(entries, { filterFn, clipFromUtc = null, cutoffUtc, phdPursuingPeriod = null }) {
  const validIntervals = [];
  let hasMissingOrMalformed = false;
  let hasAmbiguousYearOnly = false;
  let hasPhdOverlapUnverified = false;

  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    if (filterFn && !filterFn(e)) continue;

    if (isYearOnly(e.from) || (!e.current && isYearOnly(e.to))) {
      hasAmbiguousYearOnly = true;
      continue;
    }

    const rawFrom = parseStrictIsoDate(e.from);
    const rawTo = e.current || e.to === '' || e.to === null || e.to === undefined
      ? cutoffUtc
      : parseStrictIsoDate(e.to);

    if (!rawFrom || !rawTo) {
      hasMissingOrMalformed = true;
      continue;
    }

    let s = rawFrom;
    let t = rawTo > cutoffUtc ? cutoffUtc : rawTo;
    if (clipFromUtc && s < clipFromUtc) s = clipFromUtc;
    if (t <= s) continue;

    if (phdPursuingPeriod && !e.ugc311Verified && !e.leaveExcluded) {
      const ovStart = s > phdPursuingPeriod.start ? s : phdPursuingPeriod.start;
      const ovEnd = t < phdPursuingPeriod.end ? t : phdPursuingPeriod.end;
      if (ovEnd > ovStart) {
        hasPhdOverlapUnverified = true;
      }
    }

    validIntervals.push([s.getTime(), t.getTime()]);
  }

  validIntervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, t] of validIntervals) {
    if (!merged.length) merged.push([s, t]);
    else if (s <= merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], t);
    } else {
      merged.push([s, t]);
    }
  }

  let totalDays = 0;
  for (const [s, t] of merged) {
    totalDays += Math.round((t - s) / DAY_MS);
  }

  return {
    totalDays,
    yearsDisplay: round1(totalDays / 365.25),
    earliestStart: merged.length ? new Date(merged[0][0]) : null,
    merged,
    hasMissingOrMalformed,
    hasAmbiguousYearOnly,
    hasPhdOverlapUnverified,
  };
}

// Compute days required for `nYears` starting from `refDateUtc` (calendar-exact anniversary!).
// If no reference date exists, fall back to standard calendar days (leap-aware ~365.25 rounded floor).
function requiredDaysForYears(nYears, refDateUtc = null) {
  if (refDateUtc) {
    return daysBetween(refDateUtc, addYearsUtc(refDateUtc, nYears));
  }
  return Math.floor(nYears * 365.25);
}

function evaluateGroupAnd(criteria) {
  const mandatory = criteria.filter((c) => c.required);
  if (mandatory.some((c) => c.pass === false)) return FRAMEWORK_STATUS.NOT_ELIGIBLE;
  if (mandatory.every((c) => c.pass === true)) return FRAMEWORK_STATUS.ELIGIBLE;
  return FRAMEWORK_STATUS.REVIEW;
}

function resolveOrRoutes(routes) {
  const passing = routes.find((r) => r.status === FRAMEWORK_STATUS.ELIGIBLE);
  if (passing) {
    return {
      status: FRAMEWORK_STATUS.ELIGIBLE,
      selectedRoute: passing.id,
      // Do not include failures from unused alternatives in a passing result
      activeCriteria: passing.criteria,
      allRoutes: routes,
    };
  }
  if (routes.length > 0 && routes.every((r) => r.status === FRAMEWORK_STATUS.NOT_ELIGIBLE)) {
    return {
      status: FRAMEWORK_STATUS.NOT_ELIGIBLE,
      selectedRoute: routes[0].id,
      activeCriteria: routes.flatMap((r) => r.criteria),
      allRoutes: routes,
    };
  }
  return {
    status: FRAMEWORK_STATUS.REVIEW,
    selectedRoute: routes.find((r) => r.status === FRAMEWORK_STATUS.REVIEW)?.id || routes[0]?.id || '',
    activeCriteria: routes.flatMap((r) => r.criteria),
    allRoutes: routes,
  };
}

function evaluatePgRelaxation(rawApp, evidence) {
  const edu = rawApp?.education || {};
  const pgPctInfo = inspectNumber(edu?.pg?.percentage);
  const ordinaryMin = POLICY_RULES.ugc.ordinaryPgPercent;
  const relaxedMin = POLICY_RULES.ugc.relaxedPgPercent;

  if (pgPctInfo.state === 'missing') {
    return {
      pass: null,
      actual: null,
      needed: ordinaryMin,
      shortfall: null,
      origin: 'education.pg.percentage',
      missingProof: 'Master’s degree marksheet / percentage',
      explanation: 'Master’s degree percentage is missing and must be verified.',
    };
  }
  if (pgPctInfo.state === 'malformed') {
    return {
      pass: null,
      actual: String(edu?.pg?.percentage),
      needed: ordinaryMin,
      shortfall: null,
      origin: 'education.pg.percentage',
      missingProof: 'Valid numeric Master’s degree percentage',
      explanation: 'Master’s degree percentage is malformed and cannot be compared.',
    };
  }

  const pct = pgPctInfo.value;
  if (pct >= ordinaryMin) {
    return {
      pass: true,
      actual: pct,
      needed: ordinaryMin,
      shortfall: 0,
      origin: 'education.pg.percentage',
      explanation: `Master’s marks (${pct}%) meet the ordinary ${ordinaryMin}% requirement. Relaxation evidence is not required.`,
    };
  }

  const category = String(rawApp?.personal?.category ?? '').trim();
  const isRelaxCat =
    ['SC', 'ST', 'OBC', 'OBC-NCL'].includes(category) ||
    Boolean(evidence?.disabilityEligible) ||
    Boolean(evidence?.relaxationCategoryEligible);
  const phdAwarded = edu?.phd?.status === 'Awarded';
  const pgYearInfo = inspectNumber(edu?.pg?.year);
  const pgDate = parseStrictIsoDate(edu?.pg?.awardDate || edu?.pg?.passingDate);
  const pre1991Cutoff = parseStrictIsoDate(POLICY_RULES.ugc.phdPre1991CutoffDate);
  const pre1991Eligible =
    phdAwarded &&
    ((pgDate && pgDate < pre1991Cutoff) ||
      (!pgDate && pgYearInfo.state === 'present' && pgYearInfo.value < 1991));
  const pre1991BoundaryYear =
    phdAwarded && !pgDate && pgYearInfo.state === 'present' && pgYearInfo.value === 1991;

  if (pct >= relaxedMin && (isRelaxCat || pre1991Eligible || pre1991BoundaryYear)) {
    if (evidence?.relaxationVerified === true && !pre1991BoundaryYear) {
      return {
        pass: true,
        actual: pct,
        needed: relaxedMin,
        shortfall: 0,
        origin: pre1991Eligible ? 'education.pg.year + phd' : 'personal.category + evidence',
        explanation: `Master’s marks (${pct}%) meet the verified 5-percentage-point relaxation threshold (${relaxedMin}%).`,
      };
    }
    if (evidence?.relaxationVerified === false) {
      return {
        pass: false,
        actual: pct,
        needed: ordinaryMin,
        shortfall: round1(ordinaryMin - pct),
        origin: 'personal.category + evidence',
        explanation: `Relaxation could not be verified. Master’s marks (${pct}%) fall below the ordinary ${ordinaryMin}% requirement by ${round1(ordinaryMin - pct)} percentage points.`,
      };
    }
    return {
      pass: null,
      actual: pct,
      needed: relaxedMin,
      shortfall: null,
      origin: pre1991BoundaryYear ? 'education.pg.year' : 'personal.category',
      missingProof: pre1991BoundaryYear
        ? 'Exact Master’s degree date (before 19 September 1991)'
        : 'Verified category / non-creamy layer / disability relaxation certificate',
      explanation: `Master’s marks (${pct}%) are between ${relaxedMin}% and ${ordinaryMin}%. Relaxation eligibility requires verified proof before assigning a final outcome.`,
    };
  }

  return {
    pass: false,
    actual: pct,
    needed: isRelaxCat || pre1991Eligible ? relaxedMin : ordinaryMin,
    shortfall: round1((isRelaxCat || pre1991Eligible ? relaxedMin : ordinaryMin) - pct),
    origin: 'education.pg.percentage',
    explanation: `Master’s marks (${pct}%) are below the required ${
      isRelaxCat || pre1991Eligible ? relaxedMin : ordinaryMin
    }% threshold.`,
  };
}

function inspectDistinctPublications(rawApp, evidence) {
  const pub = rawApp?.publications && typeof rawApp.publications === 'object' ? rawApp.publications : {};
  const j = pub.journal && typeof pub.journal === 'object' ? pub.journal : {};

  const uInfo = inspectNumber(pub.uniqueQualifyingJournals);
  if (uInfo.state === 'malformed') {
    return { state: 'malformed', value: null, origin: 'publications.uniqueQualifyingJournals' };
  }
  if (uInfo.state === 'present') {
    return {
      state: 'exact',
      value: Math.floor(uInfo.value),
      raw: uInfo.value,
      origin: 'publications.uniqueQualifyingJournals',
      journalEvidenceVerified: evidence?.qualifyingJournalEvidence,
    };
  }

  const scopus = inspectNumber(j.scopus);
  const wos = inspectNumber(j.wos);
  const ugc = inspectNumber(j.ugc);
  const presentParts = [scopus, wos, ugc].filter((x) => x.state === 'present');
  const malformedParts = [scopus, wos, ugc].filter((x) => x.state === 'malformed');

  if (malformedParts.length > 0) {
    return { state: 'malformed', value: null, origin: 'publications.journal' };
  }
  if (presentParts.length === 0) {
    return { state: 'missing', value: null, origin: 'publications' };
  }

  const positive = presentParts.filter((x) => x.value > 0);
  if (positive.length <= 1) {
    const val = positive.length === 1 ? Math.floor(positive[0].value) : 0;
    return {
      state: 'exact',
      value: val,
      origin: 'publications.journal',
      journalEvidenceVerified: evidence?.qualifyingJournalEvidence,
    };
  }

  // Multiple index counts supplied without distinct total -> cannot sum blindly!
  return {
    state: 'ambiguous_overlap',
    minPossible: Math.floor(Math.max(...positive.map((x) => x.value))),
    maxPossible: Math.floor(positive.reduce((s, x) => s + x.value, 0)),
    origin: 'publications.journal',
    journalEvidenceVerified: evidence?.qualifyingJournalEvidence,
  };
}

function evaluatePublicationCount({
  key,
  framework,
  route,
  source,
  label,
  needed,
  rawApp,
  evidence,
  overrideCount = undefined,
}) {
  if (overrideCount !== undefined) {
    const info = inspectNumber(overrideCount);
    if (info.state === 'present') {
      const count = Math.floor(info.value);
      const pass = count >= needed;
      return makeCriterion({
        key,
        framework,
        route,
        source,
        label,
        actual: count,
        needed,
        units: 'papers',
        evidenceOrigin: 'verified-appointment-evidence',
        pass,
        shortfall: pass ? 0 : needed - count,
        explanation: pass
          ? `${count} qualifying papers verified against the ${needed}-paper requirement.`
          : `${count} qualifying papers recorded, ${needed} required. Shortfall of ${needed - count}.`,
      });
    }
  }

  const dist = inspectDistinctPublications(rawApp, evidence);
  if (dist.state === 'missing') {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: null,
      needed,
      units: 'papers',
      evidenceOrigin: dist.origin,
      pass: null,
      missingProof: 'Distinct list of qualifying peer-reviewed / indexed journal publications',
      explanation: 'Publication data is missing and cannot be verified.',
    });
  }
  if (dist.state === 'malformed') {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: 'Invalid value',
      needed,
      units: 'papers',
      evidenceOrigin: dist.origin,
      pass: null,
      missingProof: 'Valid numeric publication counts',
      explanation: 'Publication count is malformed and cannot be compared.',
    });
  }
  if (dist.state === 'ambiguous_overlap') {
    if (dist.minPossible >= needed) {
      return makeCriterion({
        key,
        framework,
        route,
        source,
        label,
        actual: `≥${dist.minPossible} (overlap unspecified)`,
        needed,
        units: 'papers',
        evidenceOrigin: dist.origin,
        pass: evidence?.qualifyingJournalEvidence === false ? false : true,
        shortfall: 0,
        explanation: `At least ${dist.minPossible} distinct papers exist in a single index, meeting the ${needed}-paper requirement.`,
      });
    }
    if (dist.maxPossible < needed) {
      return makeCriterion({
        key,
        framework,
        route,
        source,
        label,
        actual: `≤${dist.maxPossible}`,
        needed,
        units: 'papers',
        evidenceOrigin: dist.origin,
        pass: false,
        shortfall: needed - dist.maxPossible,
        explanation: `Even before deduplication, at most ${dist.maxPossible} qualifying papers are listed against ${needed} required.`,
      });
    }
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: `${dist.minPossible}–${dist.maxPossible} (overlap unverified)`,
      needed,
      units: 'papers',
      evidenceOrigin: dist.origin,
      pass: null,
      missingProof: 'Deduplicated qualifying journal paper list',
      explanation:
        'Multiple index counts are recorded without a deduplicated total. Confirm distinct qualifying papers before deciding.',
    });
  }

  const count = dist.value;
  if (dist.journalEvidenceVerified === false) {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: count,
      needed,
      units: 'papers',
      evidenceOrigin: dist.origin,
      pass: false,
      shortfall: count < needed ? needed - count : null,
      explanation: 'Submitted journal evidence was not verified as qualifying under this framework.',
    });
  }

  const pass = count >= needed;
  return makeCriterion({
    key,
    framework,
    route,
    source,
    label,
    actual: count,
    needed,
    units: 'papers',
    evidenceOrigin: dist.origin,
    pass,
    shortfall: pass ? 0 : needed - count,
    explanation: pass
      ? `${count} distinct qualifying papers recorded, meeting the ${needed}-paper requirement.`
      : `${count} qualifying publications recorded, ${needed} required. Shortfall of ${needed - count}.`,
  });
}

function evaluatePhdAwarded({ key, framework, route, source, rawApp, evidence }) {
  const status = String(rawApp?.education?.phd?.status ?? '').trim();
  const awardDateRaw = rawApp?.education?.phd?.awardDate;

  if (!status) {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label: 'Ph.D. awarded in relevant discipline',
      actual: null,
      needed: 'Awarded',
      evidenceOrigin: 'education.phd.status',
      pass: null,
      missingProof: 'Ph.D. degree or provisional award certificate',
      explanation: 'Ph.D. status is missing from the record.',
    });
  }
  if (status === 'Awarded') {
    if (evidence?.phdAwardVerified === false) {
      return makeCriterion({
        key,
        framework,
        route,
        source,
        label: 'Ph.D. awarded in relevant discipline',
        actual: 'Awarded (unverified)',
        needed: 'Awarded',
        evidenceOrigin: 'education.phd.status',
        pass: false,
        explanation: 'The recorded Ph.D. award could not be verified as meeting requirements.',
      });
    }
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label: 'Ph.D. awarded in relevant discipline',
      actual: awardDateRaw ? `Awarded (${awardDateRaw})` : 'Awarded',
      needed: 'Awarded',
      evidenceOrigin: 'education.phd.status',
      pass: true,
      explanation: 'Awarded Ph.D. recorded.',
    });
  }
  if (status === 'Pursuing') {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label: 'Ph.D. awarded in relevant discipline',
      actual: 'Pursuing',
      needed: 'Awarded',
      evidenceOrigin: 'education.phd.status',
      pass: false,
      explanation: 'The application lists the Ph.D. as pursuing. This check requires an awarded degree.',
    });
  }
  return makeCriterion({
    key,
    framework,
    route,
    source,
    label: 'Ph.D. awarded in relevant discipline',
    actual: status,
    needed: 'Awarded',
    evidenceOrigin: 'education.phd.status',
    pass: false,
    explanation: `Ph.D. status is "${status}". An awarded Ph.D. is required.`,
  });
}

function hasFirstClass(levelObj, evidenceOverride) {
  if (evidenceOverride === true) return { pass: true, actual: 'Verified First Class equivalent' };
  if (evidenceOverride === false) return { pass: false, actual: levelObj?.class || 'Not equivalent' };
  const cls = String(levelObj?.class ?? '').trim().toLowerCase();
  if (!cls) return { pass: null, actual: null };
  if (FIRST_CLASS_LABELS.has(cls)) return { pass: true, actual: levelObj.class };
  return { pass: false, actual: levelObj.class };
}

function evaluateAicteFirstClass({ key, route, source, rawApp, evidence, requireAtLeastOne = true }) {
  const ug = rawApp?.education?.ug || {};
  const pg = rawApp?.education?.pg || {};
  const ugFc = hasFirstClass(ug, evidence?.ugFirstClassEquivalent);
  const pgFc = hasFirstClass(pg, evidence?.pgFirstClassEquivalent);

  const label = requireAtLeastOne
    ? 'First Class or equivalent at Bachelor’s or Master’s level'
    : 'First Class or equivalent in qualifying degree';

  if (ugFc.pass === true || pgFc.pass === true) {
    return makeCriterion({
      key,
      route,
      framework: 'AICTE',
      source,
      label,
      actual: `UG: ${ugFc.actual || '—'} · PG: ${pgFc.actual || '—'}`,
      needed: 'First Class or equivalent',
      evidenceOrigin: 'education.ug.class / education.pg.class',
      pass: true,
      explanation: 'First Class or verified equivalent is recorded in at least one qualifying degree.',
    });
  }
  if (ugFc.pass === false && pgFc.pass === false) {
    return makeCriterion({
      key,
      route,
      framework: 'AICTE',
      source,
      label,
      actual: `UG: ${ugFc.actual} · PG: ${pgFc.actual}`,
      needed: 'First Class or equivalent',
      evidenceOrigin: 'education.ug.class / education.pg.class',
      pass: false,
      explanation: 'Neither the Bachelor’s nor Master’s degree lists First Class or verified equivalent. No percentage threshold was invented.',
    });
  }
  return makeCriterion({
    key,
    route,
    framework: 'AICTE',
    source,
    label,
    actual: `UG: ${ugFc.actual || 'Missing'} · PG: ${pgFc.actual || 'Missing'}`,
    needed: 'First Class or equivalent',
    evidenceOrigin: 'education.ug.class / education.pg.class',
    pass: null,
    missingProof: 'Degree class or university equivalence certificate for First Class',
    explanation: 'Degree classification is incomplete or equivalence is unverified. Confirm First Class or recognized equivalent.',
  });
}

function evaluateExperienceThreshold({
  key,
  framework,
  route,
  source,
  label,
  neededYears,
  entries,
  filterFn,
  clipFromUtc = null,
  cutoffUtc,
  phdPursuingPeriod = null,
  evidenceOrigin = 'experience[]',
  precomputedTotalYears = null,
}) {
  if (!Array.isArray(entries)) {
    if (precomputedTotalYears !== null && Number.isFinite(precomputedTotalYears)) {
      return makeCriterion({
        key,
        framework,
        route,
        source,
        label,
        actual: `${precomputedTotalYears} yrs (rounded summary)`,
        needed: `${neededYears} yrs`,
        units: 'years',
        evidenceOrigin: 'summary-only',
        pass: null,
        missingProof: 'Appointment letters with exact start and end dates',
        explanation: 'Only a rounded experience total is available. Exact employment dates are required to confirm this threshold.',
      });
    }
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: null,
      needed: `${neededYears} yrs`,
      units: 'years',
      evidenceOrigin,
      pass: null,
      missingProof: 'Employment records with start and end dates',
      explanation: 'The record does not contain enough information to verify qualifying experience.',
    });
  }

  const res = computeMergedDays(entries, {
    filterFn,
    clipFromUtc,
    cutoffUtc,
    phdPursuingPeriod,
  });

  const reqDays = requiredDaysForYears(neededYears, clipFromUtc);
  const meets = res.totalDays >= reqDays;

  if (entries.length === 0) {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: 0,
      needed: neededYears,
      units: 'years',
      evidenceOrigin,
      pass: false,
      shortfall: neededYears,
      explanation: `0 qualifying years recorded against ${neededYears} years required, a shortfall of ${neededYears} years.`,
    });
  }

  if (res.hasPhdOverlapUnverified && meets) {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: res.yearsDisplay,
      needed: neededYears,
      units: 'years',
      evidenceOrigin,
      pass: null,
      missingProof: 'UGC §3.11 verification for service concurrent with Ph.D. study',
      explanation: `Service overlaps a pursuing Ph.D. period (${res.yearsDisplay} yrs before exclusion). Verify UGC §3.11 eligibility before counting.`,
    });
  }

  if ((res.hasMissingOrMalformed || res.hasAmbiguousYearOnly) && !meets) {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: res.yearsDisplay,
      needed: neededYears,
      units: 'years',
      evidenceOrigin,
      pass: null,
      missingProof: 'Exact start/end dates for all qualifying appointments',
      explanation: 'One or more employment entries have missing or year-only dates. Confirm exact dates before assigning a failure.',
    });
  }

  if (meets) {
    return makeCriterion({
      key,
      framework,
      route,
      source,
      label,
      actual: res.yearsDisplay,
      needed: neededYears,
      units: 'years',
      evidenceOrigin,
      pass: true,
      shortfall: 0,
      explanation: `The record shows ${res.yearsDisplay} qualifying years (${res.totalDays} days), meeting the ${neededYears}-year requirement.`,
    });
  }

  const shortfallDays = reqDays - res.totalDays;
  const shortfallYears = round1(shortfallDays / 365.25);
  const needsDayPrecision = res.yearsDisplay >= neededYears;
  return makeCriterion({
    key,
    framework,
    route,
    source,
    label,
    actual: needsDayPrecision
      ? `${(res.totalDays / 365.25).toFixed(2)} yrs (${res.totalDays} days)`
      : res.yearsDisplay,
    needed: neededYears,
    units: 'years',
    evidenceOrigin,
    pass: false,
    shortfall: shortfallYears > 0 ? shortfallYears : 0.1,
    explanation: needsDayPrecision
      ? `The record shows ${res.totalDays} qualifying days (${(res.totalDays / 365.25).toFixed(2)} yrs). The requirement is ${reqDays} days (${neededYears} years), a shortfall of ${shortfallDays} ${shortfallDays === 1 ? 'day' : 'days'}.`
      : `The record shows ${res.yearsDisplay} qualifying years. The requirement is ${neededYears} years, a shortfall of ${shortfallYears > 0 ? shortfallYears : '<0.1'} years.`,
  });
}

// ---------- UGC Framework Routes ----------
function evaluateUgcFramework(rawApp, mapping, cutoffUtc, evidence) {
  const post = mapping.post;
  const edu = rawApp?.education || {};
  const exp = Array.isArray(rawApp?.experience) ? rawApp.experience : null;

  if (post === 'Assistant Professor') {
    // Route A: PG >= 55% (relaxed where verified) + NET/CSIR-NET/valid SET/SLET or verified Ph.D. exemption
    const pgCheck = evaluatePgRelaxation(rawApp, evidence);
    const pgCrit = makeCriterion({
      key: 'UGC.assistant.pgPct',
      framework: 'UGC',
      route: 'UGC.AP.A',
      source: 'UGC 2018 §§3.4–3.6, 4.1 I(A)',
      label: `Master’s degree with ≥${pgCheck.needed}% marks`,
      actual: pgCheck.actual,
      needed: pgCheck.needed,
      units: '%',
      evidenceOrigin: pgCheck.origin,
      pass: pgCheck.pass,
      shortfall: pgCheck.shortfall,
      missingProof: pgCheck.missingProof,
      explanation: pgCheck.explanation,
    });

    const netRaw = String(edu?.netSet?.status ?? '').trim();
    const phdStatus = String(edu?.phd?.status ?? '').trim();
    let netCrit;

    if (evidence?.noNetConductedVerified === true) {
      netCrit = makeCriterion({
        key: 'UGC.assistant.netOrExemption',
        framework: 'UGC',
        route: 'UGC.AP.A',
        source: 'UGC 2018 §3.3, §4.1 I(A)',
        label: 'NET / SET / SLET or permitted Ph.D. exemption',
        actual: 'Discipline exempt (no test conducted)',
        needed: 'NET/SET/SLET or verified exemption',
        evidenceOrigin: 'evidence.noNetConductedVerified',
        pass: true,
        explanation: 'Verified exemption: qualifying national test is not conducted in this discipline.',
      });
    } else if (netRaw === 'NET' || netRaw === 'CSIR-NET') {
      netCrit = makeCriterion({
        key: 'UGC.assistant.netOrExemption',
        framework: 'UGC',
        route: 'UGC.AP.A',
        source: 'UGC 2018 §4.1 I(A)',
        label: 'NET / SET / SLET or permitted Ph.D. exemption',
        actual: netRaw,
        needed: 'NET/SET/SLET or verified exemption',
        evidenceOrigin: 'education.netSet.status',
        pass: true,
        explanation: `${netRaw} qualification recorded.`,
      });
    } else if (netRaw === 'SET' || netRaw === 'SLET') {
      if (evidence?.setJurisdictionValid === true) {
        netCrit = makeCriterion({
          key: 'UGC.assistant.netOrExemption',
          framework: 'UGC',
          route: 'UGC.AP.A',
          source: 'UGC 2018 §4.1 I(A)',
          label: 'NET / SET / SLET or permitted Ph.D. exemption',
          actual: `${netRaw} (jurisdiction verified)`,
          needed: 'NET/SET/SLET or verified exemption',
          evidenceOrigin: 'education.netSet.status + evidence',
          pass: true,
          explanation: `Accredited ${netRaw} verified within valid jurisdiction.`,
        });
      } else if (evidence?.setJurisdictionValid === false) {
        netCrit = makeCriterion({
          key: 'UGC.assistant.netOrExemption',
          framework: 'UGC',
          route: 'UGC.AP.A',
          source: 'UGC 2018 §4.1 I(A)',
          label: 'NET / SET / SLET or permitted Ph.D. exemption',
          actual: `${netRaw} (invalid jurisdiction)`,
          needed: 'NET/SET/SLET or verified exemption',
          evidenceOrigin: 'education.netSet.status + evidence',
          pass: false,
          explanation: `Recorded ${netRaw} is not accredited for this jurisdiction.`,
        });
      } else {
        netCrit = makeCriterion({
          key: 'UGC.assistant.netOrExemption',
          framework: 'UGC',
          route: 'UGC.AP.A',
          source: 'UGC 2018 §4.1 I(A)',
          label: 'NET / SET / SLET or permitted Ph.D. exemption',
          actual: `${netRaw} (jurisdiction unverified)`,
          needed: 'NET/SET/SLET or verified exemption',
          evidenceOrigin: 'education.netSet.status',
          pass: null,
          missingProof: 'Accreditation and valid jurisdiction certificate for SET/SLET',
          explanation: `${netRaw} is recorded, but valid accreditation/state jurisdiction must be verified.`,
        });
      }
    } else if (phdStatus === 'Awarded') {
      if (evidence?.phdExemptionVerified === true) {
        netCrit = makeCriterion({
          key: 'UGC.assistant.netOrExemption',
          framework: 'UGC',
          route: 'UGC.AP.A',
          source: 'UGC 2018 §3.10, §4.1 I(A)',
          label: 'NET / SET / SLET or permitted Ph.D. exemption',
          actual: 'Awarded Ph.D. (exemption certified)',
          needed: 'NET/SET/SLET or verified exemption',
          evidenceOrigin: 'education.phd + evidence.phdExemptionVerified',
          pass: true,
          explanation: 'Verified Ph.D. exemption certification recorded under applicable UGC standards.',
        });
      } else if (evidence?.phdExemptionVerified === false) {
        netCrit = makeCriterion({
          key: 'UGC.assistant.netOrExemption',
          framework: 'UGC',
          route: 'UGC.AP.A',
          source: 'UGC 2018 §3.10, §4.1 I(A)',
          label: 'NET / SET / SLET or permitted Ph.D. exemption',
          actual: 'Awarded Ph.D. (exemption denied)',
          needed: 'NET/SET/SLET or verified exemption',
          evidenceOrigin: 'education.phd + evidence.phdExemptionVerified',
          pass: false,
          explanation: 'The awarded Ph.D. did not satisfy the required exemption certification criteria.',
        });
      } else {
        netCrit = makeCriterion({
          key: 'UGC.assistant.netOrExemption',
          framework: 'UGC',
          route: 'UGC.AP.A',
          source: 'UGC 2018 §3.10, §4.1 I(A)',
          label: 'NET / SET / SLET or permitted Ph.D. exemption',
          actual: 'Awarded Ph.D. (exemption unverified)',
          needed: 'NET/SET/SLET or verified exemption',
          evidenceOrigin: 'education.phd.status',
          pass: null,
          missingProof:
            'Verify Ph.D. exemption certificate (regular mode, two external examiners, open viva, two papers incl. one refereed, and two presentations if registered before 11 July 2009) or ask candidate for NET/SET/SLET certificate.',
          explanation: 'An awarded Ph.D. is recorded without verified exemption certification. Confirm compliance under applicable UGC standards.',
        });
      }
    } else if (phdStatus === 'Pursuing') {
      netCrit = makeCriterion({
        key: 'UGC.assistant.netOrExemption',
        framework: 'UGC',
        route: 'UGC.AP.A',
        source: 'UGC 2018 §4.1 I(A)',
        label: 'NET / SET / SLET or permitted Ph.D. exemption',
        actual: `${netRaw || 'None'} · Ph.D. pursuing`,
        needed: 'NET/SET/SLET or verified exemption',
        evidenceOrigin: 'education.netSet.status + education.phd.status',
        pass: false,
        explanation:
          'No qualifying examination is recorded and the Ph.D. is still in progress. A pursuing degree alone never establishes a Ph.D. exemption.',
      });
    } else {
      netCrit = makeCriterion({
        key: 'UGC.assistant.netOrExemption',
        framework: 'UGC',
        route: 'UGC.AP.A',
        source: 'UGC 2018 §4.1 I(A)',
        label: 'NET / SET / SLET or permitted Ph.D. exemption',
        actual: netRaw || 'Missing',
        needed: 'NET/SET/SLET or verified exemption',
        evidenceOrigin: 'education.netSet.status',
        pass: netRaw === 'None' ? false : null,
        missingProof: netRaw ? null : 'NET/SET/SLET certificate or exemption proof',
        explanation:
          netRaw === 'None'
            ? 'No NET/SET/SLET qualification or awarded Ph.D. exemption is recorded.'
            : 'Qualifying examination data is missing from the record.',
      });
    }

    const routeACriteria = [pgCrit, netCrit];
    const routeA = {
      id: 'UGC.AP.A',
      status: evaluateGroupAnd(routeACriteria),
      criteria: routeACriteria,
    };

    // Route B: Independently check foreign Ph.D. from top 500 ranked institution (QS/THE/ARWU)
    let foreignPass = false;
    let foreignActual = 'Not documented';
    let foreignExp = 'No qualifying top-500 foreign Ph.D. (QS/THE/ARWU) is documented on this record.';
    let foreignMissing = null;
    if (evidence?.foreignTop500Phd === true && phdStatus === 'Awarded') {
      foreignPass = true;
      foreignActual = `Awarded Ph.D. (top-500 ${evidence.foreignRanker || 'QS/THE/ARWU'})`;
      foreignExp = 'Verified foreign Ph.D. from an institution ranked in the top 500 by QS, THE, or ARWU.';
    } else if (evidence?.foreignTop500Phd === 'pending' && phdStatus === 'Awarded') {
      foreignPass = null;
      foreignActual = 'Foreign Ph.D. ranking pending verification';
      foreignMissing = 'Ranking evidence from QS, THE, or ARWU (top 500 at any time)';
      foreignExp = 'Foreign Ph.D. claimed; top-500 ranking evidence requires verification.';
    }

    const routeBCriteria = [
      makeCriterion({
        key: 'UGC.assistant.foreignPhd',
        framework: 'UGC',
        route: 'UGC.AP.B',
        source: 'UGC 2018 §4.1 I(B)',
        label: 'Foreign Ph.D. from top-500 ranked university (QS / THE / ARWU)',
        actual: foreignActual,
        needed: 'Awarded top-500 foreign Ph.D.',
        evidenceOrigin: 'evidence.foreignTop500Phd',
        pass: foreignPass,
        missingProof: foreignMissing,
        explanation: foreignExp,
      }),
    ];
    const routeB = {
      id: 'UGC.AP.B',
      status: evaluateGroupAnd(routeBCriteria),
      criteria: routeBCriteria,
    };

    return resolveOrRoutes([routeA, routeB]);
  }

  if (post === 'Associate Professor') {
    const pgCheck = evaluatePgRelaxation(rawApp, evidence);
    const goodRecordPass =
      evidence?.goodAcademicRecord === true
        ? true
        : evidence?.goodAcademicRecord === false
          ? false
          : null;

    const criteria = [
      makeCriterion({
        key: 'UGC.associate.goodRecord',
        framework: 'UGC',
        route: 'UGC.ASSOC.A',
        source: 'UGC 2018 §4.1 II',
        label: 'Good academic record',
        actual:
          goodRecordPass === true
            ? 'Verified'
            : goodRecordPass === false
              ? 'Not met'
              : 'Not verified',
        needed: 'Good academic record',
        evidenceOrigin: 'evidence.goodAcademicRecord',
        pass: goodRecordPass,
        missingProof: goodRecordPass === null ? 'University verification of good academic record' : null,
        explanation:
          goodRecordPass === true
            ? 'Good academic record verified.'
            : goodRecordPass === false
              ? 'Good academic record requirement was marked not met.'
              : 'Good academic record requires reviewer confirmation.',
      }),
      evaluatePhdAwarded({
        key: 'UGC.associate.phd',
        framework: 'UGC',
        route: 'UGC.ASSOC.A',
        source: 'UGC 2018 §4.1 II',
        rawApp,
        evidence,
      }),
      makeCriterion({
        key: 'UGC.associate.pgPct',
        framework: 'UGC',
        route: 'UGC.ASSOC.A',
        source: 'UGC 2018 §§3.4–3.6, 4.1 II',
        label: `Master’s degree with ≥${pgCheck.needed}% marks`,
        actual: pgCheck.actual,
        needed: pgCheck.needed,
        units: '%',
        evidenceOrigin: pgCheck.origin,
        pass: pgCheck.pass,
        shortfall: pgCheck.shortfall,
        missingProof: pgCheck.missingProof,
        explanation: pgCheck.explanation,
      }),
      evaluateExperienceThreshold({
        key: 'UGC.associate.experience',
        framework: 'UGC',
        route: 'UGC.ASSOC.A',
        source: 'UGC 2018 §§3.11, 4.1 II',
        label: '≥8 years teaching/research experience (Assistant Prof. equivalent)',
        neededYears: POLICY_RULES.ugc.associateProfessor.minYears,
        entries: exp,
        filterFn: (e) =>
          (e.type === 'Teaching' || e.type === 'Research' || e.type === 'Industry') &&
          RECOGNIZED_UGC_ASSOC_ORGS.has(e.orgType),
        cutoffUtc,
        phdPursuingPeriod: evidence?.phdPursuingPeriod || null,
      }),
      evaluatePublicationCount({
        key: 'UGC.associate.publications',
        framework: 'UGC',
        route: 'UGC.ASSOC.A',
        source: 'UGC 2018 §4.1 II',
        label: '≥7 distinct peer-reviewed or UGC-listed journal publications',
        needed: POLICY_RULES.ugc.associateProfessor.minPublications,
        rawApp,
        evidence,
      }),
    ];

    return {
      status: evaluateGroupAnd(criteria),
      selectedRoute: 'UGC.ASSOC.A',
      activeCriteria: criteria,
      allRoutes: [{ id: 'UGC.ASSOC.A', status: evaluateGroupAnd(criteria), criteria }],
    };
  }

  if (post === 'Professor') {
    const guidedInfo = inspectNumber(evidence?.guidedPhds);
    let guidanceCrit;
    if (evidence?.doctoralGuidanceVerified === true) {
      guidanceCrit = makeCriterion({
        key: 'UGC.professor.doctoralGuidance',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §4.1 III(A)',
        label: 'Successful doctoral guidance',
        actual: guidedInfo.state === 'present' ? `${guidedInfo.value} guided` : 'Verified',
        needed: '≥1 guided Ph.D.',
        evidenceOrigin: 'evidence.doctoralGuidanceVerified',
        pass: true,
        explanation: 'Successful doctoral guidance verified.',
      });
    } else if (guidedInfo.state === 'present') {
      const pass = guidedInfo.value >= 1;
      guidanceCrit = makeCriterion({
        key: 'UGC.professor.doctoralGuidance',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §4.1 III(A)',
        label: 'Successful doctoral guidance',
        actual: guidedInfo.value,
        needed: 1,
        units: 'Ph.D.s',
        evidenceOrigin: 'evidence.guidedPhds',
        pass,
        shortfall: pass ? 0 : 1 - guidedInfo.value,
        explanation: pass
          ? `${guidedInfo.value} successfully guided doctoral scholar(s) recorded.`
          : 'No successfully guided doctoral scholar is recorded on this route.',
      });
    } else {
      guidanceCrit = makeCriterion({
        key: 'UGC.professor.doctoralGuidance',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §4.1 III(A)',
        label: 'Successful doctoral guidance',
        actual: null,
        needed: '≥1 guided Ph.D.',
        evidenceOrigin: 'schema-gap',
        pass: null,
        missingProof: 'Doctoral supervision completion certificate(s)',
        explanation: 'Current form schema does not capture doctoral supervision completion counts. Verify evidence before deciding.',
      });
    }

    const standingPass =
      evidence?.scholarlyStanding === true
        ? true
        : evidence?.scholarlyStanding === false
          ? false
          : null;

    const routeACriteria = [
      evaluatePhdAwarded({
        key: 'UGC.professor.phd',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §4.1 III(A)',
        rawApp,
        evidence,
      }),
      makeCriterion({
        key: 'UGC.professor.scholarlyStanding',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §4.1 III(A)',
        label: 'Documented scholarly standing & active research',
        actual: standingPass === true ? 'Verified' : standingPass === false ? 'Not met' : 'Not verified',
        needed: 'Documented evidence',
        evidenceOrigin: 'evidence.scholarlyStanding',
        pass: standingPass,
        missingProof: standingPass === null ? 'Published work quality and active research review' : null,
        explanation:
          standingPass === true
            ? 'Scholarly standing and quality of published work verified.'
            : standingPass === false
              ? 'Scholarly standing requirement marked not met.'
              : 'Qualitative assessment of published work quality requires reviewer confirmation.',
      }),
      evaluateExperienceThreshold({
        key: 'UGC.professor.experience',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §§3.11, 4.1 III(A)',
        label: '≥10 years teaching or equivalent research experience',
        neededYears: POLICY_RULES.ugc.professor.minYears,
        entries: exp,
        filterFn: (e) =>
          (e.type === 'Teaching' || e.type === 'Research') &&
          RECOGNIZED_ACADEMIC_ORGS.has(e.orgType),
        cutoffUtc,
        phdPursuingPeriod: evidence?.phdPursuingPeriod || null,
      }),
      evaluatePublicationCount({
        key: 'UGC.professor.publications',
        framework: 'UGC',
        route: 'UGC.PROF.A',
        source: 'UGC 2018 §4.1 III(A)',
        label: '≥10 distinct peer-reviewed or UGC-listed journal publications',
        needed: POLICY_RULES.ugc.professor.minPublications,
        rawApp,
        evidence,
      }),
      guidanceCrit,
    ];
    const routeA = {
      id: 'UGC.PROF.A',
      status: evaluateGroupAnd(routeACriteria),
      criteria: routeACriteria,
    };

    // Route B: Outstanding professional (§4.1 III(B)) — evaluated independently!
    const sigContribPass =
      evidence?.outstandingProfessionalVerified === true
        ? true
        : evidence?.outstandingProfessionalVerified === false
          ? false
          : evidence?.significantContribution === true
            ? null // qualitative committee judgment still needed unless explicitly verified
            : evidence?.significantContribution === false
              ? false
              : false;
    const sigActual =
      evidence?.outstandingProfessionalVerified === true
        ? 'Verified significant contribution'
        : evidence?.significantContribution === true
          ? 'Claimed (committee review needed)'
          : 'Not claimed / not met';

    const routeBCriteria = [
      evaluatePhdAwarded({
        key: 'UGC.professor.professionalPhd',
        framework: 'UGC',
        route: 'UGC.PROF.B',
        source: 'UGC 2018 §4.1 III(B)',
        rawApp,
        evidence,
      }),
      evaluateExperienceThreshold({
        key: 'UGC.professor.professionalExperience',
        framework: 'UGC',
        route: 'UGC.PROF.B',
        source: 'UGC 2018 §4.1 III(B)',
        label: '≥10 years experience in qualifying institution or industry',
        neededYears: POLICY_RULES.ugc.professor.minYears,
        entries: exp,
        filterFn: (e) => RECOGNIZED_UGC_ASSOC_ORGS.has(e.orgType),
        cutoffUtc,
      }),
      makeCriterion({
        key: 'UGC.professor.significantContribution',
        framework: 'UGC',
        route: 'UGC.PROF.B',
        source: 'UGC 2018 §4.1 III(B)',
        label: 'Outstanding professional with significant documented contribution',
        actual: sigActual,
        needed: 'Committee-verified significant contribution',
        evidenceOrigin: 'evidence.outstandingProfessionalVerified',
        pass: sigContribPass,
        missingProof:
          sigContribPass === null ? 'Selection committee assessment of significant contribution' : null,
        explanation:
          sigContribPass === true
            ? 'Outstanding professional contribution verified under §4.1 III(B).'
            : sigContribPass === null
              ? 'Qualitative judgment under §4.1 III(B) requires reviewer/committee assessment.'
              : 'No verified outstanding professional contribution is documented.',
      }),
    ];
    const routeB = {
      id: 'UGC.PROF.B',
      status: evaluateGroupAnd(routeBCriteria),
      criteria: routeBCriteria,
    };

    return resolveOrRoutes([routeA, routeB]);
  }

  return {
    status: FRAMEWORK_STATUS.REVIEW,
    selectedRoute: '',
    activeCriteria: [],
    allRoutes: [],
  };
}

// ---------- AICTE Framework Routes ----------
function evaluateAicteFramework(rawApp, mapping, cutoffUtc, evidence) {
  const post = mapping.post;
  const programmeType = mapping.programmeType;
  const edu = rawApp?.education || {};
  const exp = Array.isArray(rawApp?.experience) ? rawApp.experience : null;

  if (post === 'Assistant Professor') {
    if (programmeType === 'engineering') {
      const ugDeg = normDeg(edu?.ug?.degree);
      const pgDeg = normDeg(edu?.pg?.degree);
      const isIntegrated = ENG_INTEGRATED_ALIASES.has(pgDeg) || evidence?.integratedMTech === true;
      const degPass = isIntegrated
        ? true
        : ugDeg && pgDeg
          ? ENG_UG_ALIASES.has(ugDeg) && ENG_PG_ALIASES.has(pgDeg)
          : !ugDeg || !pgDeg
            ? null
            : false;

      const degActual = isIntegrated
        ? edu?.pg?.degree || 'Integrated M.Tech.'
        : `UG: ${edu?.ug?.degree || 'Missing'} · PG: ${edu?.pg?.degree || 'Missing'}`;

      const routeACriteria = [
        makeCriterion({
          key: 'AICTE.eng.assistant.degrees',
          framework: 'AICTE',
          route: 'AICTE.ENG.AP.A',
          source: 'AICTE 2019 §5.1 Engineering/Tech',
          label: 'B.E./B.Tech./B.S. with M.E./M.Tech./M.S., or integrated M.Tech.',
          actual: degActual,
          needed: 'Relevant Engg. UG + PG or integrated M.Tech.',
          evidenceOrigin: 'education.ug.degree / education.pg.degree',
          pass: degPass === false && (ugDeg === 'other' || pgDeg === 'other') ? null : degPass,
          missingProof:
            degPass === null || (degPass === false && (ugDeg === 'other' || pgDeg === 'other'))
              ? 'Ask candidate for degree certificate/transcript and confirm Engineering/Technology equivalence (B.E./B.Tech./B.S. + M.E./M.Tech./M.S., or integrated M.Tech.).'
              : null,
          explanation:
            degPass === true
              ? 'Qualifying Engineering/Technology degree combination recorded.'
              : degPass === null || (degPass === false && (ugDeg === 'other' || pgDeg === 'other'))
                ? 'One or more qualifying degree fields are missing or marked "Other" and require manual equivalence review.'
                : 'Recorded degree combination does not satisfy the Engineering/Technology route.',
        }),
        evaluateAicteFirstClass({
          key: 'AICTE.eng.assistant.firstClass',
          route: 'AICTE.ENG.AP.A',
          source: 'AICTE 2019 §5.1 Engineering/Tech',
          rawApp,
          evidence,
        }),
      ];
      const routeA = {
        id: 'AICTE.ENG.AP.A',
        status: evaluateGroupAnd(routeACriteria),
        criteria: routeACriteria,
      };

      // §5.1 appended note: post-bachelor Ph.D. from INI with GATE/GPAT/CEED where applicable
      const phdAwarded = edu?.phd?.status === 'Awarded';
      const directPhdPass =
        phdAwarded &&
        evidence?.iniDirectPhd === true &&
        evidence?.nationalExamQualified === true
          ? true
          : phdAwarded && evidence?.iniDirectPhd === 'pending'
            ? null
            : false;

      const routeBCriteria = [
        makeCriterion({
          key: 'AICTE.eng.assistant.directPhd',
          framework: 'AICTE',
          route: 'AICTE.ENG.AP.B',
          source: 'AICTE 2019 §5.1 appended note',
          label: 'Post-Bachelor Ph.D. from INI with GATE / GPAT / CEED',
          actual:
            directPhdPass === true
              ? 'Verified INI direct Ph.D. + qualifying exam'
              : directPhdPass === null
                ? 'Pending verification'
                : 'Not documented',
          needed: 'INI post-bachelor Ph.D. + GATE/GPAT/CEED',
          evidenceOrigin: 'evidence.iniDirectPhd',
          pass: directPhdPass,
          missingProof:
            directPhdPass === null ? 'INI certificate and GATE/GPAT/CEED score card' : null,
          explanation:
            directPhdPass === true
              ? 'Post-bachelor Ph.D. from an institution of national importance with qualifying exam verified.'
              : 'No verified post-bachelor INI direct Ph.D. pathway is documented.',
        }),
      ];
      const routeB = {
        id: 'AICTE.ENG.AP.B',
        status: evaluateGroupAnd(routeBCriteria),
        criteria: routeBCriteria,
      };

      return resolveOrRoutes([routeA, routeB]);
    }

    if (programmeType === 'management') {
      const ugPresent = Boolean(String(edu?.ug?.degree ?? '').trim());
      const pgNorm = normDeg(edu?.pg?.degree);
      const isAcceptedMgmtPg = MGMT_PG_ALIASES.has(pgNorm);
      const needsEquiv = NON_MASTER_EQUIV_ALIASES.has(pgNorm);

      let degPass;
      let degMissing = null;
      let degExp;
      if (!ugPresent || !pgNorm) {
        degPass = null;
        degMissing = 'Bachelor’s degree and MBA/PGDM/CA/ICWA/M.Com. certificates';
        degExp = 'Qualifying Bachelor’s or Management degree information is missing.';
      } else if (!isAcceptedMgmtPg) {
        degPass = pgNorm === 'other' ? null : false;
        degMissing = pgNorm === 'other' ? 'Degree equivalence confirmation for Management' : null;
        degExp =
          pgNorm === 'other'
            ? 'Degree is listed as "Other" and requires manual equivalence verification.'
            : `Recorded qualification "${edu.pg.degree}" is not an accepted Management qualification (MBA/PGDM/CA/ICWA/M.Com.).`;
      } else if (needsEquiv && evidence?.qualificationEquivalenceVerified !== true) {
        degPass = evidence?.qualificationEquivalenceVerified === false ? false : null;
        degMissing =
          evidence?.qualificationEquivalenceVerified === false
            ? null
            : 'AIU/AICTE equivalence verification for non-master’s pathway (PGDM/CA/ICWA)';
        degExp =
          evidence?.qualificationEquivalenceVerified === false
            ? 'Non-master’s qualification equivalence was not verified.'
            : `${edu.pg.degree} requires equivalence and completion date verification under AICTE Management norms.`;
      } else {
        degPass = true;
        degExp = `Bachelor’s degree with accepted Management qualification (${edu.pg.degree}) recorded.`;
      }

      // 2 qualifying years AFTER the required Management qualification date!
      const pgDateRaw = edu?.pg?.awardDate || edu?.pg?.passingDate;
      const pgDateUtc = parseStrictIsoDate(pgDateRaw);
      let expCrit;
      if (!pgDateUtc) {
        const pgYear = inspectNumber(edu?.pg?.year);
        if (pgYear.state === 'present' && Array.isArray(exp)) {
          // Conservative boundary check: if year is known only, use Dec 31 of that year to test guaranteed post-qualifying years;
          // if ambiguous around boundary, return REVIEW.
          const yearStartUtc = new Date(Date.UTC(Math.floor(pgYear.value), 0, 1));
          const yearEndUtc = new Date(Date.UTC(Math.floor(pgYear.value), 11, 31));
          const lowerBound = computeMergedDays(exp, { clipFromUtc: yearEndUtc, cutoffUtc });
          const upperBound = computeMergedDays(exp, { clipFromUtc: yearStartUtc, cutoffUtc });
          const reqDays = requiredDaysForYears(POLICY_RULES.aicte.mgmtAssistantProfessor.minPostQualificationYears, yearEndUtc);
          if (lowerBound.totalDays >= reqDays) {
            expCrit = makeCriterion({
              key: 'AICTE.mgmt.assistant.experience',
              framework: 'AICTE',
              route: 'AICTE.MGMT.AP.A',
              source: 'AICTE 2019 §5.1 Management',
              label: '≥2 years professional experience after qualifying degree',
              actual: lowerBound.yearsDisplay,
              needed: 2,
              units: 'years',
              evidenceOrigin: 'experience[] + education.pg.year',
              pass: true,
              shortfall: 0,
              explanation: `At least ${lowerBound.yearsDisplay} post-qualification years confirmed even after excluding the full graduation year (${pgYear.value}).`,
            });
          } else if (upperBound.totalDays < reqDays) {
            expCrit = makeCriterion({
              key: 'AICTE.mgmt.assistant.experience',
              framework: 'AICTE',
              route: 'AICTE.MGMT.AP.A',
              source: 'AICTE 2019 §5.1 Management',
              label: '≥2 years professional experience after qualifying degree',
              actual: upperBound.yearsDisplay,
              needed: 2,
              units: 'years',
              evidenceOrigin: 'experience[] + education.pg.year',
              pass: false,
              shortfall: round1((reqDays - upperBound.totalDays) / 365.25),
              explanation: `Even starting from the beginning of graduation year ${pgYear.value}, post-qualification experience is ${upperBound.yearsDisplay} years (< 2 years required). Earlier pre-qualification experience is excluded.`,
            });
          } else {
            expCrit = makeCriterion({
              key: 'AICTE.mgmt.assistant.experience',
              framework: 'AICTE',
              route: 'AICTE.MGMT.AP.A',
              source: 'AICTE 2019 §5.1 Management',
              label: '≥2 years professional experience after qualifying degree',
              actual: `${lowerBound.yearsDisplay}–${upperBound.yearsDisplay}`,
              needed: 2,
              units: 'years',
              evidenceOrigin: 'experience[] + education.pg.year',
              pass: null,
              missingProof: 'Exact completion/award date of MBA/PGDM/qualifying degree',
              explanation: 'Only the completion year is recorded and the 2-year post-qualification threshold falls within that year.',
            });
          }
        } else {
          expCrit = makeCriterion({
            key: 'AICTE.mgmt.assistant.experience',
            framework: 'AICTE',
            route: 'AICTE.MGMT.AP.A',
            source: 'AICTE 2019 §5.1 Management',
            label: '≥2 years professional experience after qualifying degree',
            actual: null,
            needed: 2,
            units: 'years',
            evidenceOrigin: 'education.pg.year',
            pass: null,
            missingProof: 'Qualifying degree completion date and employment letters',
            explanation: 'Cannot determine post-qualification experience without the qualifying degree date.',
          });
        }
      } else {
        expCrit = evaluateExperienceThreshold({
          key: 'AICTE.mgmt.assistant.experience',
          framework: 'AICTE',
          route: 'AICTE.MGMT.AP.A',
          source: 'AICTE 2019 §5.1 Management',
          label: '≥2 years professional experience after qualifying degree',
          neededYears: POLICY_RULES.aicte.mgmtAssistantProfessor.minPostQualificationYears,
          entries: exp,
          clipFromUtc: pgDateUtc,
          cutoffUtc,
        });
      }

      const criteria = [
        makeCriterion({
          key: 'AICTE.mgmt.assistant.degree',
          framework: 'AICTE',
          route: 'AICTE.MGMT.AP.A',
          source: 'AICTE 2019 §5.1 Management',
          label: 'Bachelor’s degree + MBA / PGDM / CA / ICWA / M.Com.',
          actual: `UG: ${edu?.ug?.degree || 'Missing'} · PG: ${edu?.pg?.degree || 'Missing'}`,
          needed: 'Bachelor’s + accepted Management qualification',
          evidenceOrigin: 'education.ug.degree / education.pg.degree',
          pass: degPass,
          missingProof: degMissing,
          explanation: degExp,
        }),
        (() => {
          const pgFc = hasFirstClass(edu?.pg, evidence?.pgFirstClassEquivalent);
          return makeCriterion({
            key: 'AICTE.mgmt.assistant.firstClass',
            framework: 'AICTE',
            route: 'AICTE.MGMT.AP.A',
            source: 'AICTE 2019 §5.1 Management',
            label: 'First Class or equivalent in qualifying Management degree',
            actual: pgFc.actual || 'Missing',
            needed: 'First Class or equivalent',
            evidenceOrigin: 'education.pg.class',
            pass: pgFc.pass,
            missingProof:
              pgFc.pass === null ? 'Degree class or equivalence certificate for Management qualification' : null,
            explanation:
              pgFc.pass === true
                ? 'First Class or verified equivalent recorded in Management qualification.'
                : pgFc.pass === false
                  ? 'Management qualification does not list First Class or verified equivalent. No percentage threshold was invented.'
                  : 'Management degree classification is missing or unverified.',
          });
        })(),
        expCrit,
      ];

      return {
        status: evaluateGroupAnd(criteria),
        selectedRoute: 'AICTE.MGMT.AP.A',
        activeCriteria: criteria,
        allRoutes: [{ id: 'AICTE.MGMT.AP.A', status: evaluateGroupAnd(criteria), criteria }],
      };
    }

    // Other AICTE §5.1 technical programmes: Design, Pharmacy, MCA, Architecture
    const techMap = {
      design: { route: 'AICTE.DESIGN.AP.A', ug: DESIGN_UG_ALIASES, pg: DESIGN_PG_ALIASES, source: 'AICTE 2019 §5.1 Design', label: 'Design degree (B.Des./M.Des. or equivalent)' },
      pharmacy: { route: 'AICTE.PHARMACY.AP.A', ug: PHARM_UG_ALIASES, pg: PHARM_PG_ALIASES, source: 'AICTE 2019 §5.1 Pharmacy', label: 'Pharmacy degree (B.Pharm. + M.Pharm. / Pharm.D.)' },
      mca: { route: 'AICTE.MCA.AP.A', ug: null, pg: MCA_PG_ALIASES, source: 'AICTE 2019 §5.1 MCA', label: 'MCA / M.E. / M.Tech. / M.S. in relevant discipline' },
      architecture: { route: 'AICTE.ARCH.AP.A', ug: ARCH_UG_ALIASES, pg: ARCH_PG_ALIASES, source: 'AICTE 2019 §5.1 Architecture', label: 'B.Arch. + M.Arch. (or COA-recognized equivalent)' },
    };
    const tSpec = techMap[programmeType];
    if (tSpec) {
      const pgNorm = normDeg(edu?.pg?.degree);
      const ugNorm = normDeg(edu?.ug?.degree);
      const pgOk = tSpec.pg.has(pgNorm);
      const ugOk = tSpec.ug ? tSpec.ug.has(ugNorm) : Boolean(ugNorm);
      const degCrit = makeCriterion({
        key: `AICTE.${programmeType}.assistant.degrees`,
        framework: 'AICTE',
        route: tSpec.route,
        source: tSpec.source,
        label: tSpec.label,
        actual: `UG: ${edu?.ug?.degree || 'Missing'} · PG: ${edu?.pg?.degree || 'Missing'}`,
        needed: tSpec.label,
        evidenceOrigin: 'education.ug.degree / education.pg.degree',
        pass: pgOk && ugOk ? null : !pgNorm || !ugNorm ? null : false,
        missingProof: `Verify ${programmeType.toUpperCase()}-specific AICTE §5.1 equivalence / statutory council compliance`,
        explanation:
          pgOk && ugOk
            ? 'Degrees match programme aliases; verify discipline-specific statutory/council equivalence.'
            : 'Degree qualification does not clearly match standard aliases; verify equivalence manually.',
      });
      const fcCrit = evaluateAicteFirstClass({
        key: `AICTE.${programmeType}.assistant.firstClass`,
        route: tSpec.route,
        source: tSpec.source,
        rawApp,
        evidence,
      });
      const criteria = [degCrit, fcCrit];
      return {
        status: evaluateGroupAnd(criteria),
        selectedRoute: tSpec.route,
        activeCriteria: criteria,
        allRoutes: [{ id: tSpec.route, status: evaluateGroupAnd(criteria), criteria }],
      };
    }
  }

  if (post === 'Associate Professor') {
    const phdDate = edu?.phd?.status === 'Awarded' ? parseStrictIsoDate(edu?.phd?.awardDate) : null;
    const postPhdCrit =
      edu?.phd?.status === 'Awarded' && !phdDate
        ? makeCriterion({
            key: 'AICTE.associate.postPhdExperience',
            framework: 'AICTE',
            route: 'AICTE.ASSOC.A',
            source: 'AICTE 2019 §5.2(c)(i)',
            label: '≥2 years post-Ph.D. experience',
            actual: null,
            needed: 2,
            units: 'years',
            evidenceOrigin: 'education.phd.awardDate',
            pass: null,
            missingProof: 'Exact Ph.D. award date on degree/notification certificate',
            explanation: 'Ph.D. is listed as awarded without an exact award date. Cannot compute post-Ph.D. duration.',
          })
        : phdDate
          ? evaluateExperienceThreshold({
              key: 'AICTE.associate.postPhdExperience',
              framework: 'AICTE',
              route: 'AICTE.ASSOC.A',
              source: 'AICTE 2019 §5.2(c)(i)',
              label: '≥2 years post-Ph.D. experience',
              neededYears: POLICY_RULES.aicte.associateProfessor.minPostPhdYears,
              entries: exp,
              clipFromUtc: phdDate,
              cutoffUtc,
            })
          : makeCriterion({
              key: 'AICTE.associate.postPhdExperience',
              framework: 'AICTE',
              route: 'AICTE.ASSOC.A',
              source: 'AICTE 2019 §5.2(c)(i)',
              label: '≥2 years post-Ph.D. experience',
              actual: 0,
              needed: 2,
              units: 'years',
              evidenceOrigin: 'education.phd.status',
              pass: false,
              shortfall: 2,
              explanation: 'No awarded Ph.D. date is recorded; 2 qualifying post-Ph.D. years cannot be established.',
            });

    const criteria = [
      evaluatePhdAwarded({
        key: 'AICTE.associate.phd',
        framework: 'AICTE',
        route: 'AICTE.ASSOC.A',
        source: 'AICTE 2019 §5.2(c)(i)',
        rawApp,
        evidence,
      }),
      evaluateAicteFirstClass({
        key: 'AICTE.associate.firstClass',
        route: 'AICTE.ASSOC.A',
        source: 'AICTE 2019 §5.2(c)(i)',
        rawApp,
        evidence,
      }),
      evaluateExperienceThreshold({
        key: 'AICTE.associate.experience',
        framework: 'AICTE',
        route: 'AICTE.ASSOC.A',
        source: 'AICTE 2019 §5.2(c)(i)',
        label: '≥8 years teaching, research, or industry experience',
        neededYears: POLICY_RULES.aicte.associateProfessor.minYears,
        entries: exp,
        cutoffUtc,
      }),
      postPhdCrit,
      evaluatePublicationCount({
        key: 'AICTE.associate.publications',
        framework: 'AICTE',
        route: 'AICTE.ASSOC.A',
        source: 'AICTE 2019 §5.2(c)(i)',
        label: '≥6 distinct qualifying papers in SCI / UGC / AICTE approved journals',
        needed: POLICY_RULES.aicte.associateProfessor.minPublications,
        rawApp,
        evidence,
      }),
    ];

    const status = evaluateGroupAnd(criteria);
    return {
      status,
      selectedRoute: 'AICTE.ASSOC.A',
      activeCriteria: criteria,
      allRoutes: [{ id: 'AICTE.ASSOC.A', status, criteria }],
    };
  }

  if (post === 'Professor') {
    const assocExpCrit = evaluateExperienceThreshold({
      key: 'AICTE.professor.assocProfExperience',
      framework: 'AICTE',
      route: 'AICTE.PROF.A',
      source: 'AICTE 2019 §5.2(d)(i)',
      label: '≥3 years at Associate Professor equivalent level (included above)',
      neededYears: POLICY_RULES.aicte.professor.minAssocProfYears,
      entries: exp,
      filterFn: (e) => e.designation === 'Associate Professor' || e.designation === 'Professor',
      cutoffUtc,
    });

    // Publication/supervision OR requirement at Associate Professor level:
    // Option A: 10 qualifying papers at Associate Professor level
    // Option B: 6 qualifying papers at Associate Professor level AND >=2 successfully guided Ph.D.s
    const assocPubInfo = inspectNumber(evidence?.assocProfPublications);
    const guidedInfo = inspectNumber(evidence?.guidedPhds);
    const careerDist = inspectDistinctPublications(rawApp, evidence);
    let pubGuideCrit;

    if (assocPubInfo.state === 'present') {
      const assocPubs = Math.floor(assocPubInfo.value);
      const guided = guidedInfo.state === 'present' ? Math.floor(guidedInfo.value) : null;

      if (assocPubs >= 10) {
        pubGuideCrit = makeCriterion({
          key: 'AICTE.professor.publicationsOrGuidance',
          framework: 'AICTE',
          route: 'AICTE.PROF.A',
          source: 'AICTE 2019 §5.2(d)(i)',
          label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
          actual: `${assocPubs} at Assoc. Prof. level`,
          needed: '10 papers OR (6 papers + 2 Ph.D.s)',
          evidenceOrigin: 'evidence.assocProfPublications',
          pass: true,
          shortfall: 0,
          explanation: `${assocPubs} qualifying publications verified at Associate Professor level (meets the 10-paper option).`,
        });
      } else if (assocPubs >= 6 && guided !== null && guided >= 2) {
        pubGuideCrit = makeCriterion({
          key: 'AICTE.professor.publicationsOrGuidance',
          framework: 'AICTE',
          route: 'AICTE.PROF.A',
          source: 'AICTE 2019 §5.2(d)(i)',
          label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
          actual: `${assocPubs} papers + ${guided} guided Ph.D.s`,
          needed: '10 papers OR (6 papers + 2 Ph.D.s)',
          evidenceOrigin: 'evidence.assocProfPublications + evidence.guidedPhds',
          pass: true,
          shortfall: 0,
          explanation: `${assocPubs} qualifying papers at Associate Professor level and ${guided} completed Ph.D. supervisions meet the 6+2 option.`,
        });
      } else if (assocPubs < 6) {
        pubGuideCrit = makeCriterion({
          key: 'AICTE.professor.publicationsOrGuidance',
          framework: 'AICTE',
          route: 'AICTE.PROF.A',
          source: 'AICTE 2019 §5.2(d)(i)',
          label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
          actual: `${assocPubs} at Assoc. Prof. level${guided !== null ? `, ${guided} guided Ph.D.s` : ''}`,
          needed: '10 papers OR (6 papers + 2 Ph.D.s)',
          evidenceOrigin: 'evidence.assocProfPublications',
          pass: false,
          shortfall: 6 - assocPubs,
          explanation: `${assocPubs} qualifying publications at Associate Professor level fall below both the 10-paper and 6-paper (+2 Ph.D.s) options.`,
        });
      } else if (guided !== null && guided < 2) {
        pubGuideCrit = makeCriterion({
          key: 'AICTE.professor.publicationsOrGuidance',
          framework: 'AICTE',
          route: 'AICTE.PROF.A',
          source: 'AICTE 2019 §5.2(d)(i)',
          label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
          actual: `${assocPubs} papers + ${guided} guided Ph.D.s`,
          needed: '10 papers OR (6 papers + 2 Ph.D.s)',
          evidenceOrigin: 'evidence.assocProfPublications + evidence.guidedPhds',
          pass: false,
          shortfall: 10 - assocPubs,
          explanation: `${assocPubs} papers at Associate Professor level with ${guided} guided Ph.D.s meet neither the 10-paper option (short by ${10 - assocPubs}) nor the 6+2 supervision option (short by ${2 - guided} Ph.D.s).`,
        });
      } else {
        pubGuideCrit = makeCriterion({
          key: 'AICTE.professor.publicationsOrGuidance',
          framework: 'AICTE',
          route: 'AICTE.PROF.A',
          source: 'AICTE 2019 §5.2(d)(i)',
          label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
          actual: `${assocPubs} papers (Ph.D. supervision unverified)`,
          needed: '10 papers OR (6 papers + 2 Ph.D.s)',
          evidenceOrigin: 'evidence.assocProfPublications',
          pass: null,
          missingProof: 'Completed Ph.D. supervision certificates (minimum 2)',
          explanation: `${assocPubs} papers at Associate Professor level qualify for the 6+2 route only if at least 2 completed Ph.D. supervisions are verified.`,
        });
      }
    } else if (careerDist.state === 'exact' && careerDist.value < 6) {
      pubGuideCrit = makeCriterion({
        key: 'AICTE.professor.publicationsOrGuidance',
        framework: 'AICTE',
        route: 'AICTE.PROF.A',
        source: 'AICTE 2019 §5.2(d)(i)',
        label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
        actual: `${careerDist.value} career total`,
        needed: '10 papers OR (6 papers + 2 Ph.D.s)',
        evidenceOrigin: careerDist.origin,
        pass: false,
        shortfall: 6 - careerDist.value,
        explanation: `Career qualifying total (${careerDist.value}) is below the minimum 6 papers required even under the supervision option.`,
      });
    } else if (careerDist.state === 'ambiguous_overlap' && careerDist.maxPossible < 6) {
      pubGuideCrit = makeCriterion({
        key: 'AICTE.professor.publicationsOrGuidance',
        framework: 'AICTE',
        route: 'AICTE.PROF.A',
        source: 'AICTE 2019 §5.2(d)(i)',
        label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
        actual: `≤${careerDist.maxPossible} career total`,
        needed: '10 papers OR (6 papers + 2 Ph.D.s)',
        evidenceOrigin: careerDist.origin,
        pass: false,
        shortfall: 6 - careerDist.maxPossible,
        explanation: `Career qualifying publications (at most ${careerDist.maxPossible}) are below the minimum 6 papers required.`,
      });
    } else {
      pubGuideCrit = makeCriterion({
        key: 'AICTE.professor.publicationsOrGuidance',
        framework: 'AICTE',
        route: 'AICTE.PROF.A',
        source: 'AICTE 2019 §5.2(d)(i)',
        label: '10 qualifying papers at Assoc. Prof. level, OR 6 papers + 2 guided Ph.D.s',
        actual:
          careerDist.state === 'exact'
            ? `${careerDist.value} career total (level split unavailable)`
            : 'Career/appointment-level proof unavailable',
        needed: '10 papers OR (6 papers + 2 Ph.D.s)',
        evidenceOrigin: 'schema-gap',
        pass: null,
        missingProof:
          'Appointment-level publication dates (at Associate Professor level) and completed Ph.D. supervision certificates',
        explanation:
          'Career publication totals alone cannot verify AICTE Professor appointment-level publication and doctoral supervision requirements. Review supporting proof.',
      });
    }

    const criteria = [
      evaluatePhdAwarded({
        key: 'AICTE.professor.phd',
        framework: 'AICTE',
        route: 'AICTE.PROF.A',
        source: 'AICTE 2019 §5.2(d)(i)',
        rawApp,
        evidence,
      }),
      evaluateAicteFirstClass({
        key: 'AICTE.professor.firstClass',
        route: 'AICTE.PROF.A',
        source: 'AICTE 2019 §5.2(d)(i)',
        rawApp,
        evidence,
      }),
      evaluateExperienceThreshold({
        key: 'AICTE.professor.experience',
        framework: 'AICTE',
        route: 'AICTE.PROF.A',
        source: 'AICTE 2019 §5.2(d)(i)',
        label: '≥10 years teaching, research, or industry experience',
        neededYears: POLICY_RULES.aicte.professor.minYears,
        entries: exp,
        cutoffUtc,
      }),
      assocExpCrit,
      pubGuideCrit,
    ];

    const status = evaluateGroupAnd(criteria);
    return {
      status,
      selectedRoute: 'AICTE.PROF.A',
      activeCriteria: criteria,
      allRoutes: [{ id: 'AICTE.PROF.A', status, criteria }],
    };
  }

  return {
    status: FRAMEWORK_STATUS.REVIEW,
    selectedRoute: '',
    activeCriteria: [],
    allRoutes: [],
  };
}

/**
 * Pure classification function covering all 16 pairs of (UGC, AICTE) statuses
 * and every documented programme combination policy.
 */
export function classifyFrameworks(ugcStatus, aicteStatus, combinationPolicy = 'UNSPECIFIED_DUAL') {
  const S = FRAMEWORK_STATUS;
  const failedFrameworks = [];
  if (ugcStatus === S.NOT_ELIGIBLE) failedFrameworks.push('UGC');
  if (aicteStatus === S.NOT_ELIGIBLE) failedFrameworks.push('AICTE');

  let failureCategory;
  let categoryLabel;

  if (ugcStatus === S.NOT_APPLICABLE && aicteStatus === S.NOT_APPLICABLE) {
    failureCategory = FAILURE_CATEGORY.PENDING_REVIEW;
    categoryLabel = 'No applicable framework. Verify mapping';
  } else if (ugcStatus === S.REVIEW || aicteStatus === S.REVIEW) {
    failureCategory = FAILURE_CATEGORY.PENDING_REVIEW;
    if (ugcStatus === S.NOT_ELIGIBLE && aicteStatus === S.REVIEW) {
      categoryLabel = 'UGC failed · AICTE pending';
    } else if (aicteStatus === S.NOT_ELIGIBLE && ugcStatus === S.REVIEW) {
      categoryLabel = 'AICTE failed · UGC pending';
    } else {
      categoryLabel = 'Pending review';
    }
  } else if (ugcStatus === S.NOT_ELIGIBLE && aicteStatus === S.NOT_ELIGIBLE) {
    failureCategory = FAILURE_CATEGORY.BOTH;
    categoryLabel = FAILURE_CATEGORY_LABEL.BOTH;
  } else if (ugcStatus === S.NOT_ELIGIBLE) {
    failureCategory = FAILURE_CATEGORY.UGC_ONLY;
    categoryLabel = FAILURE_CATEGORY_LABEL.UGC_ONLY;
  } else if (aicteStatus === S.NOT_ELIGIBLE) {
    failureCategory = FAILURE_CATEGORY.AICTE_ONLY;
    categoryLabel = FAILURE_CATEGORY_LABEL.AICTE_ONLY;
  } else {
    failureCategory = FAILURE_CATEGORY.NO_FAILURE;
    categoryLabel = FAILURE_CATEGORY_LABEL.NO_FAILURE;
  }

  let status;
  let combinationReview = false;

  const mapSingle = (fwStatus) => {
    if (fwStatus === S.ELIGIBLE) return 'Eligible';
    if (fwStatus === S.NOT_ELIGIBLE) return 'Not Eligible';
    return 'Manual Review';
  };

  if (combinationPolicy === 'SINGLE_UGC') {
    status = mapSingle(ugcStatus);
  } else if (combinationPolicy === 'SINGLE_AICTE') {
    status = mapSingle(aicteStatus);
  } else if (combinationPolicy === 'ALL_REQUIRED') {
    if (ugcStatus === S.NOT_ELIGIBLE || aicteStatus === S.NOT_ELIGIBLE) {
      status = 'Not Eligible';
    } else if (ugcStatus === S.ELIGIBLE && aicteStatus === S.ELIGIBLE) {
      status = 'Eligible';
    } else {
      status = 'Manual Review';
    }
  } else if (combinationPolicy === 'EITHER_SUFFICIENT') {
    if (ugcStatus === S.ELIGIBLE || aicteStatus === S.ELIGIBLE) {
      status = 'Eligible';
    } else if (ugcStatus === S.NOT_ELIGIBLE && aicteStatus === S.NOT_ELIGIBLE) {
      status = 'Not Eligible';
    } else {
      status = 'Manual Review';
    }
  } else {
    // UNSPECIFIED_DUAL or UNRESOLVED -> preserve Manual Review overall verdict
    status = 'Manual Review';
    combinationReview =
      ugcStatus !== S.NOT_APPLICABLE && aicteStatus !== S.NOT_APPLICABLE;
  }

  return {
    failureCategory,
    categoryLabel,
    failedFrameworks,
    status,
    combinationReview,
  };
}

/**
 * Pure scrutiny evaluator implementing faculty-scrutiny-2026-12-v4.
 * Never reads, computes, weights, or exposes any research score field.
 */
export function evaluateScrutiny(rawApp, context = {}) {
  const cutoffUtc = parseStrictIsoDate(context.cutoffDate);
  if (!cutoffUtc) {
    throw new Error('A valid YYYY-MM-DD cutoffDate is required for evaluateScrutiny.');
  }
  const cutoffDateStr = cutoffUtc.toISOString().slice(0, 10);

  // Strip/ignore research score inputs explicitly (never fail, review, warn, or rank on them)
  const sanitizedApp = rawApp && typeof rawApp === 'object' ? { ...rawApp } : {};
  const evidence = context.evidence && typeof context.evidence === 'object' ? { ...context.evidence } : {};

  const mapping = resolveProgrammeMapping({
    school: context.school ?? sanitizedApp.school,
    department: context.department ?? sanitizedApp.department,
    post: context.post ?? sanitizedApp.post,
    cutoffDate: cutoffDateStr,
    cycle: context.cycle || 'default',
    mappingOverride: context.mappingOverride || null,
  });

  const evaluateOne = (fwKey, runner) => {
    const fwMeta = mapping.frameworks[fwKey];
    if (fwMeta.scope === 'NOT_APPLICABLE') {
      return {
        scope: 'NOT_APPLICABLE',
        status: FRAMEWORK_STATUS.NOT_APPLICABLE,
        selectedRoute: '',
        source: fwMeta.source,
        explanation: fwMeta.explanation,
        policyId: POLICY_ID,
        ruleIdentifier: FULL_RULE_IDENTIFIER,
        criteria: [],
        routes: [],
      };
    }
    if (fwMeta.scope === 'UNRESOLVED') {
      return {
        scope: 'UNRESOLVED',
        status: FRAMEWORK_STATUS.REVIEW,
        selectedRoute: '',
        source: fwMeta.source,
        explanation: fwMeta.explanation,
        policyId: POLICY_ID,
        ruleIdentifier: FULL_RULE_IDENTIFIER,
        criteria: [],
        routes: [],
      };
    }

    const res = runner(sanitizedApp, mapping, cutoffUtc, evidence);
    return {
      scope: 'APPLICABLE',
      status: res.status,
      selectedRoute: res.selectedRoute,
      source: fwMeta.source,
      explanation: fwMeta.explanation,
      policyId: POLICY_ID,
      ruleIdentifier: FULL_RULE_IDENTIFIER,
      criteria: res.activeCriteria,
      routes: res.allRoutes.map((r) => ({ id: r.id, status: r.status })),
    };
  };

  const ugc = evaluateOne('UGC', evaluateUgcFramework);
  const aicte = evaluateOne('AICTE', evaluateAicteFramework);

  const classified = classifyFrameworks(ugc.status, aicte.status, mapping.combinationPolicy);

  return {
    advisory: true,
    policyId: POLICY_ID,
    ruleIdentifier: FULL_RULE_IDENTIFIER,
    researchScoreNote: EXCLUDED_RESEARCH_SCORE_NOTE,
    cutoffDate: cutoffDateStr,
    programmeType: mapping.programmeType,
    coverageStatus: mapping.coverageStatus,
    combinationPolicy: mapping.combinationPolicy,
    combinationReview: classified.combinationReview,
    status: classified.status,
    failureCategory: classified.failureCategory,
    categoryLabel: classified.categoryLabel,
    failedFrameworks: classified.failedFrameworks,
    frameworks: {
      UGC: ugc,
      AICTE: aicte,
    },
  };
}
