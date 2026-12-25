import express from 'express';
import { getAll, getOne, query } from '../db/pool.js';
import { candidateAuth } from '../middleware/auth.js';
import { dropTempFiles, uploadDocs } from '../middleware/upload.js';
import { DecryptionError, decrypt, encrypt } from '../services/crypto.service.js';
import { getReadStream } from '../services/storage.service.js';
import { submitApplication } from '../services/application.service.js';

const router = express.Router();
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function safeFilename(name) {
  return String(name || 'document.pdf').replace(/["\r\n\\]/g, '_');
}

router.post(
  '/applications',
  candidateAuth,
  uploadDocs,
  asyncHandler(async (req, res) => {
    try {
      let rawPayload;
      try {
        rawPayload = JSON.parse(req.body.data);
      } catch {
        return res.status(400).json({ error: 'Malformed form data', errors: ['Malformed form data'] });
      }
      const result = await submitApplication({
        rawPayload,
        verifiedEmail: req.candidate.email,
        files: req.files,
        ip: req.ip,
      });
      return res.json({ appNo: result.appNo, eligibilityNote: result.eligibilityNote });
    } finally {
      dropTempFiles(req.files);
    }
  })
);

router.get(
  '/me/draft',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const row = await getOne('SELECT data, step, updated_at FROM drafts WHERE email = $1', [
      req.candidate.email,
    ]);
    if (!row) return res.json(null);
    try {
      const plaintext = decrypt(row.data);
      const data = JSON.parse(plaintext);
      return res.json({ data, step: row.step, updatedAt: row.updated_at });
    } catch (err) {
      if (err instanceof DecryptionError || err instanceof SyntaxError) {
        return res.status(422).json({
          error: 'Saved draft could not be read. Please discard the draft and start fresh.',
          corrupted: true,
        });
      }
      throw err;
    }
  })
);

router.put(
  '/me/draft',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const { data, step } = req.body || {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ error: 'Nothing to save' });
    }
    const encrypted = encrypt(JSON.stringify(data));
    await query(
      `INSERT INTO drafts(email, data, step, updated_at)
       VALUES($1, $2, $3, NOW())
       ON CONFLICT(email) DO UPDATE SET
         data = EXCLUDED.data,
         step = EXCLUDED.step,
         updated_at = NOW()`,
      [req.candidate.email, encrypted, Number.isFinite(Number(step)) ? Number(step) : 0]
    );
    return res.json({ ok: true });
  })
);

router.delete(
  '/me/draft',
  candidateAuth,
  asyncHandler(async (req, res) => {
    await query('DELETE FROM drafts WHERE email = $1', [req.candidate.email]);
    return res.json({ ok: true });
  })
);

router.get(
  '/me/applications',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const rows = await getAll(
      `SELECT id, app_no, post, department, specialization, created_at
       FROM applications
       WHERE email = $1
       ORDER BY id DESC`,
      [req.candidate.email]
    );
    return res.json(
      rows.map((r) => ({
        id: r.id,
        appNo: r.app_no,
        post: r.post,
        department: r.department,
        specialization: r.specialization,
        submittedAt: r.created_at,
        status: 'Submitted',
      }))
    );
  })
);

router.get(
  '/me/applications/:id/form.pdf',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const row = await getOne(
      'SELECT app_no, pdf_key FROM applications WHERE id = $1 AND email = $2',
      [id, req.candidate.email]
    );
    if (!row?.pdf_key) return res.status(404).end();
    const stream = await getReadStream(row.pdf_key);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${safeFilename(row.app_no.replaceAll('/', '-'))}.pdf"`
    );
    res.type('application/pdf');
    stream.on('error', (err) => {
      console.error('[pdf stream]', err.message);
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  })
);

export default router;
