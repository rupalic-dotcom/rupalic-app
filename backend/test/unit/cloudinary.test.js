import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Writable } from 'node:stream';
import {
  buildPublicId,
  destroyFromCloudinary,
  folderForDocType,
  formatForMime,
  generateCloudinarySignedUrl,
  resourceTypeForMime,
  setCloudinaryClientForTest,
  uploadToCloudinary,
} from '../../src/services/cloudinary.service.js';
import {
  configureCloudinary,
  resetCloudinaryConfigForTest,
} from '../../src/config/cloudinary.js';
import {
  uploadMultipleDocumentAssets,
} from '../../src/services/storage.service.js';
import { validateExtension } from '../../src/middleware/upload.js';

function createMockCloudinary({ failFromUploadIndex = Infinity, transientFailures = 0, failDestroy = false } = {}) {
  let uploadCalls = 0;
  let destroyCalls = [];
  const store = new Map();

  const client = {
    uploader: {
      upload_stream(options, cb) {
        const chunks = [];
        uploadCalls += 1;
        const callIndex = uploadCalls - 1;
        const stream = new Writable({
          write(chunk, _enc, next) {
            chunks.push(chunk);
            next();
          },
          final(next) {
            const buf = Buffer.concat(chunks);
            if (callIndex < transientFailures) {
              const err = new Error('temporary network reset');
              err.code = 'ECONNRESET';
              cb(err);
              return next();
            }
            if (callIndex >= failFromUploadIndex) {
              const err = new Error('Cloudinary unavailable');
              err.http_code = 503;
              cb(err);
              return next();
            }
            const publicId = `${options.folder}/${options.public_id}`;
            const record = {
              asset_id: crypto.randomBytes(16).toString('hex'),
              public_id: publicId,
              resource_type: options.resource_type,
              type: options.type,
              format: options.resource_type === 'raw' ? 'pdf' : 'png',
              bytes: buf.length,
              version: 1700000001,
              etag: crypto.createHash('md5').update(buf).digest('hex'),
              created_at: new Date().toISOString(),
            };
            store.set(publicId, { record, buf });
            cb(null, record);
            next();
          },
        });
        return stream;
      },
      async destroy(publicId, options) {
        destroyCalls.push({ publicId, options });
        if (failDestroy) {
          const err = new Error('Destroy failed');
          err.http_code = 500;
          throw err;
        }
        const existed = store.delete(publicId);
        return { result: existed ? 'ok' : 'not found' };
      },
    },
    api: {
      async resource(publicId) {
        const entry = store.get(publicId);
        if (!entry) {
          const err = new Error('Not found');
          err.http_code = 404;
          throw err;
        }
        return entry.record;
      },
    },
    utils: {
      private_download_url(publicId, format, options) {
        const params = new URLSearchParams({
          public_id: publicId,
          format,
          type: options.type,
          attachment: String(options.attachment),
          expires_at: String(options.expires_at),
          signature: 'mock-sig',
        });
        return `https://api.cloudinary.com/v1_1/test-cloud/${options.resource_type}/download?${params.toString()}`;
      },
    },
    _store: store,
    _destroyCalls: destroyCalls,
    getUploadCalls: () => uploadCalls,
  };

  return client;
}

afterEach(() => {
  setCloudinaryClientForTest(null, null);
  resetCloudinaryConfigForTest();
});

test('maps every recruitment document type to the required Cloudinary folder', () => {
  assert.equal(folderForDocType('photo'), 'recruitment/profile-photos');
  assert.equal(folderForDocType('signature'), 'recruitment/signatures');
  assert.equal(folderForDocType('resume'), 'recruitment/resumes');
  for (const k of ['ssc', 'hsc', 'ug', 'pg', 'phd', 'net_set']) {
    assert.equal(folderForDocType(k), 'recruitment/education');
  }
  assert.equal(folderForDocType('experience'), 'recruitment/experience');
  for (const k of ['publications', 'projects', 'patents']) {
    assert.equal(folderForDocType(k), 'recruitment/research');
  }
  for (const k of ['aadhaar', 'pan', 'caste_certificate', 'caste_validity', 'non_creamy_layer']) {
    assert.equal(folderForDocType(k), 'recruitment/identity');
  }
  assert.equal(folderForDocType('application_pdf'), 'recruitment/other');
  assert.equal(folderForDocType('x_deadbeef'), 'recruitment/other');
});

test('chooses image resource type for images and raw for PDFs with non-predictable UUID public_id', () => {
  assert.equal(resourceTypeForMime('image/png'), 'image');
  assert.equal(resourceTypeForMime('image/jpeg'), 'image');
  assert.equal(resourceTypeForMime('application/pdf'), 'raw');
  assert.equal(formatForMime('image/jpeg'), 'jpg');
  assert.equal(formatForMime('application/pdf'), 'pdf');

  const pdfMeta = buildPublicId('resume', 'application/pdf');
  assert.equal(pdfMeta.folder, 'recruitment/resumes');
  assert.equal(pdfMeta.resourceType, 'raw');
  assert.match(pdfMeta.publicId, /^recruitment\/resumes\/[0-9a-f-]{36}\.pdf$/);

  const imgMeta = buildPublicId('photo', 'image/png');
  assert.equal(imgMeta.folder, 'recruitment/profile-photos');
  assert.equal(imgMeta.resourceType, 'image');
  assert.match(imgMeta.publicId, /^recruitment\/profile-photos\/[0-9a-f-]{36}$/);
});

test('validateExtension rejects disallowed extensions and photo PDFs', () => {
  assert.equal(validateExtension('cv.pdf').ok, true);
  assert.equal(validateExtension('photo.JPG', { photoOnly: true }).ok, true);
  assert.equal(validateExtension('photo.pdf', { photoOnly: true }).ok, false);
  assert.equal(validateExtension('script.svg').ok, false);
  assert.equal(validateExtension('payload.pdf.exe').ok, false);
  assert.equal(validateExtension('noext').ok, false);
});

test('configureCloudinary throws clearly when required env variables are missing', () => {
  const prev = {
    c: process.env.CLOUDINARY_CLOUD_NAME,
    k: process.env.CLOUDINARY_API_KEY,
    s: process.env.CLOUDINARY_API_SECRET,
  };
  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  try {
    assert.throws(
      () => configureCloudinary({ required: true }),
      /CLOUDINARY_CLOUD_NAME.*CLOUDINARY_API_KEY.*CLOUDINARY_API_SECRET/
    );
  } finally {
    if (prev.c !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prev.c;
    if (prev.k !== undefined) process.env.CLOUDINARY_API_KEY = prev.k;
    if (prev.s !== undefined) process.env.CLOUDINARY_API_SECRET = prev.s;
  }
});

test('retries transient upload errors and generates authenticated short-lived signed URLs without duplicate .pdf extension', async () => {
  const mock = createMockCloudinary({ transientFailures: 1 });
  setCloudinaryClientForTest(mock);

  const uploaded = await uploadToCloudinary({
    buffer: Buffer.from('%PDF-1.4\nhello'),
    docType: 'resume',
    mime: 'application/pdf',
    deliveryType: 'authenticated',
    maxRetries: 2,
  });

  assert.equal(mock.getUploadCalls(), 2);
  assert.equal(uploaded.deliveryType, 'authenticated');
  assert.equal(uploaded.resourceType, 'raw');
  assert.equal(uploaded.folder, 'recruitment/resumes');
  assert.ok(uploaded.assetId);

  const signed = generateCloudinarySignedUrl({
    publicId: uploaded.publicId,
    resourceType: uploaded.resourceType,
    deliveryType: uploaded.deliveryType,
    format: uploaded.format,
    attachment: true,
    ttlSec: 120,
  });
  const parsed = new URL(signed.url);
  assert.equal(parsed.protocol, 'https:');
  assert.equal(parsed.searchParams.get('type'), 'authenticated');
  assert.equal(parsed.searchParams.get('attachment'), 'true');
  // Must pass empty format when raw public_id already ends with .pdf
  assert.equal(parsed.searchParams.get('format'), '');
  assert.ok(Number(parsed.searchParams.get('expires_at')) > Math.floor(Date.now() / 1000));
  assert.equal(signed.expiresIn, 120);

  // Destroy succeeds cleanly and is idempotent
  await destroyFromCloudinary({ publicId: uploaded.publicId, resourceType: 'raw', deliveryType: 'authenticated' });
  const secondDestroy = await destroyFromCloudinary({ publicId: uploaded.publicId, resourceType: 'raw', deliveryType: 'authenticated' });
  assert.equal(secondDestroy.result, 'not found');
});

test('uploadMultipleDocumentAssets rolls back already uploaded files if any upload fails', async () => {
  const mock = createMockCloudinary({ failFromUploadIndex: 2 });
  setCloudinaryClientForTest(mock);

  await assert.rejects(
    () =>
      uploadMultipleDocumentAssets(
        [
          { buffer: Buffer.from('%PDF-1.4\n1'), docType: 'resume', originalFilename: 'r.pdf', mime: 'application/pdf', size: 10, provider: 'cloudinary' },
          { buffer: Buffer.from('%PDF-1.4\n2'), docType: 'ssc', originalFilename: 's.pdf', mime: 'application/pdf', size: 10, provider: 'cloudinary' },
          { buffer: Buffer.from('%PDF-1.4\n3'), docType: 'hsc', originalFilename: 'h.pdf', mime: 'application/pdf', size: 10, provider: 'cloudinary' },
        ],
        { concurrency: 1 }
      ),
    /temporarily unavailable/i
  );

  // First two succeeded uploads must have been destroyed on rollback
  assert.equal(mock._store.size, 0);
  assert.equal(mock._destroyCalls.length, 2);
});
