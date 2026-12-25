import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from '../config/env.js';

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

export async function initStorage() {
  // Always create tmp dir (multer stages uploads locally before moving to local/S3 storage)
  await fsp.mkdir(getTempDir(), { recursive: true });
  if (CONFIG.storageBackend === 'local') {
    for (const d of LOCAL_SUBDIRS) {
      await fsp.mkdir(path.join(path.resolve(CONFIG.storageDir), d), { recursive: true });
    }
  }
}

export async function putFile(key, localPath, contentType = 'application/octet-stream') {
  const clean = normalizeKey(key);
  if (CONFIG.storageBackend === 's3') {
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
  if (CONFIG.storageBackend === 's3') {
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
  if (CONFIG.storageBackend === 's3') {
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
  if (CONFIG.storageBackend === 's3') {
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
    if (CONFIG.storageBackend === 's3') {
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
