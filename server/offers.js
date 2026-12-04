'use strict';
/*
 * Le Kiosque — the offers the platform admin sells, edited from the console (Console → Offers).
 *
 * Clients are never affected by a change: an activation / renewal request stores a snapshot of the offer's terms
 * (price, duration, name) when it is made, and the subscription created from it copies that snapshot. Editing an
 * offer therefore only changes what is offered to NEW requests; removing an offer only takes it out of the Kiosk
 * (it is kept, "retired", so existing subscriptions and history still show its name).
 */
const { all, get, run, getSetting, setSetting } = require('./db');
const { bad, HttpError } = require('./util');

const LANGS = ['ar', 'fr', 'en'];

/** The two original offers (codes 1y / 2y), created once from the prices configured in .env / Render. */
function defaultOffers() {
  const p1 = Number(process.env.PRICE_1Y || 180000);
  const p2 = Number(process.env.PRICE_2Y || 320000);
  const pct = Math.max(0, Math.round((1 - p2 / (2 * p1)) * 100));
  return [
    {
      code: '1y', months: 12, price: p1, featured: 0, sort: 1,
      names: { ar: 'باقة سنة كاملة (12 شهراً)', fr: 'Formule 1 an (12 mois)', en: '1-year plan (12 months)' },
      badge: { ar: 'الباقة القياسية', fr: 'Formule standard', en: 'Standard plan' },
      features: {
        ar: ['فضاء مؤسساتي معزول بالكامل', 'بناء غير محدود لمخطط التصنيف وبنود جداول التسيير', 'سجل تدقيق غير قابل للتعديل وتقارير رسمية', 'مستخدمون غير محدودين للوحدات'],
        fr: ['Espace institutionnel entièrement isolé', 'Plan de classement et règles du tableau de gestion illimités', 'Journal d’audit inaltérable et rapports officiels', 'Utilisateurs illimités par unité'],
        en: ['Fully isolated institutional workspace', 'Unlimited classification scheme and retention rules', 'Immutable audit log and official reports', 'Unlimited users per unit'],
      },
    },
    {
      code: '2y', months: 24, price: p2, featured: 1, sort: 2,
      names: { ar: 'باقة سنتين (24 شهراً)', fr: 'Formule 2 ans (24 mois)', en: '2-year plan (24 months)' },
      badge: { ar: 'الأكثر اعتماداً', fr: 'La plus choisie', en: 'Most chosen' },
      features: {
        ar: [`جميع مزايا الباقة السنوية مع توفير ${pct}%`, 'مواكبة منهجية لإعداد قواعد التسيير', 'تنبيهات تجديد استباقية قبل 60 يوماً', 'أولوية الدعم والمرافقة'],
        fr: [`Tous les avantages annuels avec ${pct} % d’économie`, 'Accompagnement méthodologique pour vos règles', 'Alertes de renouvellement 60 jours avant', 'Support prioritaire'],
        en: [`All annual features, save ${pct}%`, 'Methodological support for your rules', 'Renewal reminders 60 days ahead', 'Priority support'],
      },
    },
  ];
}

const parse = (v, fallback) => { try { return v ? JSON.parse(v) : fallback; } catch (_) { return fallback; } };
/** Offer row → plain object (JSON columns parsed, flags as booleans). */
const shape = o => o && ({
  id: o.id, code: o.code, months: o.months, price: o.price,
  names: parse(o.names, {}), features: parse(o.features, {}), badge: parse(o.badge, null),
  featured: !!o.featured, visible: !!o.visible, retired: !!o.retired, sort: o.sort,
  created_at: o.created_at, updated_at: o.updated_at,
});

/** Create the original offers on a new database, and give older requests / subscriptions their snapshot. */
function ensureOffers() {
  if (!get('SELECT id FROM offers LIMIT 1')) {
    for (const o of defaultOffers()) {
      run('INSERT INTO offers(code, months, price, names, features, badge, featured, visible, retired, sort) VALUES (?,?,?,?,?,?,?,1,0,?)',
        o.code, o.months, o.price, JSON.stringify(o.names), JSON.stringify(o.features), JSON.stringify(o.badge), o.featured, o.sort);
    }
    console.log('[offers] Kiosk offers created (1 year, 2 years)');
  }
  // Snapshots for rows made before offers were editable: the terms they were made with (1y / 2y).
  for (const o of all("SELECT * FROM offers WHERE code IN ('1y','2y')").map(shape)) {
    run('UPDATE activation_requests SET amount = COALESCE(amount, ?), months = COALESCE(months, ?), plan_name = COALESCE(plan_name, ?) WHERE plan = ? AND (amount IS NULL OR months IS NULL OR plan_name IS NULL)',
      o.price, o.months, JSON.stringify(o.names), o.code);
    run('UPDATE subscriptions SET months = COALESCE(months, ?), plan_name = COALESCE(plan_name, ?) WHERE plan = ? AND (months IS NULL OR plan_name IS NULL)',
      o.months, JSON.stringify(o.names), o.code);
  }
}

/** Offers in Kiosk order. `all` includes hidden and retired ones (console). */
function listOffers({ includeAll = false } = {}) {
  return all(`SELECT * FROM offers ${includeAll ? '' : 'WHERE visible = 1 AND retired = 0'} ORDER BY retired, sort, id`).map(shape);
}
const offerByCode = code => shape(get('SELECT * FROM offers WHERE code = ?', String(code || '')));
const offerById = id => shape(get('SELECT * FROM offers WHERE id = ?', id));

/**
 * The offer a request or a subscription is made with.
 * `publicOnly`: what a visitor / institution may choose (shown in the Kiosk). The platform admin may also use a
 * hidden offer (e.g. a negotiated one), never a retired one.
 */
function requireOffer(code, { publicOnly = true } = {}) {
  const o = offerByCode(code);
  if (!o || o.retired || (publicOnly && !o.visible)) throw bad('invalid_choice', { field: 'plan' });
  return o;
}

/** The terms copied onto a request / subscription so later edits never change them. */
const termsOf = o => ({ plan: o.code, amount: o.price, months: o.months, plan_name: JSON.stringify(o.names) });

/** Name of a plan in a language: from a snapshot (JSON or object), else the offer, else the code. */
function planName(code, lang = 'ar', snapshot = null) {
  const names = typeof snapshot === 'string' ? parse(snapshot, null) : snapshot;
  const n = names || offerByCode(code)?.names || {};
  return n[lang] || n.fr || n.ar || n.en || String(code || '');
}

/** All plan names by code (hidden and retired included), for labels in the interface. */
function planNames() {
  return Object.fromEntries(all('SELECT code, names FROM offers').map(o => [o.code, parse(o.names, {})]));
}

// ---------------------------------------------------------------- validation (console)
function cleanText(v, max) { return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max); }
/** Validate an offer sent by the console. Names are required in the three languages. */
function offerInput(b = {}) {
  const names = {}; const badge = {}; const features = {};
  for (const l of LANGS) {
    names[l] = cleanText(b.names?.[l], 120);
    if (!names[l]) throw bad('required', { field: `name_${l}` });
    badge[l] = cleanText(b.badge?.[l], 40);
    const list = Array.isArray(b.features?.[l]) ? b.features[l] : String(b.features?.[l] || '').split('\n');
    features[l] = list.map(x => cleanText(x, 160)).filter(Boolean).slice(0, 10);
  }
  const months = Number(b.months);
  if (!Number.isInteger(months) || months < 1 || months > 120) throw bad('invalid_number', { field: 'months' });
  const price = Number(b.price);
  if (!Number.isInteger(price) || price < 0 || price > 1e9) throw bad('invalid_number', { field: 'price' });
  return {
    names, features, months, price,
    badge: LANGS.some(l => badge[l]) ? badge : null,
    featured: b.featured ? 1 : 0,
    visible: b.visible === false || b.visible === 0 ? 0 : 1,
  };
}

/** Refuse to leave the Kiosk without any offer. */
function assertOneVisibleLeft(exceptId) {
  const n = get('SELECT COUNT(*) AS n FROM offers WHERE visible = 1 AND retired = 0 AND id <> ?', exceptId).n;
  if (!n) throw new HttpError(409, 'last_offer');
}

// ---------------------------------------------------------------- payment details (shown in the Kiosk, emails, invoice)
const PAYMENT_KEYS = ['ccpAccount', 'ccpHolder', 'chequePayee', 'confirmEmail', 'bankDetails', 'note'];
/** Payment details: values saved from the console, else .env / Render, else defaults. */
function paymentDetails() {
  const saved = parse(getSetting('payment_details'), {});
  const env = {
    ccpAccount: process.env.PAYMENT_CCP_ACCOUNT || '0000000000 clé 00',
    ccpHolder: process.env.PAYMENT_CCP_HOLDER || 'MASSAR',
    chequePayee: process.env.PAYMENT_CHEQUE_PAYEE || 'MASSAR',
    confirmEmail: process.env.PAYMENT_CONFIRM_EMAIL || contactDetails().email,   // never the private PLATFORM_ADMIN_EMAIL
    bankDetails: '',
    note: '',
  };
  return Object.fromEntries(PAYMENT_KEYS.map(k => [k, saved[k] !== undefined && saved[k] !== '' ? saved[k] : env[k]]));
}
function savePaymentDetails(b = {}) {
  const v = {};
  for (const k of PAYMENT_KEYS) v[k] = String(b[k] ?? '').trim().slice(0, k === 'note' || k === 'bankDetails' ? 400 : 120);
  if (v.confirmEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.confirmEmail)) throw bad('invalid_email', { field: 'confirmEmail' });
  setSetting('payment_details', JSON.stringify(v));
  return paymentDetails();
}

// ---------------------------------------------------------------- platform contact (shown publicly)
// The public point of contact (site footer, password help, Kiosk, guide, emails, invoice), edited in the platform
// admin's Settings. It is separate from PLATFORM_ADMIN_EMAIL, the private address that receives new-request notices.
const DEFAULT_CONTACT_EMAIL = 'massarrr2026@gmail.com';
function contactDetails() {
  const saved = parse(getSetting('platform_contact'), {});
  return {
    email: saved.email || process.env.PLATFORM_CONTACT_EMAIL || DEFAULT_CONTACT_EMAIL,
    phone: saved.phone !== undefined ? saved.phone : (process.env.PLATFORM_CONTACT_PHONE || ''),
  };
}
function saveContactDetails(b = {}) {
  const email = String(b.email ?? '').trim().slice(0, 120);
  const phone = String(b.phone ?? '').trim().slice(0, 40);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad('invalid_email', { field: 'email' });
  if (phone && !/^[+\d][\d\s().-]{5,}$/.test(phone)) throw bad('invalid_phone', { field: 'phone' });
  setSetting('platform_contact', JSON.stringify({ email, phone }));
  return contactDetails();
}

module.exports = {
  contactDetails, saveContactDetails,
  LANGS, defaultOffers, ensureOffers, listOffers, offerByCode, offerById, requireOffer, termsOf, planName, planNames,
  offerInput, assertOneVisibleLeft, paymentDetails, savePaymentDetails, shape,
};
