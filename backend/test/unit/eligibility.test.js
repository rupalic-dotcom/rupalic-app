import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEligibility, computeMetrics } from '../../src/services/eligibility.service.js';

const NOW = new Date('2026-06-01T00:00:00Z');

const baseApp = (over = {}) => ({
  school: 'SET',
  department: 'Computer Science',
  post: 'Associate Professor',
  education: {
    ug: { degree: 'B.Tech.', percentage: 75 },
    pg: { degree: 'M.Tech.', percentage: 78 },
    phd: { status: 'Awarded', awardDate: '2018-01-01' },
    netSet: { status: 'None' },
  },
  experience: [
    { type: 'Teaching', designation: 'Assistant Professor', orgType: 'College', from: '2015-01-01', to: '2020-01-01' },
    { type: 'Teaching', designation: 'Associate Professor', orgType: 'University', from: '2020-01-01', to: '2026-01-01' },
    // Overlapping research job at same time must NOT double-count
    { type: 'Research', designation: 'Research Associate / Scientist', orgType: 'University', from: '2017-01-01', to: '2021-01-01' },
    // Industry experience must NOT count toward academicYears or postPhdYears
    { type: 'Industry', designation: 'Industry role', orgType: 'Industry', from: '2012-01-01', to: '2015-01-01' },
  ],
  publications: {
    journal: { scopus: 10, wos: 4, ugc: 2, nonIndexed: 1 },
    conference: { intl: { count: 3, scopus: true, scopusCount: 2 }, national: { count: 1, scopus: false } },
    quartile: { q1: 2, q2: 3 },
    uniqueQualifyingJournals: 12,
    citations: 150,
    hIndex: 7,
    i10Index: 6,
  },
  projects: [{ amount: 500000 }],
  patents: [{ type: 'Product' }],
  ...over,
});

test('overlapping experience intervals merge without double counting', () => {
  const m = computeMetrics(baseApp(), NOW);
  // 2015-01-01 to 2026-01-01 = ~11 yrs academic (overlapping research NOT added)
  assert.ok(m.academicYears >= 10.9 && m.academicYears <= 11.1, `academicYears=${m.academicYears}`);
  assert.ok(m.industryYears >= 2.9 && m.industryYears <= 3.1, `industryYears=${m.industryYears}`);
  assert.ok(m.assocProfYears >= 5.9 && m.assocProfYears <= 6.1, `assocProfYears=${m.assocProfYears}`);
  assert.equal(m.qualifyingJournals, 12);
  assert.equal(m.conferenceScopus, 2);
});

test('postPhdYears excludes non-recognized orgType even if type is Research', () => {
  const app = baseApp({
    education: {
      ug: { degree: 'B.Tech.', percentage: 75, class: 'First Class' },
      pg: { degree: 'M.Tech.', percentage: 78, class: 'First Class' },
      phd: { status: 'Awarded', awardDate: '2018-01-01' },
      netSet: { status: 'None' },
    },
    experience: [
      // Post-PhD Research role at Industry (excluded from academic postPhdYears metric)
      { type: 'Research', designation: 'Research Associate / Scientist', orgType: 'Industry', from: '2019-01-01', to: '2025-01-01' },
      // Post-PhD Teaching role at College for 1 year only
      { type: 'Teaching', designation: 'Assistant Professor', orgType: 'College', from: '2024-01-01', to: '2025-01-01' },
    ],
  });
  const m = computeMetrics(app, NOW);
  assert.ok(m.postPhdYears >= 0.9 && m.postPhdYears <= 1.1, `expected ~1 yr, got ${m.postPhdYears}`);
  const elig = checkEligibility(app, { add: [], hide: [] }, NOW);
  assert.equal(elig.status, 'Not Eligible');
  // Under AICTE Associate Professor, total teaching+research+industry is ~6 yrs (< 8 yrs required)
  assert.equal(elig.criteria.find((c) => c.key === 'AICTE.associate.experience').pass, false);
});

test('Associate Professor and Professor eligibility checks follow unified rules', () => {
  const assocApp = baseApp({
    education: {
      ug: { degree: 'B.Tech.', percentage: 75, class: 'First Class' },
      pg: { degree: 'M.Tech.', percentage: 78, class: 'First Class' },
      phd: { status: 'Awarded', awardDate: '2018-01-01' },
      netSet: { status: 'None' },
    },
  });
  assert.equal(checkEligibility(assocApp, { add: [], hide: [] }, NOW).status, 'Eligible');
  // AICTE Professor with career totals only requires appointment-level publication/supervision proof
  const profElig = checkEligibility(baseApp({ ...assocApp, post: 'Professor' }), { add: [], hide: [] }, NOW);
  assert.equal(profElig.status, 'Manual Review');
  assert.match(profElig.reasonSummary, /Verify \/ Ask for:/);

  const lowPubs = checkEligibility(
    baseApp({
      ...assocApp,
      post: 'Professor',
      publications: { journal: { scopus: 5, wos: 0, ugc: 0 }, uniqueQualifyingJournals: 5 },
    }),
    { add: [], hide: [] },
    NOW
  );
  assert.equal(lowPubs.status, 'Not Eligible');
});

test('Assistant Professor engineering vs UGC tracks with actionable Manual Review reasons', () => {
  const engFail = checkEligibility(
    baseApp({
      post: 'Assistant Professor',
      department: 'Mechanical Engineering',
      education: {
        ug: { degree: 'B.Sc.', percentage: 70, class: 'First Class' },
        pg: { degree: 'M.Sc.', percentage: 80, class: 'First Class' },
        phd: { status: 'None' },
        netSet: { status: 'None' },
      },
    }),
    { add: [], hide: [] },
    NOW
  );
  assert.equal(engFail.status, 'Not Eligible');

  const engReview = checkEligibility(
    baseApp({
      post: 'Assistant Professor',
      department: 'Mechanical Engineering',
      education: {
        ug: { degree: 'B.Tech.', percentage: 72, class: 'First Class' },
        pg: { degree: 'Other', percentage: 80, class: 'First Class' },
        phd: { status: 'None' },
        netSet: { status: 'None' },
      },
    }),
    { add: [], hide: [] },
    NOW
  );
  assert.equal(engReview.status, 'Manual Review');
  assert.match(engReview.reasonSummary, /Manual Review:/);
  assert.match(engReview.reasonSummary, /Verify \/ Ask for:/);

  const sdaDesignPass = checkEligibility(
    baseApp({
      post: 'Assistant Professor',
      school: 'SDA',
      department: 'Design',
      education: { pg: { degree: 'M.Des.', percentage: 62 }, phd: { status: 'None' }, netSet: { status: 'NET' } },
    }),
    { add: [], hide: [] },
    NOW
  );
  assert.equal(sdaDesignPass.status, 'Eligible');
  assert.equal(sdaDesignPass.track, 'ugc');

  const genPass = checkEligibility(
    baseApp({
      post: 'Assistant Professor',
      school: 'SHSS',
      department: 'Psychology',
      education: { pg: { degree: 'M.A.', percentage: 60 }, phd: { status: 'None' }, netSet: { status: 'NET' } },
    }),
    { add: [], hide: [] },
    NOW
  );
  assert.equal(genPass.status, 'Eligible');
  assert.equal(genPass.track, 'ugc');
});
