import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import { CONFIG } from './config.js';
import { fmtDate } from './util.js';
import { findDept } from './catalog.js';
import { getConfig } from './formconfig.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');

const NAVY = '#6a040f', ACCENT = '#e85c04', GREY = '#555', LINE = '#dcc9c4'; // maroon + orange, as on despu.edu.in

function build(fn, opts = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, info: { Title: opts.title || 'Document', Author: CONFIG.university.name } });
    for (const n of ['Body', 'Body-Bold', 'Body-Oblique']) doc.registerFont(n, path.join(FONTS, n + '.ttf'));
    doc.font('Body');
    const bufs = [];
    doc.on('data', (b) => bufs.push(b)); doc.on('end', () => resolve(Buffer.concat(bufs))); doc.on('error', reject);
    try { fn(doc); doc.end(); } catch (e) { reject(e); }
  });
}

function letterhead(doc, title) {
  doc.rect(0, 0, doc.page.width, 58).fill(NAVY);
  doc.rect(0, 58, doc.page.width, 3).fill(ACCENT);
  doc.fillColor('#fff').font('Body-Bold').fontSize(16).text(CONFIG.university.name.toUpperCase(), 36, 14, { width: 420 });
  doc.font('Body').fontSize(9).text('Faculty Recruitment', 36, 36);
  doc.font('Body-Bold').fontSize(11).text(title, 300, 24, { width: doc.page.width - 336, align: 'right' });
  doc.fillColor('#000'); doc.y = 72; doc.x = 36;
}

function section(doc, t) {
  if (doc.y > doc.page.height - 90) doc.addPage();
  doc.moveDown(0.5).font('Body-Bold').fontSize(10).fillColor(NAVY).text(t.toUpperCase(), 36, doc.y);
  doc.moveTo(36, doc.y + 1).lineTo(doc.page.width - 36, doc.y + 1).strokeColor(LINE).stroke();
  doc.moveDown(0.3).fillColor('#000');
}

// rows: [[label, value, label, value], ...] (2 pairs per row) — fontSize adjustable
function kv(doc, pairs, fs_ = 8.5) {
  const w = (doc.page.width - 72) / 2;
  for (let i = 0; i < pairs.length; i += 2) {
    const y = doc.y;
    const draw = (p, x) => {
      if (!p) return 0;
      doc.font('Body').fontSize(fs_).fillColor(GREY).text(p[0] + ':', x, y, { width: 95, continued: false });
      const h1 = doc.heightOfString(p[0] + ':', { width: 95 });
      doc.font('Body-Bold').fillColor('#000').text(String(p[1] ?? '—') || '—', x + 98, y, { width: w - 104 });
      return Math.max(h1, doc.heightOfString(String(p[1] ?? '—') || '—', { width: w - 104 }));
    };
    const h = Math.max(draw(pairs[i], 36), draw(pairs[i + 1], 36 + w));
    doc.y = y + h + 2;
  }
}

function table(doc, head, rows, widths, fs_ = 8) {
  const x0 = 36; let y = doc.y;
  const drawRow = (cells, bold, fill) => {
    const h = Math.max(...cells.map((c, i) => doc.font(bold ? 'Body-Bold' : 'Body').fontSize(fs_).heightOfString(String(c ?? ''), { width: widths[i] - 6 }))) + 5;
    if (y + h > doc.page.height - 50) { doc.addPage(); y = 40; }
    if (fill) doc.rect(x0, y, widths.reduce((a, b) => a + b, 0), h).fill(fill).fillColor('#000');
    let x = x0;
    cells.forEach((c, i) => { doc.font(bold ? 'Body-Bold' : 'Body').fontSize(fs_).fillColor('#000').text(String(c ?? ''), x + 3, y + 2.5, { width: widths[i] - 6 }); x += widths[i]; });
    doc.moveTo(x0, y + h).lineTo(x0 + widths.reduce((a, b) => a + b, 0), y + h).strokeColor(LINE).stroke();
    y += h;
  };
  drawRow(head, true, '#f6e9e6');
  rows.forEach((r) => drawRow(r));
  doc.y = y + 2; doc.x = 36;
}

const pct = (x) => (x?.percentage ? `${x.percentage}%` : '—');

// ---------------- 1. Full application form ----------------
export function applicationPdf(app, photoPath) {
  const d = app.data, p = d.personal, e = d.education;
  return build((doc) => {
    letterhead(doc, 'APPLICATION FORM');
    if (photoPath && fs.existsSync(photoPath)) { try { doc.image(photoPath, doc.page.width - 36 - 85, 68, { fit: [85, 100] }); } catch { /* unsupported image */ } }
    doc.font('Body-Bold').fontSize(11).text(`Application No: ${app.app_no}`, 36, 72);
    doc.font('Body').fontSize(9).fillColor(GREY).text(`Submitted: ${fmtDate(app.created_at)}`, 36, 88);
    doc.y = 172; doc.fillColor('#000');
    section(doc, 'Post applied for');
    kv(doc, [['School', findDept(d.school, d.department).school?.name], ['Post', d.post], ['Department', d.department], ['Specialization', d.specialization || '—']]);
    section(doc, 'Personal details');
    kv(doc, [['Full name', p.fullName], ['Date of birth', fmtDate(p.dob)],
      ['Mobile 1', p.mobile1], ['Mobile 2', p.mobile2], ['Email', p.email], ['Religion', p.religion],
      ['Category', p.category + (p.caste ? ` (${p.caste})` : '')], ['', '']]);
    kv(doc, [['Corresp. address', p.addressCorr], ['Permanent address', p.addressPerm]]);
    section(doc, 'Educational qualifications');
    const row = (lbl, x) => [lbl, [x.degree, x.discipline].filter(Boolean).join(' – '), x.institute, x.university || x.board || '', x.year || '', x.marks ? `${x.marks}/${x.outOf}` : '', pct(x), x.class || ''];
    table(doc, ['Level', 'Degree / Subject', 'Institute', 'University / Board', 'Year', 'Marks', '%', 'Class'],
      [row('SSC', e.ssc), row('HSC', e.hsc), row('UG', e.ug), row('PG', e.pg),
        ['PhD', e.phd.status === 'Awarded' ? e.phd.subject || '' : e.phd.status, e.phd.institute || '', e.phd.university || '', e.phd.awardDate ? fmtDate(e.phd.awardDate) : '', '', '', ''],
      ], [32, 100, 105, 100, 40, 48, 38, 70]);
    if (e.netSet?.status && e.netSet.status !== 'None') kv(doc, [['NET / SET / SLET', `${e.netSet.status} ${e.netSet.year || ''}`]]);
    section(doc, 'Experience');
    table(doc, ['Type', 'Designation', 'Organization', 'Org. type', 'From', 'To'],
      (d.experience || []).map((x) => [x.type, x.designation, x.organization, x.orgType, fmtDate(x.from), x.current ? 'Present' : fmtDate(x.to)]),
      [50, 100, 160, 100, 62, 62]);
    const m = app.metrics;
    kv(doc, [['Teaching (yrs)', m.teachingYears], ['Research (yrs)', m.researchYears], ['Industry (yrs)', m.industryYears], ['Total (yrs)', m.totalYears], ['Academic (counted)', m.academicYears], ['Post-PhD (yrs)', m.postPhdYears]]);
    section(doc, 'Research publications & metrics');
    const pb = d.publications, j = pb.journal, c = pb.conference;
    table(doc, ['', 'Scopus', 'Web of Science', 'UGC CARE', 'Non-indexed'], [['Journal papers', j.scopus, j.wos, j.ugc, j.nonIndexed]], [110, 90, 100, 90, 90]);
    const cf = (x) => [x?.count || 0, x?.scopus ? `Yes – ${x.scopusCount} paper(s)` : 'No'];
    table(doc, ['Conference papers', 'Count', 'Scopus indexed'], [['International', ...cf(c.intl)], ['National', ...cf(c.national)]], [110, 90, 190]);
    kv(doc, [['Q1 / Q2 / Q3 / Q4', `${pb.quartile.q1 || 0} / ${pb.quartile.q2 || 0} / ${pb.quartile.q3 || 0} / ${pb.quartile.q4 || 0}`], ['Unique qualifying journals', m.qualifyingJournals],
      ['Citations', pb.citations], ['h-index / i10-index', `${pb.hIndex || 0} / ${pb.i10Index || 0}`],
      ['Google Scholar', pb.scholarLink], ['Web of Science', pb.wosLink], ['Scopus', pb.scopusLink], ['', '']], 8);
    section(doc, 'Funded projects');
    table(doc, ['Title', 'Funding organization', 'Level', 'Amount (₹)', 'Duration (months)', 'Role'],
      (d.projects || []).map((x) => [x.title, x.organization, x.level, x.amount, x.durationMonths, x.role]), [140, 120, 55, 65, 60, 94]);
    section(doc, 'Patents');
    table(doc, ['Title', 'Type', 'Indian / Intl.', 'Status', 'Number', 'Commercialised'],
      (d.patents || []).map((x) => [x.title, x.type === 'Other' ? 'Other: ' + x.typeOther : x.type, x.origin, x.status, x.number, x.commercialized === 'Yes' ? 'Yes – ' + (x.commercializationDetails || '') : 'No']), [140, 80, 60, 55, 75, 112]);
    section(doc, 'Responsibilities / portfolios handled');
    table(doc, ['Portfolio / responsibility', 'Organization', 'From', 'To'], (d.responsibilities || []).map((x) => [x.portfolio, x.organization, x.from, x.to]), [220, 170, 60, 60]);
    const cust = getConfig().custom.filter((f) => String(d.custom?.[f.id] ?? '').trim() !== '');
    if (cust.length) { section(doc, 'Additional information'); kv(doc, cust.map((f) => [f.label, d.custom[f.id]]).concat(cust.length % 2 ? [['', '']] : []), 8.5); }
    section(doc, 'Declaration');
    doc.font('Body').fontSize(8.5).text('I declare that the information given above is true and complete to the best of my knowledge. I understand that any false information may lead to rejection of my candidature or termination of service.', 36, doc.y, { width: doc.page.width - 72 });
    doc.moveDown(1.5).text(`Place: ${CONFIG.university.city}        Date: ${fmtDate(app.created_at)}                                   Signature: ${p.fullName} (e-submitted)`);
  }, { title: 'Application ' + app.app_no });
}

// ---------------- 2. One-page recruiter summary ----------------
export function summaryPdf(app, interview) {
  const d = app.data, p = d.personal, e = d.education, el = app.elig, m = el.metrics;
  return build((doc) => {
    letterhead(doc, 'CANDIDATE SUMMARY (1 page)');
    doc.font('Body-Bold').fontSize(13).text(p.fullName, 36, 70);
    doc.font('Body').fontSize(9).fillColor(GREY).text(`${app.app_no}  |  ${d.post}  |  ${d.department}${d.specialization ? ' (' + d.specialization + ')' : ''}  |  ${findDept(d.school, d.department).school?.name}`, 36, 88, { width: 360 });
    const col = el.status === 'Eligible' ? '#1a7f37' : el.status === 'Review' ? '#b7791f' : '#c0392b';
    doc.roundedRect(doc.page.width - 36 - 100, 68, 100, 26, 4).fill(col);
    doc.fillColor('#fff').font('Body-Bold').fontSize(11).text(el.status.toUpperCase(), doc.page.width - 136, 76, { width: 100, align: 'center' });
    doc.fillColor('#000'); doc.y = 104;
    kv(doc, [['DoB / Age', `${fmtDate(p.dob)} (${Math.floor((Date.now() - new Date(p.dob)) / 31557600000)} yrs)`], ['Contact', `${p.mobile1} | ${p.email}`], ['Category / Religion', `${p.category}${p.caste ? ' (' + p.caste + ')' : ''} / ${p.religion}`], ['', '']], 8.5);
    section(doc, 'Eligibility check (UGC / AICTE rule set)');
    table(doc, ['Criterion', 'Required', 'Candidate', 'Result'],
      el.criteria.map((c) => [c.label + (c.required ? '' : ' *'), c.needed, c.actual, c.pass === true ? 'PASS' : c.pass === false ? (c.required ? 'FAIL' : 'No') : 'REVIEW']), [270, 80, 110, 70]);
    section(doc, 'Qualifications');
    table(doc, ['Level', 'Degree / Institute', 'University', '%', 'Class'],
      [['UG', `${e.ug.degree || ''} ${e.ug.discipline || ''}, ${e.ug.institute}`, e.ug.university, e.ug.percentage, e.ug.class], ['PG', `${e.pg.degree || ''} ${e.pg.discipline || ''}, ${e.pg.institute}`, e.pg.university, e.pg.percentage, e.pg.class],
        ['PhD', e.phd.status === 'Awarded' ? `${e.phd.subject || ''}, ${e.phd.institute}` : e.phd.status, e.phd.university || '', e.phd.awardDate ? 'Awarded ' + fmtDate(e.phd.awardDate) : '', '']],
      [32, 250, 150, 70, 28]);
    section(doc, 'Experience & research profile');
    kv(doc, [['Teaching', m.teachingYears + ' yrs'], ['Research', m.researchYears + ' yrs'], ['Industry', m.industryYears + ' yrs'], ['Academic (counted)', m.academicYears + ' yrs'],
      ['Post-PhD', m.postPhdYears + ' yrs'], ['As Assoc. Prof.', m.assocProfYears + ' yrs'], ['Qualifying journals', m.qualifyingJournals], ['Journals / Conf. (all)', `${m.journalTotal} / ${m.conferenceTotal}`],
      ['Q1 / Q2 papers', `${m.q1} / ${m.q2}`], ['Citations', m.citations], ['h-index / i10', `${m.hIndex} / ${m.i10Index}`], ['Patents', m.patents],
      ['Funded projects', `${m.projects} (₹ ${m.projectAmount.toLocaleString('en-IN')})`], ['Scholar profile', d.publications.scholarLink || '—']], 8.5);
    section(doc, 'Experience history (top 5)');
    table(doc, ['Type', 'Designation', 'Organization', 'Period'],
      (d.experience || []).slice(0, 5).map((x) => [x.type, x.designation, x.organization, `${fmtDate(x.from)} – ${x.current ? 'Present' : fmtDate(x.to)}`]), [50, 110, 230, 130]);
    section(doc, 'Funded projects (top 3) & portfolios (top 3)');
    table(doc, ['Project / Portfolio', 'Detail'],
      [...(d.projects || []).slice(0, 3).map((x) => ['Project: ' + x.title, `${x.organization}, ${x.level}, ₹${x.amount}, ${x.durationMonths} mo`]),
        ...(d.responsibilities || []).slice(0, 3).map((x) => ['Portfolio: ' + x.portfolio, x.organization])], [250, 270]);
    if (interview) {
      section(doc, 'Interview status');
      kv(doc, [['Call letter', interview.call_letter_sent_at ? 'Sent ' + fmtDate(interview.call_letter_sent_at) : 'Not sent'], ['Candidate response', interview.response],
        ['Demo / Interview', `${interview.demo_marks ?? '—'} / ${interview.interview_marks ?? '—'}`], ['Total / Decision', `${interview.total ?? '—'} / ${interview.decision || '—'}`]]);
    }
    doc.page.margins.bottom = 0;
    doc.font('Body-Oblique').fontSize(7).fillColor(GREY).text('* preferred criterion, not mandatory. Auto-generated from candidate-declared data; certificates must be verified before appointment.', 36, doc.page.height - 44, { width: doc.page.width - 72, lineBreak: false });
  }, { title: 'Summary ' + app.app_no });
}

// ---------------- 3. Interview call letter ----------------
export function callLetterPdf(app, iv) {
  const p = app.data.personal;
  return build((doc) => {
    letterhead(doc, 'INTERVIEW CALL LETTER');
    doc.font('Body').fontSize(10.5).fillColor('#000');
    doc.text(`Ref: ${app.app_no}/CALL`, 36, 80).text(`Date: ${fmtDate(new Date())}`, { align: 'right' });
    doc.moveDown().text(`To,\n${p.fullName}\n${p.addressCorr}`).moveDown();
    doc.font('Body-Bold').text(`Subject: Interview / demo lecture for the post of ${app.data.post} — ${app.department}${app.specialization ? ' (' + app.specialization + ')' : ''}`).font('Body').moveDown();
    doc.text(`Dear ${p.fullName},`).moveDown(0.5);
    doc.text(`With reference to your application ${app.app_no}, you are shortlisted for the selection process for the post of ${app.data.post} at ${findDept(app.data.school, app.department).school?.name}, ${CONFIG.university.name}. You are requested to attend as per the schedule below.`, { align: 'justify' }).moveDown();
    kv(doc, [['Date & time', fmtDate(iv.scheduled_at) + ' ' + new Date(iv.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })], ['Reporting time', iv.reporting_time || '—'], ['Venue / link', iv.venue], ['Mode', iv.mode], ['Demo lecture topic', iv.demo_topic || 'To be communicated']], 10);
    doc.moveDown().font('Body-Bold').text('Documents to bring (originals + one set of self-attested photocopies):').font('Body')
      .text('• Photo ID (Aadhaar / PAN)  • SSC to Ph.D. mark-sheets and degree certificates  • NET/SET certificate if applicable  • Experience & relieving certificates  • NOC from present employer  • Publication list with indexing proof  • Two passport photographs').moveDown();
    if (iv.instructions) doc.text('Instructions: ' + iv.instructions).moveDown();
    doc.text('Please confirm your attendance using the personal link sent to your email/SMS. No TA/DA is payable.').moveDown(2);
    doc.font('Body-Bold').text(CONFIG.university.registrar);
  }, { title: 'Call letter ' + app.app_no });
}

// ---------------- 4. Selection / offer intimation ----------------
export function offerLetterPdf(app, iv) {
  const p = app.data.personal;
  return build((doc) => {
    letterhead(doc, 'SELECTION INTIMATION');
    doc.font('Body').fontSize(10.5).text(`Ref: ${app.app_no}/SEL`, 36, 80).text(`Date: ${fmtDate(new Date())}`, { align: 'right' });
    doc.moveDown().text(`To,\n${p.fullName}\n${p.addressCorr}`).moveDown();
    doc.font('Body-Bold').text(`Subject: Selection for the post of ${app.data.post} — ${app.department}${app.specialization ? ' (' + app.specialization + ')' : ''}`).font('Body').moveDown();
    doc.text(`Dear ${p.fullName},`).moveDown(0.5);
    doc.text(`We are pleased to inform you that, on the recommendation of the Selection Committee, you have been SELECTED for the post of ${app.data.post} at ${CONFIG.university.name}. A formal appointment order, subject to verification of original documents, medical fitness, police verification and approval of the competent authority, will follow.`, { align: 'justify' }).moveDown();
    doc.text('Kindly confirm your acceptance by replying to this email within 7 days.').moveDown(2);
    doc.font('Body-Bold').text(CONFIG.university.registrar);
  }, { title: 'Selection ' + app.app_no });
}
