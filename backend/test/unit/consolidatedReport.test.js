import test from 'node:test';
import assert from 'node:assert/strict';
import { buildConsolidatedReportWorkbook } from '../../src/services/consolidatedReport.service.js';

test('consolidated report builds Summary, All Candidates, and per-school sheets, excludes SEIY, applies UGC to SDA, and explains Manual Review clearly', async () => {
  const rawRows = [
    {
      app_no: 'DESPU/FR/2026/0010',
      name: '=EVIL() Design',
      school: 'SDA',
      department: 'Design',
      specialization: 'Product Design',
      post: 'Assistant Professor',
      data: {
        school: 'SDA',
        department: 'Design',
        post: 'Assistant Professor',
        personal: { category: 'Open', fullName: '=EVIL() Design' },
        education: {
          ug: { degree: 'B.Des.', percentage: 70, class: 'First Class' },
          pg: { degree: 'M.Des.', percentage: 64, class: 'First Class' },
          phd: { status: 'None' },
          netSet: { status: 'NET' },
        },
        experience: [],
        publications: { uniqueQualifyingJournals: 0 },
      },
    },
    {
      app_no: 'DESPU/FR/2026/0011',
      name: 'Nisha Verma',
      school: 'SET',
      department: 'Computer Science',
      specialization: '',
      post: 'Assistant Professor',
      data: {
        school: 'SET',
        department: 'Computer Science',
        post: 'Assistant Professor',
        personal: { category: 'Open', fullName: 'Nisha Verma' },
        education: {
          ug: { degree: 'B.Tech.', percentage: 72, class: 'First Class' },
          pg: { degree: 'Other', percentage: 74, class: 'First Class' },
          phd: { status: 'None' },
          netSet: { status: 'None' },
        },
        experience: [],
        publications: { uniqueQualifyingJournals: 0 },
      },
    },
    {
      app_no: 'DESPU/FR/2026/0012',
      name: 'Removed School Row',
      school: 'SEIY',
      department: 'Sanskrit',
      specialization: '',
      post: 'Assistant Professor',
      data: {
        school: 'SEIY',
        department: 'Sanskrit',
        post: 'Assistant Professor',
        personal: { category: 'Open', fullName: 'Removed School Row' },
        education: { pg: { degree: 'M.A.', percentage: 65 }, phd: { status: 'None' }, netSet: { status: 'NET' } },
      },
    },
    {
      app_no: 'DESPU/FR/2026/0013',
      name: 'Rohan Joshi',
      school: 'SHSS',
      department: 'Economics',
      specialization: '',
      post: 'Associate Professor',
      data: {
        school: 'SHSS',
        department: 'Economics',
        post: 'Associate Professor',
        personal: { category: 'Open', fullName: 'Rohan Joshi' },
        education: {
          pg: { degree: 'M.A.', percentage: 62 },
          phd: { status: 'Pursuing' },
          netSet: { status: 'None' },
        },
        experience: [],
        publications: { uniqueQualifyingJournals: 2 },
      },
    },
  ];

  const { workbook, meta } = await buildConsolidatedReportWorkbook(rawRows, {
    cutoffDate: '2026-12-25',
  });

  // SEIY excluded -> 3 rows total (1 Eligible, 1 Manual Review, 1 Not Eligible)
  assert.equal(meta.totalRows, 3);
  assert.equal(meta.eligible, 1);
  assert.equal(meta.manualReview, 1);
  assert.equal(meta.notEligible, 1);

  const sheetNames = workbook.worksheets.map((s) => s.name);
  assert.deepEqual(sheetNames, [
    'Summary',
    'All Candidates',
    'SET - Engg & Tech',
    'SSM - Science & Math',
    'SBM - Business & Mgmt',
    'SHSS - Humanities & SS',
    'SDA - Design & Art',
  ]);
  assert.ok(!sheetNames.some((n) => /SEIY|Education/i.test(n)));

  const allWs = workbook.getWorksheet('All Candidates');
  const headers = allWs.getRow(1).values;
  assert.ok(headers.includes('Eligibility Status'));
  assert.ok(headers.includes('Reason'));
  assert.ok(!headers.some((h) => /PAN|Aadhaar|Mobile|Address|Email/i.test(String(h || ''))));

  const nameIdx = headers.indexOf('Candidate Name');
  const ruleIdx = headers.indexOf('Applicable Rule');
  const statusIdx = headers.indexOf('Eligibility Status');
  const reasonIdx = headers.indexOf('Reason');

  // Row order: SET (Nisha), SHSS (Rohan), SDA (Design)
  const r2 = allWs.getRow(2).values;
  assert.equal(r2[nameIdx], 'Nisha Verma');
  assert.equal(r2[statusIdx], 'Manual Review');
  assert.match(String(r2[reasonIdx]), /Manual Review:/);
  assert.match(String(r2[reasonIdx]), /Verify \/ Ask for:/);
  assert.match(String(r2[reasonIdx]), /Alternative route not met:/);

  const r3 = allWs.getRow(3).values;
  assert.equal(r3[nameIdx], 'Rohan Joshi');
  assert.equal(r3[ruleIdx], 'UGC 2018');
  assert.equal(r3[statusIdx], 'Not Eligible');

  const r4 = allWs.getRow(4).values;
  assert.equal(r4[nameIdx], "'=EVIL() Design"); // formula injection escaped
  assert.equal(r4[ruleIdx], 'UGC 2018'); // SDA Design MUST be UGC 2018 only
  assert.equal(r4[statusIdx], 'Eligible');
  assert.equal(r4[reasonIdx], 'Meets all required criteria');

  // Per-school sheet verification
  assert.equal(workbook.getWorksheet('SDA - Design & Art').rowCount, 2); // header + 1 row
  assert.equal(workbook.getWorksheet('SSM - Science & Math').rowCount, 2); // header + "No applications" notice
});
