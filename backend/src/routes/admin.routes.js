import express from 'express';
import { getAll, getOne, query, withTransaction } from '../db/pool.js';
import { adminOnly, staffAuth } from '../middleware/auth.js';
import { dropTempFiles, uploadSingleDocument } from '../middleware/upload.js';
import {
  adminView,
  docLabels,
  getConfig,
  sanitizeConfig,
  saveConfig,
} from '../services/formConfig.service.js';
import { DecryptionError, decrypt, hashPw, maskAadhaar } from '../services/crypto.service.js';
import { normalizeApplication } from '../services/eligibility.service.js';
import {
  applicationPdfAssetFromRow,
  deleteDocumentAsset,
  documentAssetFromRow,
  enqueueAssetCleanup,
  generateAssetSignedUrl,
  getActiveStorageBackend,
  getAssetReadStream,
  safeDeleteIfUnreferenced,
  uploadDocumentAsset,
} from '../services/storage.service.js';
import { REQUIRED_DOCS } from '../validators/application.schema.js';
import { summaryPdf } from '../services/pdf.service.js';
import { refreshMasterExcel, streamMasterExcel } from '../services/excel.service.js';
import { generateConsolidatedReport } from '../services/consolidatedReport.service.js';
import { logAudit } from '../services/audit.service.js';
import { allow } from '../middleware/rateLimit.js';
import { uploadScrutinyWorkbook } from '../middleware/scrutinyUpload.js';
import {
  ScrutinyImportError,
  importScrutinyWorkbook,
  removeTempFileSafely,
} from '../services/scrutinyImport.service.js';
import { runScrutinyBatch, runSingleApplicationScrutiny } from '../services/scrutiny.service.js';
import { parseStrictIsoDate } from '../services/scrutinyEvaluator.service.js';
import { FULL_RULE_IDENTIFIER, POLICY_ID } from '../config/scrutiny/policy.js';

const router = express.Router();
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function safeFilename(name) {
  return String(name || 'file').replace(/["\r\n\\]/g, '_');
}

function buildFilterSql(qs) {
  const where = [
    `UPPER(a.school) <> 'SEIY'`,
    `LOWER(a.school) <> 'school of education, iks and yoga'`,
  ];
  const args = [];
  const push = (sqlFragment, val) => {
    args.push(val);
    where.push(sqlFragment.replaceAll('$?', `$${args.length}`));
  };

  for (const [k, col] of [
    ['school', 'a.school'],
    ['department', 'a.department'],
    ['post', 'a.post'],
  ]) {
    if (qs[k]) push(`${col} = $?`, String(qs[k]));
  }

  if (qs.elig) {
    const e = String(qs.elig);
    if (e === 'Review' || e === 'Manual Review') {
      where.push(`a.elig_status IN ('Review', 'Manual Review')`);
    } else {
      push(`a.elig_status = $?`, e);
    }
  }

  if (qs.q) {
    const pattern = `%${String(qs.q).trim()}%`;
    args.push(pattern);
    const idx = args.length;
    where.push(`(a.name ILIKE $${idx} OR a.app_no ILIKE $${idx} OR a.email ILIKE $${idx})`);
  }

  if (qs.minPubs !== undefined && qs.minPubs !== '' && Number.isFinite(Number(qs.minPubs))) {
    push(`(a.metrics->>'qualifyingJournals')::int >= $?`, Math.floor(Number(qs.minPubs)));
  }
  if (qs.minExp !== undefined && qs.minExp !== '' && Number.isFinite(Number(qs.minExp))) {
    push(`(a.metrics->>'academicYears')::numeric >= $?`, Number(qs.minExp));
  }
  if (qs.minHIndex !== undefined && qs.minHIndex !== '' && Number.isFinite(Number(qs.minHIndex))) {
    push(`(a.metrics->>'hIndex')::int >= $?`, Math.floor(Number(qs.minHIndex)));
  }
  if (qs.phd === 'yes') {
    where.push(`a.data->'education'->'phd'->>'status' = 'Awarded'`);
  }
  if (qs.patents === 'yes') {
    where.push(`(a.metrics->>'patents')::int >= 1`);
  }
  if (qs.netSet === 'yes') {
    where.push(`a.data->'education'->'netSet'->>'status' IN ('NET', 'SET', 'SLET')`);
  }

  return {
    clause: where.length ? `WHERE ${where.join(' AND ')}` : '',
    args,
  };
}

// All routes below require an authenticated active staff account
router.use(staffAuth);

// ---------- User management (admin only) ----------
router.get(
  '/users',
  adminOnly,
  asyncHandler(async (_req, res) => {
    const rows = await getAll(
      'SELECT id, username, name, role, active, created_at FROM users ORDER BY id ASC'
    );
    return res.json(rows);
  })
);

router.post(
  '/users',
  adminOnly,
  asyncHandler(async (req, res) => {
    const { username, name, password, role } = req.body || {};
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(username || '')) {
      return res.status(400).json({ error: 'Username: 3-30 letters, digits, . _ -' });
    }
    if (String(password || '').length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    const existing = await getOne('SELECT id FROM users WHERE username = $1', [username]);
    if (existing) return res.status(409).json({ error: 'Username already exists' });

    const finalRole = role === 'admin' ? 'admin' : 'recruiter';
    const hash = await hashPw(password);
    const created = await getOne(
      `INSERT INTO users(username, name, pass_hash, role, active, token_version)
       VALUES($1, $2, $3, $4, TRUE, 1)
       RETURNING id`,
      [username, name || username, hash, finalRole]
    );

    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'create_user',
      targetType: 'user',
      targetId: created.id,
      ip: req.ip,
      meta: { username, role: finalRole },
    });
    return res.json({ ok: true, id: created.id });
  })
);

router.patch(
  '/users/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const { active, password, role } = req.body || {};
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Invalid user id' });
    if (id === req.user.uid && (active === false || role === 'recruiter')) {
      return res.status(400).json({ error: 'You cannot disable or demote your own account' });
    }

    const sets = [];
    const args = [];
    const changes = {};
    let bumpToken = false;

    if (password !== undefined) {
      if (String(password).length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
      }
      args.push(await hashPw(password));
      sets.push(`pass_hash = $${args.length}`);
      changes.passwordReset = true;
      bumpToken = true;
    }
    if (active !== undefined) {
      args.push(Boolean(active));
      sets.push(`active = $${args.length}`);
      changes.active = Boolean(active);
      bumpToken = true;
    }
    if (role !== undefined) {
      const nextRole = role === 'admin' ? 'admin' : 'recruiter';
      args.push(nextRole);
      sets.push(`role = $${args.length}`);
      changes.role = nextRole;
      bumpToken = true;
    }

    if (!sets.length) return res.json({ ok: true });
    if (bumpToken) sets.push('token_version = token_version + 1');

    args.push(id);
    const updated = await query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${args.length} RETURNING id`,
      args
    );
    if (!updated.rowCount) return res.status(404).json({ error: 'User not found' });

    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'update_user',
      targetType: 'user',
      targetId: id,
      ip: req.ip,
      meta: changes,
    });
    return res.json({ ok: true });
  })
);

// ---------- Applications (SQL JSONB filtering + pagination) ----------
router.get(
  '/applications',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const { clause, args } = buildFilterSql(req.query);
    const countRow = await getOne(`SELECT COUNT(*)::int AS total FROM applications a ${clause}`, args);
    const total = countRow?.total || 0;

    const rows = await getAll(
      `SELECT a.id, a.app_no, a.name, a.school, a.department, a.specialization, a.post,
              a.elig_status, a.metrics, a.created_at
       FROM applications a
       ${clause}
       ORDER BY a.id DESC
       LIMIT $${args.length + 1} OFFSET $${args.length + 2}`,
      [...args, limit, offset]
    );

    const items = rows.map((r) => {
      const m = r.metrics || {};
      return {
        id: r.id,
        appNo: r.app_no,
        name: r.name,
        school: r.school,
        department: r.department,
        specialization: r.specialization,
        post: r.post,
        elig: r.elig_status,
        academicYears: m.academicYears ?? 0,
        postPhdYears: m.postPhdYears ?? 0,
        pubs: m.qualifyingJournals ?? 0,
        hIndex: m.hIndex ?? 0,
        patents: m.patents ?? 0,
        createdAt: r.created_at,
      };
    });

    return res.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  })
);

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const rows = await getAll(
      `SELECT post, elig_status, COUNT(*)::int AS n
       FROM applications
       WHERE UPPER(school) <> 'SEIY'
         AND LOWER(school) <> 'school of education, iks and yoga'
       GROUP BY post, elig_status`
    );
    return res.json({ byPostElig: rows });
  })
);

router.get(
  '/applications/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const row = await getOne('SELECT * FROM applications WHERE id = $1', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });

    const data = normalizeApplication(row.data);
    try {
      data.personal.pan = decrypt(row.pan_enc);
      data.personal.aadhaar = maskAadhaar(decrypt(row.aadhaar_enc));
    } catch (err) {
      if (err instanceof DecryptionError) {
        data.personal.pan = '[DECRYPT ERROR]';
        data.personal.aadhaar = '[DECRYPT ERROR]';
      } else {
        throw err;
      }
    }

    const cfg = await getConfig();
    const documents = await getAll(
      `SELECT id, doc_type, filename, mime, size, storage_provider, resource_type, file_format, uploaded_at
       FROM documents
       WHERE application_id = $1
       ORDER BY id ASC`,
      [id]
    );

    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'view_application',
      targetType: 'application',
      targetId: id,
      ip: req.ip,
      meta: { appNo: row.app_no },
    });

    return res.json({
      id: row.id,
      app_no: row.app_no,
      school: row.school,
      department: row.department,
      specialization: row.specialization,
      post: row.post,
      name: row.name,
      email: row.email,
      mobile: row.mobile,
      elig_status: row.elig_status,
      elig: row.elig,
      metrics: row.metrics,
      created_at: row.created_at,
      data,
      documents,
      docLabels: docLabels(cfg),
      custom: (cfg.custom || []).map((f) => ({ id: f.id, label: f.label })),
    });
  })
);

router.get(
  '/documents/:id/url',
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const d = await getOne('SELECT * FROM documents WHERE id = $1', [id]);
    if (!d) return res.status(404).json({ error: 'Not found' });

    const inline = req.query.disposition === 'inline';
    const asset = documentAssetFromRow(d);
    const signed = generateAssetSignedUrl(asset, { attachment: !inline });

    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: inline ? 'preview_document' : 'download_document',
      targetType: 'document',
      targetId: id,
      ip: req.ip,
      meta: { applicationId: d.application_id, docType: d.doc_type, provider: asset.provider, signedUrl: Boolean(signed) },
    });

    if (signed) return res.json(signed);
    return res.json({
      provider: asset.provider,
      url: null,
      proxyPath: `/admin/documents/${id}${inline ? '?disposition=inline' : ''}`,
      filename: asset.filename,
      mime: asset.mime,
      resourceType: asset.resourceType,
    });
  })
);

router.get(
  '/documents/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const d = await getOne('SELECT * FROM documents WHERE id = $1', [id]);
    if (!d) return res.status(404).end();

    const inline = req.query.disposition === 'inline';
    const asset = documentAssetFromRow(d);
    const stream = await getAssetReadStream(asset, { attachment: !inline });
    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: inline ? 'preview_document' : 'download_document',
      targetType: 'document',
      targetId: id,
      ip: req.ip,
      meta: { applicationId: d.application_id, docType: d.doc_type, provider: asset.provider },
    });

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${safeFilename(asset.filename)}"`
    );
    res.type(asset.mime);
    stream.on('error', (err) => {
      console.error('[doc stream]', err.message);
      if (!res.headersSent) res.status(404).end();
      else res.end();
    });
    stream.pipe(res);
  })
);

router.put(
  '/documents/:id',
  adminOnly,
  asyncHandler(async (req, res, next) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const existing = await getOne('SELECT * FROM documents WHERE id = $1', [id]);
    if (!existing) return res.status(404).json({ error: 'Document not found' });
    req.targetDocument = existing;
    return next();
  }),
  uploadSingleDocument,
  asyncHandler(async (req, res) => {
    const existing = req.targetDocument;
    const oldAsset = documentAssetFromRow(existing);
    const mime = req.file.detectedMime || req.file.mimetype;
    const ext = mime === 'application/pdf' ? '.pdf' : mime === 'image/png' ? '.png' : '.jpg';
    const provider = getActiveStorageBackend();
    const localKey = `uploads/${existing.application_id}/${existing.doc_type}-${Date.now()}${ext}`;
    let newAsset = null;

    try {
      // 1. Upload and verify the replacement asset BEFORE modifying the database
      newAsset = await uploadDocumentAsset({
        filePath: req.file.path,
        docType: existing.doc_type,
        originalFilename: req.file.originalname || `${existing.doc_type}${ext}`,
        mime,
        size: req.file.size,
        localKey,
        deliveryType: 'authenticated',
        provider,
      });

      // 2. Commit DB reference update atomically
      const updated = await withTransaction(async (client) => {
        const row = await getOne(
          `UPDATE documents
           SET filename = $1,
               storage_key = $2,
               mime = $3,
               size = $4,
               storage_provider = $5,
               cloudinary_asset_id = $6,
               cloudinary_public_id = $7,
               resource_type = $8,
               delivery_type = $9,
               file_format = $10,
               folder = $11,
               asset_version = $12,
               etag = $13,
               uploaded_at = $14::timestamptz
           WHERE id = $15
           RETURNING id, doc_type, filename, mime, size, storage_provider, resource_type, file_format, uploaded_at`,
          [
            newAsset.originalFilename,
            newAsset.storageKey,
            newAsset.mime,
            newAsset.size,
            newAsset.provider,
            newAsset.assetId,
            newAsset.publicId,
            newAsset.resourceType,
            newAsset.deliveryType,
            newAsset.format,
            newAsset.folder,
            newAsset.version,
            newAsset.etag,
            newAsset.uploadedAt,
            existing.id,
          ],
          client
        );

        await logAudit(
          {
            actorType: req.user.role,
            actorId: req.user.uid,
            actorName: req.user.user,
            action: 'replace_document',
            targetType: 'document',
            targetId: existing.id,
            ip: req.ip,
            meta: {
              applicationId: existing.application_id,
              docType: existing.doc_type,
              previousProvider: oldAsset.provider,
              newProvider: newAsset.provider,
            },
          },
          client
        );

        return row;
      });

      // 3. Delete previous asset ONLY after DB commit & confirming it is no longer referenced
      const cleanup = await safeDeleteIfUnreferenced(oldAsset);
      return res.json({ document: updated, previousAssetCleanup: cleanup });
    } catch (err) {
      if (newAsset) {
        try {
          await deleteDocumentAsset(newAsset);
        } catch (delErr) {
          await enqueueAssetCleanup(newAsset, delErr.message);
        }
      }
      throw err;
    } finally {
      await dropTempFiles(req.file);
    }
  })
);

router.delete(
  '/documents/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const existing = await getOne('SELECT * FROM documents WHERE id = $1', [id]);
    if (!existing) return res.status(404).json({ error: 'Document not found' });

    // Retention safeguard: prevent deleting the sole copy of a mandatory document
    if (REQUIRED_DOCS.includes(existing.doc_type)) {
      const siblingCount = await getOne(
        'SELECT COUNT(*)::int AS n FROM documents WHERE application_id = $1 AND doc_type = $2',
        [existing.application_id, existing.doc_type]
      );
      if ((siblingCount?.n || 0) <= 1) {
        return res.status(409).json({
          error: 'Required documents cannot be deleted directly. Upload a replacement instead.',
        });
      }
    }

    const oldAsset = documentAssetFromRow(existing);
    await withTransaction(async (client) => {
      await query('DELETE FROM documents WHERE id = $1', [id], client);
      await logAudit(
        {
          actorType: req.user.role,
          actorId: req.user.uid,
          actorName: req.user.user,
          action: 'delete_document',
          targetType: 'document',
          targetId: id,
          ip: req.ip,
          meta: {
            applicationId: existing.application_id,
            docType: existing.doc_type,
            provider: oldAsset.provider,
          },
        },
        client
      );
    });

    const cleanup = await safeDeleteIfUnreferenced(oldAsset);
    return res.json({ ok: true, id, assetCleanup: cleanup });
  })
);

router.get(
  '/applications/:id/form.pdf/url',
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const a = await getOne(
      `SELECT app_no, pdf_key, pdf_storage_provider, pdf_cloudinary_asset_id,
              pdf_cloudinary_public_id, pdf_resource_type, pdf_delivery_type, pdf_file_format, pdf_size
       FROM applications
       WHERE id = $1`,
      [id]
    );
    if (!a || (!a.pdf_key && !a.pdf_cloudinary_public_id)) {
      return res.status(404).json({ error: 'Not found' });
    }

    const inline = req.query.disposition !== 'attachment';
    const asset = applicationPdfAssetFromRow(a);
    const signed = generateAssetSignedUrl(asset, { attachment: !inline });
    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'download_form_pdf',
      targetType: 'application',
      targetId: id,
      ip: req.ip,
      meta: { appNo: a.app_no, provider: asset.provider, signedUrl: Boolean(signed) },
    });

    if (signed) return res.json(signed);
    return res.json({
      provider: asset.provider,
      url: null,
      proxyPath: `/admin/applications/${id}/form.pdf`,
      filename: asset.filename,
      mime: 'application/pdf',
      resourceType: 'raw',
    });
  })
);

router.get(
  '/applications/:id/form.pdf',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const a = await getOne(
      `SELECT app_no, pdf_key, pdf_storage_provider, pdf_cloudinary_asset_id,
              pdf_cloudinary_public_id, pdf_resource_type, pdf_delivery_type, pdf_file_format, pdf_size
       FROM applications
       WHERE id = $1`,
      [id]
    );
    if (!a || (!a.pdf_key && !a.pdf_cloudinary_public_id)) return res.status(404).end();

    const inline = req.query.disposition !== 'attachment';
    const asset = applicationPdfAssetFromRow(a);
    const stream = await getAssetReadStream(asset, { attachment: !inline });
    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'download_form_pdf',
      targetType: 'application',
      targetId: id,
      ip: req.ip,
      meta: { appNo: a.app_no, provider: asset.provider },
    });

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

router.get(
  '/applications/:id/summary.pdf',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
    const row = await getOne('SELECT * FROM applications WHERE id = $1', [id]);
    if (!row) return res.status(404).end();

    const cfg = await getConfig();
    const pdf = await summaryPdf(
      {
        ...row,
        data: normalizeApplication(row.data),
      },
      cfg
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${safeFilename(row.app_no.replaceAll('/', '-'))}-summary.pdf"`
    );
    res.type('application/pdf').send(pdf);
  })
);

router.get(
  '/master.xlsx',
  asyncHandler(async (req, res) => {
    const cfg = await getConfig();
    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'export_master_excel',
      targetType: 'export',
      targetId: 'master.xlsx',
      ip: req.ip,
    });
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'attachment; filename="applications.xlsx"');
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    await streamMasterExcel(res, cfg);
  })
);

router.get(
  '/reports/consolidated.xlsx',
  adminOnly,
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cutoffRaw =
      req.query?.cutoffDate !== undefined && String(req.query.cutoffDate).trim() !== ''
        ? String(req.query.cutoffDate).trim()
        : new Date().toISOString().slice(0, 10);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffRaw) || !parseStrictIsoDate(cutoffRaw)) {
      return res.status(400).json({
        error: 'Provide a valid cutoff date in YYYY-MM-DD format.',
        code: 'INVALID_CUTOFF_DATE',
      });
    }

    const schoolRaw = String(req.query?.school ?? '').trim();
    if (
      schoolRaw.toUpperCase() === 'SEIY' ||
      schoolRaw.toLowerCase() === 'school of education, iks and yoga'
    ) {
      return res.status(400).json({
        error: 'School of Education, IKS and Yoga (SEIY) has been removed.',
      });
    }
    const postRaw = String(req.query?.post ?? '').trim();

    const { workbook, meta } = await generateConsolidatedReport({
      cutoffDate: cutoffRaw,
      school: schoolRaw,
      post: postRaw,
    });

    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'export_consolidated_report',
      targetType: 'export',
      targetId: 'consolidated.xlsx',
      ip: req.ip,
      meta: {
        cutoffDate: meta.cutoffDate,
        ruleIdentifier: meta.ruleIdentifier,
        school: schoolRaw || 'ALL',
        post: postRaw || 'ALL',
        totalRows: meta.totalRows,
        eligible: meta.eligible,
        notEligible: meta.notEligible,
        manualReview: meta.manualReview,
      },
    });

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="consolidated-eligibility-report-${meta.cutoffDate}.xlsx"`
    );
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    await workbook.xlsx.write(res);
    return res.end();
  })
);

// ---------- Form settings & history (admin only) ----------
router.get(
  '/form-config',
  adminOnly,
  asyncHandler(async (_req, res) => {
    const cfg = await getConfig();
    const history = await getAll(
      'SELECT id, at, by_user FROM form_config_log ORDER BY id DESC LIMIT 15'
    );
    return res.json({ ...adminView(cfg), history });
  })
);

router.put(
  '/form-config',
  adminOnly,
  asyncHandler(async (req, res) => {
    const sanitized = sanitizeConfig(req.body?.config);
    if (sanitized.error) {
      return res.status(400).json({ error: sanitized.error, errors: [sanitized.error] });
    }
    const saved = await saveConfig(sanitized.config, req.user.user);
    refreshMasterExcel();
    await logAudit({
      actorType: req.user.role,
      actorId: req.user.uid,
      actorName: req.user.user,
      action: 'update_form_config',
      targetType: 'settings',
      targetId: 'form_config',
      ip: req.ip,
    });
    const history = await getAll(
      'SELECT id, at, by_user FROM form_config_log ORDER BY id DESC LIMIT 15'
    );
    return res.json({ ...adminView(saved), history });
  })
);

router.get(
  '/form-config/history/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return res.status(404).json({ error: 'Not found' });
    const row = await getOne('SELECT config FROM form_config_log WHERE id = $1', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    return res.json(row.config);
  })
);

// ---------- Application scrutiny preview (admin only, read-only, advisory) ----------
router.post(
  '/scrutiny/preview',
  adminOnly,
  asyncHandler(async (req, res, next) => {
    const ok = await allow(`scrutiny:${req.user.uid}`, 30, 15 * 60 * 1000);
    if (!ok) {
      return res.status(429).json({
        error: 'Too many scrutiny preview requests. Please wait a few minutes and try again.',
      });
    }
    return next();
  }),
  uploadScrutinyWorkbook,
  async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cutoffRaw = String(req.body?.cutoffDate ?? '').trim();
    const cutoffValid = /^\d{4}-\d{2}-\d{2}$/.test(cutoffRaw) && parseStrictIsoDate(cutoffRaw);

    if (!cutoffValid) {
      await removeTempFileSafely(req.file?.path);
      return res.status(400).json({
        error: 'Provide a valid recruitment cutoff date in YYYY-MM-DD format.',
        code: 'INVALID_CUTOFF_DATE',
      });
    }

    try {
      const imported = await importScrutinyWorkbook(req.file.path, {
        originalName: req.file.originalname,
      });

      const result = await runScrutinyBatch({
        imported,
        cutoffDate: cutoffRaw,
      });

      await logAudit({
        actorType: req.user.role,
        actorId: req.user.uid,
        actorName: req.user.user,
        action: 'scrutiny_preview',
        targetType: 'scrutiny',
        targetId: POLICY_ID,
        ip: req.ip,
        meta: {
          cutoffDate: result.cutoffDate,
          ruleIdentifier: result.ruleIdentifier,
          rows: result.summary.rows,
          matched: result.summary.matched,
          evaluated: result.summary.evaluated,
          needsReview: result.summary.needsReview,
          discrepancies: result.summary.discrepancies,
          outcome: 'ok',
        },
      });

      return res.status(200).json(result);
    } catch (err) {
      if (err instanceof ScrutinyImportError || (err.status && err.status < 500)) {
        await logAudit({
          actorType: req.user.role,
          actorId: req.user.uid,
          actorName: req.user.user,
          action: 'scrutiny_preview',
          targetType: 'scrutiny',
          targetId: POLICY_ID,
          ip: req.ip,
          meta: {
            cutoffDate: cutoffRaw,
            ruleIdentifier: FULL_RULE_IDENTIFIER,
            outcome: 'rejected',
            status: err.status,
            code: err.code || 'VALIDATION_ERROR',
          },
        });
        return res.status(err.status).json({
          error: err.message,
          code: err.code || 'VALIDATION_ERROR',
        });
      }

      console.error('[scrutiny] service error:', err?.name || 'Error');
      await logAudit({
        actorType: req.user.role,
        actorId: req.user.uid,
        actorName: req.user.user,
        action: 'scrutiny_preview',
        targetType: 'scrutiny',
        targetId: POLICY_ID,
        ip: req.ip,
        meta: {
          cutoffDate: cutoffRaw,
          ruleIdentifier: FULL_RULE_IDENTIFIER,
          outcome: 'error',
        },
      });
      return res.status(503).json({
        error: 'Scrutiny service is temporarily unavailable. Please try again later.',
      });
    } finally {
      await removeTempFileSafely(req.file?.path);
    }
  }
);

router.get(
  '/scrutiny/applications/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cutoffRaw = req.query?.cutoffDate !== undefined && String(req.query.cutoffDate).trim() !== ''
      ? String(req.query.cutoffDate).trim()
      : null;

    if (cutoffRaw !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(cutoffRaw) || !parseStrictIsoDate(cutoffRaw))) {
      return res.status(400).json({
        error: 'Provide a valid recruitment cutoff date in YYYY-MM-DD format.',
        code: 'INVALID_CUTOFF_DATE',
      });
    }

    try {
      const result = await runSingleApplicationScrutiny({
        applicationId: req.params.id,
        cutoffDate: cutoffRaw,
      });

      await logAudit({
        actorType: req.user.role,
        actorId: req.user.uid,
        actorName: req.user.user,
        action: 'scrutiny_view_application',
        targetType: 'application',
        targetId: result.application.id,
        ip: req.ip,
        meta: {
          cutoffDate: result.cutoffDate,
          ruleIdentifier: result.ruleIdentifier,
          failureCategory: result.preview.failureCategory,
          outcome: 'ok',
        },
      });

      return res.status(200).json(result);
    } catch (err) {
      if (err?.status && err.status < 500) {
        return res.status(err.status).json({ error: err.message });
      }
      throw err;
    }
  })
);

// ---------- Audit logs (admin only) ----------
router.get(
  '/audit-logs',
  adminOnly,
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;
    const countRow = await getOne('SELECT COUNT(*)::int AS total FROM audit_logs');
    const items = await getAll(
      `SELECT id, actor_type, actor_id, actor_name, action, target_type, target_id, ip, meta, created_at
       FROM audit_logs
       ORDER BY id DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    return res.json({
      items,
      total: countRow?.total || 0,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil((countRow?.total || 0) / limit)),
    });
  })
);

export default router;
