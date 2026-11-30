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
function addSubscription(institutionId, plan, paymentMethod, invoiceRef) {
  const cur = subscriptionOf(institutionId);
  const today = new Date().toISOString().slice(0, 10);
  let start = today;
  if (cur.active && cur.end_date >= today) {
    const d = new Date(`${cur.end_date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    start = d.toISOString().slice(0, 10);
  }
  const end = addMonths(start, plan === '2y' ? 24 : 12);
  const p = tpl.PAY();
  run('INSERT INTO subscriptions(institution_id, plan, start_date, end_date, payment_method, invoice_ref, amount) VALUES (?,?,?,?,?,?,?)',
    institutionId, plan, start, end, paymentMethod, invoiceRef, plan === '2y' ? p.price2y : p.price1y);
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

router.get('/outbox', (_req, res) => {
  res.json({ emails: all('SELECT id, to_addr, subject, status, error, created_at FROM email_outbox ORDER BY id DESC LIMIT 200') });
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

  if (r.kind === 'renewal') {
    if (!r.institution_id) throw bad('invalid_request');
    const period = tx(() => {
      const p = addSubscription(r.institution_id, r.plan, paymentMethod, invoiceRef);
      run("UPDATE activation_requests SET status = 'activated', updated_at = datetime('now') WHERE id = ?", r.id);
      audit(null, r.institution_id, 'subscription', J('sub.activated', { plan: r.plan, end: p.end, invoice: invoiceRef }));
      return p;
    });
    await sendMail({ to: r.email, ...tpl.subscriptionActivated({ lang: l, orgName: r.org_name, plan: r.plan, endDate: period.end }) });
    return res.json({ ok: true, institution_id: r.institution_id, end: period.end });
  }

  const adminEmail = email(req.body.admin_email || r.email, 'admin_email');
  const adminName = str(req.body.admin_name || r.contact_name || r.org_name, { max: 120, required: true, field: 'admin_name' });
  if (get('SELECT id FROM users WHERE email = ?', adminEmail)) throw bad('email_taken');

  const { instId, userId, period } = tx(() => {
    const ins = run('INSERT INTO institutions(name, type, email, phone) VALUES (?,?,?,?)', r.org_name, r.org_type, r.email, r.phone);
    const instId = Number(ins.lastInsertRowid);
    const period = addSubscription(instId, r.plan, paymentMethod, invoiceRef);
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
  await sendMail({ to: adminEmail, ...tpl.subscriptionActivated({ lang: l, orgName: r.org_name, plan: r.plan, endDate: period.end }) });
  res.json({ ok: true, institution_id: instId, end: period.end });
}));

// Manually add a subscription period (e.g. payment received outside a request)
router.post('/institutions/:id/subscription', wrap(async (req, res) => {
  const i = get('SELECT * FROM institutions WHERE id = ?', req.params.id);
  if (!i) throw new HttpError(404, 'not_found');
  const plan = oneOf(req.body.plan, ['1y', '2y'], 'plan');
  const paymentMethod = oneOf(req.body.payment_method || 'ccp', ['ccp', 'cheque', 'bank_transfer', 'invoice'], 'payment_method');
  const invoiceRef = str(req.body.invoice_ref, { max: 60 }) || `FAC-MASSAR-${new Date().getFullYear()}-M${i.id}`;
  const p = addSubscription(i.id, plan, paymentMethod, invoiceRef);
  audit(null, i.id, 'subscription', J('sub.activated', { plan, end: p.end, invoice: invoiceRef }));
  const admin = get("SELECT * FROM users WHERE institution_id = ? AND role = 'admin' AND active = 1 ORDER BY id LIMIT 1", i.id);
  if (admin) await sendMail({ to: admin.email, ...tpl.subscriptionActivated({ lang: lang(admin.lang), orgName: i.name, plan, endDate: p.end }) });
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

// Create an institution directly (without a public request)
router.post('/institutions', wrap(async (req, res) => {
  const b = req.body;
  const { createRequest } = require('./public');
  const ref = await createRequest({
    kind: 'new',
    orgName: str(b.org_name, { max: 200, required: true, field: 'org_name' }),
    orgType: oneOf(b.org_type, ORG_TYPES, 'org_type'),
    plan: oneOf(b.plan, ['1y', '2y'], 'plan'),
    contactName: str(b.contact_name, { max: 120, field: 'contact_name' }),
    emailAddr: email(b.email), phone: str(b.phone, { max: 40 }), message: '', lng: lang(b.lang),
  });
  res.json({ ok: true, ref, id: get('SELECT id FROM activation_requests WHERE ref = ?', ref).id });
}));

module.exports = { router };
