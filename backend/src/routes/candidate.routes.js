import express from 'express';
import { getAll, getOne, query } from '../db/pool.js';
import { candidateAuth } from '../middleware/auth.js';
import { dropTempFiles, uploadDocs } from '../middleware/upload.js';
import { DecryptionError, decrypt, encrypt } from '../services/crypto.service.js';
import {
  applicationPdfAssetFromRow,
  documentAssetFromRow,
  generateAssetSignedUrl,
  getAssetReadStream,
} from '../services/storage.service.js';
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
      await dropTempFiles(req.files);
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
  '/me/applications/:id/documents',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const appRow = await getOne(
      'SELECT id FROM applications WHERE id = $1 AND email = $2',
      [id, req.candidate.email]
    );
    if (!appRow) return res.status(404).json({ error: 'Not found' });

    const docs = await getAll(
      `SELECT id, doc_type, filename, mime, size, storage_provider, resource_type, file_format, uploaded_at
       FROM documents
       WHERE application_id = $1
       ORDER BY id ASC`,
      [id]
    );
    return res.json(docs);
  })
);

router.get(
  '/me/applications/:id/documents/:docId/url',
  candidateAuth,
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    const docId = Number(req.params.docId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(docId) || docId <= 0) {
      return res.status(404).json({ error: 'Not found' });
    }
    const row = await getOne(
      `SELECT d.*
       FROM documents d
       JOIN applications a ON a.id = d.application_id
       WHERE d.id = $1 AND d.application_id = $2 AND a.email = $3`,
      [docId, id, req.candidate.email]
    );
    if (!row) return res.status(404).json({ error: 'Not found' });

    const inline = req.query.disposition === 'inline';
    const asset = documentAssetFromRow(row);
    const signed = generateAssetSignedUrl(asset, { attachment: !inline });
    if (signed) return res.json(signed);
    return res.json({
      provider: asset.provider,
      url: null,
      proxyPath: `/me/applications/${id}/documents/${docId}${inline ? '?disposition=inline' : ''}`,
      filename: asset.filename,
      mime: asset.mime,
      resourceType: asset.resourceType,
    });
  })
);

router.get(
  '/me/applications/:id/documents/:docId',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const docId = Number(req.params.docId);
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(docId) || docId <= 0) {
      return res.status(404).end();
    }
    const row = await getOne(
      `SELECT d.*
       FROM documents d
       JOIN applications a ON a.id = d.application_id
       WHERE d.id = $1 AND d.application_id = $2 AND a.email = $3`,
      [docId, id, req.candidate.email]
    );
    if (!row) return res.status(404).end();

    const inline = req.query.disposition === 'inline';
    const asset = documentAssetFromRow(row);
    const stream = await getAssetReadStream(asset, { attachment: !inline });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${safeFilename(asset.filename)}"`
    );
    res.type(asset.mime);
    stream.on('error', (err) => {
      console.error('[candidate doc stream]', err.message);
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  })
);

router.get(
  '/me/applications/:id/form.pdf/url',
  candidateAuth,
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const row = await getOne(
      `SELECT app_no, pdf_key, pdf_storage_provider, pdf_cloudinary_asset_id,
              pdf_cloudinary_public_id, pdf_resource_type, pdf_delivery_type, pdf_file_format, pdf_size
       FROM applications
       WHERE id = $1 AND email = $2`,
      [id, req.candidate.email]
    );
    if (!row || (!row.pdf_key && !row.pdf_cloudinary_public_id)) {
      return res.status(404).json({ error: 'Not found' });
    }
    const inline = req.query.disposition !== 'attachment';
    const asset = applicationPdfAssetFromRow(row);
    const signed = generateAssetSignedUrl(asset, { attachment: !inline });
    if (signed) return res.json(signed);
    return res.json({
      provider: asset.provider,
      url: null,
      proxyPath: `/me/applications/${id}/form.pdf`,
      filename: asset.filename,
      mime: 'application/pdf',
      resourceType: 'raw',
    });
  })
);

router.get(
  '/me/applications/:id/form.pdf',
  candidateAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const row = await getOne(
      `SELECT app_no, pdf_key, pdf_storage_provider, pdf_cloudinary_asset_id,
              pdf_cloudinary_public_id, pdf_resource_type, pdf_delivery_type, pdf_file_format, pdf_size
       FROM applications
       WHERE id = $1 AND email = $2`,
      [id, req.candidate.email]
    );
    if (!row || (!row.pdf_key && !row.pdf_cloudinary_public_id)) return res.status(404).end();

    const asset = applicationPdfAssetFromRow(row);
    const inline = req.query.disposition !== 'attachment';
    const stream = await getAssetReadStream(asset, { attachment: !inline });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${safeFilename(asset.filename)}"`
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
