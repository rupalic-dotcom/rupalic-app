import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { getConfig } from '../services/formConfig.service.js';
import { getTempDir } from '../services/storage.service.js';
import { randomToken } from '../services/crypto.service.js';
import { allDocKeys, MULTI_DOCS } from '../validators/application.schema.js';

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const PHOTO_MIME = new Set(['image/jpeg', 'image/png']);
const MIME_BY_EXT = Object.freeze({
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
});
const EXTENSIONS_BY_MIME = Object.freeze({
  'application/pdf': new Set(['.pdf']),
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'image/png': new Set(['.png']),
});
export const MAX_FILE_SIZE = 5 * 1024 * 1024;
export const MAX_FILES = 25;

export async function dropTempFiles(files) {
  if (!files) return;
  const list = files.path ? [files] : Object.values(files).flat();
  await Promise.allSettled(
    list
      .filter((f) => f?.path)
      .map((f) => fsp.rm(f.path, { force: true }))
  );
}

export async function detectMimeByMagic(filePath) {
  const fh = await fsp.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(12);
    const { bytesRead } = await fh.read(buf, 0, 12, 0);
    if (bytesRead >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
      return 'application/pdf';
    }
    if (
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }
    if (bytesRead >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    return null;
  } finally {
    await fh.close();
  }
}

export function validateExtension(originalName, { photoOnly = false } = {}) {
  const base = path.basename(String(originalName || ''));
  const ext = path.extname(base).toLowerCase();
  if (!ext || !MIME_BY_EXT[ext]) {
    return {
      ok: false,
      error: photoOnly
        ? 'Photo must have a .jpg, .jpeg, or .png extension.'
        : 'Only .pdf, .jpg, .jpeg, or .png files are allowed.',
    };
  }
  if (photoOnly && ext === '.pdf') {
    return { ok: false, error: 'Photo must be a JPG or PNG image.' };
  }
  return { ok: true, ext };
}

function validateFileHeader({ fieldname, originalname, mimetype }) {
  const photoOnly = fieldname === 'photo';
  const allowed = photoOnly ? PHOTO_MIME : ALLOWED_MIME;
  if (!allowed.has(mimetype)) {
    return photoOnly
      ? 'Photo must be a JPG or PNG image.'
      : `Invalid file type for "${fieldname}". Only PDF, JPG, or PNG files are allowed.`;
  }
  const extCheck = validateExtension(originalname, { photoOnly });
  if (!extCheck.ok) {
    return extCheck.error;
  }
  if (!EXTENSIONS_BY_MIME[mimetype]?.has(extCheck.ext)) {
    return `File extension "${extCheck.ext}" does not match declared file type "${mimetype}".`;
  }
  return null;
}

async function verifyUploadedMagic(f, { fieldname, photoOnly }) {
  const detected = await detectMimeByMagic(f.path);
  const allowed = photoOnly ? PHOTO_MIME : ALLOWED_MIME;
  if (!detected || !allowed.has(detected)) {
    return {
      ok: false,
      error: photoOnly
        ? 'Photo file content is not a valid JPG or PNG image.'
        : `File "${f.originalname || fieldname}" content does not match a valid PDF, JPG, or PNG file.`,
    };
  }
  const ext = path.extname(path.basename(String(f.originalname || ''))).toLowerCase();
  if (!EXTENSIONS_BY_MIME[detected]?.has(ext)) {
    return {
      ok: false,
      error: `File "${f.originalname || fieldname}" extension does not match its actual content.`,
    };
  }
  f.detectedMime = detected;
  return { ok: true, detected };
}

function trackTempFile(req, filename) {
  if (!req._uploadTempPaths) req._uploadTempPaths = new Set();
  const fullPath = path.join(getTempDir(), filename);
  req._uploadTempPaths.add(fullPath);
  return filename;
}

async function cleanupTrackedTempFiles(req) {
  const paths = req._uploadTempPaths;
  if (!paths || paths.size === 0) return;
  const list = [...paths];
  paths.clear();
  await Promise.allSettled(list.map((p) => fsp.rm(p, { force: true })));
}

const uploader = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getTempDir()),
    filename: (req, _file, cb) => cb(null, trackTempFile(req, randomToken())),
  }),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (req, file, cb) => {
    if (req._uploadAborted) return cb(null, false);
    const msg = validateFileHeader(file);
    if (msg) {
      req._uploadAborted = true;
      const err = new Error(msg);
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

const singleUploader = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getTempDir()),
    filename: (req, _file, cb) => cb(null, trackTempFile(req, randomToken())),
  }),
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 5, fieldSize: 2048 },
  fileFilter: (req, file, cb) => {
    if (req._uploadAborted) return cb(null, false);
    const photoOnly = req.targetDocument?.doc_type === 'photo';
    const msg = validateFileHeader({
      fieldname: photoOnly ? 'photo' : file.fieldname,
      originalname: file.originalname,
      mimetype: file.mimetype,
    });
    if (msg) {
      req._uploadAborted = true;
      const err = new Error(msg);
      err.status = 400;
      return cb(err);
    }
    return cb(null, true);
  },
});

export async function uploadDocs(req, res, next) {
  let cfg;
  try {
    cfg = await getConfig();
  } catch (err) {
    return next(err);
  }

  const fields = allDocKeys(cfg).map((name) => ({
    name,
    maxCount:
      MULTI_DOCS.includes(name) || cfg.customDocs?.find((d) => d.key === name)?.multi ? 10 : 1,
  }));

  uploader.fields(fields)(req, res, async (err) => {
    if (err) {
      await dropTempFiles(req.files);
      await cleanupTrackedTempFiles(req);
      return next(err);
    }
    try {
      const entries = Object.entries(req.files || {});
      for (const [field, list] of entries) {
        for (const f of list) {
          const check = await verifyUploadedMagic(f, {
            fieldname: field,
            photoOnly: field === 'photo',
          });
          if (!check.ok) {
            await dropTempFiles(req.files);
            await cleanupTrackedTempFiles(req);
            return res.status(400).json({ error: check.error, errors: [check.error], errorSteps: [6] });
          }
        }
      }
      return next();
    } catch (verifyErr) {
      await dropTempFiles(req.files);
      await cleanupTrackedTempFiles(req);
      return next(verifyErr);
    }
  });
}

export function uploadSingleDocument(req, res, next) {
  singleUploader.single('file')(req, res, async (err) => {
    if (err) {
      await dropTempFiles(req.file);
      await cleanupTrackedTempFiles(req);
      return next(err);
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Please attach a file in the "file" field.' });
    }
    try {
      const photoOnly = req.targetDocument?.doc_type === 'photo';
      const check = await verifyUploadedMagic(req.file, {
        fieldname: req.targetDocument?.doc_type || 'file',
        photoOnly,
      });
      if (!check.ok) {
        await dropTempFiles(req.file);
        await cleanupTrackedTempFiles(req);
        return res.status(400).json({ error: check.error, errors: [check.error] });
      }
      return next();
    } catch (verifyErr) {
      await dropTempFiles(req.file);
      await cleanupTrackedTempFiles(req);
      return next(verifyErr);
    }
  });
}
