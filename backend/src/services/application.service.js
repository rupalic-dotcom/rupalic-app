import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from '../config/env.js';
import { getOne, query, withTransaction } from '../db/pool.js';
import { getConfig } from './formConfig.service.js';
import { checkEligibility, normalizeApplication } from './eligibility.service.js';
import { encrypt, randomToken } from './crypto.service.js';
import {
  deleteDocumentAsset,
  enqueueAssetCleanup,
  getActiveStorageBackend,
  uploadDocumentAsset,
  uploadMultipleDocumentAssets,
} from './storage.service.js';
import { applicationPdf } from './pdf.service.js';
import { sendEmail } from './notify.service.js';
import { logAudit } from './audit.service.js';
import { refreshMasterExcel } from './excel.service.js';
import { requiredDocsFor, validateApplication } from '../validators/application.schema.js';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.errors = extra.errors || [message];
    this.errorSteps = extra.errorSteps;
  }
}

function extForMime(mime) {
  if (mime === 'application/pdf') return '.pdf';
  if (mime === 'image/png') return '.png';
  return '.jpg';
}

function flattenUploadedDocs(uploaded) {
  const items = [];
  for (const [docType, list] of Object.entries(uploaded)) {
    for (let i = 0; i < list.length; i += 1) {
      const f = list[i];
      const mime = f.detectedMime || f.mimetype;
      items.push({
        docType,
        index: i,
        file: f,
        mime,
        ext: extForMime(mime),
        originalFilename: path.basename(f.originalname || `${docType}-${i + 1}${extForMime(mime)}`),
        size: Number(f.size) || 0,
      });
    }
  }
  return items;
}

async function cleanupAssetsSafely(assets) {
  await Promise.allSettled(
    assets.map(async (asset) => {
      try {
        await deleteDocumentAsset(asset);
      } catch (err) {
        await enqueueAssetCleanup(asset, err.message);
      }
    })
  );
}

async function insertDocumentRow(client, applicationId, item, asset) {
  await query(
    `INSERT INTO documents(
       application_id, doc_type, filename, storage_key, mime, size,
       storage_provider, cloudinary_asset_id, cloudinary_public_id,
       resource_type, delivery_type, file_format, folder, asset_version, etag, uploaded_at
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::timestamptz)`,
    [
      applicationId,
      item.docType,
      asset.originalFilename,
      asset.storageKey,
      asset.mime,
      asset.size,
      asset.provider,
      asset.assetId,
      asset.publicId,
      asset.resourceType,
      asset.deliveryType,
      asset.format,
      asset.folder,
      asset.version,
      asset.etag,
      asset.uploadedAt,
    ],
    client
  );
}

export async function submitApplication({ rawPayload, verifiedEmail, files, ip }) {
  const cfg = await getConfig();
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    throw new HttpError(400, 'Malformed form data', { errors: ['Malformed form data'], errorSteps: [0] });
  }

  // Always enforce the OTP-verified email address
  const candidateData = {
    ...rawPayload,
    personal: rawPayload.personal && typeof rawPayload.personal === 'object'
      ? { ...rawPayload.personal, email: verifiedEmail }
      : { email: verifiedEmail },
  };

  const check = validateApplication(candidateData, cfg);
  const errors = [...check.errors];
  const errorSteps = [...check.errorSteps];
  const uploaded = files || {};

  if (check.data) {
    for (const d of requiredDocsFor(check.data, cfg)) {
      if (!uploaded[d]?.length) {
        errors.push(`Document missing: ${d}`);
        errorSteps.push(6);
      }
    }
  }
  if (errors.length) {
    throw new HttpError(400, errors[0], { errors, errorSteps });
  }

  const a = normalizeApplication(check.data);
  const pan = String(a.personal.pan).trim().toUpperCase().replace(/\s/g, '');
  const aadhaar = String(a.personal.aadhaar).replace(/\s/g, '');
  const specialization = a.specialization || '';
  const dedupeKey = [pan, a.school, a.department, specialization, a.post].join('|');

  // Remove plaintext PAN/Aadhaar before persisting JSONB `data`
  const storedData = structuredClone(a);
  delete storedData.personal.pan;
  delete storedData.personal.aadhaar;

  const elig = checkEligibility(storedData, cfg.depts);
  const year = new Date().getFullYear();

  // Read photo bytes while staged in tmp so PDF generation works for Cloudinary, S3, & local storage
  const photoTemp = uploaded.photo?.[0]?.path;
  const photoBuffer = photoTemp ? await fsp.readFile(photoTemp).catch(() => null) : null;

  // Fast duplicate pre-check before uploading files to cloud storage
  const preDupPan = await getOne('SELECT id FROM applications WHERE dedupe_key = $1', [dedupeKey]);
  if (preDupPan) {
    throw new HttpError(
      409,
      'An application with this PAN already exists for the same post and department.'
    );
  }
  const preDupEmail = await getOne(
    `SELECT id FROM applications
     WHERE email = $1 AND school = $2 AND department = $3 AND specialization = $4 AND post = $5`,
    [verifiedEmail, a.school, a.department, specialization, a.post]
  );
  if (preDupEmail) {
    throw new HttpError(
      409,
      'You have already applied for this post and department with this email address.'
    );
  }

  const provider = getActiveStorageBackend();
  const docItems = flattenUploadedDocs(uploaded);
  const writtenAssets = [];

  // For Cloudinary, upload all user documents BEFORE opening the DB transaction so no
  // Postgres connection/lock is held during network transfers.
  let preUploadedAssets = null;
  if (provider === 'cloudinary') {
    preUploadedAssets = await uploadMultipleDocumentAssets(
      docItems.map((item) => ({
        filePath: item.file.path,
        docType: item.docType,
        originalFilename: item.originalFilename,
        mime: item.mime,
        size: item.size,
        deliveryType: 'authenticated',
        provider: 'cloudinary',
      }))
    );
    writtenAssets.push(...preUploadedAssets);
  }

  let result;
  try {
    result = await withTransaction(async (client) => {
      const dupPan = await getOne('SELECT id FROM applications WHERE dedupe_key = $1', [dedupeKey], client);
      if (dupPan) {
        throw new HttpError(
          409,
          'An application with this PAN already exists for the same post and department.'
        );
      }
      const dupEmail = await getOne(
        `SELECT id FROM applications
         WHERE email = $1 AND school = $2 AND department = $3 AND specialization = $4 AND post = $5`,
        [verifiedEmail, a.school, a.department, specialization, a.post],
        client
      );
      if (dupEmail) {
        throw new HttpError(
          409,
          'You have already applied for this post and department with this email address.'
        );
      }

      const inserted = await getOne(
        `INSERT INTO applications(
           app_no, school, department, specialization, post,
           name, email, mobile, pan_enc, aadhaar_enc, dedupe_key,
           elig_status, elig, metrics, data
         ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15::jsonb)
         RETURNING id, created_at`,
        [
          'TMP-' + randomToken(),
          a.school,
          a.department,
          specialization,
          a.post,
          a.personal.fullName,
          verifiedEmail,
          a.personal.mobile1,
          encrypt(pan),
          encrypt(aadhaar),
          dedupeKey,
          elig.status,
          JSON.stringify(elig),
          JSON.stringify(elig.metrics),
          JSON.stringify(storedData),
        ],
        client
      );

      const id = inserted.id;
      const appNo = `DESPU/FR/${year}/${String(id).padStart(4, '0')}`;
      await query('UPDATE applications SET app_no = $1 WHERE id = $2', [appNo, id], client);

      // Persist document metadata (and upload for local/S3 providers which key by application ID)
      if (preUploadedAssets) {
        for (let i = 0; i < docItems.length; i += 1) {
          await insertDocumentRow(client, id, docItems[i], preUploadedAssets[i]);
        }
      } else {
        for (const item of docItems) {
          const localKey = `uploads/${id}/${item.docType}-${item.index + 1}${item.ext}`;
          const asset = await uploadDocumentAsset({
            filePath: item.file.path,
            docType: item.docType,
            originalFilename: item.originalFilename,
            mime: item.mime,
            size: item.size,
            localKey,
            deliveryType: 'authenticated',
            provider,
          });
          writtenAssets.push(asset);
          await insertDocumentRow(client, id, item, asset);
        }
      }

      // Generate & store full application PDF
      const pdfBuffer = await applicationPdf(
        {
          app_no: appNo,
          created_at: inserted.created_at,
          data: storedData,
          metrics: elig.metrics,
        },
        photoBuffer,
        cfg
      );
      const pdfFilename = `${appNo.replaceAll('/', '-')}.pdf`;
      const pdfAsset = await uploadDocumentAsset({
        buffer: pdfBuffer,
        docType: 'application_pdf',
        originalFilename: pdfFilename,
        mime: 'application/pdf',
        size: pdfBuffer.length,
        localKey: `pdf/${pdfFilename}`,
        deliveryType: 'authenticated',
        provider,
      });
      writtenAssets.push(pdfAsset);

      await query(
        `UPDATE applications
         SET pdf_key = $1,
             pdf_storage_provider = $2,
             pdf_cloudinary_asset_id = $3,
             pdf_cloudinary_public_id = $4,
             pdf_resource_type = $5,
             pdf_delivery_type = $6,
             pdf_file_format = $7,
             pdf_size = $8,
             pdf_asset_version = $9,
             pdf_uploaded_at = $10::timestamptz
         WHERE id = $11`,
        [
          pdfAsset.storageKey,
          pdfAsset.provider,
          pdfAsset.assetId,
          pdfAsset.publicId,
          pdfAsset.resourceType,
          pdfAsset.deliveryType,
          pdfAsset.format,
          pdfAsset.size,
          pdfAsset.version,
          pdfAsset.uploadedAt,
          id,
        ],
        client
      );

      // Clear candidate draft atomically
      await query('DELETE FROM drafts WHERE email = $1', [verifiedEmail], client);

      await logAudit(
        {
          actorType: 'candidate',
          actorName: verifiedEmail,
          action: 'submit_application',
          targetType: 'application',
          targetId: id,
          ip,
          meta: { appNo, school: a.school, department: a.department, post: a.post, storage: provider },
        },
        client
      );

      return { id, appNo, pdfBuffer };
    });
  } catch (err) {
    // Clean up any objects already uploaded during a rolled-back transaction (with durable retry fallback)
    await cleanupAssetsSafely(writtenAssets);

    // Translate PostgreSQL unique violation (concurrent duplicate submission)
    if (err?.code === '23505') {
      const msg =
        err.constraint === 'uq_app_email_scope'
          ? 'You have already applied for this post and department with this email address.'
          : 'An application with this PAN already exists for the same post and department.';
      throw new HttpError(409, msg);
    }
    throw err;
  }

  refreshMasterExcel();

  // Confirmation email runs asynchronously outside the transaction
  const msg = 'Your application is successfully submitted. We will contact you shortly. Thank You.';
  const body = `${msg}\n\nApplication No: ${result.appNo}\nPost: ${a.post} (${a.department}${
    specialization ? ' – ' + specialization : ''
  })\n\nA copy of your application form is attached. You can also sign in at ${CONFIG.publicUrl} with this email address at any time to download it.\n\nFor any query, reply to this email or write to ${CONFIG.university.email}.\n\n${CONFIG.university.name}`;
  sendEmail(
    result.id,
    verifiedEmail,
    `Application submitted – ${result.appNo}`,
    body,
    [{ filename: `${result.appNo.replaceAll('/', '-')}.pdf`, content: result.pdfBuffer }]
  ).catch((err) => console.error('[email] confirmation dispatch error:', err));

  return {
    id: result.id,
    appNo: result.appNo,
    eligibilityNote: 'Eligibility is assessed by the university after submission.',
  };
}
