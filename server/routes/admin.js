'use strict';
const express = require('express');
const { all, get, run, tx } = require('../db');
const A = require('../auth');
const { bad, str, email, oneOf, wrap, lang, HttpError } = require('../util');
const { subscriptionOf, audit } = require('../services');
const { sendMail } = require('../mailer');
const tpl = require('../emails/templates');
const { ORG_TYPES } = require('./public');
const { ROLE_LABEL } = require('./app');
const offers = require('../offers');

const router = express.Router();
router.use(A.requireAuth, A.requireSuperadmin);

const J = (k, p = {}) => JSON.stringify({ k, p });

function addMonths(isoDate, months) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** New subscription period starts today, or the day after the current one ends if still running. */
/**
 * `terms`: { plan, months, amount, plan_name } — the request's snapshot (activation) or the offer's current terms
 * (period added by hand). The subscription keeps them, so later changes to the offer never touch it.
 */
function addSubscription(institutionId, terms, paymentMethod, invoiceRef) {
  const cur = subscriptionOf(institutionId);
  const today = new Date().toISOString().slice(0, 10);
  let start = today;
  if (cur.active && cur.end_date >= today) {
    const d = new Date(`${cur.end_date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    start = d.toISOString().slice(0, 10);
  }
  const end = addMonths(start, Number(terms.months));
  run('INSERT INTO subscriptions(institution_id, plan, start_date, end_date, payment_method, invoice_ref, amount, months, plan_name) VALUES (?,?,?,?,?,?,?,?,?)',
    institutionId, terms.plan, start, end, paymentMethod, invoiceRef, terms.amount, terms.months, terms.plan_name);
  return { start, end };
}

router.get('/overview', (_req, res) => {
  res.json({
    requests: all('SELECT * FROM activation_requests ORDER BY id DESC LIMIT 500'),
    institutions: all(`SELECT i.*, (SELECT COUNT(*) FROM users u WHERE u.institution_id = i.id) AS users_count,
                         (SELECT COUNT(*) FROM cards c WHERE c.institution_id = i.id) AS cards_count
                       FROM institutions i ORDER BY i.id DESC`).map(i => ({ ...i, subscription: subscriptionOf(i.id) })),
  });
});

router.get('/requests/:id/invoice', wrap(async (req, res) => {
  const r = get('SELECT * FROM activation_requests WHERE id = ?', req.params.id);
  if (!r) throw new HttpError(404, 'not_found');
  await require('./public').sendProforma(res, r);
}));

// Restore the demo institution to its original sample data (same demo login)
router.post('/demo/reset', wrap((_req, res) => {
  if (process.env.DEMO_ENABLED !== 'true') throw new HttpError(404, 'not_found');
  require('../seed').resetDemo();
  res.json({ ok: true });
}));

// What needs the platform admin's attention (header bell)
router.get('/notifications', (_req, res) => {
  const requests = all(`SELECT id, ref, kind, org_name, plan, plan_name, status, created_at FROM activation_requests
                        WHERE status IN ('awaiting_payment','payment_received') ORDER BY id DESC LIMIT 50`);
  const today = new Date();
  const subscriptions = all('SELECT id, name FROM institutions').map(i => ({ ...i, sub: subscriptionOf(i.id) }))
    .filter(i => !i.sub.none && ((i.sub.active && i.sub.daysLeft <= 30) ||
      (!i.sub.active && (today - new Date(i.sub.end_date)) / 864e5 <= 30)))
    .map(i => ({ id: i.id, name: i.name, end_date: i.sub.end_date, daysLeft: i.sub.active ? i.sub.daysLeft : null, expired: !i.sub.active }));
  const failedEmails = get("SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'failed' AND created_at >= datetime('now','-7 days')").n;
  res.json({ requests, subscriptions, failedEmails, count: requests.length + subscriptions.length + (failedEmails ? 1 : 0) });
});

router.get('/outbox', (_req, res) => {
  res.json({ emails: all('SELECT id, to_addr, subject, status, error, attachments, created_at FROM email_outbox ORDER BY id DESC LIMIT 200') });
});
router.get('/outbox/:id', (req, res) => {
  const m = get('SELECT * FROM email_outbox WHERE id = ?', req.params.id);
  if (!m) return res.status(404).json({ error: 'not_found' });
  res.json(m);
});

router.put('/requests/:id', wrap((req, res) => {
  const r = get('SELECT * FROM activation_requests WHERE id = ?', req.params.id);
  if (!r) throw new HttpError(404, 'not_found');
  const status = oneOf(req.body.status, ['awaiting_payment', 'payment_received', 'rejected'], 'status');
  run("UPDATE activation_requests SET status = ?, admin_notes = ?, updated_at = datetime('now') WHERE id = ?",
    status, str(req.body.admin_notes, { max: 1000 }), r.id);
  res.json({ ok: true });
}));

/**
 * Activate a request after payment is confirmed.
 *  - new:      create institution + subscription + admin user, email an invitation link
 *  - renewal:  add a subscription period to the existing institution
 */
router.post('/requests/:id/activate', wrap(async (req, res) => {
  const r = get('SELECT * FROM activation_requests WHERE id = ?', req.params.id);
  if (!r) throw new HttpError(404, 'not_found');
  if (r.status === 'activated') throw new HttpError(409, 'already_activated');
  const paymentMethod = oneOf(req.body.payment_method || 'ccp', ['ccp', 'cheque', 'bank_transfer', 'invoice'], 'payment_method');
  const invoiceRef = str(req.body.invoice_ref, { max: 60 }) || `FAC-MASSAR-${new Date().getFullYear()}-${String(r.id).padStart(3, '0')}`;
  const l = lang(r.lang);
  // the terms the client was quoted when they made the request (older requests: filled in at start-up)
  const terms = r.months && r.amount != null ? { plan: r.plan, months: r.months, amount: r.amount, plan_name: r.plan_name }
    : offers.termsOf(offers.offerByCode(r.plan) || offers.requireOffer(r.plan, { publicOnly: false }));

  if (r.kind === 'renewal') {
    if (!r.institution_id) throw bad('invalid_request');
    const period = tx(() => {
      const p = addSubscription(r.institution_id, terms, paymentMethod, invoiceRef);
      run("UPDATE activation_requests SET status = 'activated', updated_at = datetime('now') WHERE id = ?", r.id);
      audit(null, r.institution_id, 'subscription', J('sub.activated', { plan: r.plan, end: p.end, invoice: invoiceRef }));
      return p;
    });
    await sendMail({ to: r.email, ...tpl.subscriptionActivated({ lang: l, orgName: r.org_name, plan: r.plan, planName: terms.plan_name, endDate: period.end }) });
    return res.json({ ok: true, institution_id: r.institution_id, end: period.end });
  }

  const adminEmail = email(req.body.admin_email || r.email, 'admin_email');
  const adminName = str(req.body.admin_name || r.contact_name || r.org_name, { max: 120, required: true, field: 'admin_name' });
  if (get('SELECT id FROM users WHERE email = ?', adminEmail)) throw bad('email_taken');

  const { instId, userId, period } = tx(() => {
    const ins = run('INSERT INTO institutions(name, type, email, phone) VALUES (?,?,?,?)', r.org_name, r.org_type, r.email, r.phone);
    const instId = Number(ins.lastInsertRowid);
    const period = addSubscription(instId, terms, paymentMethod, invoiceRef);
    const u = run("INSERT INTO users(institution_id, email, name, title, role, lang) VALUES (?,?,?,?, 'admin', ?)",
      instId, adminEmail, adminName, str(req.body.admin_title, { max: 120 }), l);
    run("UPDATE activation_requests SET status = 'activated', institution_id = ?, updated_at = datetime('now') WHERE id = ?", instId, r.id);
    audit(null, instId, 'subscription', J('sub.activated', { plan: r.plan, end: period.end, invoice: invoiceRef }));
    return { instId, userId: Number(u.lastInsertRowid), period };
  });

  const token = A.createAuthToken(userId, 'set_password', 72);
  await sendMail({
    to: adminEmail,
    ...tpl.invitation({ lang: l, name: adminName, orgName: r.org_name, roleLabel: ROLE_LABEL[l].admin, link: `${tpl.APP_URL()}/#/set-password/${token}` }),
  });
  await sendMail({ to: adminEmail, ...tpl.subscriptionActivated({ lang: l, orgName: r.org_name, plan: r.plan, planName: terms.plan_name, endDate: period.end }) });
  res.json({ ok: true, institution_id: instId, end: period.end, admin_user_id: userId, admin_email: adminEmail });
}));

// Manually add a subscription period (e.g. payment received outside a request)
router.post('/institutions/:id/subscription', wrap(async (req, res) => {
  const i = get('SELECT * FROM institutions WHERE id = ?', req.params.id);
  if (!i) throw new HttpError(404, 'not_found');
  const terms = offers.termsOf(offers.requireOffer(req.body.plan, { publicOnly: false }));
  const plan = terms.plan;
  const paymentMethod = oneOf(req.body.payment_method || 'ccp', ['ccp', 'cheque', 'bank_transfer', 'invoice'], 'payment_method');
  const invoiceRef = str(req.body.invoice_ref, { max: 60 }) || `FAC-MASSAR-${new Date().getFullYear()}-M${i.id}`;
  const p = addSubscription(i.id, terms, paymentMethod, invoiceRef);
  audit(null, i.id, 'subscription', J('sub.activated', { plan, end: p.end, invoice: invoiceRef }));
  const admin = get("SELECT * FROM users WHERE institution_id = ? AND role = 'admin' AND active = 1 ORDER BY id LIMIT 1", i.id);
  if (admin) await sendMail({ to: admin.email, ...tpl.subscriptionActivated({ lang: lang(admin.lang), orgName: i.name, plan, planName: terms.plan_name, endDate: p.end }) });
  res.json({ ok: true, ...p });
}));

// Suspend immediately (ends the current period today-1)
router.post('/institutions/:id/suspend', wrap((req, res) => {
  const i = get('SELECT * FROM institutions WHERE id = ?', req.params.id);
  if (!i) throw new HttpError(404, 'not_found');
  const y = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
  run('UPDATE subscriptions SET end_date = ? WHERE institution_id = ? AND end_date >= ?', y, i.id, y);
  audit(null, i.id, 'subscription', J('sub.suspended'));
  res.json({ ok: true });
}));

router.post('/institutions/:id/resend-invite', wrap(async (req, res) => {
  const i = get('SELECT * FROM institutions WHERE id = ?', req.params.id);
  const admin = i && get("SELECT * FROM users WHERE institution_id = ? AND role = 'admin' ORDER BY id LIMIT 1", i.id);
  if (!admin) throw new HttpError(404, 'not_found');
  const token = A.createAuthToken(admin.id, admin.password_hash ? 'reset_password' : 'set_password', 72);
  const l = lang(admin.lang);
  await sendMail({ to: admin.email, ...tpl.invitation({ lang: l, name: admin.name, orgName: i.name, roleLabel: ROLE_LABEL[l].admin, link: `${tpl.APP_URL()}/#/set-password/${token}` }) });
  res.json({ ok: true, email: admin.email });
}));

// ---------- users of an institution (platform admin) ----------
const INST_ROLES = ['admin', 'supervisor', 'approver', 'correspondent', 'viewer'];
const crypto = require('node:crypto');
const genPassword = () => `${crypto.randomBytes(8).toString('base64url').replace(/[-_]/g, 'x')}7m`;

/** Use the given password (validated) or generate one; returns the clear password once. */
function resolvePassword(input) {
  const pw = String(input || '').trim();
  if (!pw) return genPassword();
  if (!A.validatePassword(pw)) throw bad('weak_password');
  return pw;
}

router.get('/institutions/:id/users', (req, res) => {
  const i = get('SELECT id, name FROM institutions WHERE id = ?', req.params.id);
  if (!i) throw new HttpError(404, 'not_found');
  res.json({
    institution: i,
    users: all(`SELECT us.id, us.email, us.name, us.title, us.role, us.unit_id, us.active, us.last_login,
                  (us.password_hash IS NOT NULL) AS activated, u.name AS unit_name
                FROM users us LEFT JOIN org_units u ON u.id = us.unit_id WHERE us.institution_id = ? ORDER BY us.id`, i.id),
    units: all('SELECT id, code, name FROM org_units WHERE institution_id = ? ORDER BY code', i.id),
  });
});

router.post('/institutions/:id/users', wrap(async (req, res) => {
  const i = get('SELECT * FROM institutions WHERE id = ?', req.params.id);
  if (!i) throw new HttpError(404, 'not_found');
  const b = req.body || {};
  const role = oneOf(b.role, INST_ROLES, 'role');
  const unitId = b.unit_id ? Number(b.unit_id) : null;
  if (unitId && !get('SELECT id FROM org_units WHERE id = ? AND institution_id = ?', unitId, i.id)) throw bad('invalid_choice', { field: 'unit_id' });
  if (role === 'correspondent' && !unitId) throw bad('required', { field: 'unit_id' });
  const em = email(b.email);
  if (get('SELECT id FROM users WHERE email = ?', em)) throw bad('email_taken');
  const password = resolvePassword(b.password);
  const r = run('INSERT INTO users(institution_id, email, name, title, role, unit_id, lang, password_hash) VALUES (?,?,?,?,?,?,?,?)',
    i.id, em, str(b.name, { max: 120, required: true, field: 'name' }), str(b.title, { max: 120 }), role, unitId, lang(b.lang), A.hashPassword(password));
  audit(req.user, i.id, 'users', J('user.invited', { email: em, role }));
  res.json({ id: Number(r.lastInsertRowid), email: em, password });
}));

router.post('/users/:uid/password', wrap((req, res) => {
  const u = get("SELECT * FROM users WHERE id = ? AND role != 'superadmin'", req.params.uid);
  if (!u) throw new HttpError(404, 'not_found');
  const password = resolvePassword(req.body?.password);
  run('UPDATE users SET password_hash = ?, active = 1 WHERE id = ?', A.hashPassword(password), u.id);
  run('DELETE FROM sessions WHERE user_id = ?', u.id);
  audit(req.user, u.institution_id, 'users', J('user.password_set', { email: u.email }));
  res.json({ email: u.email, password });
}));

// Create an institution directly (without a public request)
router.post('/institutions', wrap(async (req, res) => {
  const b = req.body;
  const { createRequest } = require('./public');
  const ref = await createRequest({
    kind: 'new',
    orgName: str(b.org_name, { max: 200, required: true, field: 'org_name' }),
    orgType: oneOf(b.org_type, ORG_TYPES, 'org_type'),
    plan: String(b.plan || ''), publicOnly: false,         // the platform admin may use a hidden offer
    contactName: str(b.contact_name, { max: 120, field: 'contact_name' }),
    emailAddr: email(b.email), phone: str(b.phone, { max: 40 }), message: '', lng: lang(b.lang),
  });
  res.json({ ok: true, ref, id: get('SELECT id FROM activation_requests WHERE ref = ?', ref).id });
}));

// =========================================================================
// LE KIOSQUE — offers and payment details (edited here, read everywhere)
// Requests and subscriptions keep a snapshot of their terms: nothing below changes what a client already has.
// =========================================================================
/** Offers with how many clients and pending requests use each one. */
function offersWithUsage() {
  const today = new Date().toISOString().slice(0, 10);
  const subs = Object.fromEntries(all('SELECT plan, COUNT(DISTINCT institution_id) AS n FROM subscriptions WHERE end_date >= ? GROUP BY plan', today).map(r => [r.plan, r.n]));
  const reqs = Object.fromEntries(all("SELECT plan, COUNT(*) AS n FROM activation_requests WHERE status IN ('awaiting_payment','payment_received') GROUP BY plan").map(r => [r.plan, r.n]));
  const ever = new Set([...all('SELECT DISTINCT plan FROM subscriptions'), ...all('SELECT DISTINCT plan FROM activation_requests')].map(r => r.plan));
  return offers.listOffers({ includeAll: true }).map(o => ({ ...o, clients: subs[o.code] || 0, pending: reqs[o.code] || 0, used: ever.has(o.code) }));
}

router.get('/offers', (_req, res) => res.json({ offers: offersWithUsage(), payment: offers.paymentDetails() }));

router.post('/offers', wrap((req, res) => {
  const o = offers.offerInput(req.body);
  const id = tx(() => {
    const sort = (get('SELECT MAX(sort) AS m FROM offers').m || 0) + 1;
    const r = run('INSERT INTO offers(code, months, price, names, features, badge, featured, visible, retired, sort) VALUES (?,?,?,?,?,?,?,?,0,?)',
      `new-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, o.months, o.price, JSON.stringify(o.names), JSON.stringify(o.features),
      o.badge ? JSON.stringify(o.badge) : null, o.featured, o.visible, sort);
    const newId = Number(r.lastInsertRowid);
    run('UPDATE offers SET code = ? WHERE id = ?', `o${newId}`, newId);       // stable code used by requests
    return newId;
  });
  res.json({ ok: true, offer: offers.offerById(id) });
}));

router.put('/offers/:id', wrap((req, res) => {
  const old = offers.offerById(req.params.id);
  if (!old || old.retired) throw new HttpError(404, 'not_found');
  const o = offers.offerInput(req.body);
  if (old.visible && !o.visible) offers.assertOneVisibleLeft(old.id);
  run(`UPDATE offers SET months = ?, price = ?, names = ?, features = ?, badge = ?, featured = ?, visible = ?, updated_at = datetime('now') WHERE id = ?`,
    o.months, o.price, JSON.stringify(o.names), JSON.stringify(o.features), o.badge ? JSON.stringify(o.badge) : null, o.featured, o.visible, old.id);
  res.json({ ok: true, offer: offers.offerById(old.id) });
}));

/** Show / hide in the Kiosk (a hidden offer can still be used by the platform admin). */
router.post('/offers/:id/visibility', wrap((req, res) => {
  const o = offers.offerById(req.params.id);
  if (!o || o.retired) throw new HttpError(404, 'not_found');
  const visible = !!req.body.visible;
  if (o.visible && !visible) offers.assertOneVisibleLeft(o.id);
  run("UPDATE offers SET visible = ?, updated_at = datetime('now') WHERE id = ?", visible ? 1 : 0, o.id);
  res.json({ ok: true });
}));

/** Move one place up or down in the Kiosk. */
router.post('/offers/:id/move', wrap((req, res) => {
  const list = offers.listOffers({ includeAll: true }).filter(o => !o.retired);
  const i = list.findIndex(o => o.id === Number(req.params.id));
  if (i < 0) throw new HttpError(404, 'not_found');
  const j = req.body.dir === 'up' ? i - 1 : i + 1;
  if (j >= 0 && j < list.length) {
    [list[i], list[j]] = [list[j], list[i]];
    tx(() => list.forEach((o, k) => run('UPDATE offers SET sort = ? WHERE id = ?', k + 1, o.id)));
  }
  res.json({ ok: true });
}));

/**
 * Remove from sale. An offer that was never requested is deleted; otherwise it is retired: gone from the Kiosk and
 * from every choice, but kept so the clients who have it — and their history — still show its name and terms.
 */
router.delete('/offers/:id', wrap((req, res) => {
  const o = offers.offerById(req.params.id);
  if (!o || o.retired) throw new HttpError(404, 'not_found');
  if (o.visible) offers.assertOneVisibleLeft(o.id);
  const used = get('SELECT 1 AS x FROM subscriptions WHERE plan = ? UNION SELECT 1 FROM activation_requests WHERE plan = ? LIMIT 1', o.code, o.code);
  if (used) run("UPDATE offers SET retired = 1, visible = 0, featured = 0, updated_at = datetime('now') WHERE id = ?", o.id);
  else run('DELETE FROM offers WHERE id = ?', o.id);
  res.json({ ok: true, retired: !!used });
}));

/** Put a removed offer back on sale (hidden, so it can be reviewed before showing it). */
router.post('/offers/:id/restore', wrap((req, res) => {
  const o = offers.offerById(req.params.id);
  if (!o || !o.retired) throw new HttpError(404, 'not_found');
  const sort = (get('SELECT MAX(sort) AS m FROM offers WHERE retired = 0').m || 0) + 1;
  run("UPDATE offers SET retired = 0, visible = 0, sort = ?, updated_at = datetime('now') WHERE id = ?", sort, o.id);
  res.json({ ok: true });
}));

router.put('/payment', wrap((req, res) => res.json({ ok: true, payment: offers.savePaymentDetails(req.body) })));

// Public point of contact (platform admin → Settings)
router.get('/contact', (_req, res) => res.json({ contact: offers.contactDetails() }));
router.put('/contact', wrap((req, res) => res.json({ ok: true, contact: offers.saveContactDetails(req.body) })));

// =========================================================================
// PLATFORM ADMIN — own profile and password (Settings page)
// =========================================================================
router.put('/me', wrap((req, res) => {
  const b = req.body || {};
  run('UPDATE users SET name = ?, title = ?, lang = ? WHERE id = ?',
    str(b.name ?? req.user.name, { max: 120, required: true, field: 'name' }),
    str(b.title ?? req.user.title, { max: 120, field: 'title' }),
    lang(b.lang ?? req.user.lang), req.user.id);
  res.json({ ok: true });
}));

/** A password changed here is kept across restarts; SUPERADMIN_PASSWORD only applies again when it is changed on Render. */
router.post('/me/password', wrap((req, res) => {
  const row = get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!A.verifyPassword(String(req.body?.current || ''), row.password_hash)) throw bad('invalid_credentials');
  if (!A.validatePassword(req.body?.password)) throw bad('weak_password');
  run('UPDATE users SET password_hash = ? WHERE id = ?', A.hashPassword(req.body.password), req.user.id);
  run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', req.user.id, A.sha256(req.cookies?.massar_sid || ''));
  res.json({ ok: true });
}));

module.exports = { router };
