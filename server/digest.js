'use strict';
if (require.main === module) require('dotenv').config();
// Weekly "what needs your attention" digest — email + desktop push + in-app.
// Default schedule: every Sunday 08:00 Africa/Algiers (DIGEST_CRON to override).
const cron = require('node-cron');
const { all, getSetting, setSetting } = require('./db');
const { alertsFor, subscriptionOf, notify } = require('./services');
const { sendMail } = require('./mailer');
const push = require('./push');
const tpl = require('./emails/templates');

const PUSH_TEXT = {
  ar: (n, c) => ({ title: 'مسار — ملخص الأسبوع', body: n ? `${n} بطاقة تتطلب انتباهك: ${c.overdue || 0} متأخرة، ${c.due || 0} مستحقة، ${c.near || 0} قريبة من نهاية المدة.` : 'لا توجد بطاقات تتطلب إجراءً هذا الأسبوع.' }),
  fr: (n, c) => ({ title: 'MASSAR — Récapitulatif hebdomadaire', body: n ? `${n} fiche(s) à traiter : ${c.overdue || 0} en retard, ${c.due || 0} échues, ${c.near || 0} proches de l’échéance.` : 'Aucune fiche à traiter cette semaine.' }),
  en: (n, c) => ({ title: 'MASSAR — Weekly summary', body: n ? `${n} record(s) need attention: ${c.overdue || 0} overdue, ${c.due || 0} due, ${c.near || 0} approaching.` : 'No records need action this week.' }),
};

const SUB_NOTE = {
  ar: d => `تنبيه: ينتهي اشتراك مؤسستكم خلال ${d} يوماً. يرجى التجديد عبر «لو كيوسك».`,
  fr: d => `Attention : l’abonnement de votre institution expire dans ${d} jour(s). Renouvelez-le via Le Kiosque.`,
  en: d => `Notice: your institution’s subscription expires in ${d} day(s). Renew it via Le Kiosque.`,
};

async function digestForUser(user, inst) {
  const lang = ['ar', 'fr', 'en'].includes(user.lang) ? user.lang : 'ar';
  const alerts = alertsFor(inst.id, user);
  const groups = { overdue: [], due: [], near: [] };
  alerts.forEach(a => groups[a.status].push(a));
  const counts = { overdue: groups.overdue.length, due: groups.due.length, near: groups.near.length };
  const total = alerts.length;
  const sub = subscriptionOf(inst.id);
  const subscriptionNote = sub.active && sub.daysLeft <= 60 && ['admin'].includes(user.role) ? SUB_NOTE[lang](sub.daysLeft) : null;

  const p = PUSH_TEXT[lang](total, counts);
  notify(user.id, p.title, p.body, '#/dashboard');

  const result = { email: false, push: 0 };
  if (user.digest_email) {
    const mail = tpl.weeklyDigest({ lang, name: user.name, orgName: inst.name, groups, counts, subscriptionNote });
    result.email = await sendMail({ to: user.email, ...mail });
  }
  if (user.digest_push) {
    result.push = await push.sendToUser(user.id, { ...p, url: '/#/dashboard', tag: 'massar-weekly' });
  }
  return result;
}

async function runDigest({ institutionId = null, userId = null } = {}) {
  const insts = institutionId ? all('SELECT * FROM institutions WHERE id = ?', institutionId) : all('SELECT * FROM institutions');
  let users = 0;
  for (const inst of insts) {
    const members = all(
      `SELECT * FROM users WHERE institution_id = ? AND active = 1 AND password_hash IS NOT NULL ${userId ? 'AND id = ?' : ''}`,
      ...(userId ? [inst.id, userId] : [inst.id])
    );
    for (const u of members) {
      try {
        await digestForUser(u, inst);
        users++;
      } catch (e) {
        console.error('[digest] user', u.id, e.message);
      }
    }
  }
  console.log(`[digest] sent to ${users} user(s)`);
  return users;
}

/** ISO week id like "2026-W48" (Africa/Algiers is UTC+1; a Sunday-morning run stays in the same week). */
function weekId(d = new Date()) {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/**
 * The automatic Sunday run. Called by the in-process timer and, on hosts that sleep (Render free),
 * by an external scheduler — whichever comes first sends it; the other one is skipped.
 */
async function runScheduledDigest() {
  const week = weekId();
  if (getSetting('digest_last_week') === week) {
    console.log(`[digest] already sent for ${week}, skipped`);
    return { skipped: true, week };
  }
  setSetting('digest_last_week', week);
  const users = await runDigest();
  return { skipped: false, week, users };
}

function schedule() {
  const expr = process.env.DIGEST_CRON || '0 8 * * 0';
  const tz = process.env.DIGEST_TZ || 'Africa/Algiers';
  cron.schedule(expr, () => runScheduledDigest().catch(e => console.error('[digest]', e)), { timezone: tz });
  console.log(`[digest] scheduled "${expr}" (${tz})`);
}

module.exports = { runDigest, runScheduledDigest, schedule, weekId };

if (require.main === module && process.argv.includes('--run-now')) {
  require('./mailer').init();
  push.init();
  runDigest().then(() => process.exit(0));
}
