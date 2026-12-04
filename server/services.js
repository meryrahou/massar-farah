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

/*
 * Who sees what of the retention schedule (and of the record cards built on it):
 *  - the archivists (archive director `admin`, archive supervisor `supervisor`) and the institution's
 *    first responsible (`approver`) see everything;
 *  - everyone else sees only their element of the classification plan and the elements beneath it
 *    (a direction sees its services; the HR service sees only HR). No element assigned → nothing.
 */
const FULL_SCHEDULE_ROLES = ['admin', 'supervisor', 'approver'];

/** null = everything; otherwise the list of unit ids this user may see. */
function scopeUnitIds(user) {
  if (!user || FULL_SCHEDULE_ROLES.includes(user.role)) return null;
  if (!user.unit_id) return [];
  const units = all('SELECT id, parent_id FROM org_units WHERE institution_id = ?', user.institution_id);
  const ids = new Set([user.unit_id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const u of units) if (!ids.has(u.id) && ids.has(u.parent_id)) { ids.add(u.id); grew = true; }
  }
  return [...ids];
}
const inScope = (scope, unitId) => scope === null || scope.includes(unitId);

/** Cards with computed lifecycle, limited to what the user may see. */
function enrichedCards(institutionId, user = null) {
  const scope = scopeUnitIds(user);
  const rows = all(
    `SELECT c.*, u.name AS unit_name, u.code AS unit_code,
            r.code AS rule_code, r.title AS rule_title, r.current_years, r.intermediate_years, r.disposition
       FROM cards c
       JOIN org_units u ON u.id = c.unit_id
       JOIN tgda_rules r ON r.id = c.rule_id
      WHERE c.institution_id = ?
      ORDER BY c.created_at DESC, c.id DESC`, institutionId
  ).filter(c => inScope(scope, c.unit_id));
  return rows.map(c => ({ ...c, ...computeLifecycle(c, c) }));
}

/** Retention rules the user may see (rules not attached to any element: full-access roles only). */
function visibleRules(institutionId, user) {
  const scope = scopeUnitIds(user);
  return all(
    `SELECT r.*, u.name AS unit_name, (SELECT COUNT(*) FROM cards c WHERE c.rule_id = r.id) AS cards_count
       FROM tgda_rules r LEFT JOIN org_units u ON u.id = r.unit_id
      WHERE r.institution_id = ? ORDER BY r.code`, institutionId
  ).filter(r => scope === null || (r.unit_id !== null && scope.includes(r.unit_id)));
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

module.exports = { subscriptionOf, enrichedCards, visibleRules, scopeUnitIds, inScope, FULL_SCHEDULE_ROLES, alertsFor, audit, notify };
