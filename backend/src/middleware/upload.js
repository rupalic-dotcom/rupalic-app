import fsp from 'node:fs/promises';
import multer from 'multer';
import { getConfig } from '../services/formConfig.service.js';
import { getTempDir } from '../services/storage.service.js';
import { randomToken } from '../services/crypto.service.js';
import { allDocKeys, MULTI_DOCS } from '../validators/application.schema.js';

const ALLOWED_MIME = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const PHOTO_MIME = new Set(['image/jpeg', 'image/png']);
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 25;

export function dropTempFiles(files) {
  const list = Object.values(files || {}).flat();
  for (const f of list) {
    if (f?.path) fsp.rm(f.path, { force: true }).catch(() => {});
  }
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

const uploader = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, getTempDir()),
    filename: (_req, _file, cb) => cb(null, randomToken()),
  }),
  limits: { fileSize: MAX_FILE_SIZE, files: MAX_FILES },
  fileFilter: (_req, file, cb) => {
    const allowed = file.fieldname === 'photo' ? PHOTO_MIME : ALLOWED_MIME;
    if (!allowed.has(file.mimetype)) {
      const msg =
        file.fieldname === 'photo'
          ? 'Photo must be a JPG or PNG image.'
          : `Invalid file type for "${file.fieldname}". Only PDF, JPG, or PNG files are allowed.`;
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
      dropTempFiles(req.files);
      return next(err);
    }
    try {
      const entries = Object.entries(req.files || {});
      for (const [field, list] of entries) {
        for (const f of list) {
          const detected = await detectMimeByMagic(f.path);
          const allowed = field === 'photo' ? PHOTO_MIME : ALLOWED_MIME;
          if (!detected || !allowed.has(detected)) {
            dropTempFiles(req.files);
            const msg =
              field === 'photo'
                ? 'Photo file content is not a valid JPG or PNG image.'
                : `File "${f.originalname || field}" content does not match a valid PDF, JPG, or PNG file.`;
            return res.status(400).json({ error: msg, errors: [msg], errorSteps: [6] });
          }
          f.detectedMime = detected;
        }
      }
      return next();
    } catch (verifyErr) {
      dropTempFiles(req.files);
      return next(verifyErr);
    }
  });
}
