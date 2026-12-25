import PDFDocument from 'pdfkit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG } from '../config/env.js';
import { findDept } from '../config/catalog.js';
import { fmtDate } from './crypto.service.js';

const FONTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'fonts');
const NAVY = '#6a040f';
const ACCENT = '#e85c04';
const GREY = '#555';
const LINE = '#dcc9c4';

function build(fn, opts = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 36,
      info: { Title: opts.title || 'Document', Author: CONFIG.university.name },
    });
    for (const n of ['Body', 'Body-Bold', 'Body-Oblique']) {
      doc.registerFont(n, path.join(FONTS, `${n}.ttf`));
    }
    doc.font('Body');
    const bufs = [];
    doc.on('data', (b) => bufs.push(b));
    doc.on('end', () => resolve(Buffer.concat(bufs)));
    doc.on('error', reject);
    try {
      fn(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function truncate(val, maxLen) {
  const s = String(val ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= maxLen) return s;
  return s.slice(0, Math.max(0, maxLen - 1)).trimEnd() + '…';
}

function letterhead(doc, title) {
  doc.rect(0, 0, doc.page.width, 58).fill(NAVY);
  doc.rect(0, 58, doc.page.width, 3).fill(ACCENT);
  doc.fillColor('#fff').font('Body-Bold').fontSize(16).text(CONFIG.university.name.toUpperCase(), 36, 14, { width: 420 });
  doc.font('Body').fontSize(9).text('Faculty Recruitment', 36, 36);
  doc.font('Body-Bold').fontSize(11).text(title, 300, 24, { width: doc.page.width - 336, align: 'right' });
  doc.fillColor('#000');
  doc.y = 72;
  doc.x = 36;
}

function section(doc, t, opts = {}) {
  if (!opts.singlePage && doc.y > doc.page.height - 90) doc.addPage();
  doc.moveDown(opts.compact ? 0.3 : 0.5).font('Body-Bold').fontSize(opts.compact ? 9 : 10).fillColor(NAVY).text(t.toUpperCase(), 36, doc.y);
  doc.moveTo(36, doc.y + 1).lineTo(doc.page.width - 36, doc.y + 1).strokeColor(LINE).stroke();
  doc.moveDown(opts.compact ? 0.2 : 0.3).fillColor('#000');
}

function kv(doc, pairs, fs_ = 8.5, opts = {}) {
  const w = (doc.page.width - 72) / 2;
  const maxY = opts.maxY || Infinity;
  for (let i = 0; i < pairs.length; i += 2) {
    if (doc.y > maxY) break;
    const y = doc.y;
    const draw = (p, x) => {
      if (!p || !p[0]) return 0;
      doc.font('Body').fontSize(fs_).fillColor(GREY).text(p[0] + ':', x, y, { width: 95, continued: false });
      const h1 = doc.heightOfString(p[0] + ':', { width: 95 });
      const valStr = String(p[1] ?? '—') || '—';
      doc.font('Body-Bold').fillColor('#000').text(valStr, x + 98, y, { width: w - 104 });
      return Math.max(h1, doc.heightOfString(valStr, { width: w - 104 }));
    };
    const h = Math.max(draw(pairs[i], 36), draw(pairs[i + 1], 36 + w));
    doc.y = y + h + (opts.compact ? 1.5 : 2);
  }
}

function table(doc, head, rows, widths, fs_ = 8, opts = {}) {
  const x0 = 36;
  let y = doc.y;
  const totalWidth = widths.reduce((a, b) => a + b, 0);
  const maxY = opts.maxY || doc.page.height - 50;
  const drawRow = (cells, bold, fill) => {
    const h =
      Math.max(
        ...cells.map((c, i) =>
          doc
            .font(bold ? 'Body-Bold' : 'Body')
            .fontSize(fs_)
            .heightOfString(String(c ?? ''), { width: widths[i] - 6 })
        )
      ) + (opts.compact ? 3.5 : 5);
    if (y + h > maxY) {
      if (opts.singlePage) return false;
      doc.addPage();
      y = 40;
    }
    if (fill) doc.rect(x0, y, totalWidth, h).fill(fill).fillColor('#000');
    let x = x0;
    cells.forEach((c, i) => {
      doc
        .font(bold ? 'Body-Bold' : 'Body')
        .fontSize(fs_)
        .fillColor('#000')
        .text(String(c ?? ''), x + 3, y + (opts.compact ? 1.8 : 2.5), { width: widths[i] - 6 });
      x += widths[i];
    });
    doc.moveTo(x0, y + h).lineTo(x0 + totalWidth, y + h).strokeColor(LINE).stroke();
    y += h;
    return true;
  };
  if (drawRow(head, true, '#f6e9e6')) {
    for (const r of rows) {
      if (!drawRow(r)) break;
    }
  }
  doc.y = y + 2;
  doc.x = 36;
}

const pct = (x) => (x?.percentage ? `${x.percentage}%` : '—');

function ageYears(dob) {
  if (!dob) return '—';
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return '—';
  const today = new Date();
  let age = today.getUTCFullYear() - birth.getUTCFullYear();
  const m = today.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < birth.getUTCDate())) age -= 1;
  return `${age} yrs`;
}

// ---------------- 1. Full application form ----------------
export function applicationPdf(app, photoBuffer, cfg) {
  const d = app.data;
  const p = d.personal;
  const e = d.education;
  const depts = cfg?.depts || { add: [], hide: [] };
  const customFields = cfg?.custom || [];

  return build(
    (doc) => {
      letterhead(doc, 'APPLICATION FORM');
      if (photoBuffer && photoBuffer.length) {
        try {
          doc.image(photoBuffer, doc.page.width - 36 - 85, 68, { fit: [85, 100] });
        } catch {
          /* unsupported or corrupted image bytes */
        }
      }
      doc.font('Body-Bold').fontSize(11).text(`Application No: ${app.app_no}`, 36, 72);
      doc.font('Body').fontSize(9).fillColor(GREY).text(`Submitted: ${fmtDate(app.created_at)}`, 36, 88);
      doc.y = 172;
      doc.fillColor('#000');

      section(doc, 'Post applied for');
      kv(doc, [
        ['School', findDept(d.school, d.department, depts).school?.name],
        ['Post', d.post],
        ['Department', d.department],
        ['Specialization', d.specialization || '—'],
      ]);

      section(doc, 'Personal details');
      kv(doc, [
        ['Full name', p.fullName],
        ['Date of birth', fmtDate(p.dob)],
        ['Mobile 1', p.mobile1],
        ['Mobile 2', p.mobile2],
        ['Email', p.email],
        ['Religion', p.religion],
        ['Category', p.category + (p.caste ? ` (${p.caste})` : '')],
        ['', ''],
      ]);
      kv(doc, [
        ['Corresp. address', p.addressCorr],
        ['Permanent address', p.addressPerm],
      ]);

      section(doc, 'Educational qualifications');
      const row = (lbl, x = {}) => [
        lbl,
        [x.degree, x.discipline].filter(Boolean).join(' – '),
        x.institute || '',
        x.university || x.board || '',
        x.year || '',
        x.marks ? `${x.marks}/${x.outOf}` : '',
        pct(x),
        x.class || '',
      ];
      table(
        doc,
        ['Level', 'Degree / Subject', 'Institute', 'University / Board', 'Year', 'Marks', '%', 'Class'],
        [
          row('SSC', e.ssc),
          row('HSC', e.hsc),
          row('UG', e.ug),
          row('PG', e.pg),
          [
            'PhD',
            e.phd?.status === 'Awarded' ? e.phd.subject || '' : e.phd?.status || 'None',
            e.phd?.institute || '',
            e.phd?.university || '',
            e.phd?.awardDate ? fmtDate(e.phd.awardDate) : '',
            '',
            '',
            '',
          ],
        ],
        [32, 100, 105, 100, 40, 48, 38, 60]
      );
      if (e.netSet?.status && e.netSet.status !== 'None') {
        kv(doc, [['NET / SET / SLET', `${e.netSet.status} ${e.netSet.year || ''}`]]);
      }

      section(doc, 'Experience');
      table(
        doc,
        ['Type', 'Designation', 'Organization', 'Org. type', 'From', 'To'],
        (d.experience || []).map((x) => [
          x.type,
          x.designation,
          x.organization,
          x.orgType,
          fmtDate(x.from),
          x.current ? 'Present' : fmtDate(x.to),
        ]),
        [50, 96, 155, 100, 61, 61]
      );
      const m = app.metrics;
      kv(doc, [
        ['Teaching (yrs)', m.teachingYears],
        ['Research (yrs)', m.researchYears],
        ['Industry (yrs)', m.industryYears],
        ['Total (yrs)', m.totalYears],
        ['Academic (counted)', m.academicYears],
        ['Post-PhD (yrs)', m.postPhdYears],
      ]);

      section(doc, 'Research publications & metrics');
      const pb = d.publications;
      const j = pb.journal || {};
      const c = pb.conference || {};
      table(
        doc,
        ['', 'Scopus', 'Web of Science', 'UGC CARE', 'Non-indexed'],
        [['Journal papers', j.scopus || 0, j.wos || 0, j.ugc || 0, j.nonIndexed || 0]],
        [110, 90, 100, 90, 90]
      );
      const cf = (x) => [x?.count || 0, x?.scopus ? `Yes – ${x.scopusCount} paper(s)` : 'No'];
      table(
        doc,
        ['Conference papers', 'Count', 'Scopus indexed'],
        [
          ['International', ...cf(c.intl)],
          ['National', ...cf(c.national)],
        ],
        [110, 90, 190]
      );
      kv(
        doc,
        [
          ['Q1 / Q2 / Q3 / Q4', `${pb.quartile?.q1 || 0} / ${pb.quartile?.q2 || 0} / ${pb.quartile?.q3 || 0} / ${pb.quartile?.q4 || 0}`],
          ['Unique qualifying journals', m.qualifyingJournals],
          ['Citations', pb.citations || 0],
          ['h-index / i10-index', `${pb.hIndex || 0} / ${pb.i10Index || 0}`],
          ['Google Scholar', pb.scholarLink],
          ['Web of Science', pb.wosLink],
          ['Scopus', pb.scopusLink],
          ['', ''],
        ],
        8
      );

      section(doc, 'Funded projects');
      table(
        doc,
        ['Title', 'Funding organization', 'Level', 'Amount (₹)', 'Duration (months)', 'Role'],
        (d.projects || []).map((x) => [
          x.title,
          x.organization,
          x.level,
          x.amount,
          x.durationMonths,
          x.role,
        ]),
        [140, 120, 55, 65, 60, 83]
      );

      section(doc, 'Patents');
      table(
        doc,
        ['Title', 'Type', 'Indian / Intl.', 'Status', 'Number', 'Commercialised'],
        (d.patents || []).map((x) => [
          x.title,
          x.type === 'Other' ? 'Other: ' + (x.typeOther || '') : x.type,
          x.origin,
          x.status,
          x.number || '',
          x.commercialized === 'Yes' ? 'Yes – ' + (x.commercializationDetails || '') : 'No',
        ]),
        [140, 80, 60, 55, 75, 113]
      );

      section(doc, 'Responsibilities / portfolios handled');
      table(
        doc,
        ['Portfolio / responsibility', 'Organization', 'From', 'To'],
        (d.responsibilities || []).map((x) => [x.portfolio, x.organization, x.from || '', x.to || '']),
        [220, 183, 60, 60]
      );

      const cust = customFields.filter((f) => String(d.custom?.[f.id] ?? '').trim() !== '');
      if (cust.length) {
        section(doc, 'Additional information');
        kv(
          doc,
          cust.map((f) => [f.label, d.custom[f.id]]).concat(cust.length % 2 ? [['', '']] : []),
          8.5
        );
      }

      section(doc, 'Declaration');
      doc
        .font('Body')
        .fontSize(8.5)
        .text(
          'I declare that the information given above is true and complete to the best of my knowledge. I understand that any false information may lead to rejection of my candidature or termination of service.',
          36,
          doc.y,
          { width: doc.page.width - 72 }
        );
      doc
        .moveDown(1.5)
        .text(
          `Place: ${CONFIG.university.city}        Date: ${fmtDate(app.created_at)}                                   Signature: ${p.fullName} (e-submitted)`
        );
    },
    { title: 'Application ' + app.app_no }
  );
}

// ---------------- 2. Guaranteed single-page recruiter summary ----------------
export function summaryPdf(app, cfg) {
  const d = app.data;
  const p = d.personal;
  const e = d.education;
  const el = app.elig;
  const m = el.metrics;
  const depts = cfg?.depts || { add: [], hide: [] };
  const footerLimit = 841.89 - 52; // A4 height - footer clearance

  return build(
    (doc) => {
      letterhead(doc, 'CANDIDATE SUMMARY (1 page)');
      doc.font('Body-Bold').fontSize(13).text(truncate(p.fullName, 55), 36, 68, { width: 375 });
      doc
        .font('Body')
        .fontSize(8.5)
        .fillColor(GREY)
        .text(
          truncate(
            `${app.app_no}  |  ${d.post}  |  ${d.department}${d.specialization ? ' (' + d.specialization + ')' : ''}  |  ${findDept(d.school, d.department, depts).school?.name || d.school}`,
            120
          ),
          36,
          86,
          { width: 375 }
        );
      const col =
        el.status === 'Eligible'
          ? '#1a7f37'
          : el.status === 'Review' || el.status === 'Manual Review'
            ? '#b7791f'
            : '#c0392b';
      doc.roundedRect(doc.page.width - 36 - 110, 68, 110, 26, 4).fill(col);
      doc.fillColor('#fff').font('Body-Bold').fontSize(9.5).text(el.status.toUpperCase(), doc.page.width - 146, 76, { width: 110, align: 'center' });
      doc.fillColor('#000');
      doc.y = 104;

      const sp = { singlePage: true, compact: true, maxY: footerLimit };
      kv(
        doc,
        [
          ['DoB / Age', `${fmtDate(p.dob)} (${ageYears(p.dob)})`],
          ['Contact', truncate(`${p.mobile1} | ${p.email}`, 60)],
          ['Category / Religion', truncate(`${p.category}${p.caste ? ' (' + p.caste + ')' : ''} / ${p.religion}`, 50)],
          ['', ''],
        ],
        8,
        sp
      );

      section(doc, 'Eligibility check (UGC / AICTE rule set)', sp);
      table(
        doc,
        ['Criterion', 'Required', 'Candidate', 'Result'],
        el.criteria.map((c) => [
          truncate(
            c.label +
              (c.required ? '' : ' *') +
              (c.pass === null && c.missingProof ? ` — Verify: ${c.missingProof}` : ''),
            120
          ),
          truncate(c.needed, 30),
          truncate(c.actual, 35),
          c.pass === true ? 'PASS' : c.pass === false ? (c.required ? 'FAIL' : 'No') : 'REVIEW',
        ]),
        [270, 80, 108, 65],
        7.5,
        sp
      );

      section(doc, 'Qualifications', sp);
      table(
        doc,
        ['Level', 'Degree / Institute', 'University', '%', 'Class'],
        [
          ['UG', truncate(`${e.ug?.degree || ''} ${e.ug?.discipline || ''}, ${e.ug?.institute || ''}`, 70), truncate(e.ug?.university, 40), e.ug?.percentage || '—', truncate(e.ug?.class, 16)],
          ['PG', truncate(`${e.pg?.degree || ''} ${e.pg?.discipline || ''}, ${e.pg?.institute || ''}`, 70), truncate(e.pg?.university, 40), e.pg?.percentage || '—', truncate(e.pg?.class, 16)],
          [
            'PhD',
            truncate(e.phd?.status === 'Awarded' ? `${e.phd.subject || ''}, ${e.phd.institute || ''}` : e.phd?.status || 'None', 70),
            truncate(e.phd?.university || '', 40),
            e.phd?.awardDate ? fmtDate(e.phd.awardDate) : '',
            '',
          ],
        ],
        [30, 240, 130, 63, 60],
        7.5,
        sp
      );

      section(doc, 'Experience & research profile', sp);
      kv(
        doc,
        [
          ['Teaching', `${m.teachingYears} yrs`],
          ['Research', `${m.researchYears} yrs`],
          ['Industry', `${m.industryYears} yrs`],
          ['Academic (counted)', `${m.academicYears} yrs`],
          ['Post-PhD (counted)', `${m.postPhdYears} yrs`],
          ['As Assoc. Prof.', `${m.assocProfYears} yrs`],
          ['Qualifying journals', m.qualifyingJournals],
          ['Journals / Conf. (all)', `${m.journalTotal} / ${m.conferenceTotal}`],
          ['Q1 / Q2 papers', `${m.q1} / ${m.q2}`],
          ['Citations', m.citations],
          ['h-index / i10', `${m.hIndex} / ${m.i10Index}`],
          ['Patents', m.patents],
          ['Funded projects', `${m.projects} (₹ ${Number(m.projectAmount || 0).toLocaleString('en-IN')})`],
          ['Scholar profile', truncate(d.publications?.scholarLink || '—', 45)],
        ],
        8,
        sp
      );

      section(doc, 'Experience history (top 5)', sp);
      table(
        doc,
        ['Type', 'Designation', 'Organization', 'Period'],
        (d.experience || []).slice(0, 5).map((x) => [
          truncate(x.type, 15),
          truncate(x.designation, 30),
          truncate(x.organization, 55),
          `${fmtDate(x.from)} – ${x.current ? 'Present' : fmtDate(x.to)}`,
        ]),
        [48, 112, 233, 130],
        7.5,
        sp
      );

      section(doc, 'Funded projects (top 3) & portfolios (top 3)', sp);
      table(
        doc,
        ['Project / Portfolio', 'Detail'],
        [
          ...(d.projects || []).slice(0, 3).map((x) => [
            truncate('Project: ' + (x.title || ''), 65),
            truncate(`${x.organization || ''}, ${x.level || ''}, ₹${x.amount || 0}, ${x.durationMonths || 0} mo`, 70),
          ]),
          ...(d.responsibilities || []).slice(0, 3).map((x) => [
            truncate('Portfolio: ' + (x.portfolio || ''), 65),
            truncate(x.organization || '', 70),
          ]),
        ],
        [250, 273],
        7.5,
        sp
      );

      doc.page.margins.bottom = 0;
      doc
        .font('Body-Oblique')
        .fontSize(7)
        .fillColor(GREY)
        .text(
          '* preferred criterion, not mandatory. Auto-generated from candidate-declared data; certificates must be verified before appointment.',
          36,
          doc.page.height - 38,
          { width: doc.page.width - 72, lineBreak: false }
        );
    },
    { title: 'Summary ' + app.app_no }
  );
}
