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
21. [ ] Open decision for the owner: optional AI assistance (doc: «ممكن / يمكن دمج»). *(Excel import of the TGDA: decided and done in round 4, #37.)*

## Round 3 (sharing, hosting, polish)
22. [x] Users: platform admin manages users of any institution; "Set password" everywhere (works without email)
23. [x] Bell: role-aware (platform admin sees requests/subscriptions/failed emails), no data across sessions, auto-refresh
24. [x] Launcher, share link (Cloudflare tunnel), GitHub Codespaces config
25. [x] Proforma invoice PDF (AR + FR/EN): attached to emails, downloadable from console, Le Kiosque and the request confirmation (signed link)
26. [x] Demo reset; Arabic default for the platform admin
27. [x] Free hosting: Render + Turso (libsql replica), Sunday summary via GitHub Actions, at most once per week
28. [x] Fixes found in production: pasted-token crash, Turso upper-casing a column name ('plan'), Sunday period
29. [x] Email: Brevo/SMTP support; currently OFF — every screen adapts (direct passwords, admin contact, invoice download)
30. [~] CCP account: set in Console → Kiosk & offers → Payment details. Email: live since 4 Dec 2026 through the
    platform's Gmail (relay, #66). Still to provide: invoice company details (RC, NIF, NIS, AI, address) and VAT —
    left as is for now at the owner's request

## Round 4 (owner's review, 3 Dec 2026)
31. [x] Translation audit: no term left in another language or transliterated (Le Kiosque → الكشك / The Kiosk, Le guide pratique → الدليل التطبيقي / Practical Guide, TGDA, CCP…); rendered pages scanned in AR/FR/EN
32. [x] References: Law 88-09, Circular 37 + annex, Presidential Decree 21-121 open their PDF; ISO 15489 / 30300 open a definition (owner's texts added in round 7, #67); also inside the practical guide
33. [x] «مخطط التصنيف» / Plan de classement / Classification scheme everywhere; directions blue, services green, tree view
34. [x] Practical guide: 3 steps (plan de classement → rubriques du tableau de gestion → enregistrement du tableau)
35. [x] Dashboard: «مسار حياة الوثيقة» / Cycle de vie du document (nothing else changed)
36. [x] Schedule access: archivists + first responsible see all; each direction/service only its part (server-enforced)
37. [x] Excel: import (CNAC format tested: 29 plan elements, 116 rules, all linked) and generation; AI mention updated
38. [x] Lifecycle page: upload-ban banner removed
39. [x] ISO 15489 / ISO 30300 definition texts (received 4 Dec 2026; AR original, FR/EN translations)

## Round 5 — visual review & notifications (4 Dec 2026)
40. [x] Visual review of every page (AR/FR/EN, light/dark, pop-up forms) with automated checks (overflow, clipped
    text, control heights, dark-mode contrast): one-line page buttons, aligned form fields, file codes and badges
    never split, consistent filter heights, sidebar badge, placeholders with ellipsis, “formules du Kiosque”
41. [x] No “notifications blocked” warning at every login (silent sync; the status stays in Settings)
42. [x] Long lists and tables show 20 rows, then “show more” / “show all” (lifecycle, classification table and
    history, TGDA table and rule log, approval queue, dashboard alerts, report); print and PDF always complete
43. [x] Hosted demo reloads itself once when `demo-data.js` changes (`VERSION`); HTML/JS/CSS revalidated on every
    visit so deploys are visible at once
44. [x] Notifications rebuilt: Deadlines / Activity tabs, status filter chips, “show card” and “approve” actions,
    badge counts only what is new, “mark all as read”, ring on arrival, relative times; every item opens the
    exact card (scrolls to it past a “show more” cut and highlights it); platform-admin bell jumps to the request
    or institution; `#/lifecycle/card/<id>` links (push notifications, pasted URLs)
45. [x] Approving a card notifies its author, the archive director and the archivists
46. [x] Fix: the dashboard no longer resets the bell badge to the total

## Round 6 — navigation & approval workflow (4 Dec 2026)
47. [x] Search opens the exact item (card, rule, classification element, legal text, glossary term); results
    grouped and highlighted; ↑ ↓ Enter Esc; Ctrl/⌘ + K
48. [x] Clickable dashboard: counters, lifecycle bars and total open the filtered lifecycle list; alerts open the card
49. [x] Lifecycle list: sortable columns, phase and disposition filters, filter chips, “x of N”, no-match state
50. [x] Card detail panel: lifecycle steps and formula, approval record, rule / unit links, author, full history
    (audit entries now carry the card id), edit / approve / delete / copy link by permission, scope enforced (403)
51. [x] Batch approval: select due cards (or all, per disposition), one record reference (PV), grouped confirmation,
    skipped cards reported, one audit entry per card + batch entry, one notification per person
52. [x] Audit trail filters: text, user, category, date range, count, “load more” and CSV export follow the filters,
    rows open their card
53. [x] Getting-started checklist for new institutions (scheme → correspondents → rules → linking → first card → team),
    live progress, hide / show again from the guide
54. [x] Every feature tested end to end in a browser (AR/FR/EN, light/dark, roles and scopes), re-tested for
    regressions, and verified on the live site
55. [x] README rewritten (live link, screenshots, features), CHANGELOG added
56. [x] Platform admin login follows `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` on every start (changing them on Render
    used to have no effect)
57. [x] Demo button: its own login allowance (300 / 15 min per address); password login unchanged (20 / 15 min)
58. [x] Automated tests: `npm test` (API + engine, 17) and `npm run test:e2e` (browser, 9), GitHub Actions on every push

## Round 7 — editable Kiosk (4 Dec 2026)
59. [x] Console → Offers: add / edit / reorder / hide / remove / restore offers (AR/FR/EN names, badge, features;
    months; price; highlighted), live preview, usage per offer; at least one offer stays on sale
60. [x] Clients unaffected: requests and subscriptions keep a snapshot of price, duration and name; activation uses the
    quoted terms; removed offers are retired (history) or deleted when never requested
61. [x] Payment details editable in the console (CCP, cheque, proof email, bank transfer, note)
62. [x] Migration of older databases (plan constraint removed, snapshots filled in); tests: API 24, browser 10
63. [x] Platform admin: Kiosk & offers page in the sidebar (navbar Kiosk button opens it), Settings page (profile,
    language, theme, password); Render login values apply only when they change
64. [x] Public point of contact (email + phone) editable in Settings and shown on the site, emails and invoice; the
    private notification address is never displayed
65. [x] Show / hide password on every password field; tests: API 26, browser 11
66. [x] Email through the platform's Gmail (Google Apps Script relay) — Brevo put the new account under review;
    relay script + secret, priority over Brevo, tests with the real script (API tests: 33). Live and verified by the
    owner on 4 Dec 2026 (activation request, invitations, password links)
67. [x] ISO 15489 and ISO 30300 definitions (owner's text, with FR/EN translations): summary on the card, full text
    and the standard's parts in the definition window; searchable

## Still open
- Invoice company details (RC, NIF, NIS, AI, address) and VAT — left as is for now (#30)
- Platform contact phone number: to fill in Settings → Platform contact
- Open decision: optional AI assistance (#21)
- Cards approved or edited before 4 Dec 2026 are matched to their history by reference code; if such a code was
  renamed earlier, those older entries do not appear in the card panel
