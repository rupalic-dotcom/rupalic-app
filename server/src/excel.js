import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { q, hydrate } from './db.js';
import { findDept } from './catalog.js';
import { getConfig } from './formconfig.js';
import { maskAadhaar, decrypt, patentStats } from './util.js';

const edu = (x = {}) => [x.institute, x.university || x.board, x.year, x.percentage, x.class];
const eduCols = (k) => ['Institute', 'University/Board', 'Year', '%', 'Class'].map((h) => ({ header: `${k} ${h}`, w: 16 }));

const BASE = [
  ['App No', 18, (a) => a.app_no], ['Submitted', 18, (a) => a.created_at],
  ['School', 28, (a) => findDept(a.data.school, a.department).school?.name], ['Department', 22, (a) => a.department], ['Specialization', 22, (a) => a.specialization], ['Post', 18, (a) => a.post],
  ['First Name', 14, (a) => a.data.personal.firstName], ['Middle Name', 14, (a) => a.data.personal.middleName], ['Surname', 16, (a) => a.data.personal.surname], ['Full Name', 24, (a) => a.data.personal.fullName], ['DoB', 12, (a) => a.data.personal.dob],
  ['PAN', 13, (a) => decrypt(a.pan_enc)], ['Aadhaar (masked)', 16, (a) => maskAadhaar(decrypt(a.aadhaar_enc))],
  ['Mobile 1', 12, (a) => a.data.personal.mobile1], ['Mobile 2', 12, (a) => a.data.personal.mobile2], ['Email', 28, (a) => a.data.personal.email], ['Religion', 12, (a) => a.data.personal.religion], ['Category', 12, (a) => a.data.personal.category], ['Caste', 16, (a) => a.data.personal.caste],
  ['Correspondence Address', 36, (a) => a.data.personal.addressCorr], ['Permanent Address', 36, (a) => a.data.personal.addressPerm],
  ...['ssc', 'hsc', 'ug', 'pg'].flatMap((k) => eduCols(k.toUpperCase()).map((c, i) => [c.header, c.w, (a) => edu(a.data.education[k])[i]])),
  ['UG Degree', 14, (a) => a.data.education.ug.degree], ['PG Degree', 14, (a) => a.data.education.pg.degree],
  ['PhD Status', 12, (a) => a.data.education.phd.status], ['PhD Institute', 22, (a) => a.data.education.phd.institute], ['PhD University', 22, (a) => a.data.education.phd.university], ['PhD Award Date', 12, (a) => a.data.education.phd.awardDate],
  ['NET/SET', 10, (a) => a.data.education.netSet?.status],
  ['Teaching Yrs', 10, (a) => a.metrics.teachingYears], ['Industry Yrs', 10, (a) => a.metrics.industryYears], ['Research Yrs', 10, (a) => a.metrics.researchYears],
  ['Total Yrs', 10, (a) => a.metrics.totalYears], ['Academic Yrs (counted)', 12, (a) => a.metrics.academicYears], ['Post-PhD Yrs', 10, (a) => a.metrics.postPhdYears], ['Assoc Prof Yrs', 10, (a) => a.metrics.assocProfYears],
  ['Journal Scopus', 9, (a) => a.data.publications.journal.scopus], ['Journal WoS', 9, (a) => a.data.publications.journal.wos], ['Journal UGC CARE', 9, (a) => a.data.publications.journal.ugc], ['Journal Non-indexed', 9, (a) => a.data.publications.journal.nonIndexed],
  ['Conf International', 10, (a) => a.data.publications.conference.intl?.count], ['Conf National', 10, (a) => a.data.publications.conference.national?.count], ['Conf Scopus-indexed', 11, (a) => a.metrics.conferenceScopus],
  ['Q1', 6, (a) => a.data.publications.quartile.q1], ['Q2', 6, (a) => a.data.publications.quartile.q2], ['Q3', 6, (a) => a.data.publications.quartile.q3], ['Q4', 6, (a) => a.data.publications.quartile.q4],
  ['Qualifying Journals (unique)', 12, (a) => a.metrics.qualifyingJournals], ['Citations', 9, (a) => a.metrics.citations], ['h-index', 8, (a) => a.metrics.hIndex], ['i10-index', 8, (a) => a.metrics.i10Index],
  ['Google Scholar', 30, (a) => a.data.publications.scholarLink], ['Web of Science', 30, (a) => a.data.publications.wosLink], ['Scopus', 30, (a) => a.data.publications.scopusLink],
  ['Projects (count)', 9, (a) => a.metrics.projects], ['Projects (₹ total)', 12, (a) => a.metrics.projectAmount],
  ['Projects (detail)', 50, (a) => (a.data.projects || []).map((p) => `${p.title} | ${p.organization} | ${p.level} | ₹${p.amount} | ${p.durationMonths}m`).join(' ; ')],
  ['Patents Total', 9, (a) => patentStats(a.data.patents).total], ['Patents Indian', 9, (a) => patentStats(a.data.patents).indian], ['Patents Intl', 9, (a) => patentStats(a.data.patents).international],
  ['Patents Design', 9, (a) => patentStats(a.data.patents).design], ['Patents Product', 9, (a) => patentStats(a.data.patents).product], ['Patents Other', 9, (a) => patentStats(a.data.patents).other],
  ['Patents Granted', 9, (a) => patentStats(a.data.patents).granted], ['Patents Commercialised', 11, (a) => patentStats(a.data.patents).commercialized],
  ['Patents (detail)', 50, (a) => (a.data.patents || []).map((x) => `${x.title} | ${x.type === 'Other' ? 'Other: ' + x.typeOther : x.type} | ${x.origin} | ${x.status}${x.commercialized === 'Yes' ? ' | commercialised: ' + (x.commercializationDetails || '') : ''}`).join(' ; ')],
  ['Experience (detail)', 60, (a) => (a.data.experience || []).map((x) => `${x.type}: ${x.designation}, ${x.organization} (${x.from}→${x.current ? 'present' : x.to})`).join(' ; ')],
  ['Responsibilities', 50, (a) => (a.data.responsibilities || []).map((x) => `${x.portfolio} (${x.organization})`).join(' ; ')],
  ['Eligibility', 13, (a) => a.elig_status], ['Failed criteria', 40, (a) => a.elig.criteria.filter((c) => c.required && c.pass !== true).map((c) => c.label).join(' ; ')],
];

export async function buildWorkbook(rows) {
  // administrator-defined fields (also removed ones, so old answers are never lost) become extra columns
  const COLS = [...BASE, ...getConfig().custom.map((f) => [f.label + (f.removed ? ' (removed field)' : ''), 20, (a) => a.data.custom?.[f.id]])];
  const wb = new ExcelJS.Workbook();
  wb.creator = CONFIG.university.name;
  const ws = wb.addWorksheet('Applications', { views: [{ state: 'frozen', xSplit: 7, ySplit: 1 }] });
  ws.columns = COLS.map(([header, width]) => ({ header, width }));
  const hr = ws.getRow(1);
  hr.font = { bold: true, color: { argb: 'FFFFFFFF' } }; hr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F3A5F' } };
  hr.alignment = { vertical: 'middle', wrapText: true }; hr.height = 32;
  rows.forEach((r) => {
    const a = hydrate(r);
    const row = ws.addRow(COLS.map(([, , fn]) => { const v = fn(a); return v === undefined || v === null ? '' : v; }));
    const c = row.getCell(COLS.findIndex((x) => x[0] === 'Eligibility') + 1);
    c.font = { bold: true, color: { argb: a.elig_status === 'Eligible' ? 'FF1A7F37' : a.elig_status === 'Review' ? 'FFB7791F' : 'FFC0392B' } };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLS.length } };
  return wb;
}

// Master workbook, one row per candidate, regenerated from the DB after each change (serialised to avoid races).
let chain = Promise.resolve();
const DELAY = Number(process.env.EXCEL_DELAY_MS ?? 20000);
let timer = null;
async function writeMaster() {
  const wb = await buildWorkbook(q.all('SELECT * FROM applications ORDER BY id'));
  const file = path.join(CONFIG.storageDir, 'excel', 'applications.xlsx');
  await wb.xlsx.writeFile(file + '.tmp');
  try { fs.renameSync(file + '.tmp', file); }
  catch (e) { // Windows: file is open in Excel and locked
    const alt = file.replace('.xlsx', `-${Date.now()}.xlsx`); fs.renameSync(file + '.tmp', alt);
    console.warn(`[excel] applications.xlsx is locked (${e.code}) - probably open in Excel. Latest data saved to ${alt}. Close Excel, or use the "Master Excel" button in the console.`);
  }
}
// Many changes within DELAY ms trigger ONE rebuild (so a burst of submissions does not rebuild the file 1000 times).
export function refreshMasterExcel() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; chain = chain.then(writeMaster).catch((e) => console.error('[excel] refresh failed', e)); }, DELAY);
}
