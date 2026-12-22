import fsp from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { CONFIG } from '../config/env.js';
import { query } from '../db/pool.js';

let transport = null;

export function initMailer() {
  if (CONFIG.mail.host && !transport) {
    console.log(
      `[email] SMTP configured: ${CONFIG.mail.host}:${CONFIG.mail.port} as ${CONFIG.mail.user}; sending as ${CONFIG.mail.from}`
    );
    transport = nodemailer.createTransport({
      host: CONFIG.mail.host,
      port: CONFIG.mail.port,
      secure: CONFIG.mail.port === 465,
      auth: CONFIG.mail.user ? { user: CONFIG.mail.user, pass: CONFIG.mail.pass } : undefined,
    });
  } else if (!CONFIG.mail.host && !CONFIG.isTest) {
    console.log(
      '[email] SMTP is NOT configured (SMTP_HOST empty): emails are written to storage/outbox and codes are logged.'
    );
  }
}

async function logNotification(appId, channel, to, subject, body, status, error = null) {
  try {
    await query(
      `INSERT INTO notifications(application_id, channel, to_addr, subject, body, status, error)
       VALUES($1, $2, $3, $4, $5, $6, $7)`,
      [appId, channel, to, subject, body, status, error]
    );
  } catch (err) {
    console.error('[email] failed to persist notification log:', err.message);
  }
}

function safeFilenamePart(value) {
  return String(value || 'unknown')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .slice(0, 80);
}

export async function sendEmail(appId, to, subject, text, attachments = []) {
  try {
    if (!CONFIG.mail.host) {
      const outboxDir = path.join(path.resolve(CONFIG.storageDir), 'outbox');
      await fsp.mkdir(outboxDir, { recursive: true });
      const file = path.join(outboxDir, `${Date.now()}-${safeFilenamePart(to)}.txt`);
      const content = `To: ${to}\nSubject: ${subject}\nAttachments: ${attachments
        .map((a) => a.filename)
        .join(', ')}\n\n${text}`;
      await fsp.writeFile(file, content, 'utf8');
      await logNotification(appId, 'email', to, subject, text, 'dev-outbox');
      return true;
    }

    if (!transport) initMailer();
    await transport.sendMail({
      from: CONFIG.mail.from,
      replyTo: CONFIG.mail.replyTo || undefined,
      to,
      subject,
      text,
      attachments,
    });
    await logNotification(appId, 'email', to, subject, text, 'sent');
    return true;
  } catch (err) {
    console.error(`[email FAILED] to ${to}: ${err.code || ''} ${err.message || err}`);
    await logNotification(appId, 'email', to, subject, text, 'failed', String(err.message || err));
    return false;
  }
}
