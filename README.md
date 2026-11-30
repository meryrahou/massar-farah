# MASSAR — منصة مسار

Records-retention governance (TGDA) for Algerian institutions: org structure → retention rules →
metadata-only record cards → automatic due dates → approval workflow → immutable audit log → reports.
No documents are ever uploaded or stored.

## Run it

Requires **Node.js 22.13+** (uses the built-in `node:sqlite`, no native modules).

```bash
cd massar
npm install
cp .env.example .env        # then edit it (see below)
npm run seed:demo           # optional: demo institution with sample data
npm start                   # http://localhost:3000
```

On first start a **platform super-admin** is created from `SUPERADMIN_EMAIL`. If `SUPERADMIN_PASSWORD`
is empty, a one-time "set password" link is printed in the server log.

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

## Email

Set `SMTP_*` in `.env`. Without SMTP (development), nothing is sent: messages are logged and kept in
**Console → Sent emails**, where they can be previewed.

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
