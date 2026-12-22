# DES Pune University – Faculty Recruitment Portal

React (Vite) front end + Node/Express back end + SQLite (built into Node 22) · PDFs via PDFKit · Excel via ExcelJS · Email via Nodemailer (sent from recruitment2027-28@despu.edu.in).

## Run
```bash
npm run install:all
# terminal 1
cd server && npm run dev          # API on :4000   (login: hr / admin123 – change via env)
# terminal 2
cd client && npm run dev          # UI on :5173
```
Production: `npm start` (builds the UI and serves it from the API). Copy `server/.env.example` to environment variables first.
Without SMTP settings the app runs in dev mode: emails are written to `server/storage/outbox/` and sign-in codes are printed in the server window.
Smoke test: start the server with `STORAGE_DIR=/tmp/t`, then `STORAGE_DIR=/tmp/t node server/test/smoke.js`.

## Accounts and login
* **Candidates** sign in with their email: a 6-digit code is emailed (valid 10 min, 5 attempts, rate-limited). No passwords. The verified email is locked into the form, the draft is saved on the server (encrypted) after every change and restored on any device, and the candidate dashboard shows submitted applications with the PDF download. Documents are not kept in drafts.
* **Recruiters** have individual accounts (Administrator or Recruiter). The first administrator is created from `ADMIN_USER` / `ADMIN_PASS` on first start; after that add people under *Users* in the console. Disabled accounts are locked out immediately.
* Tests start the server with `NODE_ENV=test`, which fixes the email code to `123456`. **Never set NODE_ENV=test in production.**
* Branding: maroon `#6a040f` + orange `#e85c04`, as on despu.edu.in. Put the university logo at `client/public/logo.png` (white/transparent PNG, ~42 px high) and it appears in the header.

## What it does
| Area | Behaviour |
|---|---|
| Candidate | 7-step form: Post (School → Department → Specialization → Post) · Basic details · Education (SSC/HSC/UG/PG/PhD/NET-SET) · Experience · Research · Projects, patents, portfolios · Documents + declaration. Draft is kept in the browser session. |
| On submit | Candidate reviews every answer on step 8, ticks the declaration and confirms (no editing afterwards) → server-side validation → stored in SQLite → **PDF saved** (`storage/pdf`) → **one row per candidate in the Master Excel** → confirmation email with the PDF. Duplicate PAN for the same post/department is blocked. |
| Recruiter (`/recruiter`) | Read-only: filters, eligible / review / not eligible, **one-page summary PDF**, application PDF, documents, **Master Excel**. |
| Admin (`/admin`) | Everything the recruiter sees, plus **Form settings** (rename / hide / require fields, add fields and documents, open or close departments) and **Users**. |

## Eligibility rules (`server/src/config.js`, `server/src/eligibility.js`)
* **Assistant Professor** – Engineering (CS, ECE, EE, ME): M.E./M.Tech. mandatory, PhD preferred. Other departments: Master's ≥55% and NET/SET/SLET *or* PhD (UGC 2018).
* **Associate Professor** – PhD awarded; ≥2 yrs after PhD; ≥7 Scopus/WoS/UGC-CARE journal papers; ≥8 yrs teaching/research in a University/College/accredited research institution (overlapping jobs are merged, industry years excluded).
* **Professor** – PhD; ≥10 yrs teaching/research incl. ≥3 yrs as Associate Professor; ≥10 qualifying journal papers.
* Result: **Eligible / Review / Not Eligible** with a pass/fail line for every criterion. All thresholds live in `RULES`; edit one file when UGC/AICTE norms change.

## Production checklist
* Replace the single admin login with university SSO / per-user accounts and roles (HR, Dean, Selection Committee); add audit log.
* Set `DATA_KEY`, `JWT_SECRET`; serve over HTTPS; back up `storage/`. Document links use a `?token=` query for browser downloads – switch to short-lived signed URLs if you expose logs publicly.
* Aadhaar is stored AES-256-GCM encrypted and shown masked; PAN is encrypted at rest. Define a retention period (DPDP Act 2023).
* For >50k rows or multiple servers, move SQLite → PostgreSQL and uploads → object storage.


## Guides
* `docs/EMAIL_AND_LOGIN_GUIDE.md` – candidate login, how email is sent, setting up recruitment2027-28@despu.edu.in.
* `TECHNICAL.md` – technical details.
* First administrator: `ADMIN_USER` / `ADMIN_PASS` (default `hr` / `admin123`) is an **administrator**; create recruiter accounts under Admin → Users.

# rupalic-app
