# DES Pune University – Faculty Recruitment Portal (Version 2)

React 18 (Vite) front end + modular Node.js 22 / Express back end + **PostgreSQL** (`pg` + versioned SQL migrations) · PDFs via PDFKit · streaming Excel via ExcelJS · email via Nodemailer · local or S3-compatible object storage.

## Quick Start (Local Development)

1. Start PostgreSQL (via Docker Compose or your local Postgres server):
   ```bash
   docker compose up -d postgres
   ```
2. Install dependencies:
   ```bash
   npm run install:all
   ```
3. Configure `server/.env` from [server/.env.example](server/.env.example) (setting `DATABASE_URL`).
4. Run the server and client in two terminals:
   ```bash
   # terminal 1 (runs PostgreSQL migrations automatically on boot)
   npm run dev:server     # API on :4000
   # terminal 2
   npm run dev:client     # UI on :5173
   ```

## Production Build & Run

```bash
npm run build
npm start
```

Before running with `NODE_ENV=production`, startup **enforces** strong secrets:
- `DATABASE_URL` (PostgreSQL connection string)
- `JWT_SECRET` (random, >= 32 chars)
- `DATA_KEY` (64 hex chars / 32 bytes, non-zero; AES-256-GCM key for PAN, Aadhaar, and drafts)
- `ADMIN_PASS` (must not be `admin123` when seeding the initial admin account)

## Migrating Existing v1 SQLite Data to PostgreSQL

```bash
DATABASE_URL=postgresql://user:pass@host:5432/despu_recruitment \
  npm --prefix server run migrate:from-sqlite -- --sqlite ./storage/db/recruitment.sqlite
```

This preserves all existing `users`, `settings`, `form_config_log`, `applications` (IDs, `app_no` sequence, encrypted PAN/Aadhaar), `documents`, `drafts`, and `notifications` inside a single PostgreSQL transaction.

## Scripts

| Command | Action |
|---|---|
| `npm run migrate` | Run pending PostgreSQL migrations |
| `npm --prefix server run migrate:from-sqlite` | One-time v1 SQLite → PostgreSQL migration |
| `npm test` | Run unit + PostgreSQL integration tests (`node:test`) |
| `npm run lint` | Run ESLint across `server/src`, `scripts`, and `test` |

## What v2 Changed

- **PostgreSQL + JSONB:** Versioned SQL migrations, `UNIQUE` email/scope constraint preventing duplicate-submit races, `JSONB` expression indexes, server-side filtering, and pagination.
- **Transactional submissions:** `POST /api/applications` runs inside a PostgreSQL transaction with automatic rollback & file cleanup on error.
- **Hardened security:** Fail-fast production secret validation, `helmet` CSP/headers, restricted CORS, **no `?token=` JWT query params** (client downloads via `Authorization: Bearer` + Blob URLs), magic-byte upload checks (PDF/JPG/PNG), async `scrypt`, `token_version` JWT revocation, Excel formula-injection sanitization, PAN masking in bulk Excel (`EXCEL_INCLUDE_FULL_PAN=false`), Postgres-backed rate limiting, and `audit_logs`.
- **Strict validation:** Zod v4 structural schema + full nested-array validation (`experience`, `projects`, `patents`, `responsibilities`, `publications`, `ug/pg.degree`, `marks <= outOf`).
- **Storage adapter:** Supports local disk (`STORAGE_BACKEND=local`) or S3/R2/MinIO (`STORAGE_BACKEND=s3`).
- **Streaming Excel & single-page summary:** Keyset-paginated streaming ExcelJS export and guaranteed single-page summary PDF.
- **Eligibility fix:** `postPhdYears` counts only recognized academic institutions (`University`, `College`, `Accredited Research Institution`), matching `academicYears`.
- **Dead v3 code removed:** Deleted unused `Respond.jsx`, `Interviews.jsx`, `interviews` table, `callLetterPdf`, `offerLetterPdf`, and `CONFIG.scoring`.

## Guides
- [TECHNICAL.md](TECHNICAL.md) — Version 2 architecture, schema, API, and deployment details.
- [docs/EMAIL_AND_LOGIN_GUIDE.md](docs/EMAIL_AND_LOGIN_GUIDE.md) — Candidate OTP login and SMTP setup.
