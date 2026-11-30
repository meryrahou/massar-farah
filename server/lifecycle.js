'use strict';
// Deterministic lifecycle engine — pure rule-based, no AI.
// transition to intermediate = closing_year + current_years
// final due year            = transition + intermediate_years

function currentYear() {
  return new Date().getFullYear();
}

/**
 * @returns {{transitionYear:number, dueYear:number, yearsRemaining:number,
 *   phase:'current'|'intermediate'|'final'|'done_permanent'|'done_eliminate'|'done_sampling',
 *   status:'active'|'near'|'due'|'overdue'|'done'}}
 */
function computeLifecycle(card, rule, year = currentYear()) {
  const cy = Number(rule?.current_years ?? 0);
  const iy = Number(rule?.intermediate_years ?? 0);
  const transitionYear = Number(card.closing_year) + cy;
  const dueYear = transitionYear + iy;
  const yearsRemaining = dueYear - year;

  let phase = 'current';
  if (card.stage === 'approved') phase = `done_${rule?.disposition || 'permanent'}`;
  else if (year >= dueYear) phase = 'final';
  else if (year >= transitionYear) phase = 'intermediate';

  let status = 'active';
  if (card.stage === 'approved') status = 'done';
  else if (yearsRemaining < 0) status = 'overdue';
  else if (yearsRemaining === 0) status = 'due';
  else if (yearsRemaining === 1) status = 'near';

  return { transitionYear, dueYear, yearsRemaining, phase, status };
}

const ALERT_STATUSES = ['near', 'due', 'overdue'];

module.exports = { computeLifecycle, currentYear, ALERT_STATUSES };
