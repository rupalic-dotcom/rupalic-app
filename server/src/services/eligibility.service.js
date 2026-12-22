import { RULES } from '../config/eligibilityRules.js';
import { PG_DEGREES, findDept } from '../config/catalog.js';

const DAY = 86400000;
const r1 = (n) => Math.round(n * 10) / 10;
const num = (v) => (v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : 0);

function parseIsoUtc(s) {
  if (!s) return null;
  if (s instanceof Date) return Number.isNaN(s.getTime()) ? null : s;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
  if (m) {
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function intervalOf(e, clipFrom = null, now = new Date()) {
  let from = parseIsoUtc(e?.from);
  let to = e?.current || !e?.to ? now : parseIsoUtc(e.to);
  if (!from || !to) return null;
  if (clipFrom && from < clipFrom) from = clipFrom;
  return to > from ? [from.getTime(), to.getTime()] : null;
}

// Merge overlapping intervals so concurrent jobs are not double-counted.
function totalYears(entries, clipFrom = null, now = new Date()) {
  const iv = entries
    .map((e) => intervalOf(e, clipFrom, now))
    .filter(Boolean)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cur = null;
  for (const [s, e] of iv) {
    if (!cur) cur = [s, e];
    else if (s <= cur[1]) cur[1] = Math.max(cur[1], e);
    else {
      total += cur[1] - cur[0];
      cur = [s, e];
    }
  }
  if (cur) total += cur[1] - cur[0];
  return total / (365.25 * DAY);
}

export function normalizeApplication(d) {
  const out = d && typeof d === 'object' ? { ...d } : {};
  for (const k of ['patents', 'projects', 'experience', 'responsibilities']) {
    if (!Array.isArray(out[k])) out[k] = [];
  }
  const pub = out.publications && typeof out.publications === 'object' ? { ...out.publications } : {};
  const blankConf = () => ({ count: '', scopus: false, scopusCount: '' });
  if (!pub.conference?.intl) {
    pub.conference = { intl: blankConf(), national: blankConf() };
  }
  pub.journal = pub.journal && typeof pub.journal === 'object' ? pub.journal : {};
  pub.quartile = pub.quartile && typeof pub.quartile === 'object' ? pub.quartile : {};
  out.publications = pub;
  out.personal = out.personal && typeof out.personal === 'object' ? out.personal : {};
  out.education = out.education && typeof out.education === 'object' ? out.education : {};
  for (const k of ['ssc', 'hsc', 'ug', 'pg']) {
    out.education[k] = out.education[k] && typeof out.education[k] === 'object' ? out.education[k] : {};
  }
  out.education.phd = out.education.phd && typeof out.education.phd === 'object' ? out.education.phd : { status: 'None' };
  out.education.netSet = out.education.netSet && typeof out.education.netSet === 'object' ? out.education.netSet : { status: 'None' };
  out.custom = out.custom && typeof out.custom === 'object' ? out.custom : {};
  return out;
}

export function patentStats(list) {
  const l = Array.isArray(list) ? list : [];
  const count = (fn) => l.filter(fn).length;
  return {
    total: l.length,
    indian: count((x) => x.origin === 'Indian'),
    international: count((x) => x.origin === 'International'),
    design: count((x) => x.type === 'Design'),
    product: count((x) => x.type === 'Product'),
    other: count((x) => x.type === 'Other'),
    commercialized: count((x) => x.commercialized === 'Yes'),
    granted: count((x) => x.status === 'Granted'),
  };
}

export function computeMetrics(rawApp, now = new Date()) {
  const a = normalizeApplication(rawApp);
  const exp = a.experience;
  const acad = exp.filter((e) => e.type === 'Teaching' || e.type === 'Research');
  const counted = acad.filter((e) => RULES.institutionTypesCounted.includes(e.orgType));
  const phdAwarded = a.education?.phd?.status === 'Awarded';
  const phdDate = phdAwarded ? parseIsoUtc(a.education.phd.awardDate) : null;
  const p = a.publications;
  const j = p.journal || {};
  const c = p.conference || {};
  const sumJ = num(j.scopus) + num(j.wos) + num(j.ugc);
  const declaredUnique =
    p.uniqueQualifyingJournals === '' || p.uniqueQualifyingJournals == null
      ? sumJ
      : Math.min(num(p.uniqueQualifyingJournals), sumJ);

  return {
    teachingYears: r1(totalYears(exp.filter((e) => e.type === 'Teaching'), null, now)),
    industryYears: r1(totalYears(exp.filter((e) => e.type === 'Industry'), null, now)),
    researchYears: r1(totalYears(exp.filter((e) => e.type === 'Research'), null, now)),
    academicYears: r1(totalYears(counted, null, now)), // teaching+research in recognized institutions
    totalYears: r1(totalYears(exp, null, now)),
    // Aligned with academicYears: only recognized institutions count toward post-PhD experience
    postPhdYears: phdDate ? r1(totalYears(counted, phdDate, now)) : 0,
    assocProfYears: r1(
      totalYears(
        counted.filter((e) => e.designation === 'Associate Professor'),
        null,
        now
      )
    ),
    qualifyingJournals: declaredUnique,
    journalTotal: sumJ + num(j.nonIndexed),
    conferenceTotal: num(c.intl?.count) + num(c.national?.count),
    conferenceScopus:
      (c.intl?.scopus ? num(c.intl.scopusCount) : 0) +
      (c.national?.scopus ? num(c.national.scopusCount) : 0),
    q1: num(p.quartile?.q1),
    q2: num(p.quartile?.q2),
    citations: num(p.citations),
    hIndex: num(p.hIndex),
    i10Index: num(p.i10Index),
    patents: a.patents.length,
    projects: a.projects.length,
    projectAmount: a.projects.reduce((s, x) => s + num(x.amount), 0),
  };
}

const crit = (key, label, pass, actual, needed, required = true) => ({
  key,
  label,
  pass,
  actual,
  needed,
  required,
});

export function checkEligibility(rawApp, deptCfg = { add: [], hide: [] }, now = new Date()) {
  const a = normalizeApplication(rawApp);
  const m = computeMetrics(a, now);
  const { dept } = findDept(a.school, a.department, deptCfg);
  const track = dept?.track || 'general';
  const edu = a.education;
  const phdAwarded = edu.phd?.status === 'Awarded';
  const c = [];
  const post = a.post;

  if (post === 'Assistant Professor') {
    if (track === 'engineering') {
      const R = RULES[post].engineering;
      const deg = edu.pg?.degree;
      const known = PG_DEGREES.includes(deg);
      c.push(
        crit(
          'pg',
          "Master's degree in Engineering (M.E. / M.Tech.)",
          R.pgDegrees.includes(deg) ? true : deg === 'Other' || !known ? null : false,
          deg || '—',
          'M.E. / M.Tech.'
        )
      );
      if (R.minPgPercent) {
        c.push(
          crit(
            'pgPct',
            `PG marks ≥ ${R.minPgPercent}%`,
            num(edu.pg?.percentage) >= R.minPgPercent,
            `${edu.pg?.percentage || 0}%`,
            `${R.minPgPercent}%`
          )
        );
      }
      c.push(crit('phd', 'Ph.D. (preferred, not mandatory)', phdAwarded, edu.phd?.status || 'None', 'Preferred', false));
    } else {
      const R = RULES[post].general;
      c.push(
        crit(
          'pgPct',
          `Master's degree with ≥ ${R.minPgPercent}% marks`,
          num(edu.pg?.percentage) >= R.minPgPercent,
          `${edu.pg?.percentage || 0}%`,
          `${R.minPgPercent}%`
        )
      );
      const net = ['NET', 'SET', 'SLET'].includes(edu.netSet?.status);
      c.push(
        crit(
          'netPhd',
          'NET / SET / SLET qualified, or Ph.D. awarded',
          net || phdAwarded,
          `${net ? edu.netSet.status : 'No NET/SET'}${phdAwarded ? ' + PhD' : ''}`,
          'NET/SET or PhD'
        )
      );
    }
  } else if (post === 'Associate Professor') {
    const R = RULES[post];
    c.push(crit('phd', 'Ph.D. awarded', phdAwarded, edu.phd?.status || 'None', 'Awarded'));
    c.push(
      crit(
        'postPhd',
        `≥ ${R.minPostPhdYears} years experience after Ph.D. (recognized institutions)`,
        m.postPhdYears >= R.minPostPhdYears,
        `${m.postPhdYears} yrs`,
        `${R.minPostPhdYears} yrs`
      )
    );
    c.push(
      crit(
        'pubs',
        `≥ ${R.minPubs} Scopus / Web of Science / UGC CARE journal papers`,
        m.qualifyingJournals >= R.minPubs,
        m.qualifyingJournals,
        R.minPubs
      )
    );
    c.push(
      crit(
        'exp',
        `≥ ${R.minExpYears} years teaching/research in University, College or accredited research institution`,
        m.academicYears >= R.minExpYears,
        `${m.academicYears} yrs`,
        `${R.minExpYears} yrs`
      )
    );
  } else if (post === 'Professor') {
    const R = RULES[post];
    c.push(crit('phd', 'Ph.D. awarded', phdAwarded, edu.phd?.status || 'None', 'Awarded'));
    c.push(
      crit(
        'exp',
        `≥ ${R.minExpYears} years teaching/research experience`,
        m.academicYears >= R.minExpYears,
        `${m.academicYears} yrs`,
        `${R.minExpYears} yrs`
      )
    );
    c.push(
      crit(
        'assoc',
        `≥ ${R.minAssocProfYears} years as Associate Professor (included above)`,
        m.assocProfYears >= R.minAssocProfYears,
        `${m.assocProfYears} yrs`,
        `${R.minAssocProfYears} yrs`
      )
    );
    c.push(
      crit(
        'pubs',
        `≥ ${R.minPubs} publications in peer-reviewed / UGC-listed / Scopus / WoS journals`,
        m.qualifyingJournals >= R.minPubs,
        m.qualifyingJournals,
        R.minPubs
      )
    );
  }

  const req = c.filter((x) => x.required);
  const status = req.some((x) => x.pass === false)
    ? 'Not Eligible'
    : req.some((x) => x.pass === null)
      ? 'Review'
      : 'Eligible';
  return { status, track, criteria: c, metrics: m };
}
