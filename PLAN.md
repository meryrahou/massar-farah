# MASSAR — from HTML mockup to working product

## Understanding
MASSAR (مسار) is a multi-tenant SaaS for Algerian institutions to manage their
TGDA (جداول تسيير وثائق النشاط): org structure → retention rules → metadata-only
tracking cards → automatic due-date computation → approval workflow → audit log →
reports. No documents are ever uploaded. Paid access (1 year / 2 years) via
Le Kiosque, activated after payment (CCP / cheque / bank transfer).

## Architecture
- **Backend**: Node.js + Express, built-in `node:sqlite` (zero native deps, one file DB).
- **Auth**: scrypt password hashing, httpOnly session cookies stored in DB, rate-limited login,
  password set/reset via emailed one-time tokens.
- **Tenancy**: every row carries `institution_id`; every query is scoped by the session.
- **Roles**: `superadmin` (platform owner) · `admin` (institution archive director) ·
  `supervisor` · `approver` · `correspondent` (scoped to one unit) · `viewer`.
- **Email**: nodemailer (SMTP from `.env`); without SMTP, emails are logged + kept in an outbox table.
  Templates in `server/emails/templates.js` (content to be finalised by the owner).
- **Weekly digest**: node-cron, Sunday 08:00 Africa/Algiers → email + desktop push (Web Push/VAPID) + in-app.
- **Frontend**: the existing design (Tailwind CDN + Font Awesome + Cairo/Inter), split into
  modules, all text via a full AR/FR/EN dictionary, data via JSON API. PDF via html2canvas (native text rendering) + jsPDF.

## Task list
1. [x] Scaffold project, package.json, .env.example
2. [x] DB schema + migrations + seed (superadmin + optional demo institution)
3. [x] Auth: login/logout/me, set-password & forgot-password tokens, sessions, roles
4. [x] Activation request flow: landing form → DB → email to requester (CCP/cheque instructions) + notify platform admin
5. [x] Super-admin console: requests, mark paid, create institution + admin (invite email), extend subscription, email outbox
6. [x] Institution API: units (CRUD + **delete**), structure history, TGDA rules (CRUD, new fields), rule log, cards (CRUD), workflow approve, audit log, search, reports, users, subscription, notifications
7. [x] Read-only enforcement server-side when subscription expired
8. [x] Weekly digest (email + Web Push + in-app) + "send now" button
9. [x] Frontend shell: real logo from logo.png, navbar (search only after login), 3 languages
10. [x] Landing: login + activation request tabs, Kiosque card with offers inline
11. [x] Dashboard: remove pressure indicator, remove "معالجة في سير العمل" buttons, bell dropdown = near-end/due/overdue alerts
12. [x] Structure page: delete unit; logs kept below
13. [x] TGDA table in the official two-row-header format (table.jpg)
14. [x] Reports: CSV + PDF export
15. [x] Remove Cartographie page; Kiosque as its own page (removed from Settings)
16. [x] Settings: institution info, users & roles management, language, notification preferences
17. [x] End-to-end test of every flow; README

## Round 2 (after owner review)
18. [x] Trilingual audit: all UI keys exist in AR/FR/EN; added specific error messages, translated tab title, console email statuses, platform-admin email in the admin's language
19. [x] Dark / light / system theme (header toggle + Settings); prints and PDF exports always use the light official layout
20. [x] Requirements from the design documents that were missing:
    - search also covers legal references and glossary terms
    - glossary: «الوحدة الأرشيفية» and «الهيكل التنظيمي»
    - unit merge (دمج), recorded in the structure history
    - in-app renewal reminder (≤ 60 days before expiry) for the institution admin
    - operations report (audit log export, CSV)
21. [ ] Open decisions for the owner: optional AI assistance (doc: «ممكن / يمكن دمج»); Excel template import of TGDA (doc 1 allows, doc 2 forbids)

## Round 3 (sharing, hosting, polish)
22. [x] Users: platform admin manages users of any institution; "Set password" everywhere (works without email)
23. [x] Bell: role-aware (platform admin sees requests/subscriptions/failed emails), no data across sessions, auto-refresh
24. [x] Launcher, share link (Cloudflare tunnel), GitHub Codespaces config
25. [x] Proforma invoice PDF (AR + FR/EN): attached to emails, downloadable from console, Le Kiosque and the request confirmation (signed link)
26. [x] Demo reset; Arabic default for the platform admin
27. [x] Free hosting: Render + Turso (libsql replica), Sunday summary via GitHub Actions, at most once per week
28. [x] Fixes found in production: pasted-token crash, Turso upper-casing a column name ('plan'), Sunday period
29. [x] Email: Brevo/SMTP support; currently OFF — every screen adapts (direct passwords, admin contact, invoice download)
30. [ ] Owner to provide: CCP account, invoice company details, VAT; email service (Brevo) in her name when ready

## Round 4 (owner's review, 3 Dec 2026)
31. [x] Translation audit: no term left in another language or transliterated (Le Kiosque → الكشك / The Kiosk, Le guide pratique → الدليل التطبيقي / Practical Guide, TGDA, CCP…); rendered pages scanned in AR/FR/EN
32. [x] References: Law 88-09, Circular 37 + annex, Presidential Decree 21-121 open their PDF; ISO 15489 / 30300 open a definition (owner will send final texts); also inside the practical guide
33. [x] «مخطط التصنيف» / Plan de classement / Classification scheme everywhere; directions blue, services green, tree view
34. [x] Practical guide: 3 steps (plan de classement → rubriques du tableau de gestion → enregistrement du tableau)
35. [x] Dashboard: «مسار حياة الوثيقة» / Cycle de vie du document (nothing else changed)
36. [x] Schedule access: archivists + first responsible see all; each direction/service only its part (server-enforced)
37. [x] Excel: import (CNAC format tested: 29 plan elements, 116 rules, all linked) and generation; AI mention updated
38. [x] Lifecycle page: upload-ban banner removed
39. [ ] Owner to send: ISO 15489 / ISO 30300 definition texts
