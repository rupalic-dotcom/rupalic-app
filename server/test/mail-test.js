// Usage: npm run test-mail -- you@example.com
import { CONFIG } from '../src/config/env.js';
import { closePool, getAll, initPool } from '../src/db/pool.js';
import { migrate } from '../src/db/migrate.js';
import { initMailer, sendEmail } from '../src/services/notify.service.js';

const [to] = process.argv.slice(2);
if (!to) {
  console.log('Usage: npm run test-mail -- <email>');
  process.exit(1);
}

initPool();
await migrate();
initMailer();
console.log('Sending as:', CONFIG.mail.from);
await sendEmail(null, to, 'DES Pune University – test email', 'If you can read this, email sending works.');
const rows = await getAll(
  'SELECT channel, to_addr, status, error FROM notifications ORDER BY id DESC LIMIT 1'
);
for (const n of rows) console.log(n);
console.log('status "sent" = delivered. "dev-outbox" = dev mode (no SMTP). "failed" = see error.');
await closePool();
