# DES Pune University, Pune – Faculty Recruitment Portal: Technical Documentation

## 1. Overview
Web application for the recruitment of Assistant Professor, Associate Professor and Professor posts across six schools.
Candidates sign in with an email code, fill an 8-step form (the last step is a read-only review with a confirmation before submitting), upload documents and submit; submitted applications cannot be edited. **Recruiters** have a read-only console: filters, eligibility result, one-page summary PDF, application PDF, documents and the Master Excel. **Administrators** also manage the application form itself (fields, documents, departments) and the user accounts. Interview, shortlisting and selection features, and SMS, were removed.

Architecture: single-page React application served by a Node.js/Express API, with SQLite for data and the local file system for documents, PDFs and Excel. One process, one machine.

```
Browser (React SPA)  ──HTTPS──>  Nginx (reverse proxy, TLS)  ──>  Node/Express :4000
                                                                     ├─ SQLite  (storage/db/recruitment.sqlite)
                                                                     ├─ Files   (storage/uploads, pdf, letters, excel, outbox)
                                                                     ├─ SMTP    (Nodemailer)  → email
                                                                     └─ SMS API (MSG91 / Twilio, optional) → SMS
```

## 2. Technology stack (exact versions installed)
| Layer | Technology | Version | Why |
|---|---|---|---|
| Runtime | Node.js | 22.13+ (tested on 22 and 26) | Built-in SQLite (`node:sqlite`), `--env-file`, `--watch`, global `fetch`/`FormData` |
| Server framework | Express | 4.22 | Simple, mature |
| Database | SQLite via `node:sqlite` (`DatabaseSync`) | built in | No separate DB server; WAL mode; adequate for thousands of applications |
| File upload | Multer | 1.4.5-lts.2 | Multipart parsing; files streamed to disk |
| PDF | PDFKit | 0.15.2 | Application form, one-page summary, call and selection letters |
| Excel | ExcelJS | 4.4 | Master workbook, filtered export, marks template and import |
| Email | Nodemailer | 6.10 | SMTP |
| Auth tokens | jsonwebtoken | 9.0 | Signed tokens (HS256) |
| CORS | cors | 2.8 | Dev convenience |
| Front end | React | 18.3 | UI |
| Routing | react-router-dom | 6.30 | Client-side routes |
| Build / dev server | Vite + @vitejs/plugin-react | 5.4 / 4.7 | Fast build; dev proxy `/api` to port 4000 |
| Fonts in PDFs | DejaVu Sans Condensed (Regular, Bold, Oblique) | bundled in `server/assets/fonts` | Unicode support (≥, ₹) |
| Styling | Plain CSS (`client/src/styles.css`) | – | Maroon `#6a040f` + orange `#e85c04`, from despu.edu.in |

No ORM, no CSS framework, no state library: React state and a small `fetch` wrapper only. About 2,150 lines of source in total.

## 3. Project structure
```
des-recruitment/
├─ package.json            root scripts (install:all, build, start)
├─ README.md, TECHNICAL.md
├─ server/
│  ├─ package.json, .env.example
│  ├─ assets/fonts/        PDF fonts
│  ├─ src/
│  │  ├─ index.js          Express app and all routes
│  │  ├─ config.js         environment config + eligibility RULES + scoring weights
│  │  ├─ catalog.js        schools, departments, specializations, posts, religions, categories
│  │  ├─ db.js             schema, query helpers, legacy-record normalisation
│  │  ├─ auth.js           JWT, password hashing, OTP helpers, rate limiter, middleware
│  │  ├─ eligibility.js    experience/publication metrics + eligibility decision
│  │  ├─ util.js           validation, required-document rules, AES-GCM encryption, helpers
│  │  ├─ pdf.js            four PDF generators
│  │  ├─ excel.js          workbook builder, debounced master-file writer
│  │  └─ notify.js         email and SMS senders, notification log
│  └─ test/                smoke.js (API tests), load.js (load test), mail-test.js
└─ client/
   ├─ index.html, vite.config.js, public/logo.png (optional)
   └─ src/
      ├─ main.jsx          routes, layouts, header
      ├─ api.js            fetch wrapper, two separate sessions (candidate / recruiter)
      ├─ Home.jsx          email-code sign-in + candidate dashboard
      ├─ Apply.jsx         7-step application wizard, draft auto-save, dynamic document rules
      ├─ Respond.jsx       interview response page (token link)
      └─ admin/            Login, Applications (filters), ApplicationDetail, Interviews, Users, shared
```

## 4. Data model (SQLite)
| Table | Purpose | Key columns |
|---|---|---|
| `applications` | One row per submitted application | `app_no` (DESPU/FR/year/0001), school, department, specialization, post, name, email, mobile, `pan_enc`, `aadhaar_enc` (encrypted), `dedupe_key` (unique), `status` (Submitted/Shortlisted/On Hold/Rejected), `elig_status`, `elig_json`, `metrics_json`, `data` (full form as JSON, without PAN/Aadhaar), `pdf_path` |
| `documents` | Uploaded files | application_id, doc_type, filename, path, mime, size |
| `interviews` | One per shortlisted candidate | `token` (response link), scheduled_at, venue, mode, reporting_time, demo_topic, call_letter_path/sent_at, `response` (Pending/Accepted/Declined/Reschedule Requested), demo_marks, interview_marks, total, `decision` (Selected/Waitlisted/Not Selected), offer_sent_at |
| `notifications` | Log of every email/SMS | channel, to, subject, body, status (sent / failed / dev-outbox / dev-console), error |
| `otp` | Pending email codes | email, SHA-256 code hash, expires_at, attempts, sent_at |
| `drafts` | Saved in-progress forms | email, encrypted JSON, step, updated_at |
| `users` | Recruiter/administrator accounts | username, name, scrypt password hash, role (admin/recruiter), active |

The form is stored as one JSON document so that form changes need no schema migration. `db.js → normalize()` upgrades records saved by older form versions on read. Searchable and filterable values are kept in real columns and in `metrics_json`.

## 5. Application form (seven steps)
1. **Post:** School → Department → Specialization (MBA: Finance/HR/Marketing/Operations & SCM; Design: five tracks) → Post.
2. **Basic details:** first/middle/surname, date of birth, mobiles (2), verified email (read-only), religion, category, caste (if reserved), PAN, Aadhaar, correspondence and permanent address.
3. **Education:** SSC, HSC, UG, PG (institute, university/board, year, marks, out of, percentage auto-calculated, class), PhD status/award date, NET/SET/SLET.
4. **Experience:** repeatable entries (Teaching/Industry/Research, designation, organization type, from/to/current).
5. **Research:** journal papers by index (Scopus, Web of Science, UGC CARE, non-indexed), conference papers (International/National, Scopus checkbox + count), Q1–Q4, unique qualifying journal count, citations, h-index, i10-index, profile links.
6. **Projects, patents, responsibilities:** funded projects (organization, level, amount, duration, role); patents (type Design/Product/Other, origin, status, number, commercialisation); portfolios.
7. **Documents + declaration.**

Behaviour:
- Draft saved to the server 1.5 s after each change and restored on sign-in (documents are not stored in drafts).
- Client checks: HTML required/pattern attributes per step, age 21–75 on the basic step.
- Server errors are mapped to the wizard step, which opens automatically.
- **Mandatory documents depend on the data entered** (function `requiredDocsFor`, mirrored in the client):

| Entered | Document required |
|---|---|
| Always | resume, photo, SSC, HSC, UG, PG, Aadhaar, PAN |
| PhD awarded or pursuing | PhD certificate / registration proof |
| Any experience | experience certificates |
| NET/SET/SLET | certificate |
| Any publications | publication list with indexing proof |
| Funded projects / patents | sanction letters / patent certificates |
| SC, ST | caste certificate, caste validity |
| VJ/DT, NT-B/C/D, OBC, SBC | caste certificate, caste validity (non-creamy layer certificate optional) |
| Open | none |

Uploads: PDF/JPG/PNG, 5 MB per file, up to 25 files per request, multipart.

## 6. Eligibility engine (`eligibility.js`, rules in `config.js`)
- Experience intervals are merged, so overlapping jobs are not double-counted. Only Teaching and Research in a University, College or Accredited Research Institution count as academic experience; industry is excluded.
- Derived metrics: teaching/industry/research/total/academic years, post-PhD years (from the PhD award date), years as Associate Professor, qualifying unique journal papers, Q1/Q2 counts, citations, h-index, i10-index, patents, projects and funding.
- Rules: Assistant Professor — Engineering (CS, ECE, EE, ME): M.E./M.Tech. mandatory, PhD preferred; other departments: Master's ≥55% and NET/SET/SLET or PhD. Associate Professor — PhD, ≥2 years post-PhD, ≥7 qualifying journal papers, ≥8 years academic experience. Professor — PhD, ≥10 years, ≥3 years as Associate Professor, ≥10 qualifying papers.
- Output: **Eligible / Review / Not Eligible** with a pass/fail line per criterion. "Review" is used when a required criterion cannot be decided (e.g. PG degree "Other").
- Mathematics and Physics under Engineering use the general (M.Sc.) rule; this is set per department in `catalog.js` (`track`).
- All thresholds are in the `RULES` object.

## 7. Authentication and security
| Aspect | Implementation |
|---|---|
| Candidate login | Email one-time code: 6 digits, SHA-256 hashed at rest, 10-minute expiry, max 5 attempts, 45 s resend wait, 6 requests per email per hour, per-IP limits (`AUTH_IP_LIMIT`, default 200/hour). Session token valid 12 h. |
| Recruiter login | Username and password, scrypt-hashed with salt; token valid 10 h; 15 attempts per 10 min per IP. Roles: administrator (also manages users) and recruiter. Disabling an account blocks it immediately (checked on every request). |
| Separation | Candidate tokens cannot open recruiter routes and vice versa; candidates can only read their own applications and PDFs. |
| Sensitive data | PAN and Aadhaar are encrypted with AES-256-GCM (`DATA_KEY`); drafts are encrypted too. Aadhaar is shown masked and PAN/Aadhaar are not printed in any PDF. |
| Validation | Server-side for everything: PAN format, Aadhaar 12 digits, mobile `[6-9]\d{9}`, email, age, percentages, required documents, patent/conference consistency. |
| Duplicates | Unique key (PAN, school, department, specialization, post) and (email, same post). |
| Uploads | MIME filter (PDF/JPG/PNG), size cap, stored under `storage/uploads/<id>/`, served only to signed-in recruiters or the owning candidate. |
| Errors | Central JSON error handler; unhandled rejections are logged, not fatal. |

## 8. API (all under `/api`)
**Public:** `GET /catalog`; `POST /auth/request-code`; `POST /auth/verify`; `GET|POST /respond/:token` (interview response by personal link).
**Candidate (Bearer token):** `POST /applications` (multipart: `data` JSON + document files); `GET|PUT|DELETE /me/draft`; `GET /me/applications`; `GET /me/applications/:id/form.pdf`; `GET /me/applications/:id/call-letter.pdf`.
**Recruiter (`/admin/*`):** `POST /login`; `GET /applications` (filters: school, department, post, elig, status, response, q, minPubs, minExp, minHIndex, phd, patents, netSet); `GET /applications/:id`; `GET /applications/:id/form.pdf|summary.pdf`; `POST /applications/status`; `GET /documents/:id`; `GET /stats`; `GET /export.xlsx` (filtered); `GET /master.xlsx`; `POST /call-letters`; `GET /interviews`; `PUT /interviews/:id/marks`; `GET /interviews/marks-template.xlsx`; `POST /interviews/marks-upload`; `POST /interviews/decision`; `POST /interviews/send-offers`; `GET|POST|PATCH /users` (administrator only).

## 9. Documents generated
- **Application form PDF** (stored in `storage/pdf`, emailed to the candidate): full form with photo, without PAN/Aadhaar.
- **One-page summary PDF** for recruiters: eligibility table, qualifications, experience and research metrics, interview status. Verified to stay on a single page.
- **Call letter PDF** and **selection intimation PDF**.
- **Excel:** `storage/excel/applications.xlsx`, one row per candidate (about 90 columns, includes eligibility and interview results). It is rebuilt from the database, debounced to at most once per 20 s (`EXCEL_DELAY_MS`); the "Master Excel" button always builds a fresh file. If the file is locked by Excel on Windows, the new data is saved under a timestamped name.
- Interview scoring: total = demo × 0.4 + interview × 0.6 (each out of 100, in `config.js`); rank is computed per department and post. Marks can be entered per row or imported from an Excel template.

## 10. Communication
- **Email:** SMTP through Nodemailer. Sent for sign-in codes, submission confirmation (PDF attached), call letters (PDF + response link) and selection letters. Without `SMTP_HOST` it runs in test mode: messages are written to `storage/outbox` and codes are printed in the server window.
- **SMS:** provider switch (`console` / `msg91` / `twilio`). Submission text: "Your application is successfully submitted. We will contact you shortly. Thank You." India requires DLT-approved templates; MSG91 and Twilio calls are implemented but have not been tested against live accounts.
- Every message is logged in `notifications` with its status and any error.

## 11. Configuration (environment variables, `server/.env`)
`PORT`, `PUBLIC_URL` (used in links), `STORAGE_DIR`, `JWT_SECRET`, `DATA_KEY` (64 hex characters), `ADMIN_USER` / `ADMIN_PASS` (create the first administrator only), `SMTP_HOST/PORT/USER/PASS`, `MAIL_FROM`, `SMS_PROVIDER`, `MSG91_AUTHKEY`, `MSG91_TEMPLATE_ID`, `TWILIO_SID/TOKEN/FROM`, `AUTH_IP_LIMIT`, `EXCEL_DELAY_MS`. `NODE_ENV=test` fixes the email code to 123456 and must never be used in production.

## 12. Build, run, deploy
- Development: `npm run dev` in `server` (with `--watch`) and in `client` (Vite on port 5173, proxying `/api`).
- Production: `npm run build` builds `client/dist`; the Express server serves it, so one process serves the site and the API. Run it under systemd (or NSSM on Windows) behind Nginx with HTTPS and `client_max_body_size 80m`. Back up the whole `storage` folder daily, plus `.env` (the `DATA_KEY` inside decrypts PAN/Aadhaar).

## 13. Testing and measured performance
- `server/test/smoke.js`: about 45 checks (submission, validation, duplicates, eligibility for all three posts, one-page summary, call letter, response, marks, selection, Excel, category document rules, login, drafts, account roles).
- Browser checks with a headless Chrome: sign-in, draft restore, full submission, recruiter Users page.
- Load test (`test/load.js`, 2-core machine, ~3.6 MB per submission): 1,000 submissions with 200 at once, no failures, about 59 s in total, peak memory about 490 MB; 300 submissions including email-code login at 100 concurrency took 17.5 s at about 340 MB; Master Excel for 300 rows downloads in about 0.3 s. Not tested on your laptop or university server.

## 14. Known limitations and suggested next steps
- No CAPTCHA on the sign-in code request; no editing of an application after submission; no withdrawal.
- Browser tokens are kept in localStorage, and downloads pass the token in the URL query; use HTTPS and short sessions. Candidate tokens cannot be revoked before they expire.
- No audit log of recruiter actions; no virus scan of uploads; no automatic data-retention deletion.
- SQLite on one machine: no failover. Move to PostgreSQL and object storage if usage grows well beyond a few thousand applications or more than one server is needed.
- The PAN is shown to signed-in recruiters and included in the Excel export; Aadhaar is masked.
- SMS has not been tested live (pending DLT approval). Eligibility rules follow the university's stated criteria and UGC 2018 as understood; they have not been checked against the final notified UGC 2025 regulations.
- Caste is a text field, because no official caste list was supplied.


---
# Update (version 3): changes in this release
- **Three entrances:** Application (candidates), Recruiter login (`/recruiter`), Admin login (`/admin`). A recruiter account cannot sign in on the admin page and vice versa; the server also checks the role on every request.
- **Review and confirm:** step 8 shows everything entered (with Edit buttons per section), requires the declaration and then a "Submit your application?" confirmation. After submission there is no edit.
- **Instant validation:** every field is checked when the candidate leaves it (and on each key press afterwards). The field turns red with a message; on "Save & continue" the first wrong field is focused. The server repeats all checks.
- **Recruiter console:** only applications, filters, eligibility, one-page PDF, application PDF, documents, Master Excel. Removed: shortlist/hold/reject, call letters, interview marks, selection, users, filtered export. API routes for these were deleted, not just hidden.
- **Admin form settings** (`/admin/form`): stored in the `settings` table (`form_config`), every save also in `form_config_log` (last 50 versions, restorable). Covers: rename/hide/make optional for standard fields (protected fields: rename only), extra fields (text, long text, number, date, drop-down, yes/no; shown in an "Additional information" box on a chosen page; included in PDF and Excel columns), documents (rename, hide, add mandatory or optional extra documents), departments (add with eligibility track, close/open), hide the Projects / Patents / Responsibilities sections. Removing an extra field only hides it, so old answers stay in the data and Excel.
- **Email only:** all mail is sent from the address in `MAIL_FROM` (recruitment2027-28@despu.edu.in). SMS code, config and consent text removed.
- New endpoints: `GET/PUT /api/admin/form-config`, `GET /api/admin/form-config/history/:id` (administrators only). `POST /api/admin/login` accepts `portal` (`admin` or `recruiter`).
- First administrator: the seeded account (`ADMIN_USER`, default `hr`) is an **administrator**. Create recruiter accounts under Admin → Users.
- Guides: `docs/EMAIL_AND_LOGIN_GUIDE.md`.
