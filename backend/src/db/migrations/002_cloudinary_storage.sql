-- Backward-compatible Cloudinary & multi-provider file storage metadata

ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS storage_provider TEXT NOT NULL DEFAULT 'local',
  ADD COLUMN IF NOT EXISTS cloudinary_asset_id TEXT,
  ADD COLUMN IF NOT EXISTS cloudinary_public_id TEXT,
  ADD COLUMN IF NOT EXISTS resource_type TEXT,
  ADD COLUMN IF NOT EXISTS delivery_type TEXT,
  ADD COLUMN IF NOT EXISTS file_format TEXT,
  ADD COLUMN IF NOT EXISTS folder TEXT,
  ADD COLUMN IF NOT EXISTS asset_version BIGINT,
  ADD COLUMN IF NOT EXISTS etag TEXT,
  ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE documents SET uploaded_at = created_at WHERE uploaded_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_documents_storage_provider'
  ) THEN
    ALTER TABLE documents
      ADD CONSTRAINT chk_documents_storage_provider
      CHECK (storage_provider IN ('local', 's3', 'cloudinary'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_cloudinary_public_id
  ON documents (cloudinary_public_id)
  WHERE cloudinary_public_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_documents_storage_provider
  ON documents (storage_provider);

-- Generated application PDF metadata on applications table
ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS pdf_storage_provider TEXT NOT NULL DEFAULT 'local',
  ADD COLUMN IF NOT EXISTS pdf_cloudinary_asset_id TEXT,
  ADD COLUMN IF NOT EXISTS pdf_cloudinary_public_id TEXT,
  ADD COLUMN IF NOT EXISTS pdf_resource_type TEXT,
  ADD COLUMN IF NOT EXISTS pdf_delivery_type TEXT,
  ADD COLUMN IF NOT EXISTS pdf_file_format TEXT,
  ADD COLUMN IF NOT EXISTS pdf_size INTEGER,
  ADD COLUMN IF NOT EXISTS pdf_asset_version BIGINT,
  ADD COLUMN IF NOT EXISTS pdf_uploaded_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_applications_pdf_storage_provider'
  ) THEN
    ALTER TABLE applications
      ADD CONSTRAINT chk_applications_pdf_storage_provider
      CHECK (pdf_storage_provider IN ('local', 's3', 'cloudinary'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_applications_pdf_cloudinary_public_id
  ON applications (pdf_cloudinary_public_id)
  WHERE pdf_cloudinary_public_id IS NOT NULL;

-- Durable retry queue for post-commit deletions (prevents orphaned assets)
CREATE TABLE IF NOT EXISTS storage_cleanup_queue (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  storage_provider TEXT NOT NULL CHECK (storage_provider IN ('local', 's3', 'cloudinary')),
  storage_key TEXT,
  cloudinary_public_id TEXT,
  resource_type TEXT,
  delivery_type TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_storage_cleanup_next_retry
  ON storage_cleanup_queue (next_retry_at);
