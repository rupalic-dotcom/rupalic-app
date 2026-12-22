// Usage: npm run test-mail -- you@example.com
import { sendEmail } from '../src/notify.js';
import { q } from '../src/db.js';
import { CONFIG } from '../src/config.js';
const [to] = process.argv.slice(2);
if (!to) { console.log('Usage: npm run test-mail -- <email>'); process.exit(1); }
console.log('Sending as:', CONFIG.mail.from);
await sendEmail(null, to, 'DES Pune University – test email', 'If you can read this, email sending works.');
for (const n of q.all('SELECT channel,to_addr,status,error FROM notifications ORDER BY id DESC LIMIT 1')) console.log(n);
console.log('status "sent" = delivered to the mail server. "dev-outbox" = test mode (no real sending). "failed" = see error.');
