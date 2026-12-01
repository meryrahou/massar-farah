# MASSAR — منصة مسار

Records-retention governance (TGDA) for Algerian institutions: org structure → retention rules →
metadata-only record cards → automatic due dates → approval workflow → immutable audit log → reports.
No documents are ever uploaded or stored.

## Run it

Requires **Node.js 22.13+** (https://nodejs.org). Then just:

| | |
|---|---|
| **macOS / Linux** | double-click **`run.command`** (or `./run.command` in a terminal) |
| **Windows** | double-click **`run.bat`** |
| **Any terminal** | `npm run launch` |

The launcher does everything: installs dependencies (first run), creates `.env` with generated passwords
(first run), creates the demo institution, picks a free port if 3000 is busy, starts the server, opens the
browser and prints the logins. `Ctrl+C` stops it.

Options: `npm run launch -- --reset` (wipe local data), `--no-open`, `--no-demo`.

Manual alternative: `npm install`, `cp .env.example .env` (edit it), `npm run seed:demo`, `npm start`.

## Share a public link (free, from your computer)

Double-click **`share.command`** (macOS) or **`share.bat`** (Windows), or run `npm run share`.
MASSAR starts and a public `https://….trycloudflare.com` link is printed: send it to anyone, it opens on
any device. It works while that window stays open; each start gives a new link. No account needed —
the Cloudflare tunnel tool is downloaded automatically the first time into `.tools/`.

## Host it for free (Render + Turso)

Render's free plan sleeps when idle and wipes its disk, so on Render the data lives in a free
**Turso** database (`TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`); locally nothing changes.

1. **Turso** (turso.tech): create a database, copy its URL (`libsql://…`) and create a token.
2. **Render** (render.com): **New → Blueprint** → this repository (uses `render.yaml`) → fill in the
   Turso URL/token, admin email/password, demo password → **Apply**. The admin and the demo
   institution are created on first start.
3. **Sunday summary**: in GitHub → Settings → Secrets and variables → Actions, add `MASSAR_URL`
   (your `https://….onrender.com`) and `CRON_SECRET` (copy it from Render → Environment).
   `.github/workflows/weekly-summary.yml` then wakes the site and sends the summary every Sunday 08:00.
4. Later, in Render → Environment: `SMTP_*`, `MAIL_FROM`, `PAYMENT_*`, `PRICE_*`, `INVOICE_*`.

The first visit after a quiet period takes about a minute while Render wakes the service.

## Run it in the browser (GitHub Codespaces — nothing to install)

1. On the GitHub repository page: **Code → Codespaces → Create codespace on main**.
2. Wait 1–2 minutes: dependencies install and MASSAR starts by itself in the terminal, which prints the logins.
3. Open the **Ports** tab → *MASSAR* (port 3000) → click the globe icon to open the app.
4. To let someone else open it: right-click the port → **Port Visibility → Public**, and send them the link.

Free GitHub accounts get about 60 hours of Codespaces per month (2-core machine). A codespace stops after
~30 minutes of inactivity; reopen it from **Code → Codespaces** and MASSAR starts again with its data intact.
Codespaces is for trying and demonstrating the platform, not for hosting it for real institutions.

## Accounts & roles

| Role | Who | Can |
|---|---|---|
| `superadmin` | Platform owner | Console: activation/renewal requests, create institutions, add/suspend subscription periods, email log |
| `admin` | Institution archive director | Everything in their institution, users & roles, renewal requests |
| `supervisor` | Records supervisor | Org structure, TGDA rules, record cards |
| `approver` | Final approver | Approve destruction / permanent transfer when due |
| `correspondent` | Unit correspondent | Sees and enters record cards **of their own unit only** |
| `viewer` | Read-only | Read everything, change nothing |

Every row in the database carries `institution_id`; every query is scoped to the signed-in user's institution.

## Activation flow (new institution)

1. Visitor fills **طلب تفعيل مؤسسة** on the landing page.
2. They receive an email with payment instructions (CCP account / cheque payee / where to send the proof).
   The platform admin receives a notification email.
3. In **Console → Requests**, the admin marks *payment received*, then **Create account / activate**:
   the institution, its subscription period and its admin user are created, and the admin receives a
   *set your password* link.
4. Renewals: the institution admin requests one from **Le Kiosque**; same email + console flow.
   When a subscription ends, the workspace becomes **read-only** (enforced server-side).

Email wording lives in **`server/emails/templates.js`** (AR/FR/EN). Payment details and prices come from `.env`.

## Proforma invoice

Every activation or renewal request email has a bilingual (Arabic + French, or Arabic + English) proforma
invoice attached as a PDF. It can also be downloaded from **Console → Requests** and, for institutions, from
**Le Kiosque**. Issuer details (address, RC, NIF, NIS, AI) and VAT come from `INVOICE_*` in `.env`.

## Email

Three modes, chosen automatically:
- **Brevo** (`BREVO_API_KEY`, free 300 emails/day) — use this on Render's free plan, which blocks SMTP.
  In Brevo: add and verify the sender address, then create an API key. `MAIL_FROM` must be that sender.
- **SMTP** (`SMTP_*`) — your own mail server or a Gmail app password; works on your computer or paid hosting.
- **Neither** — nothing is sent; messages are kept in **Console → Sent emails** and printed in the log.
Every email (sent, kept or failed, with the reason) is listed in **Console → Sent emails**.

## Weekly summary & desktop notifications

Every Sunday 08:00 (Africa/Algiers; `DIGEST_CRON` / `DIGEST_TZ`) each user receives what needs attention —
overdue, due, and approaching-deadline cards (correspondents: their unit only):

- email (if enabled in Settings),
- desktop notification via Web Push (after clicking *Enable on this device*),
- in-app notification under the bell.

`npm run digest:now` sends it immediately. VAPID keys are generated and stored in the DB on first start
(or set `VAPID_*`). Web Push requires HTTPS in production (localhost is fine for development).

## Production checklist

- `NODE_ENV=production`, `APP_URL=https://…`, run behind HTTPS (nginx/Caddy) with `TRUST_PROXY=true`.
- Real SMTP credentials and real payment details in `.env`.
- `DEMO_ENABLED=false`.
- Back up `data/massar.db` (SQLite, WAL mode) regularly.
- Tailwind is loaded from its CDN to keep the original design pixel-identical; for production you may want
  to compile it with the Tailwind CLI instead.

## Layout

```
server/            Express API
  index.js         app, security headers, CSRF origin check
  db.js            schema (append-only audit_log enforced by triggers)
  auth.js          scrypt passwords, sessions, tokens, role permissions
  lifecycle.js     deterministic due-date engine
  routes/          public (auth, requests) · app (institution) · admin (platform console)
  digest.js        weekly summary (cron)        push.js   Web Push
  emails/templates.js  ← edit email content here
public/            the UI (same design as the original mockup)
  js/i18n.js       all UI text in AR / FR / EN
```
