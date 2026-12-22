import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

export const CONFIG = {
  port: Number(env.PORT || 4000),
  publicUrl: env.PUBLIC_URL || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : 'http://localhost:5173'), // used in links inside emails/SMS
  storageDir: env.STORAGE_DIR || env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, '..', 'storage'),
  jwtSecret: env.JWT_SECRET || 'change-me-in-production',
  // Field-level encryption key (Aadhaar / PAN). 32 bytes hex. Generate: openssl rand -hex 32
  dataKey: env.DATA_KEY || '0'.repeat(64),
  admin: { user: env.ADMIN_USER || 'hr', pass: env.ADMIN_PASS || 'admin123' }, // only used to create the FIRST administrator; add recruiters from the console
  university: {
    name: 'DES Pune University, Pune',
    city: 'Pune',
    registrar: 'Registrar, DES Pune University',
    email: env.UNIV_EMAIL || 'recruitment2027-28@despu.edu.in',
  },
  mail: {
    // If SMTP_HOST is empty, emails are written to storage/outbox (dev mode).
    host: env.SMTP_HOST || '', port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || '', pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'DES Pune University Recruitment <recruitment2027-28@despu.edu.in>',
  },
  // Interview scoring: total = demo*wDemo + interview*wInterview (each marked out of 100)
  scoring: { wDemo: 0.4, wInterview: 0.6, passMark: 50 },
};

// ---------- Eligibility rules (edit here when UGC / AICTE norms change) ----------
// Source basis: UGC Regulations 2018 (in force) and the structure given by the university:
//  - Engineering Asst. Prof: ME/MTech mandatory (AICTE norm; UGC draft-2025 also exempts ME/MTech from NET)
//  - Assoc. Prof: PhD, >=2 yrs post-PhD, >=7 indexed papers, >=8 yrs teaching/research
//  - Professor: PhD, >=10 yrs teaching/research incl. >=3 yrs as Assoc. Prof, >=10 papers
export const RULES = {
  qualifyingIndexes: ['Scopus', 'Web of Science', 'UGC CARE'],
  institutionTypesCounted: ['University', 'College', 'Accredited Research Institution'],
  'Assistant Professor': {
    engineering: { pgDegrees: ['M.E.', 'M.Tech.'], pgRequired: true, phdPreferred: true, minPgPercent: null },
    general: { minPgPercent: 55, netOrPhd: true },
  },
  'Associate Professor': { phdRequired: true, minPostPhdYears: 2, minPubs: 7, minExpYears: 8 },
  Professor: { phdRequired: true, minExpYears: 10, minAssocProfYears: 3, minPubs: 10 },
};
