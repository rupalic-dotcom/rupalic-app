import { RULES } from './config.js';
import { findDept } from './catalog.js';

const DAY = 86400000;
const yearsBetween = (a, b) => Math.max(0, (b - a) / (365.25 * DAY));
const r1 = (n) => Math.round(n * 10) / 10;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function intervalOf(e, clipFrom = null) {
  let from = new Date(e.from);
  let to = e.current || !e.to ? new Date() : new Date(e.to);
  if (isNaN(from) || isNaN(to)) return null;
  if (clipFrom && from < clipFrom) from = clipFrom;
  return to > from ? [from.getTime(), to.getTime()] : null;
}

// Merge overlapping intervals so concurrent jobs are not double-counted.
function totalYears(entries, clipFrom = null) {
  const iv = entries.map((e) => intervalOf(e, clipFrom)).filter(Boolean).sort((a, b) => a[0] - b[0]);
  let total = 0, cur = null;
  for (const [s, e] of iv) {
    if (!cur) cur = [s, e];
    else if (s <= cur[1]) cur[1] = Math.max(cur[1], e);
    else { total += cur[1] - cur[0]; cur = [s, e]; }
  }
  if (cur) total += cur[1] - cur[0];
  return total / (365.25 * DAY);
}

export function computeMetrics(a) {
  const exp = a.experience || [];
  const acad = exp.filter((e) => e.type === 'Teaching' || e.type === 'Research');
  const counted = acad.filter((e) => RULES.institutionTypesCounted.includes(e.orgType));
  const phdAwarded = a.education?.phd?.status === 'Awarded';
  const phdDate = phdAwarded && a.education.phd.awardDate ? new Date(a.education.phd.awardDate) : null;
  const p = a.publications || {};
  const j = p.journal || {}, c = p.conference || {};
  const sumJ = num(j.scopus) + num(j.wos) + num(j.ugc);
  // A paper may be in both Scopus and WoS; the candidate declares the de-duplicated count.
  const declaredUnique = p.uniqueQualifyingJournals === '' || p.uniqueQualifyingJournals == null
    ? sumJ : Math.min(num(p.uniqueQualifyingJournals), sumJ);
  return {
    teachingYears: r1(totalYears(exp.filter((e) => e.type === 'Teaching'))),
    industryYears: r1(totalYears(exp.filter((e) => e.type === 'Industry'))),
    researchYears: r1(totalYears(exp.filter((e) => e.type === 'Research'))),
    academicYears: r1(totalYears(counted)),               // teaching+research in univ/college/accredited inst., de-duplicated
    totalYears: r1(totalYears(exp)),
    postPhdYears: phdDate ? r1(totalYears(acad, phdDate)) : 0,
    assocProfYears: r1(totalYears(counted.filter((e) => e.designation === 'Associate Professor'))),
    qualifyingJournals: declaredUnique,
    journalTotal: sumJ + num(j.nonIndexed),
    conferenceTotal: num(c.intl?.count) + num(c.national?.count),
    conferenceScopus: (c.intl?.scopus ? num(c.intl.scopusCount) : 0) + (c.national?.scopus ? num(c.national.scopusCount) : 0),
    q1: num(p.quartile?.q1), q2: num(p.quartile?.q2),
    citations: num(p.citations), hIndex: num(p.hIndex), i10Index: num(p.i10Index),
    patents: Array.isArray(a.patents) ? a.patents.length : 0,
    projects: (a.projects || []).length,
    projectAmount: (a.projects || []).reduce((s, x) => s + num(x.amount), 0),
  };
}

const crit = (key, label, pass, actual, needed, required = true) => ({ key, label, pass, actual, needed, required });

export function checkEligibility(a) {
  const m = computeMetrics(a);
  const { dept } = findDept(a.school, a.department);
  const track = dept?.track || 'general';
  const edu = a.education || {};
  const phdAwarded = edu.phd?.status === 'Awarded';
  const c = [];
  const post = a.post;

  if (post === 'Assistant Professor') {
    if (track === 'engineering') {
      const R = RULES[post].engineering;
      const deg = edu.pg?.degree;
      const known = ['M.E.', 'M.Tech.', 'M.Sc.', 'M.A.', 'MBA', 'M.Des.', 'M.Phil', 'Other'].includes(deg);
      c.push(crit('pg', 'Master\'s degree in Engineering (M.E. / M.Tech.)',
        R.pgDegrees.includes(deg) ? true : deg === 'Other' || !known ? null : false,
        deg || '—', 'M.E. / M.Tech.'));
      if (R.minPgPercent) c.push(crit('pgPct', `PG marks ≥ ${R.minPgPercent}%`, num(edu.pg?.percentage) >= R.minPgPercent, `${edu.pg?.percentage || 0}%`, `${R.minPgPercent}%`));
      c.push(crit('phd', 'Ph.D. (preferred, not mandatory)', phdAwarded, edu.phd?.status || 'None', 'Preferred', false));
    } else {
      const R = RULES[post].general;
      c.push(crit('pgPct', `Master's degree with ≥ ${R.minPgPercent}% marks`, num(edu.pg?.percentage) >= R.minPgPercent,
        `${edu.pg?.percentage || 0}%`, `${R.minPgPercent}%`));
      const net = ['NET', 'SET', 'SLET'].includes(edu.netSet?.status);
      c.push(crit('netPhd', 'NET / SET / SLET qualified, or Ph.D. awarded', net || phdAwarded,
        `${net ? edu.netSet.status : 'No NET/SET'}${phdAwarded ? ' + PhD' : ''}`, 'NET/SET or PhD'));
    }
  } else if (post === 'Associate Professor') {
    const R = RULES[post];
    c.push(crit('phd', 'Ph.D. awarded', phdAwarded, edu.phd?.status || 'None', 'Awarded'));
    c.push(crit('postPhd', `≥ ${R.minPostPhdYears} years experience after Ph.D.`, m.postPhdYears >= R.minPostPhdYears, `${m.postPhdYears} yrs`, `${R.minPostPhdYears} yrs`));
    c.push(crit('pubs', `≥ ${R.minPubs} Scopus / Web of Science / UGC CARE journal papers`, m.qualifyingJournals >= R.minPubs, m.qualifyingJournals, R.minPubs));
    c.push(crit('exp', `≥ ${R.minExpYears} years teaching/research in University, College or accredited research institution`, m.academicYears >= R.minExpYears, `${m.academicYears} yrs`, `${R.minExpYears} yrs`));
  } else if (post === 'Professor') {
    const R = RULES[post];
    c.push(crit('phd', 'Ph.D. awarded', phdAwarded, edu.phd?.status || 'None', 'Awarded'));
    c.push(crit('exp', `≥ ${R.minExpYears} years teaching/research experience`, m.academicYears >= R.minExpYears, `${m.academicYears} yrs`, `${R.minExpYears} yrs`));
    c.push(crit('assoc', `≥ ${R.minAssocProfYears} years as Associate Professor (included above)`, m.assocProfYears >= R.minAssocProfYears, `${m.assocProfYears} yrs`, `${R.minAssocProfYears} yrs`));
    c.push(crit('pubs', `≥ ${R.minPubs} publications in peer-reviewed / UGC-listed / Scopus / WoS journals`, m.qualifyingJournals >= R.minPubs, m.qualifyingJournals, R.minPubs));
  }

  const req = c.filter((x) => x.required);
  const status = req.some((x) => x.pass === false) ? 'Not Eligible'
    : req.some((x) => x.pass === null) ? 'Review' : 'Eligible';
  return { status, track, criteria: c, metrics: m };
}
