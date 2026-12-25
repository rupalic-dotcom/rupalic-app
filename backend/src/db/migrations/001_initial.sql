-- Version 2 initial PostgreSQL schema for DES Pune University Faculty Recruitment Portal

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  app_no TEXT UNIQUE NOT NULL,
  school TEXT NOT NULL,
  department TEXT NOT NULL,
  specialization TEXT NOT NULL DEFAULT '',
  post TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  mobile TEXT NOT NULL,
  pan_enc TEXT NOT NULL,
  aadhaar_enc TEXT NOT NULL,
  dedupe_key TEXT UNIQUE NOT NULL,
  elig_status TEXT NOT NULL,
  elig JSONB NOT NULL,
  metrics JSONB NOT NULL,
  data JSONB NOT NULL,
  pdf_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_app_email_scope UNIQUE (email, school, department, specialization, post)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id INTEGER NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  filename TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
  channel TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS otp (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS drafts (
  email TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  name TEXT,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'recruiter' CHECK (role IN ('admin', 'recruiter')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS form_config_log (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  by_user TEXT NOT NULL,
  config JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_type TEXT NOT NULL,
  actor_id INTEGER,
  actor_name TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  ip TEXT,
  meta JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNLOGGED TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  hits JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- Core indexes
CREATE INDEX IF NOT EXISTS idx_app_email ON applications (email);
CREATE INDEX IF NOT EXISTS idx_app_scope ON applications (school, department, post, elig_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_docs_app_id ON documents (application_id);
CREATE INDEX IF NOT EXISTS idx_notifications_app_id ON notifications (application_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits (expires_at);

-- JSONB expression indexes for server-side recruiter filters
CREATE INDEX IF NOT EXISTS idx_app_qualifying_journals
  ON applications (((metrics->>'qualifyingJournals')::int));
CREATE INDEX IF NOT EXISTS idx_app_academic_years
  ON applications (((metrics->>'academicYears')::numeric));
CREATE INDEX IF NOT EXISTS idx_app_h_index
  ON applications (((metrics->>'hIndex')::int));
CREATE INDEX IF NOT EXISTS idx_app_patents
  ON applications (((metrics->>'patents')::int));
CREATE INDEX IF NOT EXISTS idx_app_phd_status
  ON applications ((data->'education'->'phd'->>'status'));
CREATE INDEX IF NOT EXISTS idx_app_netset_status
  ON applications ((data->'education'->'netSet'->>'status'));

-- Optional pg_trgm indexes for fast substring ILIKE search (safe on restricted hosts)
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXECUTE 'CREATE INDEX IF NOT EXISTS idx_app_name_trgm ON applications USING gin (name gin_trgm_ops)';
  EXECUTE 'CREATE INDEX IF NOT EXISTS idx_app_no_trgm ON applications USING gin (app_no gin_trgm_ops)';
  EXECUTE 'CREATE INDEX IF NOT EXISTS idx_app_email_trgm ON applications USING gin (email gin_trgm_ops)';
EXCEPTION
  WHEN insufficient_privilege OR undefined_file THEN
    RAISE NOTICE 'pg_trgm extension unavailable; skipping trigram indexes';
END $$;
