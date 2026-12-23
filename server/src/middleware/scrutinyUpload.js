import path from 'node:path';
import multer from 'multer';
import { getTempDir } from '../services/storage.service.js';
import { randomToken } from '../services/crypto.service.js';
import {
  SCRUTINY_IMPORT_LIMITS,
  ensurePrivateDir,
  removeTempFileSafely,
} from '../services/scrutinyImport.service.js';

const scrutinyDir = () => {
  const dir = path.join(getTempDir(), 'scrutiny');
  ensurePrivateDir(dir);
  return dir;
};

const scrutinyMulter = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      try {
        cb(null, scrutinyDir());
      } catch (err) {
        cb(err);
      }
    },
    filename: (_req, _file, cb) => cb(null, `sc-${randomToken()}`),
  }),
  limits: {
    fileSize: SCRUTINY_IMPORT_LIMITS.maxCompressedBytes,
    files: 1,
    fields: 5,
    fieldSize: 1024,
  },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.xlsm' || ext === '.xlsb') {
      const err = new Error('Macro-enabled workbooks are not permitted. Upload a standard .xlsx workbook.');
      err.status = 422;
      return cb(err);
    }
    if (ext !== '.xlsx') {
      const err = new Error('Only .xlsx workbooks are supported.');
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

/**
 * Scoped single-file upload middleware for POST /api/admin/scrutiny/preview.
 * Does not modify the existing document upload middleware.
 * Guarantees private temp file cleanup on abort, disconnect, or response finish.
 */
export function uploadScrutinyWorkbook(req, res, next) {
  scrutinyMulter.single('file')(req, res, (err) => {
    if (req.file?.path) {
      const filePath = req.file.path;
      const cleanup = () => {
        removeTempFileSafely(filePath);
      };
      res.once('finish', cleanup);
      res.once('close', cleanup);
    }

    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({
          error: `File exceeds the ${Math.round(SCRUTINY_IMPORT_LIMITS.maxCompressedBytes / (1024 * 1024))} MiB upload limit.`,
          code: 'FILE_TOO_LARGE',
        });
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT') {
        return res.status(400).json({
          error: 'Upload exactly one workbook in the multipart field named "file".',
          code: 'INVALID_UPLOAD_FIELD',
        });
      }
      return res.status(err.status || 400).json({
        error: err.message || 'Invalid workbook upload.',
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: 'Please upload an .xlsx file in the "file" field.',
        code: 'MISSING_FILE',
      });
    }
    return next();
  });
}
