# Candidate login and email – guide

Official sender for everything: **recruitment2027-28@despu.edu.in**

---
## Part 1. How a candidate logs in (no password)

1. Open the portal address (for example `https://recruitment.despu.edu.in`). The first page is **Application**.
2. Type your **email address** and press **Send verification code**.
3. An email arrives from *DES Pune University Recruitment <recruitment2027-28@despu.edu.in>*, subject **"Your verification code – DES Pune University, Pune"**, containing a 6-digit code.
4. Type the code on the page and press **Verify and continue**.
5. The candidate sees the dashboard: **Start a new application** (or **Continue saved draft**) and **My applications**.
6. Next time, the same email address brings the candidate back to the saved draft and to the submitted applications (with the PDF download).

Rules built in:
| Rule | Value |
|---|---|
| Code length / validity | 6 digits, valid 10 minutes, one use |
| Wrong attempts | 5, then a new code is needed |
| Resend | allowed after 45 seconds |
| Requests per email | 6 per hour (per-address limit); also limited per internet address |
| Session | stays signed in 12 hours |
| Email used in the form | always the verified one (cannot be changed) |

Tips for candidates (put these on your notice / website):
- Use an email address you can open right now; the form and all replies go there.
- If the code does not arrive in two minutes, check **Spam / Promotions**, then press **Resend code**.
- Add recruitment2027-28@despu.edu.in to your contacts.
- A submitted application can **not** be edited. A draft can be edited any time before submission.

### What emails the system sends (all from the same address)
| When | Subject | Attachment |
|---|---|---|
| Candidate asks for a code | Your verification code – DES Pune University, Pune | – |
| Application submitted | Application submitted – DESPU/FR/2026/0001 | Application PDF |

The submission mail says: "Your application is successfully submitted. We will contact you shortly. Thank You." and tells the candidate they can sign in again to download the PDF. SMS is no longer used.

---
## Part 2. How the email is sent (technical picture)

The portal does not use Gmail/Outlook in the browser. The **server** connects to your university mail system over SMTP (like a mail program would) and submits each message:

```
Candidate's browser → Portal server → SMTP (port 587, TLS) → despu.edu.in mail system → candidate's inbox
```

Three settings in `server\.env` decide everything:
- `SMTP_HOST`, `SMTP_PORT` – the mail server
- `SMTP_USER`, `SMTP_PASS` – the account that is allowed to send
- `MAIL_FROM` – the name and address candidates see as the sender

If `SMTP_HOST` is empty the portal is in **test mode**: nothing is sent, codes are printed in the server window and saved under `storage\outbox`.

---
## Part 3. Make recruitment2027-28@despu.edu.in the sender

**Step 0 – ask the university IT / mail administrator** (they own `despu.edu.in`). Ask for:
1. A mailbox or group with the address `recruitment2027-28@despu.edu.in` (if it does not exist yet).
2. Permission for an application to send mail as that address (see Option A or B below).
3. SPF, DKIM and DMARC set up for `despu.edu.in` (so mails do not land in spam).

First find out which system the university uses: open the mailbox in a browser. Google-style page = **Google Workspace**. `outlook.office.com` = **Microsoft 365**. Otherwise ask IT for "SMTP host, port, username, password".

### Option A – Google Workspace (recommended and simplest)
**A1. Dedicated mailbox (best).** The administrator creates a user `recruitment2027-28@despu.edu.in` (Admin console → Directory → Users → Add new user).
1. Sign in to that mailbox once, open **myaccount.google.com → Security**, turn on **2-Step Verification**.
2. Search **App passwords**, create one called "Recruitment portal", copy the 16 characters.
3. In `server\.env`:
```
PUBLIC_URL=https://recruitment.despu.edu.in
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=recruitment2027-28@despu.edu.in
SMTP_PASS=<the 16 characters, no spaces>
MAIL_FROM="DES Pune University Recruitment <recruitment2027-28@despu.edu.in>"
UNIV_EMAIL=recruitment2027-28@despu.edu.in
```
Candidate replies land in this mailbox, so someone must read it.

**A2. If it is a Google Group / alias instead of a mailbox.** Sign in to a real staff mailbox (e.g. rupali.chopade@despu.edu.in), add the group as **Settings → See all settings → Accounts → Send mail as → Add another email address** (treat as alias), then use that staff mailbox's App password in `SMTP_USER` / `SMTP_PASS` and keep `MAIL_FROM` as recruitment2027-28@… Replies go to the group. Ask IT if "Send mail as" is allowed for groups.

Limit: Google Workspace allows about 2,000 mails a day per account – enough for thousands of applications (each candidate gets about 2–3 mails).

### Option B – Microsoft 365
1. Admin creates a **shared mailbox** `recruitment2027-28@despu.edu.in` (Exchange admin centre → Shared mailboxes).
2. Admin gives a staff account **Send As** permission on it.
3. That staff account needs **SMTP AUTH enabled**. In `server\.env`:
```
SMTP_HOST=smtp.office365.com
SMTP_PORT=587
SMTP_USER=<staff account>@despu.edu.in
SMTP_PASS=<its password or app password>
MAIL_FROM="DES Pune University Recruitment <recruitment2027-28@despu.edu.in>"
```
**Important (checked 21 Dec 2026):** Microsoft announced that **Basic-authentication SMTP is disabled by default for existing tenants from the end of December 2026** (administrators can still switch it back on), and a final removal date will be announced in the second half of 2027. So with Microsoft 365 the administrator must re-enable SMTP AUTH for this account, and for a long-term solution the portal should be changed to use OAuth or a mail relay. Tell me if you are on Microsoft 365 and I will add that.

### Option C – another provider or an SMTP relay at the university
Ask IT for host, port (587 or 465), username, password and the right to send as the recruitment address. Put them in the same four lines. If the university offers an internal relay that needs no password, leave `SMTP_USER` and `SMTP_PASS` empty.

### Test it (before opening to candidates)
```
cd D:\des-recruitment\des-recruitment\server
npm run test-mail -- yourpersonalemail@gmail.com
```
`sent` = delivered (check inbox and spam, and that the sender shows recruitment2027-28@despu.edu.in). `failed` prints the reason:
| Message | Meaning / fix |
|---|---|
| Invalid login / 535 | Wrong user or app password; create a new app password |
| 5.7.57 / "not authorized to send as" / 553 | The account has no permission to send as recruitment2027-28@… → ask IT (Send As / Send mail as) |
| Authentication unsuccessful / 5.7.30 | SMTP AUTH is not enabled (Microsoft 365) |
| ETIMEDOUT / ECONNREFUSED | Port blocked; try `SMTP_PORT=465` or ask IT |

Then stop the server (Ctrl+C), run it normally (no `NODE_ENV=test`), sign in as a candidate with a real email address and confirm the code mail arrives.

### Good practice
- Never type the mailbox password anywhere except `.env` on the server. Do not send it by chat or email. If it was shared, change it.
- Keep `.env` out of backups that others can read.
- Optional `MAIL_REPLY_TO=` if replies should go to a different address than the sender.
- Check the **Notifications** log: every failed send is also printed in the server window as `[email FAILED] …`.
