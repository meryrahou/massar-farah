'use strict';
// Due-date engine: transfer = closing + current period; final due = transfer + intermediate period.
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeLifecycle } = require('../server/lifecycle');

const rule = (cy, iy, disposition = 'eliminate') => ({ current_years: cy, intermediate_years: iy, disposition });
const card = (closing_year, stage = 'normal') => ({ closing_year, stage });

test('computes transfer and final due years from the rule periods', () => {
  const r = computeLifecycle(card(2020), rule(3, 5), 2024);
  assert.equal(r.transitionYear, 2023);
  assert.equal(r.dueYear, 2028);
  assert.equal(r.yearsRemaining, 4);
});

test('status follows the years remaining', () => {
  const r = rule(2, 3);                       // due year = closing + 5
  assert.equal(computeLifecycle(card(2020), r, 2023).status, 'active');   // 2 years left
  assert.equal(computeLifecycle(card(2020), r, 2024).status, 'near');     // 1 year left
  assert.equal(computeLifecycle(card(2020), r, 2025).status, 'due');      // due this year
  assert.equal(computeLifecycle(card(2020), r, 2026).status, 'overdue');  // a year late
});

test('phase moves current → intermediate → final at the right years', () => {
  const r = rule(2, 3);                       // transfer 2022, due 2025
  assert.equal(computeLifecycle(card(2020), r, 2021).phase, 'current');
  assert.equal(computeLifecycle(card(2020), r, 2022).phase, 'intermediate');
  assert.equal(computeLifecycle(card(2020), r, 2024).phase, 'intermediate');
  assert.equal(computeLifecycle(card(2020), r, 2025).phase, 'final');
});

test('an approved card is done, whatever the year, with the phase of its disposition', () => {
  for (const d of ['eliminate', 'sampling', 'permanent']) {
    const r = computeLifecycle(card(2000, 'approved'), rule(1, 1, d), 2030);
    assert.equal(r.status, 'done');
    assert.equal(r.phase, `done_${d}`);
  }
});

test('zero-length periods are handled (immediate transfer and due date)', () => {
  const r = computeLifecycle(card(2024), rule(0, 0), 2024);
  assert.equal(r.transitionYear, 2024);
  assert.equal(r.dueYear, 2024);
  assert.equal(r.status, 'due');
  assert.equal(r.phase, 'final');
});
