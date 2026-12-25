import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import ExcelJS from 'exceljs';
import {
  ScrutinyImportError,
  importScrutinyWorkbook,
} from '../../src/services/scrutinyImport.service.js';

async function makeWorkbookBuffer({
  sheetName = 'Applications',
  headers = ['App No', 'School', 'Department', 'Post', 'Eligibility', 'Failed criteria'],
  rows = [],
} = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName);
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// Minimal ZIP builder for testing security edge cases (macros, external rels, XXE, zip bombs, encryption)
function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const { name, content, flags = 0, method = 0, fakeUncompSize = null } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const compBuf = method === 8 ? zlib.deflateRawSync(dataBuf) : dataBuf;
    const crc = zlib.crc32(dataBuf) >>> 0;
    const uncomp = fakeUncompSize !== null ? fakeUncompSize : dataBuf.length;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(uncomp, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    localParts.push(lfh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(uncomp, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

const MIN_XLSX_ENTRIES = [
  { name: '[Content_Types].xml', content: '<Types></Types>' },
  { name: 'xl/workbook.xml', content: '<workbook/>' },
  { name: 'xl/worksheets/sheet1.xml', content: '<worksheet/>' },
];

test('imports 5-row sanitized export with reordered headers, custom columns, and leading zeros', async () => {
  const buf = await makeWorkbookBuffer({
    headers: ['Custom Extra', '  eligibility  ', 'Failed   criteria', 'Post', 'Department', 'School', 'App No'],
    rows: [
      ['foo', 'Eligible', '', 'Assistant Professor', 'Computer Science', 'School of Engineering and Technology', '00042'],
      ['bar', 'Eligible', '', 'Assistant Professor', 'Psychology', 'SHSS', 'DEMO-002'],
      ['baz', 'Eligible', '', 'Professor', 'MBA', 'SBM', 'DEMO-003'],
      ['qux', 'Not Eligible', 'Ph.D. awarded ; ≥ 2 years experience after Ph.D. (recognized institutions)', 'Associate Professor', 'Mathematics', 'SET', 'DEMO-004'],
      ['', '', '', '', '', '', ''], // blank row must be skipped
      ['zap', 'Not Eligible', 'Ph.D. awarded', 'Associate Professor', 'Computer Science', 'SET', 'DEMO-005'],
    ],
  });

  const imported = await importScrutinyWorkbook(buf, { originalName: 'export.xlsx' });
  assert.equal(imported.rows.length, 5);
  assert.equal(imported.hasFailedCriteriaColumn, true);
  assert.equal(imported.rows[0].appNo, '00042');
  assert.equal(imported.rows[3].rowNumber, 5);
  assert.equal(imported.rows[4].rowNumber, 7); // blank row 6 skipped, original row number preserved
  assert.equal(imported.rows.filter((r) => r.workbook.canonicalStatus === 'Eligible').length, 3);
  assert.equal(imported.rows.filter((r) => r.workbook.canonicalStatus === 'Not Eligible').length, 2);
  assert.deepEqual(imported.rows[3].workbook.reasons, [
    'Ph.D. awarded',
    '≥ 2 years experience after Ph.D. (recognized institutions)',
  ]);
});

test('handles missing Failed criteria column with warning, duplicates, formulas, and unsupported statuses', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Applications');
  ws.addRow(['App No', 'School', 'Department', 'Post', 'Eligibility']);
  ws.addRow(['DUP-1', 'SET', 'Mathematics', 'Associate Professor', 'Eligible']);
  ws.addRow(['DUP-1', 'SET', 'Mathematics', 'Associate Professor', 'Maybe']);
  const fRow = ws.addRow(['', 'SET', 'Mathematics', 'Associate Professor', 'Eligible']);
  fRow.getCell(1).value = { formula: 'CONCAT("A","1")', result: 'A1' }; // cached result must NOT be used!

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  const imported = await importScrutinyWorkbook(buf, { originalName: 'test.xlsx' });

  assert.equal(imported.hasFailedCriteriaColumn, false);
  assert.ok(imported.warnings.some((w) => w.code === 'MISSING_FAILED_CRITERIA_COLUMN'));
  // ALL occurrences of DUP-1 flagged
  assert.ok(imported.rows[0].importFlags.some((f) => f.code === 'DUPLICATE_APP_NO'));
  assert.ok(imported.rows[1].importFlags.some((f) => f.code === 'DUPLICATE_APP_NO'));
  assert.ok(imported.rows[1].importFlags.some((f) => f.code === 'UNSUPPORTED_STATUS'));
  // Formula row ignored cached result and flagged FORMULA_CELL
  assert.equal(imported.rows[2].appNo, '');
  assert.ok(imported.rows[2].importFlags.some((f) => f.code === 'FORMULA_CELL'));
});

test('rejects missing sheet, duplicate headers, missing required headers, and bad extensions', async () => {
  const wrongSheet = await makeWorkbookBuffer({ sheetName: 'Sheet1', rows: [['1', 'SET', 'CS', 'Professor', 'Eligible', '']] });
  await assert.rejects(
    () => importScrutinyWorkbook(wrongSheet, { originalName: 'a.xlsx' }),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'MISSING_SHEET'
  );

  const dupHeaders = await makeWorkbookBuffer({
    headers: ['App No', 'School', 'Department', 'Post', 'Eligibility', 'app   no'],
  });
  await assert.rejects(
    () => importScrutinyWorkbook(dupHeaders, { originalName: 'a.xlsx' }),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'DUPLICATE_HEADER'
  );

  const missingHeaders = await makeWorkbookBuffer({ headers: ['App No', 'School'] });
  await assert.rejects(
    () => importScrutinyWorkbook(missingHeaders, { originalName: 'a.xlsx' }),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'MISSING_HEADERS'
  );

  await assert.rejects(
    () => importScrutinyWorkbook(Buffer.from('fake'), { originalName: 'macro.xlsm' }),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'MACROS_NOT_ALLOWED'
  );

  await assert.rejects(
    () => importScrutinyWorkbook(Buffer.from('fake'), { originalName: 'notes.csv' }),
    (e) => e instanceof ScrutinyImportError && e.status === 400
  );
});

test('rejects corrupt files, OLE2 encrypted files, encrypted ZIP entries, macros, external rels, XXE, and zip bombs', async () => {
  await assert.rejects(
    () => importScrutinyWorkbook(Buffer.from('not a zip at all!!!123456789')),
    (e) => e instanceof ScrutinyImportError && e.status === 422
  );

  const ole2 = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(64)]);
  await assert.rejects(
    () => importScrutinyWorkbook(ole2),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'ENCRYPTED_OR_LEGACY'
  );

  const encZip = buildZip([...MIN_XLSX_ENTRIES.slice(0, 2), { name: 'xl/worksheets/sheet1.xml', content: '<w/>', flags: 1 }]);
  await assert.rejects(
    () => importScrutinyWorkbook(encZip),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'ENCRYPTED_WORKBOOK'
  );

  const macroZip = buildZip([...MIN_XLSX_ENTRIES, { name: 'xl/vbaProject.bin', content: 'macro' }]);
  await assert.rejects(
    () => importScrutinyWorkbook(macroZip),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'MACROS_NOT_ALLOWED'
  );

  const extRelZip = buildZip([
    ...MIN_XLSX_ENTRIES,
    { name: 'xl/_rels/workbook.xml.rels', content: '<Relationships><Relationship Id="r1" TargetMode="External" Target="https://evil.example/x"/></Relationships>' },
  ]);
  await assert.rejects(
    () => importScrutinyWorkbook(extRelZip),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'EXTERNAL_RELATIONSHIP'
  );

  const xxeZip = buildZip([
    ...MIN_XLSX_ENTRIES.slice(0, 2),
    { name: 'xl/worksheets/sheet1.xml', content: '<!DOCTYPE foo [<!ENTITY xxe "boom">]><worksheet/>' },
  ]);
  await assert.rejects(
    () => importScrutinyWorkbook(xxeZip),
    (e) => e instanceof ScrutinyImportError && e.status === 422 && e.code === 'UNSAFE_XML'
  );

  // Zip bomb: 2 MiB of zeros compresses tiny, enforce small maxExpandedBytes (64 KiB)
  const bombBuf = buildZip([
    ...MIN_XLSX_ENTRIES.slice(0, 2),
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.alloc(2 * 1024 * 1024, 0x41), method: 8, fakeUncompSize: 100 },
  ]);
  assert.ok(bombBuf.length < 20000); // tiny compressed archive lying about its header size!
  await assert.rejects(
    () => importScrutinyWorkbook(bombBuf, { limits: { maxExpandedBytes: 65536 } }),
    (e) => e instanceof ScrutinyImportError && e.status === 413 && e.code === 'EXPANDED_TOO_LARGE'
  );
});

test('enforces row and column limits cleanly with 413', async () => {
  const tooManyRows = await makeWorkbookBuffer({
    rows: [
      ['1', 'SET', 'CS', 'Professor', 'Eligible', ''],
      ['2', 'SET', 'CS', 'Professor', 'Eligible', ''],
      ['3', 'SET', 'CS', 'Professor', 'Eligible', ''],
    ],
  });
  await assert.rejects(
    () => importScrutinyWorkbook(tooManyRows, { limits: { maxDataRows: 2 } }),
    (e) => e instanceof ScrutinyImportError && e.status === 413 && e.code === 'TOO_MANY_ROWS'
  );

  const tooManyCols = await makeWorkbookBuffer({
    headers: ['App No', 'School', 'Department', 'Post', 'Eligibility', 'C6', 'C7'],
  });
  await assert.rejects(
    () => importScrutinyWorkbook(tooManyCols, { limits: { maxColumns: 6 } }),
    (e) => e instanceof ScrutinyImportError && e.status === 413 && e.code === 'TOO_MANY_COLUMNS'
  );
});
