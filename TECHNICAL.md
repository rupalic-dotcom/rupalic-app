# DES Pune University – Faculty Recruitment Portal: Technical Documentation (v2)

## 1. Overview
Faculty recruitment portal for Assistant Professor, Associate Professor, and Professor positions across six schools. Candidates sign in with an emailed 6-digit OTP code, complete an 8-step application wizard (step 8 is read-only review + confirmation), upload documents, and submit. Submitted applications cannot be edited.

- **Recruiters (`/recruiter`)**: View paginated/filtered applications, eligibility breakdown, one-page summary PDF, full application PDF, uploaded documents, and streaming Master Excel export.
- **Administrators (`/admin`)**: Everything recruiters see, plus dynamic **Form settings** (`fields`, `custom`, `docs`, `customDocs`, `depts`, version history), **User management**, and **Audit logs**.

## 2. Technology Stack
| Layer | Technology | Notes |
|---|---|---|
| Runtime | Node.js 22+ | ES Modules, `--env-file-if-exists`, `node:test` |
| API Framework | Express 4 + Helmet + CORS | Modular `app.js` / `server.js` with graceful shutdown |
| Database | PostgreSQL 16 (`pg`) | Pool, transactions, versioned SQL migrations, `JSONB` indexes |
| Validation | Zod v4 + dynamic `form_config` | Full nested-array checks + structured `{ errors, errorSteps }` |
| Uploads | Multer + magic-byte inspection | Verifies `%PDF-`, PNG, JPEG headers before storage |
| Storage | `storage.service.js` | `STORAGE_BACKEND=local` (disk/volume) or `s3` (S3/R2/MinIO) |
| PDF | PDFKit | Full application PDF + guaranteed 1-page summary PDF |
| Excel | ExcelJS (streaming) | Keyset-paginated `WorkbookWriter`, formula-safe cells, PAN masked |
| Email | Nodemailer | SMTP or dev outbox (`storage/outbox/`) |
| Auth | HS256 JWT + async `scrypt` | `Authorization: Bearer` only (no `?token=`); `token_version` revocation |
| Frontend | React 18 + Vite + React Router 6 | Authenticated Blob downloads; plain CSS branding |

## 3. Directory Structure
```text
rupalic-app/
├─ docker-compose.yml               # Local PostgreSQL 16
├─ Dockerfile                       # Multi-stage Vite build + Node 22 runtime
├─ railway.json                     # Railway deploy/healthcheck config
├─ client/src/
│  ├─ main.jsx, api.js, styles.css  # Routing, Bearer + Blob download helper, theme
│  ├─ Home.jsx, Apply.jsx           # Candidate OTP dashboard + 8-step wizard
│  └─ admin/                        # Login, Applications, ApplicationDetail, FormSettings, Users, shared
└─ server/
   ├─ scripts/migrate-sqlite-to-pg.js
   ├─ src/
   │  ├─ app.js, server.js
   │  ├─ config/                    # env.js, catalog.js, eligibilityRules.js
   │  ├─ db/                        # pool.js, migrate.js, migrations/001_initial.sql
   │  ├─ middleware/                # auth.js, rateLimit.js, upload.js
   │  ├─ routes/                    # auth.routes.js, candidate.routes.js, admin.routes.js
   │  ├─ services/                  # application, audit, crypto, eligibility, excel, formConfig, notify, pdf, storage
   │  └─ validators/                # application.schema.js
   └─ test/
      ├─ unit/                      # crypto, eligibility, excel, validator
      ├─ integration/               # PostgreSQL end-to-end API tests
      ├─ mail-test.js
      └─ load.js
```

## 4. PostgreSQL Schema (`001_initial.sql`)
| Table | Purpose |
|---|---|
| `schema_migrations` | Tracks applied `.sql` migration versions |
| `applications` | Submitted applications with `JSONB` `data`/`elig`/`metrics`, `pan_enc`/`aadhaar_enc` (AES-256-GCM), `dedupe_key UNIQUE`, `UNIQUE (email, school, department, specialization, post)` |
| `documents` | Uploaded document metadata referencing `storage_key` (`ON DELETE CASCADE`) |
| `notifications` | Log of all emails (`sent` / `failed` / `dev-outbox`) |
| `otp` | Candidate 6-digit OTP SHA-256 hashes, expiry (`TIMESTAMPTZ`), attempt counter |
| `drafts` | Encrypted in-progress candidate forms |
| `users` | Staff accounts (`admin` / `recruiter`), async `scrypt` hash, `active`, `token_version` |
| `settings` | `form_config` stored as `JSONB` with `updated_at` for cross-replica cache sync |
| `form_config_log` | Last 50 saved form-config versions |
| `audit_logs` | Staff/candidate security & PII access audit trail |
| `rate_limits` | `UNLOGGED` table for atomic sliding-window rate limits across replicas |

## 5. API Endpoints (under `/api`)
- **Public:** `GET /health` (checks DB connectivity), `GET /catalog`, `POST /auth/request-code`, `POST /auth/verify`, `POST /admin/login`.
- **Candidate (`Authorization: Bearer`):** `POST /applications` (multipart), `GET|PUT|DELETE /me/draft`, `GET /me/applications`, `GET /me/applications/:id/form.pdf`.
- **Staff (`Authorization: Bearer` + active `token_version`):** `GET /admin/applications` (paginated, SQL `JSONB` filters), `GET /admin/stats`, `GET /admin/applications/:id`, `GET /admin/applications/:id/form.pdf`, `GET /admin/applications/:id/summary.pdf`, `GET /admin/documents/:id`, `GET /admin/master.xlsx` (streaming).
- **Admin only:** `GET|POST /admin/users`, `PATCH /admin/users/:id`, `GET|PUT /admin/form-config`, `GET /admin/form-config/history/:id`, `GET /admin/audit-logs`.

## 6. Security Controls
- Fail-fast production boot if `DATABASE_URL`, `JWT_SECRET`, `DATA_KEY`, or default `ADMIN_PASS` are insecure.
- Zero tokens in URL query strings (`?token=` rejected with `401`); client downloads files via `fetch` + `Blob` URLs.
- Strict CORS origin allowlist and `helmet` CSP/headers; `X-Content-Type-Options: nosniff` on all streamed files.
- Magic-byte verification for PDF/JPEG/PNG uploads (MIME spoofing blocked with `400`).
- Atomic DB transactions on `POST /api/applications` with rollback and storage object cleanup on failure.
- Excel formula-injection escaping (`=`, `+`, `-`, `@`, `\t`, `\r`) and PAN masking by default (`EXCEL_INCLUDE_FULL_PAN=false`).
- PostgreSQL-backed sliding-window rate limits per IP, email, and staff username.
- Audit logs recorded on application submit, staff login (success/failure), viewing PII detail views, document downloads, Master Excel exports, user changes, and form-config edits.

## 7. Eligibility Engine (`services/eligibility.service.js`)
- Overlapping experience intervals are merged in UTC so concurrent roles are not double-counted.
- `academicYears`, `assocProfYears`, and `postPhdYears` all count **only** Teaching/Research experience in `University`, `College`, or `Accredited Research Institution` (`RULES.institutionTypesCounted`).
- Assistant Professor: Engineering track requires `M.E.`/`M.Tech.` (Ph.D. preferred); General track requires PG ≥ 55% and NET/SET/SLET or Ph.D.
- Associate Professor: Ph.D. awarded, ≥ 2 yrs post-PhD (recognized institutions), ≥ 7 unique qualifying journal papers, ≥ 8 yrs academic experience.
- Professor: Ph.D. awarded, ≥ 10 yrs academic experience incl. ≥ 3 yrs as Associate Professor, ≥ 10 unique qualifying journal papers.

## 8. Remaining Operational Recommendations
- Add CAPTCHA / Turnstile on `/api/auth/request-code` if public bot abuse is observed.
- Consider migrating JWT storage from `localStorage` to `HttpOnly; Secure; SameSite=Lax` cookies if cross-site/XSS risk tolerance tightens further.
- Define a DPDP Act 2023 automated data-retention purge schedule.
