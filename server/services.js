'use strict';
const { all, get, run } = require('./db');
const { computeLifecycle, ALERT_STATUSES } = require('./lifecycle');

/** Current subscription row (latest end date) + whether it is active today. */
function subscriptionOf(institutionId) {
  const sub = get('SELECT * FROM subscriptions WHERE institution_id = ? ORDER BY end_date DESC LIMIT 1', institutionId);
  const today = new Date().toISOString().slice(0, 10);
  if (!sub) return { active: false, none: true };
  const daysLeft = Math.ceil((new Date(sub.end_date) - new Date(today)) / 864e5);
  return { ...sub, active: sub.start_date <= today && sub.end_date >= today, daysLeft };
}

/** Cards with computed lifecycle. Correspondents only see their own unit. */
function enrichedCards(institutionId, user = null) {
  const scopeUnit = user && user.role === 'correspondent' ? user.unit_id || -1 : null;
  const rows = all(
    `SELECT c.*, u.name AS unit_name, u.code AS unit_code,
            r.code AS rule_code, r.title AS rule_title, r.current_years, r.intermediate_years, r.disposition
       FROM cards c
       JOIN org_units u ON u.id = c.unit_id
       JOIN tgda_rules r ON r.id = c.rule_id
      WHERE c.institution_id = ? ${scopeUnit !== null ? 'AND c.unit_id = ?' : ''}
      ORDER BY c.created_at DESC, c.id DESC`,
    ...(scopeUnit !== null ? [institutionId, scopeUnit] : [institutionId])
  );
  return rows.map(c => ({ ...c, ...computeLifecycle(c, c) }));
}

function alertsFor(institutionId, user) {
  return enrichedCards(institutionId, user)
    .filter(c => ALERT_STATUSES.includes(c.status))
    .sort((a, b) => a.yearsRemaining - b.yearsRemaining);
}

function audit(user, institutionId, category, action) {
  run('INSERT INTO audit_log(institution_id, user_id, user_name, category, action) VALUES (?,?,?,?,?)',
    institutionId, user ? user.id : null, user ? user.name : 'MASSAR', category, action);
}

function notify(userId, title, body, link = '#/dashboard') {
  run('INSERT INTO notifications(user_id, title, body, link) VALUES (?,?,?,?)', userId, title, body, link);
}

module.exports = { subscriptionOf, enrichedCards, alertsFor, audit, notify };
