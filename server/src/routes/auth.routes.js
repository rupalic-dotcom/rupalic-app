import express from 'express';
import { CONFIG } from '../config/env.js';
import { getOne, query } from '../db/pool.js';
import { checkPw, hashCode, newCode, sameHash } from '../services/crypto.service.js';
import { sendEmail } from '../services/notify.service.js';
import { logAudit } from '../services/audit.service.js';
import { signJwt } from '../middleware/auth.js';
import { allow } from '../middleware/rateLimit.js';
import { EMAIL_RE } from '../validators/application.schema.js';

const router = express.Router();
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// ---------- candidate login (email one-time code) ----------
router.post(
  '/auth/request-code',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fail = (code, m) => res.status(code).json({ error: m, errors: [m] });
    if (!EMAIL_RE.test(email)) return fail(400, 'Enter a valid email address');

    const ipOk = await allow(`otp-ip:${req.ip}`, CONFIG.auth.ipLimit, 3600e3);
    const emOk = await allow(`otp-em:${email}`, CONFIG.auth.emailLimit, 3600e3);
    if (!ipOk || !emOk) return fail(429, 'Too many attempts. Please try again after some time.');

    const old = await getOne('SELECT sent_at FROM otp WHERE email = $1', [email]);
    const resendWait = CONFIG.isTest ? 0 : CONFIG.auth.otpResendMs;
    if (old && Date.now() - new Date(old.sent_at).getTime() < resendWait) {
      return fail(429, 'Please wait 45 seconds before requesting another code.');
    }

    const code = newCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CONFIG.auth.otpTtlMs);
    await query(
      `INSERT INTO otp(email, code_hash, expires_at, attempts, sent_at)
       VALUES($1, $2, $3::timestamptz, 0, $4::timestamptz)
       ON CONFLICT(email) DO UPDATE SET
         code_hash = EXCLUDED.code_hash,
         expires_at = EXCLUDED.expires_at,
         attempts = 0,
         sent_at = EXCLUDED.sent_at`,
      [email, hashCode(email, code), expiresAt, now]
    );

    const ok = await sendEmail(
      null,
      email,
      'Your verification code – DES Pune University, Pune',
      `Your verification code is ${code}\n\nEnter this code on the sign-in page (${CONFIG.publicUrl}) to continue your application. It is valid for 10 minutes and can be used once. Do not share it with anyone.\n\nIf you did not request it, please ignore this email.\n\n${CONFIG.university.name}\nRecruitment cell: ${CONFIG.university.email}`
    );
    if (!CONFIG.mail.host && !CONFIG.isTest) {
      console.log(`[DEV] verification code for ${email}: ${code}`);
    }
    if (!ok) return fail(502, 'We could not send the email right now. Please try again later.');
    return res.json({ ok: true });
  })
);

router.post(
  '/auth/verify',
  asyncHandler(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();
    const fail = (m) => res.status(400).json({ error: m, errors: [m] });

    const ipOk = await allow(`verify-ip:${req.ip}`, CONFIG.auth.verifyIpLimit, 3600e3);
    const emOk = await allow(`verify-em:${email}`, 30, 3600e3);
    if (!ipOk || !emOk) {
      return res.status(429).json({ error: 'Too many attempts. Please try again later.' });
    }

    const row = await getOne('SELECT * FROM otp WHERE email = $1', [email]);
    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      return fail('The code has expired. Please request a new one.');
    }
    if (row.attempts >= CONFIG.auth.otpMaxAttempts) {
      await query('DELETE FROM otp WHERE email = $1', [email]);
      return fail('Too many wrong attempts. Please request a new code.');
    }
    if (!sameHash(row.code_hash, hashCode(email, code))) {
      await query('UPDATE otp SET attempts = attempts + 1 WHERE email = $1', [email]);
      return fail('Incorrect code');
    }

    await query('DELETE FROM otp WHERE email = $1', [email]);
    return res.json({ token: signJwt({ role: 'candidate', email }, '12h'), email });
  })
);

// Development-only convenience: generates a random OTP and signs in automatically.
// Strictly disabled (404) in production OR whenever SMTP_HOST is configured.
router.post(
  '/auth/dev-quick-login',
  asyncHandler(async (req, res) => {
    if (CONFIG.isProd || CONFIG.mail.host) {
      return res.status(404).json({ error: 'Not found' });
    }
    const rawEmail = String(req.body?.email || '').trim().toLowerCase();
    const email = rawEmail || 'demo.candidate@example.com';
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address', errors: ['Enter a valid email address'] });
    }

    const code = newCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CONFIG.auth.otpTtlMs);
    await query(
      `INSERT INTO otp(email, code_hash, expires_at, attempts, sent_at)
       VALUES($1, $2, $3::timestamptz, 0, $4::timestamptz)
       ON CONFLICT(email) DO UPDATE SET
         code_hash = EXCLUDED.code_hash,
         expires_at = EXCLUDED.expires_at,
         attempts = 0,
         sent_at = EXCLUDED.sent_at`,
      [email, hashCode(email, code), expiresAt, now]
    );
    await query('DELETE FROM otp WHERE email = $1', [email]);

    await logAudit({
      actorType: 'candidate',
      actorName: email,
      action: 'dev_quick_login',
      targetType: 'auth',
      targetId: email,
      ip: req.ip,
      meta: { note: 'local dev auto-OTP sign-in (SMTP disabled)' },
    });

    console.log(`[DEV] quick auto-OTP sign-in for ${email} (code=${code})`);
    return res.json({ token: signJwt({ role: 'candidate', email }, '12h'), email, code });
  })
);

// ---------- staff login (recruiters & administrators) ----------
router.post(
  '/admin/login',
  asyncHandler(async (req, res) => {
    const username = String(req.body?.user || '').trim();
    const password = String(req.body?.pass || '');
    const portal = req.body?.portal;

    const ipOk = await allow(`login-ip:${req.ip}`, CONFIG.auth.adminIpLimit, 600e3);
    const userOk = username
      ? await allow(`login-user:${username.toLowerCase()}`, CONFIG.auth.adminUserLimit, 600e3)
      : true;
    if (!ipOk || !userOk) {
      return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
    }

    const u = await getOne('SELECT * FROM users WHERE username = $1 AND active = TRUE', [username]);
    if (u && (await checkPw(password, u.pass_hash))) {
      if (portal === 'admin' && u.role !== 'admin') {
        return res
          .status(403)
          .json({ error: 'This account is a recruiter account. Please use the Recruiter login.' });
      }
      if (portal === 'recruiter' && u.role !== 'recruiter') {
        return res
          .status(403)
          .json({ error: 'This is an administrator account. Please use the Admin login.' });
      }
      await logAudit({
        actorType: u.role,
        actorId: u.id,
        actorName: u.username,
        action: 'staff_login',
        targetType: 'user',
        targetId: u.id,
        ip: req.ip,
      });
      return res.json({
        token: signJwt({ role: u.role, uid: u.id, user: u.username, tv: u.token_version }, '10h'),
        role: u.role,
        name: u.name || u.username,
      });
    }

    await logAudit({
      actorType: 'anonymous',
      actorName: username || 'unknown',
      action: 'staff_login_failed',
      targetType: 'user',
      targetId: username || null,
      ip: req.ip,
    });
    return res.status(401).json({ error: 'Invalid username or password' });
  })
);

export default router;
