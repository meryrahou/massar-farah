# MASSAR — منصة مسار

**Live:** https://massar-f94f.onrender.com
*(free hosting: the first visit after ~15 minutes of inactivity takes up to a minute to wake up)*

Records-retention governance (TGDA — جداول تسيير وثائق النشاط) for Algerian institutions:
classification plan (مخطط التصنيف) → retention schedule → metadata-only record cards → automatic due dates →
approval workflow → tamper-proof audit log → reports. **Documents themselves are never uploaded or stored.**

- **Classification plan:** directions (blue) and their services (green), shown as a tree.
- **Retention schedule:** manual entry, **Excel import** (with the plan sheet; each rule attached to its plan
  element by code) and **Excel generation** in the official two-level layout; PDF export.
- **Who sees the schedule:** the archivists and the institution's first responsible see all of it; each
  direction/service sees only its own part (a direction sees its services).
- **References:** Law 88-09, Circular 37 and its annex, Presidential Decree 21-121 open as PDF
  (`public/docs/`); ISO 15489 / 30300 open their definition (text in `public/js/i18n.js` → `refs`).
Interface in **Arabic, French and English**, light/dark theme.

---

## Accounts

| Who | How to log in |
|---|---|
| **Platform admin** (owner) | `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` — on Render: *massar → Environment* |
| **Demo institution** | the demo button on the home page, or `demo@massar.dz` / `DEMO_PASSWORD` |
| **Demo team** (same `DEMO_PASSWORD`) | `archiviste@` (archivist) · `dg@` (first responsible) · `rh@` (HR, sees only series 4) · `finances@` (series 2) · `courrier@` (mail service 1.2) · `consultation@` (read-only, series 5) — all `@massar.dz` |
| **Institution users** | created by the platform admin (*Console → Institutions → Users*) or by an institution admin (*Settings → Users*), with **Set password** |

The demo content (classification plan, 40 rules with durations based on a real Algerian retention schedule,
~107 record cards in every status) is in `server/demo-data.js`; **Console → Reset demo** reloads it.

Passwords are stored only as secure hashes — nobody can read them back; use **Set password** to issue a new one.

### Roles
| Role | Can |
|---|---|
| `superadmin` | Console: activation/renewal requests, institutions, subscriptions, users of any institution, sent emails, demo reset |
| `admin` | Everything in their institution, users & roles, renewal requests |
| `supervisor` | Archivist: classification plan, retention rules, record cards; whole schedule |
| `approver` | Institution's first responsible: whole schedule; approves destruction / transfer when due |
| `correspondent` | Sees and enters cards and rules of **their plan element and the elements beneath it** |
| `viewer` | Read-only, limited to their plan element (none assigned → nothing) |

Every row carries `institution_id`; every query is scoped to the signed-in user's institution.

---

## How an institution joins
1. A visitor sends **طلب تفعيل مؤسسة** (activation request) on the home page and downloads the
   **proforma invoice** (PDF, Arabic + French/English) straight from the confirmation window.
2. They pay (CCP / cheque) and send the proof to the payment address.
3. In **Console → Requests**: *Payment received* → **Create account / activate** → set the new
   admin's password (or, when email is enabled, they receive a set-password link).
4. Renewals are requested from **Le Kiosque**; same flow. An expired subscription makes the workspace **read-only**.

---

## Run it on your computer
Requires **Node.js 22.13+** (https://nodejs.org).

| | |
|---|---|
| macOS / Linux | double-click **`run.command`** |
| Windows | double-click **`run.bat`** |
| any terminal | `npm run launch` |

First run: installs dependencies, creates `.env` with generated passwords, creates the demo institution,
picks a free port, opens the browser and prints the logins. Options: `--reset` (wipe local data), `--no-demo`, `--no-open`.

**Share a temporary public link from your computer:** double-click **`share.command`** / **`share.bat`**
(or `npm run share`) — prints a `https://….trycloudflare.com` link that works while the window is open.

**In the browser, nothing installed:** GitHub → **Code → Codespaces → Create codespace**; MASSAR starts by itself
(Ports tab → globe icon; set the port to *Public* to share).

---

## Hosting (current setup: Render + Turso, both free)
Render's free plan sleeps when idle and wipes its disk, so the data lives in **Turso**.

- **Render** — service `massar`, deployed from `meryrahou/massar-farah` (`render.yaml`); every push to `main` redeploys.
- **Turso** — database `massar-meryrahou` (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` in Render → Environment).
  Pasted values are cleaned automatically (spaces, line breaks, quotes).
- **Sunday summary** — `.github/workflows/weekly-summary.yml` wakes the site every Sunday 08:00 (Algiers) and sends
  the weekly summary (at most once per week). Needs GitHub secrets `MASSAR_URL` and `CRON_SECRET`
  (the latter copied from Render → Environment). Can be run manually from the **Actions** tab.

To set it up from scratch: create a Turso database + token → Render **New → Blueprint** → this repo → fill in the
requested values → add the two GitHub secrets.

---

## Email — currently **off**
With no email service configured, nothing is sent: every message is kept in **Console → Sent emails**, the
weekly summary still appears in the bell, and screens that would rely on email adapt (set passwords directly,
"forgot password" shows the admin contact, invoices are downloadable).

To turn email on later, set **one** of these in Render → Environment (or `.env` locally):
- **Brevo** (free, 300/day; required on Render's free plan, which blocks SMTP): `BREVO_API_KEY` + `MAIL_FROM`
  (= the sender address verified in Brevo).
- **SMTP** (own mail server / Gmail app password; works locally or on paid hosting): `SMTP_HOST`, `SMTP_PORT`,
  `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`.

Email wording (AR/FR/EN) is in `server/emails/templates.js`.

---

## Configuration (`.env` locally, Render → Environment when hosted)
| Setting | Purpose |
|---|---|
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `SUPERADMIN_LANG` | platform admin (created on first start) |
| `PLATFORM_ADMIN_EMAIL` | receives "new request" notices; shown as the contact for password help |
| `PAYMENT_CCP_ACCOUNT`, `PAYMENT_CCP_HOLDER`, `PAYMENT_CHEQUE_PAYEE`, `PAYMENT_CONFIRM_EMAIL` | payment instructions (site, emails, invoice) |
| `PRICE_1Y`, `PRICE_2Y` | plan prices in DA (default 180 000 / 320 000) |
| `INVOICE_ISSUER_*`, `INVOICE_VAT_RATE` | company details and VAT on the proforma invoice (empty lines are left out) |
| `DEMO_ENABLED`, `DEMO_EMAIL`, `DEMO_PASSWORD` | demo institution and its button on the home page |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | cloud database (hosting); without them a local SQLite file is used |
| `BREVO_API_KEY` / `SMTP_*`, `MAIL_FROM` | email (see above) |
| `CRON_SECRET`, `DIGEST_CRON`, `DIGEST_TZ` | weekly summary trigger and schedule |
| `APP_URL` | public address used in links (automatic on Render and with the launcher) |

**Still placeholders:** the CCP account number, invoice company details (RC, NIF, NIS, AI, address) and VAT.

---

## Project layout
```
server/              Express API
  index.js           app, security headers, CSRF origin check, weekly-summary trigger
  db.js              schema + two engines: local SQLite file, or Turso (libsql) when configured
  auth.js            scrypt passwords, sessions, tokens, role permissions
  lifecycle.js       deterministic due-date engine
  routes/            public (auth, requests, invoices) · app (institution) · admin (platform console)
  invoice.js         bilingual proforma invoice PDF (font: Amiri, OFL)
  digest.js          weekly summary · push.js desktop notifications · mailer.js email
  emails/templates.js  ← email wording
public/              the interface (same design as the original mockup)
  js/i18n.js         all UI text in AR / FR / EN
scripts/launch.js    one-command launcher (run.command / share.command)
render.yaml          Render blueprint
```
