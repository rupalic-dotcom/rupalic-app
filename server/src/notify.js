import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { CONFIG } from './config.js';
import { q } from './db.js';

let transport = null;
if (CONFIG.mail.host) {
  console.log(`[email] SMTP configured: ${CONFIG.mail.host}:${CONFIG.mail.port} as ${CONFIG.mail.user}; sending as ${CONFIG.mail.from}`);
  transport = nodemailer.createTransport({
    host: CONFIG.mail.host, port: CONFIG.mail.port, secure: CONFIG.mail.port === 465,
    auth: CONFIG.mail.user ? { user: CONFIG.mail.user, pass: CONFIG.mail.pass } : undefined,
  });
}

const log = (appId, channel, to, subject, body, status, error = null) =>
  q.run('INSERT INTO notifications(application_id,channel,to_addr,subject,body,status,error) VALUES(?,?,?,?,?,?,?)',
    appId, channel, to, subject, body, status, error);

export async function sendEmail(appId, to, subject, text, attachments = []) {
  try {
    if (!transport) { // dev mode: write to outbox
      const f = path.join(CONFIG.storageDir, 'outbox', `${Date.now()}-${to}.txt`);
      fs.writeFileSync(f, `To: ${to}\nSubject: ${subject}\nAttachments: ${attachments.map((a) => a.filename).join(', ')}\n\n${text}`);
      log(appId, 'email', to, subject, text, 'dev-outbox');
      return true;
    }
    await transport.sendMail({ from: CONFIG.mail.from, replyTo: process.env.MAIL_REPLY_TO || undefined, to, subject, text, attachments });
    log(appId, 'email', to, subject, text, 'sent');
    return true;
  } catch (err) {
    console.error(`[email FAILED] to ${to}: ${err.code || ''} ${err.message || err}`);
    log(appId, 'email', to, subject, text, 'failed', String(err.message || err)); return false;
  }
}

if (!CONFIG.mail.host) console.log('[email] SMTP is NOT configured (no .env or SMTP_HOST empty): emails are NOT sent; codes are printed here.');
