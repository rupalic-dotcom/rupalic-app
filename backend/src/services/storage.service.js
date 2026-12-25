import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from '../config/env.js';
import { configureCloudinary } from '../config/cloudinary.js';
import { getOne, query } from '../db/pool.js';
import {
  StorageServiceError,
  destroyFromCloudinary,
  fetchCloudinaryReadStream,
  folderForDocType,
  formatForMime,
  generateCloudinarySignedUrl,
  resourceTypeForMime,
  uploadToCloudinary,
} from './cloudinary.service.js';

export { StorageServiceError, folderForDocType, formatForMime, resourceTypeForMime };

const LOCAL_SUBDIRS = ['uploads', 'pdf', 'excel', 'outbox', 'tmp'];

let s3ClientPromise = null;
let s3SdkPromise = null;

async function getS3() {
  if (!s3SdkPromise) {
    s3SdkPromise = import('@aws-sdk/client-s3');
  }
  const sdk = await s3SdkPromise;
  if (!s3ClientPromise) {
    const opts = {
      region: CONFIG.s3.region,
      forcePathStyle: CONFIG.s3.forcePathStyle,
    };
    if (CONFIG.s3.endpoint) opts.endpoint = CONFIG.s3.endpoint;
    if (CONFIG.s3.accessKeyId && CONFIG.s3.secretAccessKey) {
      opts.credentials = {
        accessKeyId: CONFIG.s3.accessKeyId,
        secretAccessKey: CONFIG.s3.secretAccessKey,
      };
    }
    s3ClientPromise = Promise.resolve(new sdk.S3Client(opts));
  }
  return { sdk, client: await s3ClientPromise };
}

function normalizeKey(key) {
  const clean = String(key || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..')) {
    throw new Error(`Invalid storage key: ${key}`);
  }
  return clean;
}

function s3Key(key) {
  const clean = normalizeKey(key);
  return CONFIG.s3.prefix ? `${CONFIG.s3.prefix}/${clean}` : clean;
}

export function resolveLocalPath(key) {
  const clean = normalizeKey(key);
  const root = path.resolve(CONFIG.storageDir);
  const target = path.resolve(root, clean);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Path traversal rejected for key: ${key}`);
  }
  return target;
}

export function getTempDir() {
  return path.join(path.resolve(CONFIG.storageDir), 'tmp');
}

export function getActiveStorageBackend() {
  return (process.env.STORAGE_BACKEND || CONFIG.storageBackend || 'local').toLowerCase();
}

export async function initStorage() {
  // Always create tmp dir (ephemeral staging for multer before streaming to Cloudinary/S3/local)
  await fsp.mkdir(getTempDir(), { recursive: true });
  const backend = getActiveStorageBackend();
  if (backend === 'cloudinary') {
    configureCloudinary({ required: true });
    return;
  }
  if (backend === 'local') {
    for (const d of LOCAL_SUBDIRS) {
      await fsp.mkdir(path.join(path.resolve(CONFIG.storageDir), d), { recursive: true });
    }
  }
}

// ---------- Low-level key-based helpers (preserved for local/s3 & tests) ----------

export async function putFile(key, localPath, contentType = 'application/octet-stream') {
  const clean = normalizeKey(key);
  if (getActiveStorageBackend() === 's3') {
    const { sdk, client } = await getS3();
    await client.send(
      new sdk.PutObjectCommand({
        Bucket: CONFIG.s3.bucket,
        Key: s3Key(clean),
        Body: fs.createReadStream(localPath),
        ContentType: contentType,
      })
    );
    await fsp.rm(localPath, { force: true }).catch(() => {});
    return clean;
  }

  const dest = resolveLocalPath(clean);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fsp.rename(localPath, dest);
  } catch {
    await fsp.copyFile(localPath, dest);
    await fsp.rm(localPath, { force: true }).catch(() => {});
  }
  return clean;
}

export async function putBuffer(key, buffer, contentType = 'application/octet-stream') {
  const clean = normalizeKey(key);
  if (getActiveStorageBackend() === 's3') {
    const { sdk, client } = await getS3();
    await client.send(
      new sdk.PutObjectCommand({
        Bucket: CONFIG.s3.bucket,
        Key: s3Key(clean),
        Body: buffer,
        ContentType: contentType,
      })
    );
    return clean;
  }

  const dest = resolveLocalPath(clean);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, buffer);
  await fsp.rename(tmp, dest);
  return clean;
}

export async function getBuffer(key) {
  const clean = normalizeKey(key);
  if (getActiveStorageBackend() === 's3') {
    const { sdk, client } = await getS3();
    const res = await client.send(
      new sdk.GetObjectCommand({
        Bucket: CONFIG.s3.bucket,
        Key: s3Key(clean),
      })
    );
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  }
  return fsp.readFile(resolveLocalPath(clean));
}

export async function getReadStream(key) {
  const clean = normalizeKey(key);
  if (getActiveStorageBackend() === 's3') {
    const { sdk, client } = await getS3();
    const res = await client.send(
      new sdk.GetObjectCommand({
        Bucket: CONFIG.s3.bucket,
        Key: s3Key(clean),
      })
    );
    return res.Body;
  }
  const filePath = resolveLocalPath(clean);
  await fsp.access(filePath, fs.constants.R_OK);
  return fs.createReadStream(filePath);
}

export async function deleteObject(key) {
  if (!key) return;
  try {
    const clean = normalizeKey(key);
    if (getActiveStorageBackend() === 's3') {
      const { sdk, client } = await getS3();
      await client.send(
        new sdk.DeleteObjectCommand({
          Bucket: CONFIG.s3.bucket,
          Key: s3Key(clean),
        })
      );
      return;
    }
    await fsp.rm(resolveLocalPath(clean), { force: true });
  } catch (err) {
    console.warn(`[storage] failed to delete ${key}:`, err.message);
  }
}

// ---------- Centralized provider-aware document storage service ----------

/**
 * Normalize a `documents` row or `applications` PDF columns into an asset descriptor.
 */
export function documentAssetFromRow(row) {
  return {
    provider: row.storage_provider || (row.cloudinary_public_id ? 'cloudinary' : 'local'),
    storageKey: row.storage_key || null,
    assetId: row.cloudinary_asset_id || null,
    publicId: row.cloudinary_public_id || null,
    resourceType: row.resource_type || resourceTypeForMime(row.mime),
    deliveryType: row.delivery_type || 'authenticated',
    format: row.file_format || formatForMime(row.mime),
    mime: row.mime || 'application/octet-stream',
    filename: row.filename || 'document',
    size: Number(row.size) || 0,
  };
}

export function applicationPdfAssetFromRow(row) {
  return {
    provider: row.pdf_storage_provider || (row.pdf_cloudinary_public_id ? 'cloudinary' : 'local'),
    storageKey: row.pdf_key || null,
    assetId: row.pdf_cloudinary_asset_id || null,
    publicId: row.pdf_cloudinary_public_id || null,
    resourceType: row.pdf_resource_type || 'raw',
    deliveryType: row.pdf_delivery_type || 'authenticated',
    format: row.pdf_file_format || 'pdf',
    mime: 'application/pdf',
    filename: `${String(row.app_no || 'application').replaceAll('/', '-')}.pdf`,
    size: Number(row.pdf_size) || 0,
  };
}

/**
 * Upload a single file (staged temp path OR Buffer) to the active storage backend.
 * Returns normalized metadata ready to persist in PostgreSQL.
 */
export async function uploadDocumentAsset({
  filePath,
  buffer,
  docType,
  originalFilename,
  mime,
  size,
  localKey,
  deliveryType = 'authenticated',
  provider = getActiveStorageBackend(),
}) {
  const safeOriginal = path.basename(originalFilename || `document.${formatForMime(mime)}`);
  const folder = folderForDocType(docType);
  const format = formatForMime(mime);
  const resourceType = resourceTypeForMime(mime);

  if (provider === 'cloudinary') {
    const uploaded = await uploadToCloudinary({
      filePath,
      buffer,
      docType,
      mime,
      deliveryType,
    });
    if (filePath) {
      await fsp.rm(filePath, { force: true }).catch(() => {});
    }
    return {
      provider: 'cloudinary',
      storageKey: uploaded.publicId,
      assetId: uploaded.assetId,
      publicId: uploaded.publicId,
      resourceType: uploaded.resourceType,
      deliveryType: uploaded.deliveryType,
      format: uploaded.format || format,
      folder: uploaded.folder || folder,
      version: uploaded.version,
      etag: uploaded.etag,
      mime,
      size: Number(uploaded.bytes || size || 0),
      originalFilename: safeOriginal,
      uploadedAt: uploaded.uploadedAt,
    };
  }

  if (!localKey) {
    throw new Error('localKey is required when uploading to local or S3 storage');
  }

  if (buffer) {
    await putBuffer(localKey, buffer, mime);
  } else if (filePath) {
    await putFile(localKey, filePath, mime);
  } else {
    throw new Error('Either filePath or buffer is required');
  }

  return {
    provider: provider === 's3' ? 's3' : 'local',
    storageKey: localKey,
    assetId: null,
    publicId: null,
    resourceType,
    deliveryType,
    format,
    folder,
    version: null,
    etag: null,
    mime,
    size: Number(size || (buffer ? buffer.length : 0)),
    originalFilename: safeOriginal,
    uploadedAt: new Date().toISOString(),
  };
}

/**
 * Upload multiple files with bounded concurrency.
 * If any upload fails, cleans up every asset uploaded in this batch before rethrowing.
 */
export async function uploadMultipleDocumentAssets(
  items,
  { concurrency = CONFIG.cloudinary.uploadConcurrency } = {}
) {
  if (!items.length) return [];
  const limit = Math.max(1, Math.min(concurrency || 4, items.length));
  const results = new Array(items.length);
  const uploaded = [];
  let cursor = 0;
  let firstError = null;

  async function worker() {
    while (true) {
      if (firstError) return;
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      try {
        const asset = await uploadDocumentAsset(items[idx]);
        results[idx] = asset;
        uploaded.push(asset);
      } catch (err) {
        if (!firstError) firstError = err;
        return;
      }
    }
  }

  await Promise.all(Array.from({ length: limit }, () => worker()));

  if (firstError) {
    await Promise.allSettled(uploaded.map((asset) => deleteDocumentAsset(asset)));
    throw firstError;
  }

  return results;
}

/**
 * Delete an asset immediately from its owning provider.
 * Throws on failure unless ignoreErrors is true.
 */
export async function deleteDocumentAsset(asset, { ignoreErrors = false } = {}) {
  if (!asset) return;
  const provider = asset.provider || asset.storage_provider || (asset.publicId || asset.cloudinary_public_id ? 'cloudinary' : 'local');
  const publicId = asset.publicId || asset.cloudinary_public_id;
  const storageKey = asset.storageKey || asset.storage_key;
  const resourceType = asset.resourceType || asset.resource_type || 'raw';
  const deliveryType = asset.deliveryType || asset.delivery_type || 'authenticated';

  try {
    if (provider === 'cloudinary' && publicId) {
      await destroyFromCloudinary({ publicId, resourceType, deliveryType });
      return;
    }
    if (storageKey) {
      if (provider === 's3') {
        const { sdk, client } = await getS3();
        await client.send(
          new sdk.DeleteObjectCommand({
            Bucket: CONFIG.s3.bucket,
            Key: s3Key(storageKey),
          })
        );
      } else {
        await fsp.rm(resolveLocalPath(storageKey), { force: true });
      }
    }
  } catch (err) {
    if (!ignoreErrors) throw err;
    console.warn(`[storage] best-effort delete failed (${provider}):`, err.message);
  }
}

export async function isAssetStillReferenced(asset, client = null) {
  const provider = asset.provider || asset.storage_provider || 'local';
  const publicId = asset.publicId || asset.cloudinary_public_id;
  const storageKey = asset.storageKey || asset.storage_key;

  if (provider === 'cloudinary' && publicId) {
    const docRef = await getOne(
      'SELECT 1 AS hit FROM documents WHERE cloudinary_public_id = $1 LIMIT 1',
      [publicId],
      client
    );
    if (docRef) return true;
    const appRef = await getOne(
      'SELECT 1 AS hit FROM applications WHERE pdf_cloudinary_public_id = $1 LIMIT 1',
      [publicId],
      client
    );
    return Boolean(appRef);
  }

  if (storageKey) {
    const docRef = await getOne(
      'SELECT 1 AS hit FROM documents WHERE storage_key = $1 AND storage_provider = $2 LIMIT 1',
      [storageKey, provider],
      client
    );
    if (docRef) return true;
    const appRef = await getOne(
      'SELECT 1 AS hit FROM applications WHERE pdf_key = $1 AND pdf_storage_provider = $2 LIMIT 1',
      [storageKey, provider],
      client
    );
    return Boolean(appRef);
  }

  return false;
}

export async function enqueueAssetCleanup(asset, lastError = null) {
  const provider = asset.provider || asset.storage_provider || 'local';
  const publicId = asset.publicId || asset.cloudinary_public_id || null;
  const storageKey = asset.storageKey || asset.storage_key || null;
  if (!publicId && !storageKey) return;
  try {
    await query(
      `INSERT INTO storage_cleanup_queue(
         storage_provider, storage_key, cloudinary_public_id, resource_type, delivery_type, attempts, last_error, next_retry_at
       ) VALUES($1, $2, $3, $4, $5, 1, $6, NOW() + INTERVAL '5 minutes')`,
      [
        provider,
        storageKey,
        publicId,
        asset.resourceType || asset.resource_type || null,
        asset.deliveryType || asset.delivery_type || null,
        lastError ? String(lastError).slice(0, 500) : null,
      ]
    );
  } catch (err) {
    console.error('[storage] failed to enqueue cleanup job:', err.message);
  }
}

/**
 * Safely delete an asset only after verifying no DB row still references it.
 * If immediate deletion fails, persists a retry entry in storage_cleanup_queue.
 */
export async function safeDeleteIfUnreferenced(asset) {
  if (!asset) return { deleted: false, reason: 'empty' };
  const referenced = await isAssetStillReferenced(asset);
  if (referenced) {
    return { deleted: false, reason: 'still_referenced' };
  }
  try {
    await deleteDocumentAsset(asset);
    return { deleted: true };
  } catch (err) {
    await enqueueAssetCleanup(asset, err.message);
    return { deleted: false, reason: 'queued_for_retry' };
  }
}

/**
 * Process due entries from storage_cleanup_queue (invoked during housekeeping).
 */
export async function processCleanupQueue(limit = 20) {
  const rows = await query(
    `SELECT * FROM storage_cleanup_queue
     WHERE next_retry_at <= NOW() AND attempts < 10
     ORDER BY next_retry_at ASC
     LIMIT $1`,
    [limit]
  ).then((r) => r.rows).catch(() => []);

  let cleaned = 0;
  for (const row of rows) {
    const asset = {
      provider: row.storage_provider,
      storageKey: row.storage_key,
      publicId: row.cloudinary_public_id,
      resourceType: row.resource_type,
      deliveryType: row.delivery_type,
    };
    try {
      const stillReferenced = await isAssetStillReferenced(asset);
      if (!stillReferenced) {
        await deleteDocumentAsset(asset);
      }
      await query('DELETE FROM storage_cleanup_queue WHERE id = $1', [row.id]);
      cleaned += 1;
    } catch (err) {
      const nextAttempts = Number(row.attempts) + 1;
      const delayMinutes = Math.min(24 * 60, 5 * 2 ** Math.min(nextAttempts, 8));
      await query(
        `UPDATE storage_cleanup_queue
         SET attempts = $1, last_error = $2, next_retry_at = NOW() + make_interval(mins => $3)
         WHERE id = $4`,
        [nextAttempts, String(err.message || err).slice(0, 500), delayMinutes, row.id]
      ).catch(() => {});
    }
  }
  return cleaned;
}

/**
 * Generate a short-lived signed download/preview URL for Cloudinary assets.
 * Returns null for local assets (caller falls back to authenticated proxy stream).
 */
export function generateAssetSignedUrl(
  asset,
  { attachment = true, ttlSec = CONFIG.cloudinary.signedUrlTtlSec } = {}
) {
  if (!asset) {
    throw new StorageServiceError('Asset not found', { status: 404, code: 'ASSET_NOT_FOUND' });
  }
  if (asset.provider === 'cloudinary') {
    if (!asset.publicId) {
      throw new StorageServiceError('Cloud asset identifier missing', {
        status: 404,
        code: 'ASSET_NOT_FOUND',
      });
    }
    const signed = generateCloudinarySignedUrl({
      publicId: asset.publicId,
      resourceType: asset.resourceType || 'raw',
      deliveryType: asset.deliveryType || 'authenticated',
      format: asset.format || '',
      attachment,
      ttlSec,
    });
    return {
      provider: 'cloudinary',
      url: signed.url,
      expiresAt: signed.expiresAt,
      expiresIn: signed.expiresIn,
      filename: asset.filename,
      mime: asset.mime,
      resourceType: asset.resourceType || 'raw',
    };
  }

  return null;
}

/**
 * Stream any stored asset (Cloudinary authenticated asset, S3, or legacy local file).
 */
export async function getAssetReadStream(asset, { attachment = false } = {}) {
  if (!asset) {
    throw new StorageServiceError('Asset not found', { status: 404, code: 'ASSET_NOT_FOUND' });
  }
  if (asset.provider === 'cloudinary') {
    return fetchCloudinaryReadStream(asset, { attachment });
  }
  if (asset.provider === 's3') {
    const { sdk, client } = await getS3();
    const res = await client.send(
      new sdk.GetObjectCommand({
        Bucket: CONFIG.s3.bucket,
        Key: s3Key(asset.storageKey),
      })
    );
    return res.Body;
  }
  if (!asset.storageKey) {
    throw new StorageServiceError('Document file missing', { status: 404, code: 'ASSET_NOT_FOUND' });
  }
  const filePath = resolveLocalPath(asset.storageKey);
  try {
    await fsp.access(filePath, fs.constants.R_OK);
  } catch {
    throw new StorageServiceError('Document file not found', { status: 404, code: 'ASSET_NOT_FOUND' });
  }
  return fs.createReadStream(filePath);
}

export async function cleanupTempDir(maxAgeMs = 60 * 60 * 1000) {
  const dir = getTempDir();
  try {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    const now = Date.now();
    let removed = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const full = path.join(dir, entry.name);
      const stat = await fsp.stat(full).catch(() => null);
      if (stat && now - stat.mtimeMs > maxAgeMs) {
        await fsp.rm(full, { force: true }).catch(() => {});
        removed += 1;
      }
    }
    if (removed > 0) console.log(`[storage] cleaned ${removed} stale temp file(s)`);
    return removed;
  } catch {
    return 0;
  }
}
