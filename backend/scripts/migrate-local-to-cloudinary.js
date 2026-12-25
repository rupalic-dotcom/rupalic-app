// Separate migration script: existing local files -> Cloudinary (authenticated delivery)
//
// Usage examples:
//   node --env-file-if-exists=.env scripts/migrate-local-to-cloudinary.js --dry-run
//   node --env-file-if-exists=.env scripts/migrate-local-to-cloudinary.js --concurrency 4
//   node --env-file-if-exists=.env scripts/migrate-local-to-cloudinary.js --limit 50 --only-docs
//   node --env-file-if-exists=.env scripts/migrate-local-to-cloudinary.js --state-file ./migration-state.json
//
// Safety guarantees:
// - Never deletes or modifies original local files.
// - Never runs automatically on server startup.
// - Verifies each upload with Cloudinary (size check + resource API lookup) before DB commit.
// - Uses conditional UPDATE (... WHERE storage_provider = 'local' AND cloudinary_public_id IS NULL)
//   plus an optional resumable JSON state file to prevent duplicate uploads.
// - Cleans up the newly uploaded Cloudinary asset if the DB update fails.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CONFIG } from '../src/config/env.js';
import { configureCloudinary } from '../src/config/cloudinary.js';
import { closePool, getAll, initPool, query, withTransaction } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import {
  destroyFromCloudinary,
  folderForDocType,
  formatForMime,
  getCloudinaryAssetInfo,
  resourceTypeForMime,
  uploadToCloudinary,
} from '../src/services/cloudinary.service.js';
import { resolveLocalPath } from '../src/services/storage.service.js';

function getArg(flag, fallback = null) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return fallback;
  return process.argv[idx + 1];
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function loadState(stateFile) {
  if (!stateFile || !fs.existsSync(stateFile)) {
    return { docs: {}, pdfs: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    return {
      docs: parsed?.docs && typeof parsed.docs === 'object' ? parsed.docs : {},
      pdfs: parsed?.pdfs && typeof parsed.pdfs === 'object' ? parsed.pdfs : {},
    };
  } catch (err) {
    console.warn(`[migrate:cloudinary] could not parse state file (${err.message}); starting fresh`);
    return { docs: {}, pdfs: {} };
  }
}

async function saveState(stateFile, state) {
  if (!stateFile) return;
  const dir = path.dirname(stateFile);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = `${stateFile}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
  await fsp.rename(tmp, stateFile);
}

function inferMimeFromKey(storageKey, fallback = 'application/octet-stream') {
  const ext = path.extname(String(storageKey || '')).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  return fallback;
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (true) {
      const i = idx;
      idx += 1;
      if (i >= items.length) return;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

async function migrateDocumentRow(row, opts, state, summary) {
  summary.documents.scanned += 1;
  const stateKey = String(row.id);

  if (row.cloudinary_public_id || row.storage_provider === 'cloudinary') {
    summary.documents.skippedAlreadyMigrated += 1;
    return;
  }
  if (state.docs[stateKey]?.status === 'migrated') {
    summary.documents.skippedAlreadyMigrated += 1;
    return;
  }

  let filePath;
  let stat;
  try {
    filePath = resolveLocalPath(row.storage_key);
    stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error('Not a non-empty regular file');
    }
  } catch (err) {
    summary.documents.missingLocalFile += 1;
    summary.errors.push({ kind: 'document', id: row.id, reason: `local_file_unavailable: ${err.message}` });
    return;
  }

  const mime = inferMimeFromKey(row.storage_key, row.mime || 'application/octet-stream');
  const folder = folderForDocType(row.doc_type);
  const resourceType = resourceTypeForMime(mime);
  const format = formatForMime(mime);

  if (opts.dryRun) {
    summary.documents.planned += 1;
    summary.totalBytesPlanned += stat.size;
    console.log(
      `[DRY-RUN] document #${row.id} (app #${row.application_id}, ${row.doc_type}) -> ${folder} (${resourceType}, authenticated, ${stat.size} B, ${format})`
    );
    return;
  }

  let uploaded = null;
  try {
    uploaded = await uploadToCloudinary({
      filePath,
      docType: row.doc_type,
      mime,
      deliveryType: 'authenticated',
    });

    if (uploaded.bytes !== stat.size) {
      throw new Error(`Uploaded byte count mismatch (local=${stat.size}, cloud=${uploaded.bytes})`);
    }

    const verified = await getCloudinaryAssetInfo({
      publicId: uploaded.publicId,
      resourceType: uploaded.resourceType,
      deliveryType: uploaded.deliveryType,
    });
    if (!verified || verified.public_id !== uploaded.publicId) {
      throw new Error('Cloud asset verification failed after upload');
    }

    const updatedCount = await withTransaction(async (client) => {
      const res = await query(
        `UPDATE documents
         SET storage_provider = 'cloudinary',
             storage_key = $1,
             cloudinary_asset_id = $2,
             cloudinary_public_id = $3,
             resource_type = $4,
             delivery_type = $5,
             file_format = $6,
             folder = $7,
             asset_version = $8,
             etag = $9,
             size = $10,
             uploaded_at = $11::timestamptz
         WHERE id = $12
           AND storage_provider = 'local'
           AND cloudinary_public_id IS NULL`,
        [
          uploaded.publicId,
          uploaded.assetId,
          uploaded.publicId,
          uploaded.resourceType,
          uploaded.deliveryType,
          uploaded.format,
          uploaded.folder,
          uploaded.version,
          uploaded.etag,
          uploaded.bytes,
          uploaded.uploadedAt,
          row.id,
        ],
        client
      );
      return res.rowCount;
    });

    if (updatedCount === 0) {
      // Another worker already migrated this record; discard our duplicate upload
      await destroyFromCloudinary({
        publicId: uploaded.publicId,
        resourceType: uploaded.resourceType,
        deliveryType: uploaded.deliveryType,
      }).catch(() => {});
      summary.documents.skippedAlreadyMigrated += 1;
      return;
    }

    state.docs[stateKey] = {
      status: 'migrated',
      publicId: uploaded.publicId,
      bytes: uploaded.bytes,
      at: new Date().toISOString(),
    };
    await saveState(opts.stateFile, state);
    summary.documents.migrated += 1;
    summary.totalBytesUploaded += uploaded.bytes;
    console.log(`[OK] document #${row.id} -> ${uploaded.folder} (${uploaded.bytes} B)`);
  } catch (err) {
    if (uploaded?.publicId) {
      await destroyFromCloudinary({
        publicId: uploaded.publicId,
        resourceType: uploaded.resourceType,
        deliveryType: uploaded.deliveryType,
      }).catch(() => {});
    }
    summary.documents.failed += 1;
    summary.errors.push({ kind: 'document', id: row.id, reason: err.message });
    console.error(`[FAIL] document #${row.id}: ${err.message}`);
  }
}

async function migrateApplicationPdfRow(row, opts, state, summary) {
  summary.pdfs.scanned += 1;
  const stateKey = String(row.id);

  if (row.pdf_cloudinary_public_id || row.pdf_storage_provider === 'cloudinary') {
    summary.pdfs.skippedAlreadyMigrated += 1;
    return;
  }
  if (state.pdfs[stateKey]?.status === 'migrated') {
    summary.pdfs.skippedAlreadyMigrated += 1;
    return;
  }

  let filePath;
  let stat;
  try {
    filePath = resolveLocalPath(row.pdf_key);
    stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size <= 0) {
      throw new Error('Not a non-empty regular file');
    }
  } catch (err) {
    summary.pdfs.missingLocalFile += 1;
    summary.errors.push({ kind: 'application_pdf', id: row.id, reason: `local_file_unavailable: ${err.message}` });
    return;
  }

  if (opts.dryRun) {
    summary.pdfs.planned += 1;
    summary.totalBytesPlanned += stat.size;
    console.log(
      `[DRY-RUN] application PDF #${row.id} (${row.app_no}) -> recruitment/other (raw, authenticated, ${stat.size} B, pdf)`
    );
    return;
  }

  let uploaded = null;
  try {
    uploaded = await uploadToCloudinary({
      filePath,
      docType: 'application_pdf',
      mime: 'application/pdf',
      deliveryType: 'authenticated',
    });

    if (uploaded.bytes !== stat.size) {
      throw new Error(`Uploaded byte count mismatch (local=${stat.size}, cloud=${uploaded.bytes})`);
    }

    const verified = await getCloudinaryAssetInfo({
      publicId: uploaded.publicId,
      resourceType: uploaded.resourceType,
      deliveryType: uploaded.deliveryType,
    });
    if (!verified || verified.public_id !== uploaded.publicId) {
      throw new Error('Cloud asset verification failed after upload');
    }

    const updatedCount = await withTransaction(async (client) => {
      const res = await query(
        `UPDATE applications
         SET pdf_storage_provider = 'cloudinary',
             pdf_key = $1,
             pdf_cloudinary_asset_id = $2,
             pdf_cloudinary_public_id = $3,
             pdf_resource_type = $4,
             pdf_delivery_type = $5,
             pdf_file_format = $6,
             pdf_size = $7,
             pdf_asset_version = $8,
             pdf_uploaded_at = $9::timestamptz
         WHERE id = $10
           AND pdf_storage_provider = 'local'
           AND pdf_cloudinary_public_id IS NULL`,
        [
          uploaded.publicId,
          uploaded.assetId,
          uploaded.publicId,
          uploaded.resourceType,
          uploaded.deliveryType,
          uploaded.format,
          uploaded.bytes,
          uploaded.version,
          uploaded.uploadedAt,
          row.id,
        ],
        client
      );
      return res.rowCount;
    });

    if (updatedCount === 0) {
      await destroyFromCloudinary({
        publicId: uploaded.publicId,
        resourceType: uploaded.resourceType,
        deliveryType: uploaded.deliveryType,
      }).catch(() => {});
      summary.pdfs.skippedAlreadyMigrated += 1;
      return;
    }

    state.pdfs[stateKey] = {
      status: 'migrated',
      publicId: uploaded.publicId,
      bytes: uploaded.bytes,
      at: new Date().toISOString(),
    };
    await saveState(opts.stateFile, state);
    summary.pdfs.migrated += 1;
    summary.totalBytesUploaded += uploaded.bytes;
    console.log(`[OK] application PDF #${row.id} -> ${uploaded.folder} (${uploaded.bytes} B)`);
  } catch (err) {
    if (uploaded?.publicId) {
      await destroyFromCloudinary({
        publicId: uploaded.publicId,
        resourceType: uploaded.resourceType,
        deliveryType: uploaded.deliveryType,
      }).catch(() => {});
    }
    summary.pdfs.failed += 1;
    summary.errors.push({ kind: 'application_pdf', id: row.id, reason: err.message });
    console.error(`[FAIL] application PDF #${row.id}: ${err.message}`);
  }
}

async function run() {
  const dryRun = hasFlag('--dry-run');
  const onlyDocs = hasFlag('--only-docs');
  const onlyPdfs = hasFlag('--only-pdfs');
  const concurrency = Math.max(1, Math.min(8, Number(getArg('--concurrency', CONFIG.cloudinary.uploadConcurrency)) || 4));
  const limitArg = getArg('--limit');
  const limit = limitArg ? Math.max(1, Number.parseInt(limitArg, 10)) : null;
  const stateFile = path.resolve(
    getArg('--state-file', path.join(CONFIG.storageDir, 'cloudinary-migration-state.json'))
  );

  if (!CONFIG.databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required.');
  }
  if (!dryRun) {
    configureCloudinary({ required: true });
  }

  initPool(CONFIG.databaseUrl);
  await migrate();

  const state = loadState(stateFile);
  const summary = {
    dryRun,
    concurrency,
    stateFile,
    localFilesPreserved: true,
    documents: { scanned: 0, planned: 0, migrated: 0, skippedAlreadyMigrated: 0, missingLocalFile: 0, failed: 0 },
    pdfs: { scanned: 0, planned: 0, migrated: 0, skippedAlreadyMigrated: 0, missingLocalFile: 0, failed: 0 },
    totalBytesPlanned: 0,
    totalBytesUploaded: 0,
    errors: [],
  };

  try {
    if (!onlyPdfs) {
      const sql = limit
        ? `SELECT id, application_id, doc_type, filename, storage_key, mime, size, storage_provider, cloudinary_public_id
           FROM documents
           WHERE storage_provider = 'local' AND cloudinary_public_id IS NULL
           ORDER BY id ASC
           LIMIT $1`
        : `SELECT id, application_id, doc_type, filename, storage_key, mime, size, storage_provider, cloudinary_public_id
           FROM documents
           WHERE storage_provider = 'local' AND cloudinary_public_id IS NULL
           ORDER BY id ASC`;
      const docRows = await getAll(sql, limit ? [limit] : []);
      console.log(`[migrate:cloudinary] found ${docRows.length} local document record(s)`);
      await runPool(docRows, concurrency, (row) => migrateDocumentRow(row, { dryRun, stateFile }, state, summary));
    }

    if (!onlyDocs) {
      const sql = limit
        ? `SELECT id, app_no, pdf_key, pdf_storage_provider, pdf_cloudinary_public_id
           FROM applications
           WHERE pdf_storage_provider = 'local' AND pdf_key IS NOT NULL AND pdf_cloudinary_public_id IS NULL
           ORDER BY id ASC
           LIMIT $1`
        : `SELECT id, app_no, pdf_key, pdf_storage_provider, pdf_cloudinary_public_id
           FROM applications
           WHERE pdf_storage_provider = 'local' AND pdf_key IS NOT NULL AND pdf_cloudinary_public_id IS NULL
           ORDER BY id ASC`;
      const pdfRows = await getAll(sql, limit ? [limit] : []);
      console.log(`[migrate:cloudinary] found ${pdfRows.length} local application PDF record(s)`);
      await runPool(pdfRows, concurrency, (row) => migrateApplicationPdfRow(row, { dryRun, stateFile }, state, summary));
    }

    console.log('\n[migrate:cloudinary] SUMMARY:');
    console.log(JSON.stringify(summary, null, 2));

    if (summary.documents.failed > 0 || summary.pdfs.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await closePool();
  }
}

run().catch((err) => {
  console.error('[migrate:cloudinary] FAILED:', err.message);
  process.exit(1);
});
