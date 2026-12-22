import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from '../config/env.js';
import { getOne, query, withTransaction } from '../db/pool.js';
import { getConfig } from './formConfig.service.js';
import { checkEligibility, normalizeApplication } from './eligibility.service.js';
import { encrypt, randomToken } from './crypto.service.js';
import { deleteObject, putBuffer, putFile } from './storage.service.js';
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

  // Read photo bytes while staged in tmp so PDF generation works for both local & S3 storage
  const photoTemp = uploaded.photo?.[0]?.path;
  const photoBuffer = photoTemp ? await fsp.readFile(photoTemp).catch(() => null) : null;

  const writtenKeys = [];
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

      // Persist uploaded documents
      for (const [docType, list] of Object.entries(uploaded)) {
        for (let i = 0; i < list.length; i += 1) {
          const f = list[i];
          const ext =
            f.detectedMime === 'application/pdf'
              ? '.pdf'
              : f.detectedMime === 'image/png'
                ? '.png'
                : '.jpg';
          const mime = f.detectedMime || f.mimetype;
          const storageKey = `uploads/${id}/${docType}-${i + 1}${ext}`;
          await putFile(storageKey, f.path, mime);
          writtenKeys.push(storageKey);
          await query(
            `INSERT INTO documents(application_id, doc_type, filename, storage_key, mime, size)
             VALUES($1, $2, $3, $4, $5, $6)`,
            [id, docType, path.basename(f.originalname || storageKey), storageKey, mime, f.size],
            client
          );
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
      const pdfKey = `pdf/${appNo.replaceAll('/', '-')}.pdf`;
      await putBuffer(pdfKey, pdfBuffer, 'application/pdf');
      writtenKeys.push(pdfKey);
      await query('UPDATE applications SET pdf_key = $1 WHERE id = $2', [pdfKey, id], client);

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
          meta: { appNo, school: a.school, department: a.department, post: a.post },
        },
        client
      );

      return { id, appNo, pdfBuffer };
    });
  } catch (err) {
    // Clean up any objects already written during a rolled-back transaction
    await Promise.all(writtenKeys.map((k) => deleteObject(k)));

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
