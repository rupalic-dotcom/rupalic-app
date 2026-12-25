import fs from 'node:fs';
import fsp from 'node:fs/promises';
import zlib from 'node:zlib';
import path from 'node:path';
import ExcelJS from 'exceljs';

export const SCRUTINY_IMPORT_LIMITS = Object.freeze({
  maxCompressedBytes: 10 * 1024 * 1024, // 10 MiB
  maxExpandedBytes: 80 * 1024 * 1024, // 80 MiB
  maxDataRows: 5000,
  maxColumns: 200,
  maxCellLength: 4096,
  maxZipEntries: 500,
});

const REQUIRED_HEADERS = [
  ['app no', 'appNo', 'App No'],
  ['school', 'school', 'School'],
  ['department', 'department', 'Department'],
  ['post', 'post', 'Post'],
  ['eligibility', 'eligibility', 'Eligibility'],
];

const OPTIONAL_HEADERS = [
  ['failed criteria', 'failedCriteria', 'Failed criteria'],
  ['full name', 'fullName', 'Full Name'],
  ['specialization', 'specialization', 'Specialization'],
  ['submitted', 'submitted', 'Submitted'],
];

const STATUS_MAP = new Map([
  ['eligible', 'Eligible'],
  ['not eligible', 'Not Eligible'],
  ['review', 'Review'],
  ['manual review', 'Manual Review'],
]);

const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

export class ScrutinyImportError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ScrutinyImportError';
    this.status = status;
    this.code = code;
  }
}

export function normalizeHeader(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function isUnsafeZipPath(name) {
  if (!name || name.includes('\0') || name.includes('\\')) return true;
  if (name.startsWith('/')) return true;
  const parts = name.split('/');
  return parts.some((p) => p === '..');
}

function findEocdOffset(buf) {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) return i;
    }
  }
  return -1;
}

function validateXmlContent(entryName, contentBuf) {
  const text = contentBuf.toString('utf8');
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(text)) {
    throw new ScrutinyImportError(
      422,
      'UNSAFE_XML',
      `Workbook contains disallowed XML declaration in ${entryName}.`
    );
  }
  if (entryName.toLowerCase().endsWith('.rels')) {
    if (/TargetMode\s*=\s*["']\s*External\s*["']/i.test(text)) {
      throw new ScrutinyImportError(
        422,
        'EXTERNAL_RELATIONSHIP',
        'Workbook contains external relationships, which are not permitted.'
      );
    }
    const targetMatches = text.matchAll(/Target\s*=\s*["']([^"']+)["']/gi);
    for (const m of targetMatches) {
      const target = m[1].trim();
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
        throw new ScrutinyImportError(
          422,
          'EXTERNAL_RELATIONSHIP',
          'Workbook contains unexpected external link targets.'
        );
      }
    }
  }
  if (entryName.toLowerCase() === '[content_types].xml') {
    if (/macroEnabled|vbaProject/i.test(text)) {
      throw new ScrutinyImportError(
        422,
        'MACROS_NOT_ALLOWED',
        'Macro-enabled workbooks are not permitted. Save as a standard .xlsx file.'
      );
    }
  }
}

/**
 * Inspect ZIP central directory and boundedly inflate entries before ExcelJS parses the workbook.
 * Rejects zip bombs, encrypted entries, macros, OLE2 encrypted Office files, external rels, and XXE.
 */
export function validateXlsxArchive(buf, limits = SCRUTINY_IMPORT_LIMITS) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new ScrutinyImportError(422, 'CORRUPT_FILE', 'File is empty or not a valid .xlsx workbook.');
  }
  if (buf.length > limits.maxCompressedBytes) {
    throw new ScrutinyImportError(
      413,
      'FILE_TOO_LARGE',
      `File exceeds the ${Math.round(limits.maxCompressedBytes / (1024 * 1024))} MiB upload limit.`
    );
  }
  if (buf.subarray(0, 8).equals(OLE2_MAGIC)) {
    throw new ScrutinyImportError(
      422,
      'ENCRYPTED_OR_LEGACY',
      'File appears to be password-protected/encrypted or legacy .xls format. Upload an unencrypted .xlsx workbook.'
    );
  }
  if (buf.readUInt32LE(0) !== LFH_SIG) {
    throw new ScrutinyImportError(422, 'INVALID_FORMAT', 'File is not a valid ZIP-based .xlsx workbook.');
  }

  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset === -1) {
    throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook archive directory is missing or corrupt.');
  }

  const diskNo = buf.readUInt16LE(eocdOffset + 4);
  const cdDisk = buf.readUInt16LE(eocdOffset + 6);
  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (diskNo !== 0 || cdDisk !== 0) {
    throw new ScrutinyImportError(422, 'MULTIDISK_ZIP', 'Multi-part archives are not supported.');
  }
  if (
    totalEntries === 0xffff ||
    cdSize === 0xffffffff ||
    cdOffset === 0xffffffff
  ) {
    throw new ScrutinyImportError(413, 'ARCHIVE_UNSUPPORTED', 'ZIP64 archives exceed supported scrutiny limits.');
  }
  if (totalEntries > limits.maxZipEntries) {
    throw new ScrutinyImportError(413, 'TOO_MANY_ENTRIES', 'Workbook archive contains too many internal files.');
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook central directory bounds are invalid.');
  }

  let pos = cdOffset;
  let totalExpanded = 0;
  const seenNames = new Set();
  let hasContentTypes = false;
  let hasWorkbook = false;
  let hasWorksheet = false;

  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > cdOffset + cdSize || buf.readUInt32LE(pos) !== CD_SIG) {
      throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook central directory entry is corrupt.');
    }
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const crcExpected = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOffset = buf.readUInt32LE(pos + 42);

    const nextPos = pos + 46 + nameLen + extraLen + commentLen;
    if (nextPos > cdOffset + cdSize) {
      throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook central directory entry is truncated.');
    }

    const entryName = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos = nextPos;

    if (flags & 0x01) {
      throw new ScrutinyImportError(
        422,
        'ENCRYPTED_WORKBOOK',
        'Password-protected or encrypted workbooks are not supported.'
      );
    }
    if (isUnsafeZipPath(entryName)) {
      throw new ScrutinyImportError(422, 'INVALID_ENTRY_PATH', 'Workbook contains an unsafe internal file path.');
    }
    const lower = entryName.toLowerCase();
    if (seenNames.has(lower)) {
      throw new ScrutinyImportError(422, 'DUPLICATE_ENTRY', 'Workbook archive contains duplicate internal entries.');
    }
    seenNames.add(lower);

    if (lower.includes('vbaproject') || lower.includes('vbadata') || (lower.endsWith('.bin') && lower.includes('vba'))) {
      throw new ScrutinyImportError(
        422,
        'MACROS_NOT_ALLOWED',
        'Macro-enabled workbooks are not permitted. Save as a standard .xlsx file.'
      );
    }
    if (lower.includes('encryptedpackage') || lower.includes('encryptioninfo')) {
      throw new ScrutinyImportError(
        422,
        'ENCRYPTED_WORKBOOK',
        'Encrypted workbooks are not supported.'
      );
    }

    if (lower === '[content_types].xml') hasContentTypes = true;
    if (lower === 'xl/workbook.xml') hasWorkbook = true;
    if (lower.startsWith('xl/worksheets/') && lower.endsWith('.xml')) hasWorksheet = true;

    if (entryName.endsWith('/')) continue; // directory entry

    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new ScrutinyImportError(413, 'ARCHIVE_UNSUPPORTED', 'ZIP64 entries exceed supported limits.');
    }
    if (uncompSize > limits.maxExpandedBytes || totalExpanded + uncompSize > limits.maxExpandedBytes) {
      throw new ScrutinyImportError(
        413,
        'EXPANDED_TOO_LARGE',
        `Workbook exceeds the ${Math.round(limits.maxExpandedBytes / (1024 * 1024))} MiB expanded size limit.`
      );
    }

    if (localOffset + 30 > cdOffset || buf.readUInt32LE(localOffset) !== LFH_SIG) {
      throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook local file header is invalid.');
    }
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > cdOffset) {
      throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook entry data is truncated.');
    }

    const compData = buf.subarray(dataStart, dataEnd);
    const remainingBudget = limits.maxExpandedBytes - totalExpanded;
    let inflated;
    if (method === 0) {
      if (compData.length > remainingBudget) {
        throw new ScrutinyImportError(
          413,
          'EXPANDED_TOO_LARGE',
          `Workbook exceeds the ${Math.round(limits.maxExpandedBytes / (1024 * 1024))} MiB expanded size limit.`
        );
      }
      inflated = compData;
    } else if (method === 8) {
      try {
        inflated = zlib.inflateRawSync(compData, { maxOutputLength: remainingBudget });
      } catch (err) {
        if (err?.code === 'ERR_BUFFER_TOO_LARGE') {
          throw new ScrutinyImportError(
            413,
            'EXPANDED_TOO_LARGE',
            `Workbook exceeds the ${Math.round(limits.maxExpandedBytes / (1024 * 1024))} MiB expanded size limit.`
          );
        }
        throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook contains corrupt compressed data.');
      }
    } else {
      throw new ScrutinyImportError(422, 'UNSUPPORTED_COMPRESSION', 'Workbook uses an unsupported compression method.');
    }

    totalExpanded += inflated.length;
    if (totalExpanded > limits.maxExpandedBytes) {
      throw new ScrutinyImportError(
        413,
        'EXPANDED_TOO_LARGE',
        `Workbook exceeds the ${Math.round(limits.maxExpandedBytes / (1024 * 1024))} MiB expanded size limit.`
      );
    }

    if (typeof zlib.crc32 === 'function') {
      const actualCrc = zlib.crc32(inflated) >>> 0;
      if (actualCrc !== crcExpected) {
        throw new ScrutinyImportError(422, 'CORRUPT_ZIP', 'Workbook archive integrity check failed.');
      }
    }

    if (lower.endsWith('.xml') || lower.endsWith('.rels')) {
      validateXmlContent(entryName, inflated);
    }
  }

  if (!hasContentTypes || !hasWorkbook || !hasWorksheet) {
    throw new ScrutinyImportError(
      422,
      'INVALID_XLSX',
      'File is missing required XLSX workbook parts (workbook or worksheet XML).'
    );
  }

  return { entryCount: totalEntries, totalExpandedBytes: totalExpanded };
}

function readCell(cell, maxCellLength) {
  const raw = cell?.value;
  if (raw === null || raw === undefined) {
    return { text: '', isFormula: false, hasError: false, isEmpty: true };
  }

  if (typeof raw === 'object' && !(raw instanceof Date)) {
    if ('formula' in raw || 'sharedFormula' in raw) {
      return { text: '', isFormula: true, hasError: false, isEmpty: false };
    }
    if ('error' in raw) {
      return { text: '', isFormula: false, hasError: true, isEmpty: false };
    }
    if (Array.isArray(raw.richText)) {
      const joined = raw.richText.map((part) => String(part?.text ?? '')).join('');
      if (joined.length > maxCellLength) {
        throw new ScrutinyImportError(
          413,
          'CELL_TOO_LARGE',
          `A cell value exceeds the maximum allowed length (${maxCellLength} characters).`
        );
      }
      const trimmed = joined.trim();
      return { text: trimmed, isFormula: false, hasError: false, isEmpty: trimmed === '' };
    }
    if ('text' in raw && typeof raw.text === 'string') {
      if (raw.text.length > maxCellLength) {
        throw new ScrutinyImportError(
          413,
          'CELL_TOO_LARGE',
          `A cell value exceeds the maximum allowed length (${maxCellLength} characters).`
        );
      }
      const trimmed = raw.text.trim();
      return { text: trimmed, isFormula: false, hasError: false, isEmpty: trimmed === '' };
    }
    if ('text' in raw && raw.text && typeof raw.text === 'object' && Array.isArray(raw.text.richText)) {
      const joined = raw.text.richText.map((part) => String(part?.text ?? '')).join('');
      if (joined.length > maxCellLength) {
        throw new ScrutinyImportError(
          413,
          'CELL_TOO_LARGE',
          `A cell value exceeds the maximum allowed length (${maxCellLength} characters).`
        );
      }
      const trimmed = joined.trim();
      return { text: trimmed, isFormula: false, hasError: false, isEmpty: trimmed === '' };
    }
  }

  let text;
  if (raw instanceof Date) {
    text = Number.isNaN(raw.getTime()) ? '' : raw.toISOString();
  } else if (typeof raw === 'number') {
    const fmt = String(cell?.numFmt || '');
    if (Number.isInteger(raw) && raw >= 0 && /^0+$/.test(fmt)) {
      text = String(raw).padStart(fmt.length, '0');
    } else {
      text = String(raw);
    }
  } else {
    text = String(raw);
  }

  if (text.length > maxCellLength) {
    throw new ScrutinyImportError(
      413,
      'CELL_TOO_LARGE',
      `A cell value exceeds the maximum allowed length (${maxCellLength} characters).`
    );
  }
  const trimmed = text.trim();
  return { text: trimmed, isFormula: false, hasError: false, isEmpty: trimmed === '' };
}

export function splitFailedCriteria(rawText) {
  if (!rawText) return [];
  return String(rawText)
    .split(';')
    .map((x) => x.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Parse and validate an XLSX workbook buffer or local file path for scrutiny preview.
 * Returns normalized rows with original worksheet row numbers and batch/row warnings.
 */
export async function importScrutinyWorkbook(source, options = {}) {
  const limits = { ...SCRUTINY_IMPORT_LIMITS, ...(options.limits || {}) };
  const originalName = String(options.originalName || '');

  if (originalName) {
    const ext = path.extname(originalName).toLowerCase();
    if (ext === '.xlsm' || ext === '.xlsb') {
      throw new ScrutinyImportError(
        422,
        'MACROS_NOT_ALLOWED',
        'Macro-enabled workbooks are not permitted. Upload a standard .xlsx workbook.'
      );
    }
    if (ext !== '.xlsx') {
      throw new ScrutinyImportError(
        400,
        'INVALID_EXTENSION',
        'Only .xlsx workbooks are supported.'
      );
    }
  }

  let buf;
  if (Buffer.isBuffer(source)) {
    buf = source;
  } else {
    const stat = await fsp.stat(source);
    if (stat.size > limits.maxCompressedBytes) {
      throw new ScrutinyImportError(
        413,
        'FILE_TOO_LARGE',
        `File exceeds the ${Math.round(limits.maxCompressedBytes / (1024 * 1024))} MiB upload limit.`
      );
    }
    buf = await fsp.readFile(source);
  }

  const archiveInfo = validateXlsxArchive(buf, limits);

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buf);
  } catch {
    throw new ScrutinyImportError(422, 'CORRUPT_WORKBOOK', 'Could not read the .xlsx workbook structure.');
  }

  const ws = wb.worksheets.find((s) => normalizeHeader(s.name) === 'applications');
  if (!ws) {
    throw new ScrutinyImportError(
      422,
      'MISSING_SHEET',
      'Workbook is missing the required "Applications" worksheet.'
    );
  }

  const declaredCols = Math.max(ws.columnCount || 0, ws.actualColumnCount || 0);
  if (declaredCols > limits.maxColumns) {
    throw new ScrutinyImportError(
      413,
      'TOO_MANY_COLUMNS',
      `Worksheet exceeds the maximum supported limit of ${limits.maxColumns} columns.`
    );
  }

  const headerRow = ws.getRow(1);
  const headerByNorm = new Map();
  let maxHeaderCol = 0;

  for (let col = 1; col <= Math.max(headerRow.cellCount, declaredCols); col += 1) {
    if (col > limits.maxColumns) {
      throw new ScrutinyImportError(
        413,
        'TOO_MANY_COLUMNS',
        `Worksheet exceeds the maximum supported limit of ${limits.maxColumns} columns.`
      );
    }
    const cellInfo = readCell(headerRow.getCell(col), limits.maxCellLength);
    if (cellInfo.isFormula) {
      throw new ScrutinyImportError(
        422,
        'FORMULA_HEADER',
        `Header column ${col} contains a formula instead of plain text.`
      );
    }
    if (cellInfo.isEmpty) continue;
    maxHeaderCol = col;
    const norm = normalizeHeader(cellInfo.text);
    if (headerByNorm.has(norm)) {
      throw new ScrutinyImportError(
        422,
        'DUPLICATE_HEADER',
        `Duplicate column header detected: "${cellInfo.text}". Remove or rename duplicate columns and re-upload.`
      );
    }
    headerByNorm.set(norm, { col, original: cellInfo.text });
  }

  const missingHeaders = REQUIRED_HEADERS.filter(([norm]) => !headerByNorm.has(norm)).map(([, , label]) => label);
  if (missingHeaders.length > 0) {
    throw new ScrutinyImportError(
      422,
      'MISSING_HEADERS',
      `Missing required column header(s): ${missingHeaders.join(', ')}.`
    );
  }

  const colMap = {};
  for (const [norm, field] of [...REQUIRED_HEADERS, ...OPTIONAL_HEADERS]) {
    if (headerByNorm.has(norm)) colMap[field] = headerByNorm.get(norm);
  }

  const warnings = [];
  const hasFailedCriteriaColumn = Boolean(colMap.failedCriteria);
  if (!hasFailedCriteriaColumn) {
    warnings.push({
      code: 'MISSING_FAILED_CRITERIA_COLUMN',
      message: 'Optional "Failed criteria" column is absent. Reason comparison against the workbook will be unavailable.',
    });
  }

  const maxColToCheck = Math.max(maxHeaderCol, ...Object.values(colMap).map((x) => x.col));
  const rawRows = [];
  let nonBlankCount = 0;

  ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;

    // Detect if any column in this row exceeds the column limit
    if ((row.cellCount || 0) > limits.maxColumns) {
      throw new ScrutinyImportError(
        413,
        'TOO_MANY_COLUMNS',
        `Row ${rowNumber} exceeds the maximum supported limit of ${limits.maxColumns} columns.`
      );
    }

    // Check whether the entire row is blank across populated columns
    let anyContent = false;
    const maxCheck = Math.max(maxColToCheck, row.actualCellCount || 0);
    for (let c = 1; c <= maxCheck; c += 1) {
      const val = row.getCell(c)?.value;
      if (val !== null && val !== undefined && String(val).trim() !== '') {
        anyContent = true;
        break;
      }
    }
    if (!anyContent) return;

    nonBlankCount += 1;
    if (nonBlankCount > limits.maxDataRows) {
      throw new ScrutinyImportError(
        413,
        'TOO_MANY_ROWS',
        `Workbook exceeds the maximum limit of ${limits.maxDataRows} data rows.`
      );
    }

    const rowFlags = [];
    const formulaColumns = [];
    const errorColumns = [];

    const pick = (field, label) => {
      const meta = colMap[field];
      if (!meta) return { text: '', isFormula: false, hasError: false, isEmpty: true };
      const parsed = readCell(row.getCell(meta.col), limits.maxCellLength);
      if (parsed.isFormula) {
        formulaColumns.push(label);
      }
      if (parsed.hasError) {
        errorColumns.push(label);
      }
      return parsed;
    };

    const appNoCell = pick('appNo', 'App No');
    const schoolCell = pick('school', 'School');
    const deptCell = pick('department', 'Department');
    const postCell = pick('post', 'Post');
    const eligCell = pick('eligibility', 'Eligibility');
    const failedCell = pick('failedCriteria', 'Failed criteria');
    const nameCell = pick('fullName', 'Full Name');
    const specCell = pick('specialization', 'Specialization');

    if (formulaColumns.length > 0) {
      rowFlags.push({
        code: 'FORMULA_CELL',
        message: `Formula detected in consumed column(s): ${formulaColumns.join(', ')}. Cached values were ignored.`,
      });
    }
    if (errorColumns.length > 0) {
      rowFlags.push({
        code: 'CELL_ERROR',
        message: `Spreadsheet error detected in column(s): ${errorColumns.join(', ')}.`,
      });
    }

    const appNo = appNoCell.text;
    if (!appNo) {
      rowFlags.push({
        code: 'MISSING_APP_NO',
        message: `Row ${rowNumber} is missing an App No.`,
      });
    }

    if (!schoolCell.text) {
      rowFlags.push({ code: 'MISSING_SCHOOL', message: `Row ${rowNumber} is missing School.` });
    }
    if (!deptCell.text) {
      rowFlags.push({ code: 'MISSING_DEPARTMENT', message: `Row ${rowNumber} is missing Department.` });
    }
    if (!postCell.text) {
      rowFlags.push({ code: 'MISSING_POST', message: `Row ${rowNumber} is missing Post.` });
    }

    const rawStatus = eligCell.text;
    const canonicalStatus = STATUS_MAP.get(rawStatus.replace(/\s+/g, ' ').toLowerCase()) || null;
    if (!canonicalStatus) {
      rowFlags.push({
        code: 'UNSUPPORTED_STATUS',
        message: rawStatus
          ? `Unsupported Eligibility value "${rawStatus}".`
          : `Row ${rowNumber} is missing an Eligibility status.`,
      });
    }

    const rawFailedCriteria = hasFailedCriteriaColumn ? failedCell.text : null;
    const reasons = hasFailedCriteriaColumn ? splitFailedCriteria(rawFailedCriteria) : null;

    rawRows.push({
      rowNumber,
      appNo,
      school: schoolCell.text,
      department: deptCell.text,
      specialization: specCell.text,
      post: postCell.text,
      workbookName: nameCell.text,
      workbook: {
        status: rawStatus,
        canonicalStatus: canonicalStatus || 'Unknown',
        rawReasons: rawFailedCriteria,
        reasons,
        formulaColumns,
      },
      importFlags: rowFlags,
    });
  });

  // Flag ALL occurrences of duplicated App No (never just the second row)
  const appNoCounts = new Map();
  for (const r of rawRows) {
    if (!r.appNo) continue;
    appNoCounts.set(r.appNo, (appNoCounts.get(r.appNo) || 0) + 1);
  }
  for (const r of rawRows) {
    if (r.appNo && appNoCounts.get(r.appNo) > 1) {
      r.importFlags.push({
        code: 'DUPLICATE_APP_NO',
        message: `Application number "${r.appNo}" appears ${appNoCounts.get(r.appNo)} times in the workbook.`,
      });
    }
  }

  return {
    sheetName: ws.name,
    totalColumns: declaredCols,
    hasFailedCriteriaColumn,
    warnings,
    archiveInfo,
    rows: rawRows,
  };
}

export async function removeTempFileSafely(filePath) {
  if (!filePath) return;
  try {
    await fsp.rm(filePath, { force: true });
  } catch {
    /* ignore cleanup failure */
  }
}

export function ensurePrivateDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
}
