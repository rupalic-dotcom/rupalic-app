import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAILURE_CATEGORY,
  FRAMEWORK_STATUS,
  classifyFrameworks,
  evaluateScrutiny,
} from '../../src/services/scrutinyEvaluator.service.js';
import { listCoverageMatrix, resolveProgrammeMapping } from '../../src/config/scrutiny/programmeMap.js';
import { RULE_SOURCE_MATRIX } from '../../src/config/scrutiny/policy.js';
import { runScrutinyBatch } from '../../src/services/scrutiny.service.js';

const CUTOFF = '2026-12-01';
const DUAL_OVERRIDE = {
  programmeType: 'dual-test',
  coverageStatus: 'implemented',
  combinationPolicy: 'ALL_REQUIRED',
  frameworks: {
    UGC: { scope: 'APPLICABLE', source: 'UGC 2018 §4.1 II', explanation: 'Test dual UGC.' },
    AICTE: { scope: 'APPLICABLE', source: 'AICTE 2019 §5.2(c)(i)', explanation: 'Test dual AICTE.' },
  },
};

function dualAssocBase(over = {}) {
  return {
    school: 'SET',
    department: 'Computer Science',
    post: 'Associate Professor',
    personal: { category: 'Open' },
    education: {
      ug: { degree: 'B.Tech.', percentage: 72, class: 'First Class' },
      pg: { degree: 'M.Tech.', percentage: 68, class: 'First Class', year: 2012 },
      phd: { status: 'Awarded', awardDate: '2020-01-01' },
      netSet: { status: 'None' },
    },
    experience: [
      { type: 'Teaching', designation: 'Assistant Professor', orgType: 'University', from: '2018-01-01', to: '2026-12-01', current: true },
    ],
    publications: { uniqueQualifyingJournals: 7, journal: { scopus: 7, wos: 0, ugc: 0 } },
    ...over,
  };
}

// ---------- All 16 framework status pairs ----------
test('classifyFrameworks handles all 16 pairs of (UGC, AICTE) statuses accurately', () => {
  const S = FRAMEWORK_STATUS;
  const C = FAILURE_CATEGORY;
  const expected = [
    [S.ELIGIBLE, S.ELIGIBLE, C.NO_FAILURE, [], 'Eligible'],
    [S.ELIGIBLE, S.NOT_ELIGIBLE, C.AICTE_ONLY, ['AICTE'], 'Not Eligible'],
    [S.ELIGIBLE, S.REVIEW, C.PENDING_REVIEW, [], 'Manual Review'],
    [S.ELIGIBLE, S.NOT_APPLICABLE, C.NO_FAILURE, [], 'Eligible'],
    [S.NOT_ELIGIBLE, S.ELIGIBLE, C.UGC_ONLY, ['UGC'], 'Not Eligible'],
    [S.NOT_ELIGIBLE, S.NOT_ELIGIBLE, C.BOTH, ['UGC', 'AICTE'], 'Not Eligible'],
    [S.NOT_ELIGIBLE, S.REVIEW, C.PENDING_REVIEW, ['UGC'], 'Not Eligible'],
    [S.NOT_ELIGIBLE, S.NOT_APPLICABLE, C.UGC_ONLY, ['UGC'], 'Not Eligible'],
    [S.REVIEW, S.ELIGIBLE, C.PENDING_REVIEW, [], 'Manual Review'],
    [S.REVIEW, S.NOT_ELIGIBLE, C.PENDING_REVIEW, ['AICTE'], 'Not Eligible'],
    [S.REVIEW, S.REVIEW, C.PENDING_REVIEW, [], 'Manual Review'],
    [S.REVIEW, S.NOT_APPLICABLE, C.PENDING_REVIEW, [], 'Manual Review'],
    [S.NOT_APPLICABLE, S.ELIGIBLE, C.NO_FAILURE, [], 'Eligible'],
    [S.NOT_APPLICABLE, S.NOT_ELIGIBLE, C.AICTE_ONLY, ['AICTE'], 'Not Eligible'],
    [S.NOT_APPLICABLE, S.REVIEW, C.PENDING_REVIEW, [], 'Manual Review'],
    [S.NOT_APPLICABLE, S.NOT_APPLICABLE, C.PENDING_REVIEW, [], 'Manual Review'],
  ];

  assert.equal(expected.length, 16);
  for (const [u, a, cat, failed, allReqStatus] of expected) {
    const r = classifyFrameworks(u, a, 'ALL_REQUIRED');
    assert.equal(r.failureCategory, cat, `ALL_REQUIRED (${u}, ${a}) category`);
    assert.deepEqual(r.failedFrameworks, failed, `ALL_REQUIRED (${u}, ${a}) failedFrameworks`);
    const effectiveAllReq = u === S.NOT_APPLICABLE || a === S.NOT_APPLICABLE
      ? (u === S.NOT_APPLICABLE && a === S.NOT_APPLICABLE ? 'Manual Review' : allReqStatus)
      : allReqStatus;
    if (u !== S.NOT_APPLICABLE && a !== S.NOT_APPLICABLE) {
      assert.equal(r.status, effectiveAllReq, `ALL_REQUIRED (${u}, ${a}) status`);
    }
  }

  // DEMO-005 exact label check
  const demo5 = classifyFrameworks(S.NOT_ELIGIBLE, S.REVIEW, 'ALL_REQUIRED');
  assert.equal(demo5.failureCategory, C.PENDING_REVIEW);
  assert.equal(demo5.categoryLabel, 'UGC failed · AICTE pending');
  assert.deepEqual(demo5.failedFrameworks, ['UGC']);

  // N/A + N/A exact label
  const none = classifyFrameworks(S.NOT_APPLICABLE, S.NOT_APPLICABLE, 'UNRESOLVED');
  assert.equal(none.categoryLabel, 'No applicable framework. Verify mapping');

  // EITHER_SUFFICIENT vs UNSPECIFIED_DUAL vs SINGLE_UGC vs SINGLE_AICTE
  assert.equal(classifyFrameworks(S.ELIGIBLE, S.NOT_ELIGIBLE, 'EITHER_SUFFICIENT').status, 'Eligible');
  assert.equal(classifyFrameworks(S.NOT_ELIGIBLE, S.NOT_ELIGIBLE, 'EITHER_SUFFICIENT').status, 'Not Eligible');
  assert.equal(classifyFrameworks(S.NOT_ELIGIBLE, S.REVIEW, 'EITHER_SUFFICIENT').status, 'Manual Review');
  const dualUnspec = classifyFrameworks(S.ELIGIBLE, S.ELIGIBLE, 'UNSPECIFIED_DUAL');
  assert.equal(dualUnspec.status, 'Manual Review');
  assert.equal(dualUnspec.combinationReview, true);
  assert.equal(classifyFrameworks(S.NOT_ELIGIBLE, S.NOT_APPLICABLE, 'SINGLE_UGC').status, 'Not Eligible');
  assert.equal(classifyFrameworks(S.NOT_APPLICABLE, S.ELIGIBLE, 'SINGLE_AICTE').status, 'Eligible');
});

// ---------- Dual-framework publication & post-PhD thresholds ----------
test('dual-framework Associate Professor: 5 -> BOTH, 6 -> UGC_ONLY, 7 -> NO_FAILURE, 1 yr post-PhD -> AICTE_ONLY', () => {
  const ev = { goodAcademicRecord: true };
  const r5 = evaluateScrutiny(dualAssocBase({ publications: { uniqueQualifyingJournals: 5 } }), {
    cutoffDate: CUTOFF,
    mappingOverride: DUAL_OVERRIDE,
    evidence: ev,
  });
  assert.equal(r5.failureCategory, 'BOTH');
  assert.equal(r5.frameworks.UGC.criteria.find((c) => c.key === 'UGC.associate.publications').shortfall, 2);
  assert.equal(r5.frameworks.AICTE.criteria.find((c) => c.key === 'AICTE.associate.publications').shortfall, 1);

  const r6 = evaluateScrutiny(dualAssocBase({ publications: { uniqueQualifyingJournals: 6 } }), {
    cutoffDate: CUTOFF,
    mappingOverride: DUAL_OVERRIDE,
    evidence: ev,
  });
  assert.equal(r6.failureCategory, 'UGC_ONLY');
  assert.equal(r6.frameworks.UGC.status, 'NOT_ELIGIBLE');
  assert.equal(r6.frameworks.AICTE.status, 'ELIGIBLE');

  const r7 = evaluateScrutiny(dualAssocBase({ publications: { uniqueQualifyingJournals: 7 } }), {
    cutoffDate: CUTOFF,
    mappingOverride: DUAL_OVERRIDE,
    evidence: ev,
  });
  assert.equal(r7.failureCategory, 'NO_FAILURE');
  assert.equal(r7.status, 'Eligible');

  // 7 papers, 8 total yrs, ONLY 1 post-PhD year -> UGC passes (no 2-yr post-PhD check!), AICTE fails
  const rPost = evaluateScrutiny(
    dualAssocBase({
      education: {
        ug: { degree: 'B.Tech.', percentage: 72, class: 'First Class' },
        pg: { degree: 'M.Tech.', percentage: 68, class: 'First Class', year: 2012 },
        phd: { status: 'Awarded', awardDate: '2025-12-01' },
      },
    }),
    { cutoffDate: CUTOFF, mappingOverride: DUAL_OVERRIDE, evidence: ev }
  );
  assert.equal(rPost.failureCategory, 'AICTE_ONLY');
  assert.equal(rPost.frameworks.UGC.status, 'ELIGIBLE');
  assert.equal(rPost.frameworks.AICTE.status, 'NOT_ELIGIBLE');
});

// ---------- Non-negotiable research score exclusion ----------
test('research scores absent/null/malformed/0/74/75/119/120/999 produce identical results and no score criterion', () => {
  const scores = [undefined, null, 'bad-value', 0, 74, 75, 119, 120, 999];
  const snapshots = scores.map((score) => {
    const app = dualAssocBase({
      researchScore: score,
      apiScore: score,
      score,
      publications: { uniqueQualifyingJournals: 5, researchScore: score },
    });
    const res = evaluateScrutiny(app, {
      cutoffDate: CUTOFF,
      mappingOverride: DUAL_OVERRIDE,
      evidence: { goodAcademicRecord: true },
    });
    // Ensure zero score criteria anywhere
    for (const fw of ['UGC', 'AICTE']) {
      for (const c of res.frameworks[fw].criteria) {
        assert.ok(!/score/i.test(c.key), `Unexpected score key: ${c.key}`);
        assert.ok(!/research score|api score/i.test(c.label), `Unexpected score label: ${c.label}`);
      }
    }
    return JSON.stringify({
      status: res.status,
      failureCategory: res.failureCategory,
      ugc: res.frameworks.UGC.criteria.map((c) => [c.key, c.pass]),
      aicte: res.frameworks.AICTE.criteria.map((c) => [c.key, c.pass]),
    });
  });

  assert.equal(new Set(snapshots).size, 1, 'Changing research scores changed scrutiny outcome!');
});

// ---------- Exact calendar anniversary post-PhD boundary ----------
test('AICTE Associate Professor post-Ph.D. exact 2-year boundary passes; 1 day below fails', () => {
  const mk = (awardDate) =>
    evaluateScrutiny(
      dualAssocBase({
        education: {
          ug: { degree: 'B.Tech.', percentage: 70, class: 'First Class' },
          pg: { degree: 'M.Tech.', percentage: 70, class: 'First Class' },
          phd: { status: 'Awarded', awardDate },
        },
        publications: { uniqueQualifyingJournals: 6 },
      }),
      { cutoffDate: '2026-12-01' }
    );

  const exact = mk('2024-12-01');
  assert.equal(exact.frameworks.AICTE.criteria.find((c) => c.key === 'AICTE.associate.postPhdExperience').pass, true);
  assert.equal(exact.status, 'Eligible');

  const oneDayShort = mk('2024-12-02');
  assert.equal(oneDayShort.frameworks.AICTE.criteria.find((c) => c.key === 'AICTE.associate.postPhdExperience').pass, false);
  assert.equal(oneDayShort.status, 'Not Eligible');
});

// ---------- UGC & AICTE Professor OR routes ----------
test('UGC Professor Route B passes independently; AICTE Professor 6+2 and 10 options pass, career-only reviews', () => {
  const ugcProfRouteB = evaluateScrutiny(
    {
      school: 'SHSS',
      department: 'Psychology',
      post: 'Professor',
      education: { pg: { degree: 'M.A.', percentage: 65 }, phd: { status: 'Awarded', awardDate: '2014-01-01' } },
      experience: [{ type: 'Industry', orgType: 'Industry', from: '2010-01-01', to: '2026-12-01' }],
      publications: { uniqueQualifyingJournals: 2 }, // fails Route A (needs 10)
    },
    { cutoffDate: CUTOFF, evidence: { outstandingProfessionalVerified: true } }
  );
  assert.equal(ugcProfRouteB.status, 'Eligible');
  assert.equal(ugcProfRouteB.frameworks.UGC.selectedRoute, 'UGC.PROF.B');
  // Unused Route A failures must NOT pollute passing Route B criteria
  assert.ok(ugcProfRouteB.frameworks.UGC.criteria.every((c) => c.route === 'UGC.PROF.B' && c.pass === true));

  const aicteProfBase = {
    school: 'SET',
    department: 'Mechanical Engineering',
    post: 'Professor',
    education: {
      ug: { degree: 'B.E.', class: 'First Class' },
      pg: { degree: 'M.Tech.', class: 'First Class' },
      phd: { status: 'Awarded', awardDate: '2012-01-01' },
    },
    experience: [
      { type: 'Teaching', designation: 'Assistant Professor', orgType: 'University', from: '2012-01-01', to: '2020-01-01' },
      { type: 'Teaching', designation: 'Associate Professor', orgType: 'University', from: '2020-01-01', to: '2026-12-01' },
    ],
    publications: { uniqueQualifyingJournals: 12 },
  };
  assert.equal(
    evaluateScrutiny(aicteProfBase, { cutoffDate: CUTOFF }).status,
    'Manual Review', // career totals alone need appointment-level proof!
  );
  assert.equal(
    evaluateScrutiny(aicteProfBase, { cutoffDate: CUTOFF, evidence: { assocProfPublications: 10 } }).status,
    'Eligible'
  );
  assert.equal(
    evaluateScrutiny(aicteProfBase, { cutoffDate: CUTOFF, evidence: { assocProfPublications: 6, guidedPhds: 2 } }).status,
    'Eligible'
  );
  assert.equal(
    evaluateScrutiny(
      { ...aicteProfBase, publications: { uniqueQualifyingJournals: 4 } },
      { cutoffDate: CUTOFF }
    ).status,
    'Not Eligible'
  );
});

// ---------- Marks relaxation, exemptions, foreign route, Management, Integrated M.Tech ----------
test('UGC Assistant Professor relaxation, exemption, and foreign top-500 route work independently', () => {
  const base = {
    school: 'SHSS',
    department: 'Economics',
    post: 'Assistant Professor',
    personal: { category: 'SC' },
    education: { pg: { degree: 'M.A.', percentage: 50, year: 2018 }, phd: { status: 'None' }, netSet: { status: 'NET' } },
  };
  assert.equal(evaluateScrutiny(base, { cutoffDate: CUTOFF, evidence: { relaxationVerified: true } }).status, 'Eligible');
  assert.equal(evaluateScrutiny(base, { cutoffDate: CUTOFF }).status, 'Manual Review');
  assert.equal(
    evaluateScrutiny(
      { ...base, personal: { category: 'Open' }, education: { ...base.education, pg: { degree: 'M.A.', percentage: 55 } } },
      { cutoffDate: CUTOFF }
    ).status,
    'Eligible'
  );
  assert.equal(
    evaluateScrutiny(
      { ...base, education: { pg: { degree: 'M.A.', percentage: 60 }, phd: { status: 'Awarded' }, netSet: { status: 'None' } } },
      { cutoffDate: CUTOFF }
    ).status,
    'Manual Review'
  );
  assert.equal(
    evaluateScrutiny(
      { ...base, education: { pg: { degree: 'M.A.', percentage: 48 }, phd: { status: 'Awarded' }, netSet: { status: 'None' } } },
      { cutoffDate: CUTOFF, evidence: { foreignTop500Phd: true, foreignRanker: 'QS' } }
    ).status,
    'Eligible'
  );

  // Pursuing PhD never establishes exemption
  assert.equal(
    evaluateScrutiny(
      { ...base, education: { pg: { degree: 'M.A.', percentage: 60 }, phd: { status: 'Pursuing' }, netSet: { status: 'None' } } },
      { cutoffDate: CUTOFF }
    ).status,
    'Not Eligible'
  );
});

test('AICTE Management excludes pre-master experience; Engineering accepts integrated M.Tech; overlaps merged once', () => {
  const mgmtEarly = evaluateScrutiny(
    {
      school: 'SBM',
      department: 'MBA',
      post: 'Assistant Professor',
      education: {
        ug: { degree: 'B.Com.', class: 'First Class' },
        pg: { degree: 'MBA', class: 'First Class', awardDate: '2025-06-01' },
      },
      experience: [
        { type: 'Industry', orgType: 'Industry', from: '2020-01-01', to: '2025-06-01' }, // pre-MBA excluded!
        { type: 'Industry', orgType: 'Industry', from: '2025-06-01', to: '2026-12-01' }, // only 1.5 yrs post-MBA!
      ],
    },
    { cutoffDate: CUTOFF }
  );
  assert.equal(mgmtEarly.status, 'Not Eligible');

  const engInt = evaluateScrutiny(
    {
      school: 'SET',
      department: 'Electrical Engineering',
      post: 'Assistant Professor',
      education: { pg: { degree: 'Integrated M.Tech.', class: 'Distinction' } },
    },
    { cutoffDate: CUTOFF }
  );
  assert.equal(engInt.status, 'Eligible');
});

// ---------- Programme mapping & coverage matrix ----------
test('Mathematics & Physics in SET map to UGC only; SSM CS differs from SET CS; unknown goes to Review', () => {
  const mathMap = resolveProgrammeMapping({ school: 'SET', department: 'Mathematics', post: 'Associate Professor', cutoffDate: CUTOFF });
  assert.equal(mathMap.frameworks.UGC.scope, 'APPLICABLE');
  assert.equal(mathMap.frameworks.AICTE.scope, 'NOT_APPLICABLE');

  const ssmCs = resolveProgrammeMapping({ school: 'SSM', department: 'Computer Science', post: 'Assistant Professor', cutoffDate: CUTOFF });
  const setCs = resolveProgrammeMapping({ school: 'SET', department: 'Computer Science', post: 'Assistant Professor', cutoffDate: CUTOFF });
  assert.equal(ssmCs.frameworks.UGC.scope, 'APPLICABLE');
  assert.equal(setCs.frameworks.AICTE.scope, 'APPLICABLE');

  const unknown = evaluateScrutiny({ school: 'UNKNOWN', department: 'Quantum Basket Weaving', post: 'Professor' }, { cutoffDate: CUTOFF });
  assert.equal(unknown.status, 'Manual Review');
  assert.equal(unknown.frameworks.UGC.scope, 'UNRESOLVED');
  assert.equal(unknown.frameworks.AICTE.scope, 'UNRESOLVED');

  // Verify SEIY is completely removed and SSM/SHSS/SDA (including Design & Film Making) are UGC-only and implemented
  const matrix = listCoverageMatrix();
  assert.equal(matrix.length, 48); // 16 active departments × 3 posts
  assert.ok(!matrix.some((row) => row.schoolId === 'SEIY'));
  for (const row of matrix.filter((r) => ['SSM', 'SHSS', 'SDA'].includes(r.schoolId))) {
    assert.equal(row.combinationPolicy, 'SINGLE_UGC', `${row.schoolId}|${row.department} should be SINGLE_UGC`);
    assert.equal(row.ugcScope, 'APPLICABLE', `${row.schoolId}|${row.department} UGC scope`);
    assert.equal(row.aicteScope, 'NOT_APPLICABLE', `${row.schoolId}|${row.department} AICTE scope`);
    assert.equal(row.coverageStatus, 'implemented', `${row.schoolId}|${row.department} coverageStatus`);
  }
  assert.ok(RULE_SOURCE_MATRIX.length >= 25);
});

// ---------- Regression case: Mathematics Associate Professor ----------
test('Mathematics Associate Professor regression case + 5 preview rows + unmatched accounting', async () => {
  const mathData = {
    school: 'SET',
    department: 'Mathematics',
    post: 'Associate Professor',
    personal: { category: 'Open' },
    education: { pg: { degree: 'M.Sc.', percentage: 64 }, phd: { status: 'Pursuing' } },
    experience: [],
    publications: { uniqueQualifyingJournals: 0, journal: { scopus: 0, wos: 0, ugc: 0 } },
  };

  const imported = {
    hasFailedCriteriaColumn: true,
    warnings: [],
    rows: [
      {
        rowNumber: 2,
        appNo: 'DEMO-MATH',
        school: 'SET',
        department: 'Mathematics',
        specialization: '',
        post: 'Associate Professor',
        workbookName: 'Synthetic Math Candidate',
        workbook: {
          status: 'Not Eligible',
          canonicalStatus: 'Not Eligible',
          reasons: ['Ph.D. awarded', '≥ 2 years experience after Ph.D. (recognized institutions)'],
          formulaColumns: [],
        },
        importFlags: [],
      },
      {
        rowNumber: 3,
        appNo: 'UNMATCHED-1',
        school: 'SET',
        department: 'Mathematics',
        specialization: '',
        post: 'Associate Professor',
        workbookName: 'Missing Candidate',
        workbook: { status: 'Not Eligible', canonicalStatus: 'Not Eligible', reasons: ['Ph.D. awarded'], formulaColumns: [] },
        importFlags: [],
      },
      {
        rowNumber: 4,
        appNo: 'CONFLICT-1',
        school: 'SET',
        department: 'Physics',
        specialization: '',
        post: 'Professor',
        workbookName: 'Mismatch',
        workbook: { status: 'Eligible', canonicalStatus: 'Eligible', reasons: [], formulaColumns: [] },
        importFlags: [],
      },
    ],
  };

  const dbMap = new Map([
    [
      'DEMO-MATH',
      {
        id: 101,
        app_no: 'DEMO-MATH',
        school: 'SET',
        department: 'Mathematics',
        specialization: '',
        post: 'Associate Professor',
        name: 'Synthetic Math Candidate',
        elig_status: 'Not Eligible',
        elig: { track: 'general', criteria: [{ key: 'phd', label: 'Ph.D. awarded', required: true, pass: false }] },
        data: mathData,
      },
    ],
    [
      'CONFLICT-1',
      {
        id: 102,
        app_no: 'CONFLICT-1',
        school: 'SBM',
        department: 'MBA',
        specialization: '',
        post: 'Professor',
        name: 'SECRET OTHER RECORD',
        elig_status: 'Not Eligible',
        elig: { criteria: [] },
        data: mathData,
      },
    ],
  ]);

  const result = await runScrutinyBatch({
    imported,
    cutoffDate: CUTOFF,
    deptCfgOverride: { add: [], hide: [] },
    fetchByAppNo: async (ids) => ids.map((id) => dbMap.get(id)).filter(Boolean),
    evidenceByAppNo: { 'DEMO-MATH': { goodAcademicRecord: true } },
  });

  const mathRow = result.rows[0];
  assert.equal(mathRow.match, 'matched');
  assert.equal(mathRow.preview.failureCategory, 'UGC_ONLY');
  assert.equal(mathRow.preview.frameworks.UGC.status, 'NOT_ELIGIBLE');
  assert.equal(mathRow.preview.frameworks.AICTE.status, 'NOT_APPLICABLE');
  assert.equal(mathRow.preview.status, 'Not Eligible');
  assert.equal(mathRow.comparison.statusVsWorkbook, 'match');
  assert.equal(mathRow.comparison.reasons, 'different');
  assert.equal(mathRow.comparison.hasDiscrepancy, true);
  // 3 failed requirements: Ph.D., 8 yrs, 7 papers; 2 newly identified!
  const ugcFailed = mathRow.preview.frameworks.UGC.criteria.filter((c) => c.required && c.pass === false);
  assert.equal(ugcFailed.length, 3);
  assert.deepEqual(
    mathRow.comparison.newlyIdentifiedKeys.sort(),
    ['UGC.associate.experience', 'UGC.associate.publications']
  );
  assert.ok(mathRow.comparison.inapplicableHistorical.some((x) => /post-ph\.d|experience after ph\.d/i.test(x.label)));

  // Unmatched row
  assert.equal(result.rows[1].match, 'unmatched');
  assert.equal(result.rows[1].preview, null);
  assert.ok(result.rows[1].reviewFlags.includes('NO_VERIFIED_MATCH'));

  // Conflicting scope row must NOT leak SECRET OTHER RECORD!
  assert.equal(result.rows[2].match, 'conflict');
  assert.equal(result.rows[2].preview, null);
  assert.equal(result.rows[2].stored, null);
  assert.ok(!JSON.stringify(result.rows[2]).includes('SECRET OTHER RECORD'));

  // Accounting invariants
  const catSum = Object.values(result.summary.failureCategories).reduce((a, b) => a + b, 0);
  assert.equal(catSum + result.summary.unavailable, result.summary.rows);
  assert.equal(Object.values(result.summary.frameworkCounts.UGC).reduce((a, b) => a + b, 0), result.summary.evaluated);
  assert.equal(Object.values(result.summary.frameworkCounts.AICTE).reduce((a, b) => a + b, 0), result.summary.evaluated);
});

// ---------- 5-row preview replay (all 5 categories) ----------
test('replays DEMO-001..DEMO-005 plus unmatched row with exact category totals', async () => {
  const mkRow = (rowNumber, appNo, dept, post) => ({
    rowNumber,
    appNo,
    school: 'SET',
    department: dept,
    specialization: '',
    post,
    workbookName: appNo,
    workbook: { status: 'Not Eligible', canonicalStatus: 'Not Eligible', reasons: [], formulaColumns: [] },
    importFlags: [],
  });
  const imported = {
    hasFailedCriteriaColumn: true,
    warnings: [],
    rows: [
      mkRow(2, 'DEMO-001', 'Computer Science', 'Associate Professor'),
      mkRow(3, 'DEMO-002', 'Computer Science', 'Associate Professor'),
      mkRow(4, 'DEMO-003', 'Computer Science', 'Associate Professor'),
      mkRow(5, 'DEMO-004', 'Mathematics', 'Associate Professor'),
      mkRow(6, 'DEMO-005', 'Computer Science', 'Associate Professor'),
      mkRow(7, 'DEMO-999', 'Mathematics', 'Associate Professor'),
    ],
  };

  const makeDb = (id, appNo, dept, data) => ({
    id,
    app_no: appNo,
    school: 'SET',
    department: dept,
    specialization: '',
    post: 'Associate Professor',
    name: appNo,
    elig_status: 'Not Eligible',
    elig: { criteria: [] },
    data,
  });

  const dbRows = [
    makeDb(1, 'DEMO-001', 'Computer Science', dualAssocBase({ publications: { uniqueQualifyingJournals: 6 } })), // UGC only
    makeDb(
      2,
      'DEMO-002',
      'Computer Science',
      dualAssocBase({
        education: { ug: { degree: 'B.Tech.', class: 'First Class' }, pg: { degree: 'M.Tech.', percentage: 68, class: 'First Class' }, phd: { status: 'Awarded', awardDate: '2025-12-01' } },
      })
    ), // AICTE only
    makeDb(3, 'DEMO-003', 'Computer Science', dualAssocBase({ publications: { uniqueQualifyingJournals: 5 } })), // Both
    makeDb(4, 'DEMO-004', 'Mathematics', { ...dualAssocBase({ department: 'Mathematics' }), publications: { uniqueQualifyingJournals: 7 } }), // No failure (AICTE N/A)
    makeDb(
      5,
      'DEMO-005',
      'Computer Science',
      dualAssocBase({
        publications: { uniqueQualifyingJournals: 6 }, // UGC fails (6 < 7)
        education: { ug: { degree: 'B.Tech.', class: '' }, pg: { degree: 'M.Tech.', percentage: 68, class: '' }, phd: { status: 'Awarded', awardDate: '2020-01-01' } }, // AICTE review (missing class!)
      })
    ), // Pending review (UGC failed · AICTE pending)
  ];

  const mappingOverrides = {
    'DEMO-001': DUAL_OVERRIDE,
    'DEMO-002': DUAL_OVERRIDE,
    'DEMO-003': DUAL_OVERRIDE,
    'DEMO-005': DUAL_OVERRIDE,
  };
  const evidenceByAppNo = {
    'DEMO-001': { goodAcademicRecord: true },
    'DEMO-002': { goodAcademicRecord: true },
    'DEMO-003': { goodAcademicRecord: true },
    'DEMO-004': { goodAcademicRecord: true },
    'DEMO-005': { goodAcademicRecord: true },
  };

  const res = await runScrutinyBatch({
    imported,
    cutoffDate: CUTOFF,
    deptCfgOverride: { add: [], hide: [] },
    fetchByAppNo: async (ids) => dbRows.filter((d) => ids.includes(d.app_no)),
    mappingOverrides,
    evidenceByAppNo,
  });

  assert.deepEqual(res.summary.failureCategories, {
    UGC_ONLY: 1,
    AICTE_ONLY: 1,
    BOTH: 1,
    NO_FAILURE: 1,
    PENDING_REVIEW: 1,
  });
  assert.equal(res.summary.unavailable, 1);
  assert.equal(res.rows[4].preview.categoryLabel, 'UGC failed · AICTE pending');
  assert.equal(res.rows[4].preview.frameworks.UGC.status, 'NOT_ELIGIBLE');
  assert.equal(res.rows[4].preview.failureCategory, 'PENDING_REVIEW');
  // Multiple failed criteria must not multiply counts!
  assert.equal(res.summary.frameworkCounts.UGC.NOT_ELIGIBLE, 3); // DEMO-001, DEMO-003, DEMO-005
});

// ---------- Suppressed score reason preserves adjacent publication reason ----------
test('score-only workbook reason is suppressed without discarding adjacent publication reason', async () => {
  const imported = {
    hasFailedCriteriaColumn: true,
    warnings: [],
    rows: [
      {
        rowNumber: 2,
        appNo: 'SCORE-1',
        school: 'SET',
        department: 'Mathematics',
        specialization: '',
        post: 'Associate Professor',
        workbookName: 'Score Test',
        workbook: {
          status: 'Not Eligible',
          canonicalStatus: 'Not Eligible',
          reasons: ['Research score >= 75', 'Research score >= 75 and 7 publications'],
          formulaColumns: [],
        },
        importFlags: [],
      },
    ],
  };

  const dbRow = {
    id: 201,
    app_no: 'SCORE-1',
    school: 'SET',
    department: 'Mathematics',
    specialization: '',
    post: 'Associate Professor',
    name: 'Score Test',
    elig_status: 'Not Eligible',
    elig: { criteria: [{ key: 'researchScore', label: 'Research score >= 75', required: true, pass: false }] },
    data: {
      school: 'SET',
      department: 'Mathematics',
      post: 'Associate Professor',
      personal: { category: 'Open' },
      education: { pg: { degree: 'M.Sc.', percentage: 65 }, phd: { status: 'Awarded', awardDate: '2016-01-01' } },
      experience: [{ type: 'Teaching', orgType: 'University', from: '2016-01-01', to: '2026-12-01' }],
      publications: { uniqueQualifyingJournals: 5 },
    },
  };

  const res = await runScrutinyBatch({
    imported,
    cutoffDate: CUTOFF,
    deptCfgOverride: { add: [], hide: [] },
    fetchByAppNo: async () => [dbRow],
    evidenceByAppNo: { 'SCORE-1': { goodAcademicRecord: true } },
  });

  const comp = res.rows[0].comparison;
  assert.deepEqual(comp.suppressedScoreReasons, ['Research score >= 75']);
  // Publication reason beside score was NOT suppressed — it covered UGC.associate.publications!
  assert.ok(!comp.newlyIdentifiedKeys.includes('UGC.associate.publications'));
  assert.equal(res.rows[0].stored.criteria.length, 0); // score-only stored criterion excluded
});

// ---------- 5,000-row performance benchmark ----------
test('processes 5,000 synthetic rows cleanly within budget', async () => {
  const N = 5000;
  const rows = [];
  const dbRows = [];
  for (let i = 1; i <= N; i += 1) {
    const appNo = `PERF-${String(i).padStart(5, '0')}`;
    rows.push({
      rowNumber: i + 1,
      appNo,
      school: 'SET',
      department: i % 2 === 0 ? 'Mathematics' : 'Computer Science',
      specialization: '',
      post: 'Associate Professor',
      workbookName: `Synth ${i}`,
      workbook: { status: 'Not Eligible', canonicalStatus: 'Not Eligible', reasons: ['Ph.D. awarded'], formulaColumns: [] },
      importFlags: [],
    });
    dbRows.push({
      id: i,
      app_no: appNo,
      school: 'SET',
      department: i % 2 === 0 ? 'Mathematics' : 'Computer Science',
      specialization: '',
      post: 'Associate Professor',
      name: `Synth ${i}`,
      elig_status: 'Not Eligible',
      elig: { criteria: [] },
      data: dualAssocBase({
        department: i % 2 === 0 ? 'Mathematics' : 'Computer Science',
        publications: { uniqueQualifyingJournals: i % 9 },
      }),
    });
  }
  const dbMap = new Map(dbRows.map((d) => [d.app_no, d]));
  const start = performance.now();
  const res = await runScrutinyBatch({
    imported: { hasFailedCriteriaColumn: true, warnings: [], rows },
    cutoffDate: CUTOFF,
    deptCfgOverride: { add: [], hide: [] },
    fetchByAppNo: async (ids) => ids.map((id) => dbMap.get(id)).filter(Boolean),
  });
  const elapsedMs = Math.round(performance.now() - start);
  const bytes = Buffer.byteLength(JSON.stringify(res), 'utf8');
  console.log(`[perf] 5000 rows: ${elapsedMs} ms, payload=${(bytes / (1024 * 1024)).toFixed(2)} MiB, rss=${(process.memoryUsage().rss / (1024 * 1024)).toFixed(1)} MiB`);
  assert.equal(res.summary.rows, N);
  assert.equal(res.summary.evaluated, N);
  assert.ok(elapsedMs < 15000, `Expected <15s, took ${elapsedMs}ms`);
});
