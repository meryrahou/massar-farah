<p align="center">
  <img src="public/assets/logo-full.png" alt="MASSAR" height="72" />
</p>

<h1 align="center">MASSAR — منصة مسار</h1>

<p align="center">
  <strong>Records-retention governance for Algerian institutions</strong><br />
  Classification scheme → retention schedule (TGDA) → record cards → automatic due dates → approval → audit trail
</p>

<p align="center">
  <a href="https://massar-f94f.onrender.com"><img alt="Live demo" src="https://img.shields.io/badge/live%20demo-massar--f94f.onrender.com-168486?style=for-the-badge" /></a>
</p>
<p align="center">
  <img alt="Node.js 22.13+" src="https://img.shields.io/badge/node-%E2%89%A522.13-339933?logo=node.js&logoColor=white" />
  <img alt="Express" src="https://img.shields.io/badge/express-4-000000?logo=express&logoColor=white" />
  <img alt="SQLite / Turso" src="https://img.shields.io/badge/database-SQLite%20%7C%20Turso-0F4C81?logo=sqlite&logoColor=white" />
  <img alt="Arabic · French · English" src="https://img.shields.io/badge/languages-AR%20%C2%B7%20FR%20%C2%B7%20EN-1FA3A6" />
  <img alt="Hosted on Render" src="https://img.shields.io/badge/hosted%20on-Render-46E3B7?logo=render&logoColor=white" />
  <a href="https://github.com/meryrahou/massar-farah/actions/workflows/tests.yml"><img alt="Tests" src="https://github.com/meryrahou/massar-farah/actions/workflows/tests.yml/badge.svg" /></a>
</p>

---

**MASSAR** helps an institution's archive service apply its **retention schedule** (*TGDA — جداول تسيير
وثائق النشاط*, *tableaux de gestion des documents d'activité*) as Algerian law requires (Law 88-09,
Circular 37, Decree 21-121). Each file is described by a **metadata-only record card**; MASSAR computes
when it moves to intermediate storage and when its final disposition is due (destruction, sampling or
permanent retention), alerts the right people, and records every approval in a tamper-proof audit trail.

> **Documents themselves are never uploaded or stored** — only their description.

### ▶ Try it
**https://massar-f94f.onrender.com** → **«معاينة الفضاء المؤسساتي التجريبي» / “Explore the demo workspace”**.
The demo is a fictional public institution with a 22-element classification scheme, 40 retention rules based
on a real Algerian schedule, and 107 record cards in every status.
*(Free hosting: the first visit after ~15 minutes of inactivity takes up to a minute to wake up.)*

---

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-landing-ar.png" alt="Home page (Arabic)" /><br /><sub><b>Home page</b> — sign in, activation request, plans</sub></td>
    <td width="50%"><img src="docs/screenshots/02-dashboard-fr.png" alt="Dashboard (French)" /><br /><sub><b>Dashboard</b> — every counter and bar opens the matching cards</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/05-card-panel-ar.png" alt="Card detail panel (Arabic)" /><br /><sub><b>Card panel</b> — lifecycle steps, rule, unit, approval, full history</sub></td>
    <td><img src="docs/screenshots/04-lifecycle-filters-fr.png" alt="Lifecycle list (French)" /><br /><sub><b>Record cards</b> — sortable columns, phase / disposition filters</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/06-notifications-ar.png" alt="Notifications (Arabic)" /><br /><sub><b>Notifications</b> — deadlines and activity, each opens its card</sub></td>
    <td><img src="docs/screenshots/08-batch-approval-en.png" alt="Batch approval (English)" /><br /><sub><b>Batch approval</b> — several cards under one official record</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/07-search-ar.png" alt="Search (Arabic)" /><br /><sub><b>Search</b> (Ctrl/⌘ + K) — opens the exact card, rule or element</sub></td>
    <td><img src="docs/screenshots/03-dashboard-dark-en.png" alt="Dark theme (English)" /><br /><sub><b>Dark theme</b> — light / dark / system</sub></td>
  </tr>
</table>

---

## Features

**Retention schedule**
- **Classification scheme** (*مخطط التصنيف* / *plan de classement*): directions and their services as a tree,
  correspondents, merges, history kept without breaking links to existing records.
- **Retention rules** in the official two-level TGDA layout: manual entry, **Excel import** (each rule attached to
  its classification element by code), **Excel generation** and PDF export; every change is logged with its reason.
- **Scoped access:** archivists and the institution's first responsible see the whole schedule; each direction or
  service sees only its own part (a direction sees its services). Enforced on the server.

**Record cards & deadlines**
- Deterministic engine: *closing year + current period = transfer to intermediate*, *+ intermediate period = final due year*.
- Lifecycle list with **sortable columns**, filters (status, phase, disposition, unit, text) shown as removable chips.
- **Card detail panel**: lifecycle steps, formula, rule, producing unit, location, author, approval record and the
  card's full history; edit / approve / delete / copy link from the panel.
- **Dashboard**: counters (in retention, approaching, due, overdue) and the five lifecycle phases — each opens the
  filtered list; alerts open their card.

**Approval & traceability**
- **Approval queue** for the first responsible; **batch approval** of several due cards under one official record
  (*محضر* / PV), grouped by disposition, cards that cannot be approved are skipped and reported.
- **Tamper-proof audit trail** of every operation, with filters (text, user, category, dates), CSV export, and rows
  that open the card they concern.
- **Notifications**: a bell with *Deadlines* (overdue / due / approaching, “show card” and “approve” actions) and
  *Activity* (approvals, weekly summary); the badge counts only what is new. Weekly summary every Sunday by email,
  desktop push and in-app.

**Everyday use**
- **Global search** (Ctrl/⌘ + K) across cards, rules, classification elements, legal texts and glossary terms;
  keyboard navigation; each result opens the exact item, scrolled into view and highlighted.
- **Getting-started checklist** for a new institution (scheme → correspondents → rules → linking → first card → team).
- Practical guide, glossary and legal references (Law 88-09, Circular 37 + annex, Decree 21-121 as PDF; ISO 15489 / 30300).
- Official reports: due-dates statement (print, PDF, CSV) and operations report.
- **Arabic, French and English** throughout (RTL/LTR), light / dark / system theme.

**Platform**
- Multi-tenant: every row carries `institution_id`; every query is scoped to the signed-in user's institution.
- Paid access through *Le Kiosque*: activation request → **proforma invoice PDF** (Arabic + French/English)
  → payment (CCP / cheque / transfer) → activation by the platform admin. An expired subscription makes the workspace read-only.
- **Editable offers** (Console → Offers): the platform admin adds, edits, reorders, hides and removes the Kiosk offers —
  names, badge and features in AR/FR/EN, duration in months, price — with a live preview, and edits the payment details.
  **Clients are never affected:** each request and subscription keeps a snapshot of the price, duration and name it was
  made with; a removed offer stays in the history of those who bought it (an offer never requested is simply deleted).
- Platform admin sidebar: **Console** (requests, institutions, subscriptions, users of any institution, sent emails, demo
  reset), **Kiosk & offers** (also opened by the navbar Kiosk button), references, guide, and **Settings** (profile,
  language, theme, password, public contact email and phone).
- **Point of contact** (email + phone) shown in the home page footer, the password help, every Kiosk, the guide, emails
  and the invoice.
- Every password field has a show / hide button.

---

## Accounts

| Who | How to log in |
|---|---|
| **Demo institution** | the demo button on the home page, or `demo@massar.dz` / `DEMO_PASSWORD` |
| **Demo team** (same `DEMO_PASSWORD`) | `archiviste@` (archivist) · `dg@` (first responsible) · `rh@` (HR, sees only series 4) · `finances@` (series 2) · `courrier@` (mail service 1.2) · `consultation@` (read-only, series 5) — all `@massar.dz` |
| **Platform admin** (owner) | `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` — on Render: *massar → Environment*. Applied when they change there; a password changed in **Settings** is kept across restarts |
| **Institution users** | created by the platform admin (*Console → Institutions → Users*) or by an institution admin (*Settings → Users*), with **Set password** |

Passwords are stored only as scrypt hashes — nobody can read them back; use **Set password** to issue a new one.

### Roles
| Role | Can |
|---|---|
| `superadmin` | Console: activation/renewal requests, institutions, subscriptions, users of any institution, sent emails, demo reset |
| `admin` | Archive director: everything in their institution, users & roles, renewal requests, approvals |
| `supervisor` | Archivist: classification scheme, retention rules, record cards; whole schedule |
| `approver` | Institution's first responsible: whole schedule; approves destruction / transfer when due (one by one or in batch) |
| `correspondent` | Sees and enters cards and rules of **their classification element and the elements beneath it** |
| `viewer` | Read-only, limited to their classification element (none assigned → nothing) |

---

## How an institution joins
1. A visitor sends **طلب تفعيل مؤسسة** (activation request) on the home page and downloads the **proforma invoice**
   straight from the confirmation window.
2. They pay (CCP / cheque / transfer) and send the proof to the payment address.
3. In **Console → Requests**: *Payment received* → **Create account / activate** → set the new admin's password
   (or, when email is enabled, they receive a set-password link).
4. The new admin follows the **getting-started checklist** on their dashboard.
5. Renewals are requested from **Le Kiosque**; same flow.

---

## Run it on your computer
Requires **Node.js 22.13+** (https://nodejs.org).

| | |
|---|---|
| macOS / Linux | double-click **`run.command`** |
| Windows | double-click **`run.bat`** |
| any terminal | `npm run launch` |

First run: installs dependencies, creates `.env` with generated passwords, creates the demo institution, picks a free
port, opens the browser and prints the logins. Options: `--reset` (wipe local data), `--no-demo`, `--no-open`.

**Share a temporary public link from your computer:** **`share.command`** / **`share.bat`** (or `npm run share`) —
prints a `https://….trycloudflare.com` link that works while the window is open.

**In the browser, nothing installed:** GitHub → **Code → Codespaces → Create codespace**; MASSAR starts by itself
(Ports tab → globe icon; set the port to *Public* to share).

---

## Tests
| Command | What it checks | Time |
|---|---|---|
| `npm test` | due-date engine, logins and rate limits, roles and scopes, card history, batch approval, audit filters, search, setup checklist, platform-admin settings, demo auto-reload, Kiosk offers (clients keep their terms), migration of older databases — against a real server | ~8 s |
| `npm run test:e2e` | the interface in a real browser: every page in AR/FR/EN, search → card, dashboard → filtered list, sorting, “show more”, notifications, card panel edits, batch approval, audit filters, getting-started checklist, managing offers | ~25 s |
| `npm run test:all` | both | |

Each run starts its own MASSAR server on a throw-away database with fresh demo data — your `.env` and your data are
never used. Browser tests need Chromium once: `npx playwright install chromium`. Both suites run on GitHub Actions on
every push (`.github/workflows/tests.yml`); when a browser test fails, its screenshots and trace are attached to the run.

---

## Hosting (Render + Turso, both free)
Live at **https://massar-f94f.onrender.com**. Render's free plan sleeps when idle and wipes its disk, so the data lives in **Turso**.

- **Email** — Gmail relay (`GMAIL_SCRIPT_URL`, `GMAIL_SCRIPT_SECRET`, Google Apps Script `MASSAR relay` in the
  platform's Gmail account); see *Email* below.
- **Render** — service `massar`, deployed from `meryrahou/massar-farah` (`render.yaml`); every push to `main` redeploys
  (about a minute). Pages, scripts and styles are revalidated on every visit, so a deploy is visible immediately.
- **Turso** — database `massar-meryrahou` (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` in Render → Environment).
  Pasted values are cleaned automatically (spaces, line breaks, quotes).
- **Demo content** — `server/demo-data.js`. When its `VERSION` changes, the hosted demo reloads itself once on the
  next start (other institutions are untouched); **Console → Reset demo** does it by hand.
- **Sunday summary** — `.github/workflows/weekly-summary.yml` wakes the site every Sunday 08:00 (Algiers) and sends the
  weekly summary (at most once per week). Needs GitHub secrets `MASSAR_URL` and `CRON_SECRET` (the latter copied from
  Render → Environment). Can be run manually from the **Actions** tab.

To set it up from scratch: create a Turso database + token → Render **New → Blueprint** → this repo → fill in the
requested values → add the two GitHub secrets.

---

## Email
**Live setup:** emails are sent by the platform's Gmail through the Gmail relay below (about 100 recipients a
day). New-request notices go to `PLATFORM_ADMIN_EMAIL`; replies go to the public contact.

With no email service configured, nothing is sent: every message is kept in **Console → Sent emails**, the weekly
summary still appears in the bell, and screens that would rely on email adapt (set passwords directly, “forgot
password” shows the contact, invoices are downloadable). Every message — sent, failed (with the reason) or only
recorded — is listed in **Console → Sent emails**.

To turn email on, set **one** of these in Render → Environment (or `.env` locally); the first one set is used:
- **Gmail relay** (recommended without a domain; free, ~100 recipients a day, no third-party review): emails are sent
  by your own Gmail account through a small Google Apps Script, over HTTPS (Render's free plan blocks SMTP).
  1. Signed in to the sending Gmail: <https://script.google.com> → *New project* → paste
     [`docs/gmail-relay.gs`](docs/gmail-relay.gs) → put a long random secret in `SECRET` → save.
  2. Run `testRelay` once (allow the permissions) — you receive a test email.
  3. *Deploy → New deployment → Web app* — *Execute as: Me*, *Who has access: Anyone* → copy the web app URL.
  4. Render → Environment: `GMAIL_SCRIPT_URL` = that URL, `GMAIL_SCRIPT_SECRET` = the same secret,
     `MAIL_FROM` = `MASSAR <your.address@gmail.com>` (the name shown as sender).
- **Brevo** (free, 300/day; needs Brevo's account approval): `BREVO_API_KEY` + `MAIL_FROM` (sender verified in Brevo).
- **SMTP** (own mail server; local or paid hosting): `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
  `SMTP_PASS`, `MAIL_FROM`.

Replies to MASSAR emails go to the public contact (Settings → Platform contact). With a domain of your own, a service
such as Brevo or Resend with the domain authenticated gives the best delivery.

Email wording (AR/FR/EN) is in `server/emails/templates.js`.

---

## Configuration (`.env` locally, Render → Environment when hosted)
| Setting | Purpose |
|---|---|
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`, `SUPERADMIN_LANG` | platform admin login — applied when changed in Render → Environment (the service restarts); a password changed in the platform admin's Settings is kept until the Render value changes again |
| `PLATFORM_ADMIN_EMAIL` | private address that receives “new request” notices — never shown on the site |
| `PLATFORM_CONTACT_EMAIL`, `PLATFORM_CONTACT_PHONE` | default public contact (default `massarrr2026@gmail.com`); once saved in the platform admin's **Settings → Platform contact**, those values are used |
| `PAYMENT_CCP_ACCOUNT`, `PAYMENT_CCP_HOLDER`, `PAYMENT_CHEQUE_PAYEE`, `PAYMENT_CONFIRM_EMAIL` | default payment instructions — once saved in **Console → Offers → Payment details**, those values are used instead |
| `PRICE_1Y`, `PRICE_2Y` | prices of the two original offers when the database is created (default 180 000 / 320 000); afterwards prices are edited in **Console → Offers** |
| `INVOICE_ISSUER_*`, `INVOICE_VAT_RATE` | company details and VAT on the proforma invoice (empty lines are left out) |
| `DEMO_ENABLED`, `DEMO_EMAIL`, `DEMO_PASSWORD` | demo institution and its button on the home page |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | cloud database (hosting); without them a local SQLite file is used |
| `GMAIL_SCRIPT_URL` + `GMAIL_SCRIPT_SECRET` / `BREVO_API_KEY` / `SMTP_*`, `MAIL_FROM` | email (see above) |
| `CRON_SECRET`, `DIGEST_CRON`, `DIGEST_TZ` | weekly summary trigger and schedule |
| `APP_URL` | public address used in links (automatic on Render and with the launcher) |

**Still placeholders:** the CCP account number (set it in Console → Offers → Payment details), invoice company details
(RC, NIF, NIS, AI, address) and VAT.

---

## Project layout
```
server/                Express API (Node.js, no build step)
  index.js             app, security headers, CSRF origin check, static files, weekly-summary trigger
  db.js                schema + two engines: local SQLite file (node:sqlite) or Turso (libsql)
  auth.js              scrypt passwords, sessions, tokens, role permissions
  lifecycle.js         deterministic due-date engine
  services.js          scoping (who sees what), enriched cards, alerts, audit, notifications
  offers.js            Kiosk offers, request / subscription snapshots, payment details
  routes/              public (auth, requests, invoices) · app (institution) · admin (platform console)
  invoice.js           bilingual proforma invoice PDF (font: Amiri, OFL)
  digest.js            weekly summary · push.js desktop notifications · mailer.js email
  emails/templates.js  email wording
  seed.js, demo-data.js  platform admin bootstrap, demo institution
public/                the interface (Tailwind, Font Awesome, Cairo/Inter)
  js/core.js           shell, routing, search, notifications, card links
  js/pages.js          dashboard, scheme, TGDA, lifecycle, card panel, workflow, audit, reports, settings
  js/excel.js          Excel import / generation   ·   js/admin.js platform console
  js/i18n.js           all interface text in AR / FR / EN
  docs/                legal texts (PDF)
test/                  npm test (API + engine) · test/e2e/ browser tests (Playwright)
scripts/launch.js      one-command launcher (run.command / share.command)
render.yaml            Render blueprint
docs/screenshots/      images used in this README
```

**Project history:** [`PLAN.md`](PLAN.md) (requirements and work rounds) · [`CHANGELOG.md`](CHANGELOG.md) (what changed, by date).
