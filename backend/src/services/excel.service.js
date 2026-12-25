import ExcelJS from 'exceljs';
import path from 'node:path';
import fsp from 'node:fs/promises';
import { CONFIG } from '../config/env.js';
import { findDept } from '../config/catalog.js';
import { getAll } from '../db/pool.js';
import { getConfig } from './formConfig.service.js';
import { decrypt, maskAadhaar, maskPan } from './crypto.service.js';
import { normalizeApplication, patentStats } from './eligibility.service.js';

const EXCEL_BATCH_SIZE = 500;

// Prevent spreadsheet formula injection (=, +, -, @, tab, CR)
export function sanitizeExcelCell(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  const s = String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function safeDecryptPan(panEnc) {
  if (!panEnc) return '';
  try {
    const pan = decrypt(panEnc);
    return CONFIG.excel.includeFullPan ? pan : maskPan(pan);
  } catch {
    return '[DECRYPT ERROR]';
  }
}

function safeDecryptAadhaar(aadhaarEnc) {
  if (!aadhaarEnc) return '';
  try {
    return maskAadhaar(decrypt(aadhaarEnc));
  } catch {
    return '[DECRYPT ERROR]';
  }
}

const edu = (x = {}) => [x.institute, x.university || x.board, x.year, x.percentage, x.class];
const eduCols = (k) =>
  ['Institute', 'University/Board', 'Year', '%', 'Class'].map((h) => ({ header: `${k} ${h}`, w: 16 }));

function buildColumns(cfg) {
  const depts = cfg?.depts || { add: [], hide: [] };
  const base = [
    ['App No', 18, (a) => a.app_no],
    ['Submitted', 20, (a) => (a.created_at ? new Date(a.created_at).toISOString() : '')],
    ['School', 28, (a) => findDept(a.data.school, a.department, depts).school?.name || a.data.school],
    ['Department', 22, (a) => a.department],
    ['Specialization', 22, (a) => a.specialization],
    ['Post', 18, (a) => a.post],
    ['First Name', 14, (a) => a.data.personal.firstName],
    ['Middle Name', 14, (a) => a.data.personal.middleName],
    ['Surname', 16, (a) => a.data.personal.surname],
    ['Full Name', 24, (a) => a.data.personal.fullName],
    ['DoB', 12, (a) => a.data.personal.dob],
    [CONFIG.excel.includeFullPan ? 'PAN' : 'PAN (masked)', 15, (a) => safeDecryptPan(a.pan_enc)],
    ['Aadhaar (masked)', 16, (a) => safeDecryptAadhaar(a.aadhaar_enc)],
    ['Mobile 1', 12, (a) => a.data.personal.mobile1],
    ['Mobile 2', 12, (a) => a.data.personal.mobile2],
    ['Email', 28, (a) => a.data.personal.email],
    ['Religion', 12, (a) => a.data.personal.religion],
    ['Category', 12, (a) => a.data.personal.category],
    ['Caste', 16, (a) => a.data.personal.caste],
    ['Correspondence Address', 36, (a) => a.data.personal.addressCorr],
    ['Permanent Address', 36, (a) => a.data.personal.addressPerm],
    ...['ssc', 'hsc', 'ug', 'pg'].flatMap((k) =>
      eduCols(k.toUpperCase()).map((c, i) => [c.header, c.w, (a) => edu(a.data.education[k])[i]])
    ),
    ['UG Degree', 14, (a) => a.data.education.ug.degree],
    ['PG Degree', 14, (a) => a.data.education.pg.degree],
    ['PhD Status', 12, (a) => a.data.education.phd.status],
    ['PhD Institute', 22, (a) => a.data.education.phd.institute],
    ['PhD University', 22, (a) => a.data.education.phd.university],
    ['PhD Award Date', 12, (a) => a.data.education.phd.awardDate],
    ['NET/SET', 10, (a) => a.data.education.netSet?.status],
    ['Teaching Yrs', 10, (a) => a.metrics.teachingYears],
    ['Industry Yrs', 10, (a) => a.metrics.industryYears],
    ['Research Yrs', 10, (a) => a.metrics.researchYears],
    ['Total Yrs', 10, (a) => a.metrics.totalYears],
    ['Academic Yrs (counted)', 12, (a) => a.metrics.academicYears],
    ['Post-PhD Yrs (counted)', 12, (a) => a.metrics.postPhdYears],
    ['Assoc Prof Yrs', 10, (a) => a.metrics.assocProfYears],
    ['Journal Scopus', 9, (a) => a.data.publications.journal.scopus],
    ['Journal WoS', 9, (a) => a.data.publications.journal.wos],
    ['Journal UGC CARE', 9, (a) => a.data.publications.journal.ugc],
    ['Journal Non-indexed', 9, (a) => a.data.publications.journal.nonIndexed],
    ['Conf International', 10, (a) => a.data.publications.conference.intl?.count],
    ['Conf National', 10, (a) => a.data.publications.conference.national?.count],
    ['Conf Scopus-indexed', 11, (a) => a.metrics.conferenceScopus],
    ['Q1', 6, (a) => a.data.publications.quartile.q1],
    ['Q2', 6, (a) => a.data.publications.quartile.q2],
    ['Q3', 6, (a) => a.data.publications.quartile.q3],
    ['Q4', 6, (a) => a.data.publications.quartile.q4],
    ['Qualifying Journals (unique)', 12, (a) => a.metrics.qualifyingJournals],
    ['Citations', 9, (a) => a.metrics.citations],
    ['h-index', 8, (a) => a.metrics.hIndex],
    ['i10-index', 8, (a) => a.metrics.i10Index],
    ['Google Scholar', 30, (a) => a.data.publications.scholarLink],
    ['Web of Science', 30, (a) => a.data.publications.wosLink],
    ['Scopus', 30, (a) => a.data.publications.scopusLink],
    ['Projects (count)', 9, (a) => a.metrics.projects],
    ['Projects (₹ total)', 12, (a) => a.metrics.projectAmount],
    [
      'Projects (detail)',
      50,
      (a) =>
        (a.data.projects || [])
          .map((p) => `${p.title} | ${p.organization} | ${p.level} | ₹${p.amount} | ${p.durationMonths}m`)
          .join(' ; '),
    ],
    ['Patents Total', 9, (a) => patentStats(a.data.patents).total],
    ['Patents Indian', 9, (a) => patentStats(a.data.patents).indian],
    ['Patents Intl', 9, (a) => patentStats(a.data.patents).international],
    ['Patents Design', 9, (a) => patentStats(a.data.patents).design],
    ['Patents Product', 9, (a) => patentStats(a.data.patents).product],
    ['Patents Other', 9, (a) => patentStats(a.data.patents).other],
    ['Patents Granted', 9, (a) => patentStats(a.data.patents).granted],
    ['Patents Commercialised', 11, (a) => patentStats(a.data.patents).commercialized],
    [
      'Patents (detail)',
      50,
      (a) =>
        (a.data.patents || [])
          .map(
            (x) =>
              `${x.title} | ${x.type === 'Other' ? 'Other: ' + x.typeOther : x.type} | ${x.origin} | ${x.status}${
                x.commercialized === 'Yes' ? ' | commercialised: ' + (x.commercializationDetails || '') : ''
              }`
          )
          .join(' ; '),
    ],
    [
      'Experience (detail)',
      60,
      (a) =>
        (a.data.experience || [])
          .map((x) => `${x.type}: ${x.designation}, ${x.organization} (${x.from}→${x.current ? 'present' : x.to})`)
          .join(' ; '),
    ],
    [
      'Responsibilities',
      50,
      (a) => (a.data.responsibilities || []).map((x) => `${x.portfolio} (${x.organization})`).join(' ; '),
    ],
    ['Eligibility', 13, (a) => a.elig_status],
    [
      'Failed criteria / Reason',
      60,
      (a) => {
        if (a.elig?.reasonSummary) return a.elig.reasonSummary;
        return (a.elig?.criteria || [])
          .filter((c) => c.required && c.pass !== true)
          .map((c) => {
            const extra = c.missingProof ? ` [Verify / Ask for: ${c.missingProof}]` : '';
            return `${c.label}${c.explanation ? ` — ${c.explanation}` : ''}${extra}`;
          })
          .join(' ; ');
      },
    ],
  ];

  const customCols = (cfg?.custom || []).map((f) => [
    f.label + (f.removed ? ' (removed field)' : ''),
    20,
    (a) => a.data.custom?.[f.id],
  ]);

  return [...base, ...customCols];
}

function hydrateForExcel(row) {
  return {
    ...row,
    data: normalizeApplication(typeof row.data === 'string' ? JSON.parse(row.data) : row.data),
    elig: typeof row.elig === 'string' ? JSON.parse(row.elig) : row.elig || { criteria: [] },
    metrics: typeof row.metrics === 'string' ? JSON.parse(row.metrics) : row.metrics || {},
  };
}

// In-memory workbook builder (used in unit tests or small exports)
export async function buildWorkbook(rows, cfg) {
  const cols = buildColumns(cfg);
  const wb = new ExcelJS.Workbook();
  wb.creator = CONFIG.university.name;
  const ws = wb.addWorksheet('Applications', { views: [{ state: 'frozen', xSplit: 7, ySplit: 1 }] });
  ws.columns = cols.map(([header, width]) => ({ header, width }));
  const hr = ws.getRow(1);
  hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  hr.alignment = { vertical: 'middle', wrapText: true };
  hr.height = 32;

  const eligIdx = cols.findIndex((x) => x[0] === 'Eligibility') + 1;
  for (const r of rows) {
    const a = hydrateForExcel(r);
    const row = ws.addRow(cols.map(([, , fn]) => sanitizeExcelCell(fn(a))));
    const cell = row.getCell(eligIdx);
    cell.font = {
      bold: true,
      color: {
        argb:
          a.elig_status === 'Eligible'
            ? 'FF1A7F37'
            : a.elig_status === 'Review' || a.elig_status === 'Manual Review'
              ? 'FFB7791F'
              : 'FFC0392B',
      },
    };
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return wb;
}

// Streaming workbook writer using keyset pagination (constant memory regardless of row count)
export async function streamMasterExcel(stream, cfg) {
  const cols = buildColumns(cfg);
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream,
    useStyles: true,
    useSharedStrings: false,
  });
  wb.creator = CONFIG.university.name;
  const ws = wb.addWorksheet('Applications', { views: [{ state: 'frozen', xSplit: 7, ySplit: 1 }] });
  ws.columns = cols.map(([header, width]) => ({ header, width }));

  const hr = ws.getRow(1);
  hr.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  hr.alignment = { vertical: 'middle', wrapText: true };
  hr.height = 32;
  hr.commit();

  const eligIdx = cols.findIndex((x) => x[0] === 'Eligibility') + 1;
  let lastId = 0;
  let count = 0;

  while (true) {
    const batch = await getAll(
      `SELECT id, app_no, school, department, specialization, post, pan_enc, aadhaar_enc,
              elig_status, elig, metrics, data, created_at
       FROM applications
       WHERE id > $1
         AND UPPER(school) <> 'SEIY'
         AND LOWER(school) <> 'school of education, iks and yoga'
       ORDER BY id ASC
       LIMIT $2`,
      [lastId, EXCEL_BATCH_SIZE]
    );
    if (!batch.length) break;

    for (const r of batch) {
      const a = hydrateForExcel(r);
      const row = ws.addRow(cols.map(([, , fn]) => sanitizeExcelCell(fn(a))));
      const cell = row.getCell(eligIdx);
      cell.font = {
        bold: true,
        color: {
          argb:
            a.elig_status === 'Eligible'
              ? 'FF1A7F37'
              : a.elig_status === 'Review' || a.elig_status === 'Manual Review'
                ? 'FFB7791F'
                : 'FFC0392B',
        },
      };
      row.commit();
      lastId = r.id;
      count += 1;
    }
  }

  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  ws.commit();
  await wb.commit();
  return count;
}

// Optional background master-file writer (disabled by default in multi-instance/Postgres mode)
let chain = Promise.resolve();
let timer = null;

async function writeMasterDisk() {
  const cfg = await getConfig();
  const rows = await getAll(
    `SELECT * FROM applications
     WHERE UPPER(school) <> 'SEIY'
       AND LOWER(school) <> 'school of education, iks and yoga'
     ORDER BY id ASC`
  );
  const wb = await buildWorkbook(rows, cfg);
  const excelDir = path.join(path.resolve(CONFIG.storageDir), 'excel');
  await fsp.mkdir(excelDir, { recursive: true });
  const file = path.join(excelDir, 'applications.xlsx');
  await wb.xlsx.writeFile(`${file}.tmp`);
  try {
    await fsp.rename(`${file}.tmp`, file);
  } catch (err) {
    const alt = file.replace('.xlsx', `-${Date.now()}.xlsx`);
    await fsp.rename(`${file}.tmp`, alt);
    console.warn(`[excel] applications.xlsx locked (${err.code}); saved to ${alt}`);
  }
}

export function refreshMasterExcel() {
  if (!CONFIG.excel.writeDisk) return;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    chain = chain.then(writeMasterDisk).catch((e) => console.error('[excel] refresh failed:', e));
  }, CONFIG.excel.delayMs);
}

export async function flushMasterExcel() {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  await chain;
}
