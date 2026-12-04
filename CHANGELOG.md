# Changelog

All notable changes to MASSAR, newest first. Live: https://massar-f94f.onrender.com ·
Requirements and work rounds: [`PLAN.md`](PLAN.md).

## 2026-12-04 — Email through your own Gmail

### Added
- **Gmail relay**: emails can be sent by the platform's own Gmail account through a small Google Apps Script web app
  (`docs/gmail-relay.gs`) — free, no third-party account review, about 100 recipients a day, works on Render's free
  plan (HTTPS). Settings: `GMAIL_SCRIPT_URL`, `GMAIL_SCRIPT_SECRET`; used first when set. A shared secret protects the
  relay; the daily Gmail limit and a wrong secret are reported in Console → Sent emails.
- Replies to MASSAR emails go to the public contact address.
- Email is **live** on the hosted platform through the Gmail relay (verified end to end: activation request with its
  proforma invoice, platform-admin notice, invitations and password links).
- **ISO 15489 and ISO 30300 definitions** (provided by the owner in Arabic, translated to French and English): a summary
  on the reference card, the full text with the list of the standard's parts in the definition window; the global
  search also finds words inside the definitions.

## 2026-12-04 — Platform admin pages, contact, password visibility

### Added
- Platform admin sidebar: **Kiosk & offers** is its own page (no longer a console tab), and the navbar Kiosk button
  opens it; new **Settings** page (name, title, language, theme, password, public contact).
- **Point of contact** (email + phone), editable in Settings, shown in the home page footer, the password help, every
  institution's Kiosk, the Practical Guide, the email footers and (phone) the proforma invoice. Default
  `massarrr2026@gmail.com`.
- Show / hide button on every password field.

### Changed
- `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` apply when they change on Render; a password changed in Settings is kept
  across restarts.
- The private `PLATFORM_ADMIN_EMAIL` is never shown on the site (password help and the payment-proof fallback now use
  the public contact).

## 2026-12-04 — Editable Kiosk offers

### Added
- **Console → Offers**: the platform admin adds, edits, reorders, hides, removes and restores the Kiosk offers (names,
  badge and features in AR/FR/EN, duration in months, price, highlighted or not), with a live preview of the card and
  the number of subscribed institutions and pending requests for each offer.
- **Payment details** edited in the console (CCP, holder, cheque payee, proof email, optional bank transfer and note);
  shown in the Kiosk, the request email and the proforma invoice.
- The Kiosk, the home page, the activation form and the console all follow the published offers.

### Changed
- Requests and subscriptions keep a **snapshot** of the offer (price, duration, name): editing or removing an offer
  never changes a client's subscription, a pending request or its proforma invoice. The console's request list now
  shows the price quoted to the client (it used to show today's price).
- A removed offer that was requested at least once is retired (kept for history, can be restored); one never requested
  is deleted. At least one offer always stays on sale.
- `PRICE_1Y` / `PRICE_2Y` only set the prices of the two original offers when a database is created.
- Database: the plan columns no longer accept only `1y` / `2y` (one-time migration, rows and ids kept; snapshots filled
  in for existing requests and subscriptions).

## 2026-12-04 — Navigation, approval workflow, notifications

### Added
- **Automated tests** — `npm test` (17 API and engine tests against a real server on a throw-away database) and
  `npm run test:e2e` (9 browser tests with Playwright); both run on GitHub Actions on every push.
- The demo button has its own login allowance (300 per 15 minutes per address), so a class or a meeting on one
  network can all open the demo; the password login keeps its strict limit (20 per 15 minutes).
- **Card detail panel** — opens from any card (lifecycle list, approval queue, dashboard, search, notifications,
  `#/lifecycle/card/<id>` links): lifecycle steps and formula, final approval record, rule and producing unit
  (each opens its row), location, author, full history from the audit trail; approve / edit / delete / copy link
  according to permissions. `GET /api/app/cards/:id`.
- **Batch approval** — select several due cards (or all due cards, per disposition) and approve them under one
  official record (PV); grouped confirmation, warning when dispositions differ, skipped cards reported.
  `POST /api/app/workflow/approve-batch`.
- **Audit trail filters** — text, user, category, date range, count; “load more” and CSV export follow the filters;
  rows open the card they concern. `GET /api/app/audit` filters + `GET /api/app/audit/facets`.
- **Getting-started checklist** on the dashboard of a new institution (scheme → correspondents → rules → linking →
  first card → team), with live progress; can be hidden and shown again from the Practical Guide.
- **Search opens the exact item** — cards, rules, classification elements, legal texts, glossary terms; grouped,
  highlighted results; keyboard navigation; Ctrl/⌘ + K.
- **Clickable dashboard** — counters, lifecycle bars and total open the filtered lifecycle list.
- **Lifecycle list** — sortable columns, phase and disposition filters, removable filter chips, “x of N”.
- **Notifications** — Deadlines / Activity tabs, status chips, “show card” and “approve” actions, “new” dots,
  mark all as read, ring on arrival, relative times; approving a card notifies its author, the archive director
  and the archivists; the platform-admin bell jumps to the request or institution.
- **“Show more”** on long lists and tables (20 at a time, “show all”); print and PDF stay complete.

### Changed
- The bell badge counts only what is new since the last look.
- Hosted demo reloads itself once when `server/demo-data.js` changes (`VERSION`).
- HTML / JS / CSS are revalidated on every visit, so a deploy is visible immediately.
- Card audit entries record the card id (history survives a change of reference code).
- README rewritten with screenshots; this changelog added.

### Fixed
- Changing `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` (e.g. in Render → Environment) now updates the platform
  admin's login on the next start; before, they were only read when the account was first created.
- Visual review (AR/FR/EN, light/dark): page buttons on one line, aligned form fields, file codes and badges
  never split, consistent filter heights, sidebar badge, header width in French, placeholders with ellipsis,
  dark-mode icon rings.
- No “notifications blocked” warning at every login.
- The dashboard no longer resets the bell badge to the total.

## 2026-12-03 — Owner review
- Translation audit: no term left in another language or transliterated (Le Kiosque → الكشك / The Kiosk, …).
- «مخطط التصنيف» / plan de classement / classification scheme everywhere; directions blue, services green, tree view.
- Legal references open their PDF (Law 88-09, Circular 37 + annex, Decree 21-121); ISO 15489 / 30300 definitions.
- Practical guide in three steps; «مسار حياة الوثيقة» on the dashboard.
- Schedule access by role: archivists and first responsible see everything, each direction / service its own part.
- Excel import (CNAC format: 29 plan elements, 116 rules, all linked) and Excel generation of the schedule.
- Realistic, much larger demo institution (22 elements, 40 rules, 107 cards, a demo team for each role).
- Dropdowns styled the same in every browser.

## 2026-11-30 — First release
- Full platform: multi-tenant institutions, classification scheme, retention schedule, metadata-only record cards,
  deterministic due-date engine, approval workflow, tamper-proof audit log, reports (CSV / PDF / print).
- Accounts and roles, activation requests, platform console, subscriptions with read-only mode when expired.
- Weekly summary (email, desktop push, in-app); Arabic / French / English; light / dark theme.
- Proforma invoice PDF (Arabic + French/English), demo reset, share mode, one-command launcher, Codespaces.
- Free hosting on Render + Turso, Sunday summary via GitHub Actions; email via Brevo or SMTP, or off.
