import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { CONFIG } from '../config/env.js';
import { getCloudinary } from '../config/cloudinary.js';

export const CLOUDINARY_ROOT_FOLDER = 'recruitment';

export const DOC_TYPE_FOLDERS = Object.freeze({
  photo: 'recruitment/profile-photos',
  signature: 'recruitment/signatures',
  resume: 'recruitment/resumes',
  ssc: 'recruitment/education',
  hsc: 'recruitment/education',
  ug: 'recruitment/education',
  pg: 'recruitment/education',
  phd: 'recruitment/education',
  net_set: 'recruitment/education',
  experience: 'recruitment/experience',
  publications: 'recruitment/research',
  projects: 'recruitment/research',
  patents: 'recruitment/research',
  aadhaar: 'recruitment/identity',
  pan: 'recruitment/identity',
  caste_certificate: 'recruitment/identity',
  caste_validity: 'recruitment/identity',
  non_creamy_layer: 'recruitment/identity',
  application_pdf: 'recruitment/other',
  other: 'recruitment/other',
});

export function folderForDocType(docType) {
  const key = String(docType || '').trim().toLowerCase();
  return DOC_TYPE_FOLDERS[key] || DOC_TYPE_FOLDERS.other;
}

export function formatForMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m === 'application/pdf') return 'pdf';
  if (m === 'image/png') return 'png';
  if (m === 'image/jpeg' || m === 'image/jpg') return 'jpg';
  return 'bin';
}

export function resourceTypeForMime(mime) {
  const m = String(mime || '').toLowerCase();
  if (m === 'image/png' || m === 'image/jpeg' || m === 'image/jpg') {
    return 'image';
  }
  // PDFs and all non-image documents use 'raw' so authenticated delivery works
  // byte-for-byte without requiring account-level PDF rasterization settings.
  return 'raw';
}

export function buildPublicId(docType, mime) {
  const folder = folderForDocType(docType);
  const resourceType = resourceTypeForMime(mime);
  const format = formatForMime(mime);
  const id = crypto.randomUUID();
  return {
    folder,
    resourceType,
    format,
    // For 'raw' resources, keep extension inside the basename so downloads preserve format.
    basename: resourceType === 'raw' ? `${id}.${format}` : id,
    publicId: resourceType === 'raw' ? `${folder}/${id}.${format}` : `${folder}/${id}`,
  };
}

export class StorageServiceError extends Error {
  constructor(message, { status = 503, code = 'STORAGE_ERROR', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'StorageServiceError';
    this.status = status;
    this.code = code;
  }
}

let customClient = null;
let customFetch = null;

export function setCloudinaryClientForTest(client, fetchImpl = null) {
  customClient = client || null;
  customFetch = fetchImpl || null;
}

function activeClient() {
  return customClient || getCloudinary();
}

function activeFetch() {
  return customFetch || globalThis.fetch;
}

function isTransientError(err) {
  if (!err) return false;
  const code = String(err.code || err.cause?.code || '').toUpperCase();
  if (['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND', 'EPIPE'].includes(code)) {
    return true;
  }
  const httpCode = Number(err.http_code || err.statusCode || err.status || err.error?.http_code);
  if (httpCode === 429 || (httpCode >= 500 && httpCode <= 599)) return true;
  const name = String(err.name || err.error?.name || '');
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  return /timeout|temporarily unavailable|socket hang up/i.test(String(err.message || ''));
}

function sanitizeErrorSummary(err) {
  const code = err?.http_code || err?.code || err?.error?.http_code || 'UNKNOWN';
  const msg = String(err?.error?.message || err?.message || 'Unknown storage error')
    .replace(/api_secret=[^&\s]+/gi, 'api_secret=[REDACTED]')
    .replace(/signature=[^&\s]+/gi, 'signature=[REDACTED]')
    .replace(/api_key=[^&\s]+/gi, 'api_key=[REDACTED]');
  return `${code}: ${msg.slice(0, 200)}`;
}

async function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function withRetry(label, fn, { maxRetries = CONFIG.cloudinary.maxRetries } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      return await fn(attempt);
    } catch (err) {
      lastErr = err;
      if (attempt >= maxRetries || !isTransientError(err)) {
        break;
      }
      const backoff = 300 * 2 ** attempt + Math.floor(Math.random() * 150);
      console.warn(
        `[cloudinary] ${label} attempt ${attempt + 1} failed (${sanitizeErrorSummary(err)}); retrying in ${backoff}ms`
      );
      await sleep(backoff);
    }
  }
  throw lastErr;
}

function uploadOnce({ filePath, buffer, folder, basename, resourceType, deliveryType, timeoutMs }) {
  const client = activeClient();
  return new Promise((resolve, reject) => {
    let settled = false;
    let fileStream = null;
    const finish = (err, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (fileStream && !fileStream.destroyed) fileStream.destroy();
      if (err) reject(err);
      else resolve(result);
    };

    const timer = setTimeout(() => {
      const err = new Error(`Cloudinary upload timed out after ${timeoutMs}ms`);
      err.name = 'TimeoutError';
      err.code = 'ETIMEDOUT';
      finish(err);
    }, timeoutMs);
    timer.unref?.();

    let uploadStream;
    try {
      uploadStream = client.uploader.upload_stream(
        {
          folder,
          public_id: basename,
          resource_type: resourceType,
          type: deliveryType,
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          timeout: timeoutMs,
        },
        (err, result) => {
          if (err) return finish(err);
          if (!result || !result.public_id || !Number.isFinite(Number(result.bytes)) || Number(result.bytes) <= 0) {
            return finish(new Error('Cloudinary returned an incomplete upload response'));
          }
          return finish(null, result);
        }
      );
    } catch (err) {
      return finish(err);
    }

    uploadStream.on('error', (err) => finish(err));

    if (buffer) {
      uploadStream.end(buffer);
    } else if (filePath) {
      fileStream = fs.createReadStream(filePath);
      fileStream.on('error', (err) => finish(err));
      fileStream.pipe(uploadStream);
    } else {
      finish(new Error('Either filePath or buffer is required for upload'));
    }
  });
}

export async function uploadToCloudinary({
  filePath,
  buffer,
  docType,
  mime,
  deliveryType = 'authenticated',
  timeoutMs = CONFIG.cloudinary.timeoutMs,
  maxRetries = CONFIG.cloudinary.maxRetries,
}) {
  if (deliveryType !== 'authenticated' && deliveryType !== 'upload') {
    throw new Error(`Unsupported Cloudinary delivery type: ${deliveryType}`);
  }
  const { folder, resourceType, format, basename, publicId } = buildPublicId(docType, mime);

  try {
    const result = await withRetry(
      `upload(${docType})`,
      () =>
        uploadOnce({
          filePath,
          buffer,
          folder,
          basename,
          resourceType,
          deliveryType,
          timeoutMs,
        }),
      { maxRetries }
    );

    return {
      assetId: result.asset_id || null,
      publicId: result.public_id || publicId,
      resourceType: result.resource_type || resourceType,
      deliveryType: result.type || deliveryType,
      format: result.format || format,
      bytes: Number(result.bytes),
      folder,
      version: result.version ? Number(result.version) : null,
      etag: result.etag || null,
      uploadedAt: result.created_at ? new Date(result.created_at).toISOString() : new Date().toISOString(),
    };
  } catch (err) {
    console.error(`[cloudinary] upload failed for ${docType}: ${sanitizeErrorSummary(err)}`);
    throw new StorageServiceError(
      'File storage service is temporarily unavailable. Please try again shortly.',
      { status: 503, code: 'CLOUDINARY_UPLOAD_FAILED', cause: err }
    );
  }
}

export async function destroyFromCloudinary({
  publicId,
  resourceType = 'raw',
  deliveryType = 'authenticated',
  maxRetries = CONFIG.cloudinary.maxRetries,
}) {
  if (!publicId) return { result: 'skipped' };
  const client = activeClient();
  try {
    const res = await withRetry(
      'destroy',
      () =>
        client.uploader.destroy(publicId, {
          resource_type: resourceType,
          type: deliveryType,
          invalidate: true,
        }),
      { maxRetries }
    );
    if (res?.result && res.result !== 'ok' && res.result !== 'not found') {
      throw new Error(`Unexpected Cloudinary destroy result: ${res.result}`);
    }
    return res || { result: 'ok' };
  } catch (err) {
    console.error(`[cloudinary] destroy failed for asset: ${sanitizeErrorSummary(err)}`);
    throw new StorageServiceError('Failed to delete cloud asset', {
      status: 503,
      code: 'CLOUDINARY_DELETE_FAILED',
      cause: err,
    });
  }
}

export async function getCloudinaryAssetInfo({
  publicId,
  resourceType = 'raw',
  deliveryType = 'authenticated',
}) {
  if (!publicId) return null;
  const client = activeClient();
  try {
    return await withRetry('resource', () =>
      client.api.resource(publicId, {
        resource_type: resourceType,
        type: deliveryType,
      })
    );
  } catch (err) {
    const httpCode = Number(err?.http_code || err?.error?.http_code);
    if (httpCode === 404) return null;
    console.error(`[cloudinary] resource check failed: ${sanitizeErrorSummary(err)}`);
    throw new StorageServiceError('Failed to inspect cloud asset', {
      status: 503,
      code: 'CLOUDINARY_INFO_FAILED',
      cause: err,
    });
  }
}

export function generateCloudinarySignedUrl({
  publicId,
  resourceType = 'raw',
  deliveryType = 'authenticated',
  format = '',
  attachment = true,
  ttlSec = CONFIG.cloudinary.signedUrlTtlSec,
}) {
  if (!publicId) {
    throw new StorageServiceError('Missing cloud asset identifier', {
      status: 404,
      code: 'ASSET_NOT_FOUND',
    });
  }
  const client = activeClient();
  const safeTtl = Math.min(3600, Math.max(1, Number(ttlSec) || CONFIG.cloudinary.signedUrlTtlSec));
  const expiresAtSec = Math.floor(Date.now() / 1000) + safeTtl;

  // For 'raw' assets whose publicId already includes the extension (e.g. .pdf),
  // passing empty format prevents Cloudinary from appending a duplicate extension.
  const cleanFormat = String(format || '').replace(/^\./, '');
  const urlFormat =
    resourceType === 'raw' && cleanFormat && publicId.toLowerCase().endsWith(`.${cleanFormat.toLowerCase()}`)
      ? ''
      : cleanFormat;

  const url = client.utils.private_download_url(publicId, urlFormat, {
    resource_type: resourceType,
    type: deliveryType,
    attachment: Boolean(attachment),
    expires_at: expiresAtSec,
  });

  return {
    url,
    expiresAt: new Date(expiresAtSec * 1000).toISOString(),
    expiresIn: safeTtl,
  };
}

export async function fetchCloudinaryReadStream(
  meta,
  { attachment = false, timeoutMs = CONFIG.cloudinary.timeoutMs } = {}
) {
  const { url } = generateCloudinarySignedUrl({
    publicId: meta.publicId,
    resourceType: meta.resourceType || 'raw',
    deliveryType: meta.deliveryType || 'authenticated',
    format: meta.format || '',
    attachment,
    ttlSec: Math.min(120, CONFIG.cloudinary.signedUrlTtlSec),
  });

  const fetchImpl = activeFetch();
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    console.error(`[cloudinary] stream fetch failed: ${sanitizeErrorSummary(err)}`);
    throw new StorageServiceError('Unable to retrieve document from cloud storage.', {
      status: 503,
      code: 'CLOUDINARY_FETCH_FAILED',
      cause: err,
    });
  }

  if (!res.ok) {
    if (res.status === 404) {
      throw new StorageServiceError('Document not found in cloud storage.', {
        status: 404,
        code: 'ASSET_NOT_FOUND',
      });
    }
    console.error(`[cloudinary] stream fetch HTTP ${res.status}`);
    throw new StorageServiceError('Unable to retrieve document from cloud storage.', {
      status: res.status === 401 || res.status === 403 ? 403 : 503,
      code: 'CLOUDINARY_FETCH_HTTP_ERROR',
    });
  }

  if (!res.body) {
    throw new StorageServiceError('Empty document stream received from cloud storage.', {
      status: 502,
      code: 'CLOUDINARY_EMPTY_BODY',
    });
  }

  return typeof res.body.getReader === 'function' ? Readable.fromWeb(res.body) : res.body;
}
