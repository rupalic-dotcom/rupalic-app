import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CONFIG } from '../../src/config/env.js';
import { encrypt } from '../../src/services/crypto.service.js';
import { buildWorkbook, sanitizeExcelCell } from '../../src/services/excel.service.js';
import { emptyFormConfig } from '../../src/services/formConfig.service.js';

CONFIG.dataKey = crypto.randomBytes(32).toString('hex');

test('sanitizeExcelCell neutralizes formula injection prefixes', () => {
  assert.equal(sanitizeExcelCell('=CMD|\' /C calc\'!A0'), "'=CMD|' /C calc'!A0");
  assert.equal(sanitizeExcelCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(sanitizeExcelCell('-1+1'), "'-1+1");
  assert.equal(sanitizeExcelCell('@HYPERLINK("http://evil")'), '\'@HYPERLINK("http://evil")');
  assert.equal(sanitizeExcelCell('\tformula'), "'\tformula");
  assert.equal(sanitizeExcelCell('\rformula'), "'\rformula");
  // Safe values remain unchanged
  assert.equal(sanitizeExcelCell('Dr. Asha Rao'), 'Dr. Asha Rao');
  assert.equal(sanitizeExcelCell(-42), -42);
  assert.equal(sanitizeExcelCell('-42.5'), '-42.5');
  assert.equal(sanitizeExcelCell(null), '');
});

test('buildWorkbook masks PAN by default and escapes dangerous cells', async () => {
  CONFIG.excel.includeFullPan = false;
  const rows = [
    {
      id: 1,
      app_no: 'DESPU/FR/2026/0001',
      school: 'SET',
      department: 'Computer Science',
      specialization: '',
      post: 'Associate Professor',
      pan_enc: encrypt('ABCDE1234F'),
      aadhaar_enc: encrypt('123456789012'),
      elig_status: 'Eligible',
      elig: { criteria: [] },
      metrics: { qualifyingJournals: 10, academicYears: 9, postPhdYears: 5 },
      created_at: new Date('2026-06-01T00:00:00Z'),
      data: {
        school: 'SET',
        personal: { firstName: '=EVIL()', middleName: '', surname: 'Doe', fullName: '=EVIL() Doe', email: 'a@b.com' },
      },
    },
  ];
  const wb = await buildWorkbook(rows, emptyFormConfig());
  const ws = wb.getWorksheet('Applications');
  const headers = ws.getRow(1).values;
  const vals = ws.getRow(2).values;

  const panIdx = headers.indexOf('PAN (masked)');
  const firstIdx = headers.indexOf('First Name');
  assert.ok(panIdx > 0);
  assert.equal(vals[panIdx], 'ABXXXXX34F');
  assert.equal(vals[firstIdx], "'=EVIL()");
});
