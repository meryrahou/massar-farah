'use strict';
const express = require('express');
const rateLimit = require('express-rate-limit');
const { get, run, all } = require('../db');
const A = require('../auth');
const { bad, str, email, oneOf, wrap, lang, HttpError } = require('../util');
const { sendMail } = require('../mailer');
const tpl = require('../emails/templates');
const { subscriptionOf } = require('../services');
const push = require('../push');
const { buildProforma, proformaNumber } = require('../invoice');
const crypto = require('node:crypto');
const { getSetting, setSetting } = require('../db');

/** Signature that lets the requester (not logged in) download their own proforma invoice. */
function invoiceToken(ref) {
  let secret = getSetting('invoice_link_secret');
  if (!secret) { secret = crypto.randomBytes(32).toString('hex'); setSetting('invoice_link_secret', secret); }
  return crypto.createHmac('sha256', secret).update(String(ref)).digest('base64url').slice(0, 32);
}

/** Send a request's proforma invoice as a PDF download. */
async function sendProforma(res, r) {
  const pdf = await buildProforma({ ref: r.ref, kind: r.kind, createdAt: r.created_at, lang: r.lang, orgName: r.org_name, orgType: r.org_type,
    contactName: r.contact_name, email: r.email, phone: r.phone, plan: r.plan, amount: r.amount, planName: r.plan_name });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${proformaNumber(r.ref)}.pdf"` });
  res.send(pdf);
}

const { listOffers, planNames, requireOffer, termsOf, contactDetails } = require('../offers');

const router = express.Router();

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'too_many_attempts' } });
// The demo button guesses no password, so it gets its own, much larger allowance: a class or a meeting on one
// network (one public address) can all open the demo without locking each other — or real users — out.
const demoLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 300, standardHeaders: true, legacyHeaders: false, message: { error: 'too_many_attempts' } });
const formLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false, message: { error: 'too_many_attempts' } });

const ORG_TYPES = ['central_admin', 'local_authority', 'public_institution', 'private_company', 'multinational'];

router.get('/config', (_req, res) => {
  const p = tpl.PAY();
  const offers = listOffers();
  res.json({
    // Kiosk offers on sale (in order) and the names of every plan, retired ones included (labels in history)
    offers: offers.map(({ code, months, price, names, features, badge, featured }) => ({ code, months, price, names, features, badge, featured })),
    planNames: planNames(),
    prices: Object.fromEntries(offers.map(o => [o.code, o.price])),
    payment: { ccpAccount: p.ccpAccount, ccpHolder: p.ccpHolder, chequePayee: p.chequePayee, confirmEmail: p.confirmEmail, bankDetails: p.bankDetails, note: p.note },
    demo: process.env.DEMO_ENABLED === 'true',
    emailEnabled: require('../mailer').getMode() !== 'log',
    contact: contactDetails(),                     // public point of contact (platform admin → Settings)
    adminContact: contactDetails().email,
    vapidPublicKey: push.publicKey(),
  });
});

// ---------- session ----------
function mePayload(user) {
  if (!user) return null;
  const out = { user: { ...user }, perms: Object.keys(A.PERMS).filter(p => A.can(user, p)) };
  if (user.institution_id) {
    out.institution = get('SELECT * FROM institutions WHERE id = ?', user.institution_id);
    out.subscription = subscriptionOf(user.institution_id);
    if (user.unit_id) out.unit = get('SELECT id, code, name FROM org_units WHERE id = ?', user.unit_id);
  }
  return out;
}

router.get('/auth/me', (req, res) => res.json(mePayload(req.user)));

router.post('/auth/login', authLimiter, wrap((req, res) => {
  const em = String(req.body.email || '').trim().toLowerCase();
  const pw = String(req.body.password || '');
  const user = get('SELECT * FROM users WHERE email = ?', em);
  if (!user || !user.active || !A.verifyPassword(pw, user.password_hash)) throw new HttpError(401, 'invalid_credentials');
  A.createSession(res, user.id);
  if (user.institution_id) {
    run('INSERT INTO audit_log(institution_id, user_id, user_name, category, action) VALUES (?,?,?,?,?)',
      user.institution_id, user.id, user.name, 'auth', JSON.stringify({ k: 'auth.login' }));
  }
  delete user.password_hash;
  res.json(mePayload(user));
}));

router.post('/auth/demo', demoLimiter, wrap((req, res) => {
  if (process.env.DEMO_ENABLED !== 'true') throw new HttpError(404, 'not_found');
  const user = get("SELECT * FROM users WHERE email = ?", process.env.DEMO_EMAIL || 'demo@massar.dz');
  if (!user) throw new HttpError(404, 'not_found');
  A.createSession(res, user.id);
  delete user.password_hash;
  res.json(mePayload(user));
}));

router.put('/auth/lang', (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  run('UPDATE users SET lang = ? WHERE id = ?', lang(req.body?.lang), req.user.id);
  res.json({ ok: true });
});

router.post('/auth/logout', (req, res) => {
  A.destroySession(req, res);
  res.json({ ok: true });
});

router.post('/auth/forgot', authLimiter, wrap(async (req, res) => {
  const em = String(req.body.email || '').trim().toLowerCase();
  const user = get('SELECT * FROM users WHERE email = ? AND active = 1', em);
  if (user) {
    const token = A.createAuthToken(user.id, 'reset_password', 2);
    const link = `${tpl.APP_URL()}/#/set-password/${token}`;
    await sendMail({ to: user.email, ...tpl.passwordReset({ lang: lang(req.body.lang || user.lang), name: user.name, link }) });
  }
  res.json({ ok: true }); // never reveal whether the account exists
}));

router.get('/auth/token/:token', (req, res) => {
  const t = A.peekAuthToken(req.params.token);
  if (!t) return res.status(404).json({ error: 'invalid_token' });
  const u = get('SELECT name, email FROM users WHERE id = ?', t.user_id);
  res.json({ purpose: t.purpose, name: u.name, email: u.email });
});

router.post('/auth/set-password', authLimiter, wrap((req, res) => {
  const pw = String(req.body.password || '');
  if (!A.validatePassword(pw)) throw bad('weak_password');
  const t = A.consumeAuthToken(req.body.token);
  if (!t) throw new HttpError(404, 'invalid_token');
  run('UPDATE users SET password_hash = ? WHERE id = ?', A.hashPassword(pw), t.user_id);
  run('DELETE FROM sessions WHERE user_id = ?', t.user_id);
  const user = get('SELECT * FROM users WHERE id = ?', t.user_id);
  A.createSession(res, user.id);
  delete user.password_hash;
  res.json(mePayload(user));
}));

// ---------- institution activation request (landing page form) ----------
function nextRef() {
  const year = new Date().getFullYear();
  const n = get("SELECT COUNT(*) AS n FROM activation_requests WHERE ref LIKE ?", `REQ-${year}-%`).n + 1;
  return `REQ-${year}-${String(n).padStart(4, '0')}`;
}

/**
 * Record an activation / renewal request with a snapshot of the chosen offer's terms (price, duration, name):
 * whatever happens to the offer later, this request — its proforma invoice and the subscription made from it —
 * keeps these terms. `publicOnly`: only offers shown in the Kiosk (the platform admin may use a hidden one).
 */
async function createRequest({ kind, orgName, orgType, plan, contactName, emailAddr, phone, message, lng, institutionId = null, publicOnly = true }) {
  const terms = termsOf(requireOffer(plan, { publicOnly }));
  const ref = nextRef();
  run(`INSERT INTO activation_requests(ref, kind, org_name, org_type, plan, amount, months, plan_name, contact_name, email, phone, message, lang, institution_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, ref, kind, orgName, orgType, terms.plan, terms.amount, terms.months, terms.plan_name,
  contactName, emailAddr, phone, message, lng, institutionId);
  plan = terms.plan;

  const pdf = await buildProforma({ ref, kind, lang: lng, orgName, orgType, contactName, email: emailAddr, phone, plan, amount: terms.amount, planName: terms.plan_name });
  await sendMail({
    to: emailAddr,
    ...tpl.activationRequestReceived({ lang: lng, ref, orgName, plan, planName: terms.plan_name, amount: terms.amount, contactName }),
    attachments: [{ filename: `${proformaNumber(ref)}.pdf`, content: pdf, contentType: 'application/pdf' }],
  });

  // each platform admin gets it in their own interface language
  const admins = new Map(all("SELECT email, lang FROM users WHERE role = 'superadmin' AND active = 1").map(r => [r.email.toLowerCase(), r.lang]));
  const extra = (process.env.PLATFORM_ADMIN_EMAIL || '').toLowerCase();
  if (extra && !admins.has(extra)) admins.set(extra, process.env.PLATFORM_ADMIN_LANG || 'ar');
  for (const [to, l] of admins) {
    await sendMail({ to, ...tpl.adminNewRequest({ lang: lang(l), ref, kind, orgName, orgType, plan, planName: terms.plan_name, amount: terms.amount, email: emailAddr, phone, contactName, message }) });
  }
  return ref;
}

router.post('/requests', formLimiter, wrap(async (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true, ref: 'REQ' }); // honeypot
  const ref = await createRequest({
    kind: 'new',
    orgName: str(b.org_name, { max: 200, required: true, field: 'org_name' }),
    orgType: oneOf(b.org_type, ORG_TYPES, 'org_type'),
    plan: String(b.plan || ''),                     // checked against the Kiosk offers in createRequest
    contactName: str(b.contact_name, { max: 120, field: 'contact_name' }),
    emailAddr: email(b.email),
    phone: str(b.phone, { max: 40, field: 'phone' }),
    message: str(b.message, { max: 1000, field: 'message' }),
    lng: lang(b.lang),
  });
  res.json({ ok: true, ref, invoiceUrl: `/api/requests/${encodeURIComponent(ref)}/invoice?t=${invoiceToken(ref)}` });
}));

// Requester's own proforma invoice (link returned right after submitting the request)
router.get('/requests/:ref/invoice', wrap(async (req, res) => {
  const ref = String(req.params.ref);
  const given = String(req.query.t || '');
  const expected = invoiceToken(ref);
  if (given.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected))) throw new HttpError(404, 'not_found');
  const r = get('SELECT * FROM activation_requests WHERE ref = ?', ref);
  if (!r) throw new HttpError(404, 'not_found');
  await sendProforma(res, r);
}));

module.exports = { router, createRequest, mePayload, ORG_TYPES, sendProforma };
