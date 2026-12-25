import ExcelJS from 'exceljs';
import { CONFIG } from '../config/env.js';
import { POSTS, SCHOOLS, findDept } from '../config/catalog.js';
import {
  EXCLUDED_RESEARCH_SCORE_NOTE,
  FULL_RULE_IDENTIFIER,
  POLICY_ID,
} from '../config/scrutiny/policy.js';
import { resolveSchoolId } from '../config/scrutiny/programmeMap.js';
import { getAll } from '../db/pool.js';
import { getConfig } from './formConfig.service.js';
import { computeMetrics, normalizeApplication } from './eligibility.service.js';
import { sanitizeExcelCell } from './excel.service.js';
import { evaluateScrutiny, parseStrictIsoDate } from './scrutinyEvaluator.service.js';
import { buildReasonSummary } from './scrutinyExplanation.service.js';

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF6A040F' } };
const SUBHEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6E9E6' } };
const TOTAL_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECEEF2' } };

const STATUS_STYLE = {
  Eligible: { fgColor: 'FF1A7F37', bgColor: 'FFE6F4EA' },
  'Not Eligible': { fgColor: 'FFC0392B', bgColor: 'FFFDECEA' },
  'Manual Review': { fgColor: 'FFB7791F', bgColor: 'FFFEF7E0' },
};

const SCHOOL_SHEET_NAMES = {
  SET: 'SET - Engg & Tech',
  SSM: 'SSM - Science & Math',
  SBM: 'SBM - Business & Mgmt',
  SHSS: 'SHSS - Humanities & SS',
  SDA: 'SDA - Design & Art',
};

const SCHOOL_ORDER = new Map(SCHOOLS.map((s, idx) => [s.id, idx]));
const POST_ORDER = new Map(POSTS.map((p, idx) => [p, idx]));

function safeSheetName(schoolId, schoolName) {
  const preferred = SCHOOL_SHEET_NAMES[schoolId] || schoolName || schoolId || 'Other';
  return preferred.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31);
}

function applicableRuleLabel(preview) {
  if (!preview) return 'Unresolved';
  const ugcApp = preview.frameworks?.UGC?.scope === 'APPLICABLE';
  const aicteApp = preview.frameworks?.AICTE?.scope === 'APPLICABLE';
  if (ugcApp && aicteApp) return 'UGC & AICTE';
  if (ugcApp) return 'UGC 2018';
  if (aicteApp) return 'AICTE 2019';
  return 'Unresolved';
}

function estimateWrappedRowHeight(reasonText, colWidthChars = 68) {
  const s = String(reasonText || '');
  if (!s) return 22;
  const paragraphs = s.split('\n');
  let lines = 0;
  for (const p of paragraphs) {
    lines += Math.max(1, Math.ceil(p.length / Math.max(20, colWidthChars - 4)));
  }
  return Math.min(260, Math.max(22, lines * 14 + 10));
}

function isRemovedSchoolRow(rawSchool) {
  const key = String(rawSchool || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return (
    key === 'seiy' ||
    key === 'school of education, iks and yoga' ||
    key === 'education, iks and yoga'
  );
}

function compareRecords(a, b) {
  const sa = SCHOOL_ORDER.has(a.schoolId) ? SCHOOL_ORDER.get(a.schoolId) : 999;
  const sb = SCHOOL_ORDER.has(b.schoolId) ? SCHOOL_ORDER.get(b.schoolId) : 999;
  if (sa !== sb) return sa - sb;
  if (a.schoolName !== b.schoolName) return a.schoolName.localeCompare(b.schoolName);

  const pa = POST_ORDER.has(a.post) ? POST_ORDER.get(a.post) : 999;
  const pb = POST_ORDER.has(b.post) ? POST_ORDER.get(b.post) : 999;
  if (pa !== pb) return pa - pb;
  if (a.post !== b.post) return a.post.localeCompare(b.post);

  if (a.department !== b.department) return a.department.localeCompare(b.department);
  return String(a.appNo).localeCompare(String(b.appNo));
}

const REPORT_COLUMNS = [
  { header: 'Sr. No.', key: 'sr', width: 8 },
  { header: 'App No', key: 'appNo', width: 20 },
  { header: 'Candidate Name', key: 'name', width: 24 },
  { header: 'School', key: 'schoolName', width: 32 },
  { header: 'Department', key: 'department', width: 24 },
  { header: 'Specialization', key: 'specialization', width: 24 },
  { header: 'Post', key: 'post', width: 20 },
  { header: 'Applicable Rule', key: 'ruleLabel', width: 15 },
  { header: 'PG %', key: 'pgPct', width: 9 },
  { header: 'Ph.D. Status', key: 'phdStatus', width: 13 },
  { header: 'NET / SET', key: 'netSet', width: 11 },
  { header: 'Academic Yrs', key: 'academicYears', width: 13 },
  { header: 'Qualifying Papers', key: 'qualifyingJournals', width: 16 },
  { header: 'Eligibility Status', key: 'status', width: 16 },
  { header: 'Reason', key: 'reason', width: 68 },
];

function styleBorder(cell) {
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFE2E5EA' } },
    left: { style: 'thin', color: { argb: 'FFE2E5EA' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E5EA' } },
    right: { style: 'thin', color: { argb: 'FFE2E5EA' } },
  };
}

function populateCandidateSheet(ws, records) {
  ws.columns = REPORT_COLUMNS.map((c) => ({ header: c.header, width: c.width }));
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10.5 };
  headerRow.fill = HEADER_FILL;
  headerRow.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
  headerRow.height = 30;

  if (!records.length) {
    const emptyRow = ws.addRow(['', 'No applications found for this selection.']);
    ws.mergeCells(2, 2, 2, REPORT_COLUMNS.length);
    emptyRow.getCell(2).font = { italic: true, color: { argb: 'FF666666' } };
    emptyRow.height = 24;
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: REPORT_COLUMNS.length } };
    return;
  }

  const statusColIdx = REPORT_COLUMNS.findIndex((c) => c.key === 'status') + 1;
  const reasonColIdx = REPORT_COLUMNS.findIndex((c) => c.key === 'reason') + 1;

  records.forEach((rec, i) => {
    const values = [
      i + 1,
      rec.appNo,
      rec.name,
      rec.schoolName,
      rec.department,
      rec.specialization,
      rec.post,
      rec.ruleLabel,
      rec.pgPct,
      rec.phdStatus,
      rec.netSet,
      rec.academicYears,
      rec.qualifyingJournals,
      rec.status,
      rec.reason,
    ].map(sanitizeExcelCell);

    const row = ws.addRow(values);
    row.alignment = { vertical: 'top', wrapText: true };
    row.height = estimateWrappedRowHeight(rec.reason, 68);

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      styleBorder(cell);
      if (colNumber === 1 || colNumber === 9 || colNumber === 12 || colNumber === 13) {
        cell.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
      }
      if (colNumber === reasonColIdx) {
        cell.alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
      }
    });

    const stStyle = STATUS_STYLE[rec.status];
    const statusCell = row.getCell(statusColIdx);
    statusCell.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
    if (stStyle) {
      statusCell.font = { bold: true, color: { argb: stStyle.fgColor } };
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: stStyle.bgColor } };
    }
  });

  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: REPORT_COLUMNS.length },
  };
}

function populateSummarySheet(ws, records, { cutoffDate, schoolFilter, postFilter }) {
  ws.columns = [
    { width: 38 },
    { width: 22 },
    { width: 12 },
    { width: 12 },
    { width: 15 },
    { width: 16 },
  ];

  const title = ws.addRow([`${CONFIG.university.name} — Consolidated Faculty Eligibility Report`]);
  ws.mergeCells(1, 1, 1, 6);
  title.getCell(1).font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  title.getCell(1).fill = HEADER_FILL;
  title.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  title.height = 34;

  const filterNote = [
    schoolFilter ? `School: ${schoolFilter}` : 'All active schools (SEIY excluded)',
    postFilter ? `Post: ${postFilter}` : 'All posts',
  ].join('  |  ');

  const meta = ws.addRow([
    `Cutoff Date: ${cutoffDate}  |  Policy: ${FULL_RULE_IDENTIFIER}  |  ${filterNote}  |  Generated: ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`,
  ]);
  ws.mergeCells(2, 1, 2, 6);
  meta.getCell(1).font = { size: 9.5, italic: true, color: { argb: 'FF444444' } };
  meta.getCell(1).fill = SUBHEADER_FILL;
  meta.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', wrapText: true, indent: 1 };
  meta.height = 24;

  ws.addRow([]);

  const hdr = ws.addRow(['School', 'Post', 'Total', 'Eligible', 'Not Eligible', 'Manual Review']);
  hdr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hdr.fill = HEADER_FILL;
  hdr.height = 26;
  hdr.eachCell((cell, col) => {
    cell.alignment = { vertical: 'middle', horizontal: col >= 3 ? 'center' : 'left' };
    styleBorder(cell);
  });

  // Determine schools to display in Summary
  const schoolList = [];
  const seenSchoolIds = new Set();
  for (const s of SCHOOLS) {
    if (schoolFilter && s.id !== schoolFilter) continue;
    schoolList.push({ id: s.id, name: s.name });
    seenSchoolIds.add(s.id);
  }
  for (const rec of records) {
    if (!seenSchoolIds.has(rec.schoolId)) {
      schoolList.push({ id: rec.schoolId, name: rec.schoolName });
      seenSchoolIds.add(rec.schoolId);
    }
  }

  const postList = postFilter ? [postFilter] : POSTS;
  const countStatus = (list) => ({
    total: list.length,
    eligible: list.filter((r) => r.status === 'Eligible').length,
    notEligible: list.filter((r) => r.status === 'Not Eligible').length,
    review: list.filter((r) => r.status === 'Manual Review').length,
  });

  for (const sch of schoolList) {
    const schRows = records.filter((r) => r.schoolId === sch.id);
    for (let i = 0; i < postList.length; i += 1) {
      const p = postList[i];
      const c = countStatus(schRows.filter((r) => r.post === p));
      const row = ws.addRow([
        sanitizeExcelCell(i === 0 ? sch.name : ''),
        sanitizeExcelCell(p),
        c.total,
        c.eligible,
        c.notEligible,
        c.review,
      ]);
      row.height = 21;
      row.eachCell((cell, col) => {
        styleBorder(cell);
        cell.alignment = { vertical: 'middle', horizontal: col >= 3 ? 'center' : 'left' };
        if (col === 4 && c.eligible > 0) cell.font = { color: { argb: STATUS_STYLE.Eligible.fgColor } };
        if (col === 5 && c.notEligible > 0) cell.font = { color: { argb: STATUS_STYLE['Not Eligible'].fgColor } };
        if (col === 6 && c.review > 0) cell.font = { color: { argb: STATUS_STYLE['Manual Review'].fgColor } };
      });
    }

    const sc = countStatus(schRows);
    const sub = ws.addRow([
      sanitizeExcelCell(`${sch.name} — Subtotal`),
      '',
      sc.total,
      sc.eligible,
      sc.notEligible,
      sc.review,
    ]);
    sub.font = { bold: true };
    sub.fill = SUBHEADER_FILL;
    sub.height = 22;
    sub.eachCell((cell, col) => {
      styleBorder(cell);
      cell.alignment = { vertical: 'middle', horizontal: col >= 3 ? 'center' : 'left' };
    });
  }

  const grand = countStatus(records);
  const gRow = ws.addRow([
    'Grand Total',
    '',
    grand.total,
    grand.eligible,
    grand.notEligible,
    grand.review,
  ]);
  gRow.font = { bold: true, size: 11 };
  gRow.fill = TOTAL_FILL;
  gRow.height = 25;
  gRow.eachCell((cell, col) => {
    styleBorder(cell);
    cell.alignment = { vertical: 'middle', horizontal: col >= 3 ? 'center' : 'left' };
  });

  ws.addRow([]);
  const legendTitle = ws.addRow(['Status Guide']);
  legendTitle.font = { bold: true, size: 10.5, color: { argb: 'FF6A040F' } };

  const legend = [
    ['Eligible', 'Meets all mandatory eligibility criteria under the mapped UGC 2018 / AICTE 2019 rule set.'],
    ['Not Eligible', 'One or more mandatory eligibility criteria failed. Exact details appear in the Reason column.'],
    ['Manual Review', 'A certificate, degree equivalence, exact date, or missing form detail needs admin verification before deciding. The Reason column states exactly what to verify or ask the candidate for.'],
    ['Note', EXCLUDED_RESEARCH_SCORE_NOTE],
  ];
  for (const [k, v] of legend) {
    const lr = ws.addRow([k, v]);
    ws.mergeCells(lr.number, 2, lr.number, 6);
    lr.getCell(1).font = { bold: true };
    lr.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    lr.height = k === 'Manual Review' || k === 'Note' ? 34 : 20;
    if (STATUS_STYLE[k]) {
      lr.getCell(1).font = { bold: true, color: { argb: STATUS_STYLE[k].fgColor } };
    }
  }
}

export async function buildConsolidatedReportWorkbook(
  rawRows,
  { cutoffDate, school = '', post = '', cfg = { depts: { add: [], hide: [] } } }
) {
  const cutoffUtc = parseStrictIsoDate(cutoffDate);
  if (!cutoffUtc) {
    const err = new Error('Invalid cutoffDate. Provide a valid calendar date in YYYY-MM-DD format.');
    err.status = 400;
    throw err;
  }
  const cutoffDateStr = cutoffUtc.toISOString().slice(0, 10);
  const deptCfg = cfg?.depts || { add: [], hide: [] };
  const schoolFilter = school ? resolveSchoolId(school) || String(school).trim() : '';
  const postFilter = String(post || '').trim();

  const records = [];
  for (const row of rawRows) {
    if (isRemovedSchoolRow(row.school)) continue;

    const data = normalizeApplication(
      typeof row.data === 'string' ? JSON.parse(row.data) : row.data
    );
    const schoolId = resolveSchoolId(row.school) || String(row.school || '').trim();
    if (schoolFilter && schoolId !== schoolFilter) continue;
    if (postFilter && row.post !== postFilter) continue;

    const schoolInfo = findDept(schoolId, row.department, deptCfg).school;
    const schoolName = schoolInfo?.name || row.school || '';

    const preview = evaluateScrutiny(data, {
      cutoffDate: cutoffDateStr,
      school: row.school,
      department: row.department,
      specialization: row.specialization || '',
      post: row.post,
      deptCfg,
    });
    const metrics = computeMetrics(data, cutoffUtc);
    const reason = buildReasonSummary(preview);
    const pgPctRaw = data.education?.pg?.percentage;
    const netRaw = data.education?.netSet?.status;

    records.push({
      appNo: row.app_no || '',
      name: row.name || data.personal?.fullName || '',
      schoolId,
      schoolName,
      department: row.department || '',
      specialization: row.specialization || '',
      post: row.post || '',
      ruleLabel: applicableRuleLabel(preview),
      pgPct:
        pgPctRaw !== '' && pgPctRaw !== null && pgPctRaw !== undefined && Number.isFinite(Number(pgPctRaw))
          ? `${Number(pgPctRaw)}%`
          : '—',
      phdStatus: data.education?.phd?.status || 'None',
      netSet: netRaw && netRaw !== 'None' ? netRaw : 'None',
      academicYears: metrics.academicYears,
      qualifyingJournals: metrics.qualifyingJournals,
      status: preview.status,
      reason,
    });
  }

  records.sort(compareRecords);

  const wb = new ExcelJS.Workbook();
  wb.creator = CONFIG.university.name;
  wb.created = new Date();

  const summaryWs = wb.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 4 }],
  });
  populateSummarySheet(summaryWs, records, {
    cutoffDate: cutoffDateStr,
    schoolFilter,
    postFilter,
  });

  const allWs = wb.addWorksheet('All Candidates', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }],
  });
  populateCandidateSheet(allWs, records);

  // Per-school tabs sorted by Post -> Department -> App No
  const activeSchools = schoolFilter
    ? SCHOOLS.filter((s) => s.id === schoolFilter)
    : SCHOOLS;

  const usedNames = new Set(['Summary', 'All Candidates']);
  for (const s of activeSchools) {
    let sheetName = safeSheetName(s.id, s.name);
    if (usedNames.has(sheetName)) sheetName = s.id.slice(0, 31);
    usedNames.add(sheetName);
    const schoolWs = wb.addWorksheet(sheetName, {
      views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }],
    });
    populateCandidateSheet(
      schoolWs,
      records.filter((r) => r.schoolId === s.id)
    );
  }

  return {
    workbook: wb,
    meta: {
      cutoffDate: cutoffDateStr,
      policyId: POLICY_ID,
      ruleIdentifier: FULL_RULE_IDENTIFIER,
      totalRows: records.length,
      eligible: records.filter((r) => r.status === 'Eligible').length,
      notEligible: records.filter((r) => r.status === 'Not Eligible').length,
      manualReview: records.filter((r) => r.status === 'Manual Review').length,
    },
  };
}

export async function generateConsolidatedReport({ cutoffDate, school = '', post = '' }) {
  const cfg = await getConfig();
  const rows = await getAll(
    `SELECT id, app_no, school, department, specialization, post, name, data, created_at
     FROM applications
     WHERE UPPER(school) <> 'SEIY'
       AND LOWER(school) <> 'school of education, iks and yoga'
     ORDER BY id ASC`
  );
  return buildConsolidatedReportWorkbook(rows, { cutoffDate, school, post, cfg });
}
