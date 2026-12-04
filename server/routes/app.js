'use strict';
const express = require('express');
const { all, get, run, tx } = require('../db');
const A = require('../auth');
const { bad, str, int, oneOf, email, wrap, lang, HttpError } = require('../util');
const { subscriptionOf, enrichedCards, visibleRules, scopeUnitIds, inScope, alertsFor, audit, notify } = require('../services');
const { computeLifecycle, currentYear } = require('../lifecycle');
const { createRequest } = require('./public');
const { sendMail } = require('../mailer');
const tpl = require('../emails/templates');
const { runDigest } = require('../digest');

const router = express.Router();
router.use(A.requireAuth, A.requireInstitution);

const J = (k, p = {}) => JSON.stringify({ k, p });
const notFound = () => new HttpError(404, 'not_found');
const forbidden = () => new HttpError(403, 'forbidden');

// Read-only mode when the subscription has expired: every write is refused,
// except personal settings, notifications and the renewal request itself.
const WRITE_ALLOWED_WHEN_EXPIRED = [/^\/me/, /^\/push/, /^\/notifications/, /^\/subscription\/renew/];
router.use((req, res, next) => {
  if (req.method === 'GET') return next();
  if (WRITE_ALLOWED_WHEN_EXPIRED.some(rx => rx.test(req.path))) return next();
  const sub = subscriptionOf(req.user.institution_id);
  if (!sub.active) return res.status(402).json({ error: 'subscription_expired' });
  next();
});

const inst = req => req.user.institution_id;

// =========================================================================
// DASHBOARD + NOTIFICATIONS
// =========================================================================
router.get('/dashboard', (req, res) => {
  const cards = enrichedCards(inst(req), req.user);
  const count = s => cards.filter(c => c.status === s).length;
  const phase = p => cards.filter(c => c.phase === p).length;
  res.json({
    year: currentYear(),
    total: cards.length,
    kpis: { active: count('active'), near: count('near'), due: count('due'), overdue: count('overdue'), done: count('done') },
    phases: {
      current: phase('current'),
      intermediate: phase('intermediate'),
      final: phase('final'),
      permanent: phase('done_permanent') + phase('done_sampling'),
      eliminate: phase('done_eliminate'),
    },
    alerts: alertsFor(inst(req), req.user),
    setup: ['admin', 'supervisor'].includes(req.user.role) ? setupProgress(inst(req), req.user.id) : null,
  });
});

/** Getting-started progress of an institution (dashboard checklist for the archive team). */
function setupProgress(institutionId, userId) {
  const n = (sql, ...a) => get(sql, institutionId, ...a).n;
  return {
    units: n('SELECT COUNT(*) AS n FROM org_units WHERE institution_id = ?'),
    unitsWithCorrespondent: n("SELECT COUNT(*) AS n FROM org_units WHERE institution_id = ? AND TRIM(COALESCE(correspondent, '')) <> ''"),
    rules: n('SELECT COUNT(*) AS n FROM tgda_rules WHERE institution_id = ?'),
    rulesLinked: n('SELECT COUNT(*) AS n FROM tgda_rules WHERE institution_id = ? AND unit_id IS NOT NULL'),
    cards: n('SELECT COUNT(*) AS n FROM cards WHERE institution_id = ?'),
    team: n('SELECT COUNT(*) AS n FROM users WHERE institution_id = ? AND active = 1 AND id <> ?', userId),
  };
}

router.get('/notifications', (req, res) => {
  const alerts = alertsFor(inst(req), req.user);
  const items = all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 20', req.user.id);
  const unread = get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', req.user.id).n;
  res.json({ alerts, items, unread });
});

router.post('/notifications/read', (req, res) => {
  run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL", req.user.id);
  res.json({ ok: true });
});

// =========================================================================
// ORGANIZATIONAL STRUCTURE
// =========================================================================
const UNIT_TYPES = ['directorate_general', 'directorate', 'department', 'service', 'office', 'branch'];
const UNIT_ROLES = ['correspondent', 'supervisor', 'approver'];

router.get('/units', (req, res) => {
  const units = all(
    `SELECT u.*, p.name AS parent_name,
       (SELECT COUNT(*) FROM cards c WHERE c.unit_id = u.id) AS cards_count,
       (SELECT COUNT(*) FROM tgda_rules r WHERE r.unit_id = u.id) AS rules_count,
       (SELECT COUNT(*) FROM org_units ch WHERE ch.parent_id = u.id) AS children_count,
       (SELECT COUNT(*) FROM users us WHERE us.unit_id = u.id) AS users_count
     FROM org_units u LEFT JOIN org_units p ON p.id = u.parent_id
     WHERE u.institution_id = ? ORDER BY (u.parent_id IS NOT NULL), u.code`, inst(req));
  const history = all('SELECT * FROM org_history WHERE institution_id = ? ORDER BY id DESC LIMIT 200', inst(req));
  res.json({ units, history });
});

function unitInput(req, b) {
  const parentId = b.parent_id ? int(b.parent_id, { min: 1, field: 'parent_id' }) : null;
  if (parentId && !get('SELECT id FROM org_units WHERE id = ? AND institution_id = ?', parentId, inst(req))) throw bad('invalid_choice', { field: 'parent_id' });
  return {
    code: str(b.code, { max: 30, required: true, field: 'code' }),
    name: str(b.name, { max: 200, required: true, field: 'name' }),
    type: oneOf(b.type, UNIT_TYPES, 'type'),
    parent_id: parentId,
    correspondent: str(b.correspondent, { max: 120, field: 'correspondent' }),
    role: oneOf(b.role || 'correspondent', UNIT_ROLES, 'role'),
  };
}

function uniqueGuard(fn) {
  try { return fn(); } catch (e) {
    if (String(e.message).includes('UNIQUE')) throw bad('duplicate_code');
    throw e;
  }
}

router.post('/units', A.requirePerm('units.write'), wrap((req, res) => {
  const u = unitInput(req, req.body);
  const id = uniqueGuard(() => tx(() => {
    const r = run('INSERT INTO org_units(institution_id, code, name, type, parent_id, correspondent, role) VALUES (?,?,?,?,?,?,?)',
      inst(req), u.code, u.name, u.type, u.parent_id, u.correspondent, u.role);
    run('INSERT INTO org_history(institution_id, type, unit_label, note, user_name) VALUES (?,?,?,?,?)',
      inst(req), 'created', `${u.name} (${u.code})`, JSON.stringify({ corr: u.correspondent }), req.user.name);
    audit(req.user, inst(req), 'org', J('unit.created', { name: u.name, code: u.code, corr: u.correspondent }));
    return Number(r.lastInsertRowid);
  }));
  res.json({ id });
}));

router.put('/units/:id', A.requirePerm('units.write'), wrap((req, res) => {
  const old = get('SELECT * FROM org_units WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!old) throw notFound();
  const u = unitInput(req, { ...old, ...req.body });
  if (u.parent_id === old.id) throw bad('invalid_choice', { field: 'parent_id' });
  const reason = str(req.body.reason, { max: 500, required: true, field: 'reason' });
  uniqueGuard(() => tx(() => {
    run('UPDATE org_units SET code=?, name=?, type=?, parent_id=?, correspondent=?, role=? WHERE id = ?',
      u.code, u.name, u.type, u.parent_id, u.correspondent, u.role, old.id);
    run('INSERT INTO org_history(institution_id, type, unit_label, note, user_name) VALUES (?,?,?,?,?)',
      inst(req), 'updated', `${u.name} (${u.code})`, JSON.stringify({ old_name: old.name !== u.name ? old.name : null, reason }), req.user.name);
    audit(req.user, inst(req), 'org', J('unit.updated', { code: u.code, corr: u.correspondent }));
  }));
  res.json({ ok: true });
}));

router.delete('/units/:id', A.requirePerm('units.write'), wrap((req, res) => {
  const u = get('SELECT * FROM org_units WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!u) throw notFound();
  const deps = {
    children: get('SELECT COUNT(*) n FROM org_units WHERE parent_id = ?', u.id).n,
    rules: get('SELECT COUNT(*) n FROM tgda_rules WHERE unit_id = ?', u.id).n,
    cards: get('SELECT COUNT(*) n FROM cards WHERE unit_id = ?', u.id).n,
  };
  if (deps.children || deps.rules || deps.cards) throw new HttpError(409, 'unit_in_use', deps);
  const reason = str(req.body?.reason, { max: 500, field: 'reason' });
  tx(() => {
    run('UPDATE users SET unit_id = NULL WHERE unit_id = ?', u.id);
    run('DELETE FROM org_units WHERE id = ?', u.id);
    run('INSERT INTO org_history(institution_id, type, unit_label, note, user_name) VALUES (?,?,?,?,?)',
      inst(req), 'deleted', `${u.name} (${u.code})`, JSON.stringify({ reason }), req.user.name);
    audit(req.user, inst(req), 'org', J('unit.deleted', { name: u.name, code: u.code }));
  });
  res.json({ ok: true });
}));

// Merge a unit into another: its rules, cards, users and sub-units move to the target,
// then it is removed. History keeps both names so earlier records stay traceable.
router.post('/units/:id/merge', A.requirePerm('units.write'), wrap((req, res) => {
  const src = get('SELECT * FROM org_units WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  const dst = get('SELECT * FROM org_units WHERE id = ? AND institution_id = ?', req.body?.target_id, inst(req));
  if (!src || !dst) throw notFound();
  if (src.id === dst.id) throw bad('invalid_choice', { field: 'target_id' });
  const reason = str(req.body?.reason, { max: 500, required: true, field: 'reason' });
  const moved = tx(() => {
    // if the target sits under the source, lift it to the source's parent first (no cycles)
    let p = dst.parent_id;
    while (p) {
      if (p === src.id) { run('UPDATE org_units SET parent_id = ? WHERE id = ?', src.parent_id, dst.id); break; }
      p = get('SELECT parent_id FROM org_units WHERE id = ?', p)?.parent_id;
    }
    const m = {
      cards: run('UPDATE cards SET unit_id = ? WHERE unit_id = ?', dst.id, src.id).changes,
      rules: run('UPDATE tgda_rules SET unit_id = ? WHERE unit_id = ?', dst.id, src.id).changes,
      users: run('UPDATE users SET unit_id = ? WHERE unit_id = ?', dst.id, src.id).changes,
      children: run('UPDATE org_units SET parent_id = ? WHERE parent_id = ? AND id != ?', dst.id, src.id, dst.id).changes,
    };
    run('DELETE FROM org_units WHERE id = ?', src.id);
    run('INSERT INTO org_history(institution_id, type, unit_label, note, user_name) VALUES (?,?,?,?,?)',
      inst(req), 'merged', `${src.name} (${src.code})`, JSON.stringify({ into: `${dst.name} (${dst.code})`, reason, moved: m }), req.user.name);
    audit(req.user, inst(req), 'org', J('unit.merged', { name: src.name, code: src.code, into: `${dst.name} (${dst.code})`, cards: m.cards, rules: m.rules }));
    return m;
  });
  res.json({ ok: true, moved });
}));

// =========================================================================
// TGDA RULES
// =========================================================================
const DISPOSITIONS = ['permanent', 'eliminate', 'sampling'];

router.get('/rules', (req, res) => {
  const rules = visibleRules(inst(req), req.user);
  const full = scopeUnitIds(req.user) === null;
  const codes = new Set(rules.map(r => r.code));
  const log = all('SELECT * FROM rule_log WHERE institution_id = ? ORDER BY id DESC LIMIT 200', inst(req))
    .filter(l => full || codes.has(l.rule_code));
  res.json({ rules, log, scoped: !full });
});

function ruleInput(req, b) {
  const unitId = b.unit_id ? int(b.unit_id, { min: 1, field: 'unit_id' }) : null;
  if (unitId && !get('SELECT id FROM org_units WHERE id = ? AND institution_id = ?', unitId, inst(req))) throw bad('invalid_choice', { field: 'unit_id' });
  return {
    code: str(b.code, { max: 30, required: true, field: 'code' }),
    title: str(b.title, { max: 250, required: true, field: 'title' }),
    description: str(b.description, { max: 2000, field: 'description' }),
    medium: str(b.medium, { max: 100, field: 'medium' }),
    unit_id: unitId,
    secondary_holder: str(b.secondary_holder, { max: 200, field: 'secondary_holder' }),
    current_years: int(b.current_years, { min: 0, max: 100, field: 'current_years' }),
    intermediate_years: int(b.intermediate_years, { min: 0, max: 200, field: 'intermediate_years' }),
    disposition: oneOf(b.disposition, DISPOSITIONS, 'disposition'),
    historical_value: str(b.historical_value, { max: 300, field: 'historical_value' }),
    notes: str(b.notes, { max: 1000, field: 'notes' }),
  };
}

router.post('/rules', A.requirePerm('rules.write'), wrap((req, res) => {
  const r = ruleInput(req, req.body);
  const id = uniqueGuard(() => tx(() => {
    const ins = run(`INSERT INTO tgda_rules(institution_id, code, title, description, medium, unit_id, secondary_holder,
        current_years, intermediate_years, disposition, historical_value, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      inst(req), r.code, r.title, r.description, r.medium, r.unit_id, r.secondary_holder, r.current_years, r.intermediate_years, r.disposition, r.historical_value, r.notes);
    run('INSERT INTO rule_log(institution_id, rule_code, change_type, details, reason, user_name) VALUES (?,?,?,?,?,?)',
      inst(req), r.code, 'created', JSON.stringify({ title: r.title, cy: r.current_years, iy: r.intermediate_years, disp: r.disposition }), str(req.body.reason, { max: 500 }), req.user.name);
    audit(req.user, inst(req), 'rule', J('rule.created', { code: r.code, title: r.title, cy: r.current_years, iy: r.intermediate_years }));
    return Number(ins.lastInsertRowid);
  }));
  res.json({ id });
}));

/**
 * Bulk import from an Excel retention schedule (parsed in the browser; the file itself is never stored).
 * body: { plan: [{ code, name, level, parent }], rules: [{ code, title, description, medium, unit_code,
 *         secondary_holder, current_years, intermediate_years, disposition, historical_value, notes }] }
 * Plan elements and rules whose code already exists are skipped. Everything happens in one transaction.
 */
router.post('/rules/import', A.requirePerm('rules.write'), wrap((req, res) => {
  const plan = Array.isArray(req.body?.plan) ? req.body.plan.slice(0, 500) : [];
  const rules = Array.isArray(req.body?.rules) ? req.body.rules.slice(0, 3000) : [];
  if (plan.length && !A.can(req.user, 'units.write')) throw forbidden();
  const result = { plan_created: 0, plan_existing: 0, rules_created: 0, rules_skipped: [] };
  tx(() => {
    const unitByCode = new Map(all('SELECT id, code FROM org_units WHERE institution_id = ?', inst(req)).map(u => [String(u.code), u.id]));
    // parents before children
    const ordered = [...plan].sort((a, b) => String(a.code).split('.').length - String(b.code).split('.').length);
    for (const p of ordered) {
      const code = str(p.code, { max: 30, required: true, field: 'code' });
      if (unitByCode.has(code)) { result.plan_existing++; continue; }
      const name = str(p.name, { max: 200, required: true, field: 'name' });
      const type = Number(p.level) <= 1 ? 'directorate' : 'service';
      const parentId = p.parent ? unitByCode.get(String(p.parent)) || null : null;
      const r = run('INSERT INTO org_units(institution_id, code, name, type, parent_id, correspondent, role) VALUES (?,?,?,?,?,?,?)',
        inst(req), code, name, type, parentId, '', 'correspondent');
      unitByCode.set(code, Number(r.lastInsertRowid));
      run('INSERT INTO org_history(institution_id, type, unit_label, note, user_name) VALUES (?,?,?,?,?)',
        inst(req), 'created', `${name} (${code})`, JSON.stringify({ reason: 'Excel' }), req.user.name);
      result.plan_created++;
    }
    const existingRules = new Set(all('SELECT code FROM tgda_rules WHERE institution_id = ?', inst(req)).map(r => String(r.code)));
    for (const x of rules) {
      const code = String(x.code || '').trim();
      if (!code) continue;
      if (existingRules.has(code)) { result.rules_skipped.push(code); continue; }
      const r = ruleInput(req, { ...x, unit_id: x.unit_code ? unitByCode.get(String(x.unit_code)) || null : null, code });
      run(`INSERT INTO tgda_rules(institution_id, code, title, description, medium, unit_id, secondary_holder,
          current_years, intermediate_years, disposition, historical_value, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        inst(req), r.code, r.title, r.description, r.medium, r.unit_id, r.secondary_holder, r.current_years, r.intermediate_years, r.disposition, r.historical_value, r.notes);
      run('INSERT INTO rule_log(institution_id, rule_code, change_type, details, reason, user_name) VALUES (?,?,?,?,?,?)',
        inst(req), r.code, 'created', JSON.stringify({ title: r.title, cy: r.current_years, iy: r.intermediate_years, disp: r.disposition }), 'Excel', req.user.name);
      existingRules.add(code);
      result.rules_created++;
    }
    audit(req.user, inst(req), 'rule', J('rule.imported', { rules: result.rules_created, plan: result.plan_created }));
  });
  res.json(result);
}));

router.put('/rules/:id', A.requirePerm('rules.write'), wrap((req, res) => {
  const old = get('SELECT * FROM tgda_rules WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!old) throw notFound();
  const r = ruleInput(req, { ...old, ...req.body });
  const reason = str(req.body.reason, { max: 500, required: true, field: 'reason' });
  const affected = get('SELECT COUNT(*) n FROM cards WHERE rule_id = ?', old.id).n;
  uniqueGuard(() => tx(() => {
    run(`UPDATE tgda_rules SET code=?, title=?, description=?, medium=?, unit_id=?, secondary_holder=?, current_years=?,
         intermediate_years=?, disposition=?, historical_value=?, notes=? WHERE id = ?`,
      r.code, r.title, r.description, r.medium, r.unit_id, r.secondary_holder, r.current_years, r.intermediate_years, r.disposition, r.historical_value, r.notes, old.id);
    run('INSERT INTO rule_log(institution_id, rule_code, change_type, details, reason, user_name) VALUES (?,?,?,?,?,?)',
      inst(req), r.code, 'updated', JSON.stringify({
        title: r.title, cy: r.current_years, iy: r.intermediate_years, disp: r.disposition,
        prev: { cy: old.current_years, iy: old.intermediate_years, disp: old.disposition }, affected,
      }), reason, req.user.name);
    audit(req.user, inst(req), 'rule', J('rule.updated', { code: r.code, cy: r.current_years, iy: r.intermediate_years, reason }));
  }));
  res.json({ ok: true });
}));

router.delete('/rules/:id', A.requirePerm('rules.write'), wrap((req, res) => {
  const r = get('SELECT * FROM tgda_rules WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!r) throw notFound();
  const cards = get('SELECT COUNT(*) n FROM cards WHERE rule_id = ?', r.id).n;
  if (cards) throw new HttpError(409, 'rule_in_use', { cards });
  const reason = str(req.body?.reason, { max: 500, field: 'reason' });
  tx(() => {
    run('DELETE FROM tgda_rules WHERE id = ?', r.id);
    run('INSERT INTO rule_log(institution_id, rule_code, change_type, details, reason, user_name) VALUES (?,?,?,?,?,?)',
      inst(req), r.code, 'deleted', JSON.stringify({ title: r.title }), reason, req.user.name);
    audit(req.user, inst(req), 'rule', J('rule.deleted', { code: r.code }));
  });
  res.json({ ok: true });
}));

// =========================================================================
// METADATA CARDS (lifecycle tracking — no files, ever)
// =========================================================================
router.get('/cards', (req, res) => res.json({ cards: enrichedCards(inst(req), req.user), year: currentYear() }));

/** One card with its rule, producing element, author and full history (detail panel). */
router.get('/cards/:id', (req, res) => {
  const c = enrichedCards(inst(req), req.user).find(x => x.id === Number(req.params.id));
  if (!c) {
    const exists = get('SELECT id FROM cards WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
    return res.status(exists ? 403 : 404).json({ error: exists ? 'forbidden' : 'not_found' });
  }
  const rule = get('SELECT id, code, title, description, medium, current_years, intermediate_years, disposition, historical_value, notes FROM tgda_rules WHERE id = ?', c.rule_id);
  const unit = get(`SELECT u.id, u.code, u.name, u.type, u.correspondent, p.name AS parent_name
                      FROM org_units u LEFT JOIN org_units p ON p.id = u.parent_id WHERE u.id = ?`, c.unit_id);
  const author = c.created_by ? get('SELECT name FROM users WHERE id = ?', c.created_by) : null;
  // History: entries recorded with the card id, or (older entries) with its reference code.
  const history = all(`SELECT id, user_name, category, action, created_at FROM audit_log
                        WHERE institution_id = ? AND category IN ('card','approval')
                          AND CASE WHEN json_valid(action) THEN (json_extract(action, '$.p.id') = ? OR json_extract(action, '$.p.ref') = ?) ELSE 0 END
                        ORDER BY created_at DESC, id DESC LIMIT 200`, inst(req), c.id, c.ref_code);
  res.json({ card: { ...c, author_name: author?.name || null }, rule, unit, history, year: currentYear() });
});

function cardInput(req, b) {
  const scope = scopeUnitIds(req.user);
  const rule = get('SELECT * FROM tgda_rules WHERE id = ? AND institution_id = ?', b.rule_id, inst(req));
  if (!rule || (scope !== null && !inScope(scope, rule.unit_id))) throw bad('invalid_choice', { field: 'rule_id' });
  let unitId = int(b.unit_id, { min: 1, field: 'unit_id' });
  if (scope !== null) {
    if (!scope.length) throw forbidden();
    if (!scope.includes(unitId)) unitId = req.user.unit_id;
  }
  if (!get('SELECT id FROM org_units WHERE id = ? AND institution_id = ?', unitId, inst(req))) throw bad('invalid_choice', { field: 'unit_id' });
  return {
    rule,
    ref_code: str(b.ref_code, { max: 60, required: true, field: 'ref_code' }),
    subject: str(b.subject, { max: 300, required: true, field: 'subject' }),
    unit_id: unitId,
    closing_year: int(b.closing_year, { min: 1900, max: currentYear() + 5, field: 'closing_year' }),
    location: str(b.location, { max: 300, field: 'location' }),
  };
}

function ownCard(req, id) {
  const c = get('SELECT * FROM cards WHERE id = ? AND institution_id = ?', id, inst(req));
  if (!c) throw notFound();
  if (!inScope(scopeUnitIds(req.user), c.unit_id)) throw forbidden();
  return c;
}

router.post('/cards', A.requirePerm('cards.write'), wrap((req, res) => {
  const c = cardInput(req, req.body);
  const calc = computeLifecycle({ closing_year: c.closing_year, stage: 'normal' }, c.rule);
  const id = uniqueGuard(() => tx(() => {
    const r = run('INSERT INTO cards(institution_id, ref_code, subject, rule_id, unit_id, closing_year, location, created_by) VALUES (?,?,?,?,?,?,?,?)',
      inst(req), c.ref_code, c.subject, c.rule.id, c.unit_id, c.closing_year, c.location, req.user.id);
    const newId = Number(r.lastInsertRowid);
    audit(req.user, inst(req), 'card', J('card.created', { id: newId, ref: c.ref_code, subject: c.subject, due: calc.dueYear }));
    return newId;
  }));
  res.json({ id });
}));

router.put('/cards/:id', A.requirePerm('cards.write'), wrap((req, res) => {
  const old = ownCard(req, req.params.id);
  if (old.stage === 'approved') throw new HttpError(409, 'card_locked');
  const c = cardInput(req, { ...old, ...req.body });
  uniqueGuard(() => tx(() => {
    run("UPDATE cards SET ref_code=?, subject=?, rule_id=?, unit_id=?, closing_year=?, location=?, updated_at=datetime('now') WHERE id = ?",
      c.ref_code, c.subject, c.rule.id, c.unit_id, c.closing_year, c.location, old.id);
    const changed = ['ref_code', 'subject', 'rule_id', 'unit_id', 'closing_year', 'location'].filter(k => String(old[k] ?? '') !== String(k === 'rule_id' ? c.rule.id : c[k] ?? ''));
    audit(req.user, inst(req), 'card', J('card.updated', { id: old.id, ref: c.ref_code, fields: changed, ...(old.ref_code !== c.ref_code ? { from: old.ref_code } : {}) }));
  }));
  res.json({ ok: true });
}));

router.delete('/cards/:id', A.requirePerm('cards.delete'), wrap((req, res) => {
  const c = ownCard(req, req.params.id);
  tx(() => {
    run('DELETE FROM cards WHERE id = ?', c.id);
    audit(req.user, inst(req), 'card', J('card.deleted', { id: c.id, ref: c.ref_code, subject: c.subject }));
  });
  res.json({ ok: true });
}));

// =========================================================================
// WORKFLOW & AUDIT
// =========================================================================
router.get('/workflow', (req, res) => {
  const pending = enrichedCards(inst(req), req.user).filter(c => c.stage !== 'approved' && c.yearsRemaining <= 1)
    .sort((a, b) => a.yearsRemaining - b.yearsRemaining);
  res.json({ pending });
});

router.post('/workflow/:id/approve', A.requirePerm('workflow.approve'), wrap((req, res) => {
  const c = get(`SELECT c.*, r.current_years, r.intermediate_years, r.disposition FROM cards c JOIN tgda_rules r ON r.id = c.rule_id
                 WHERE c.id = ? AND c.institution_id = ?`, req.params.id, inst(req));
  if (!c) throw notFound();
  if (c.stage === 'approved') throw new HttpError(409, 'already_approved');
  const calc = computeLifecycle(c, c);
  if (calc.yearsRemaining > 0) throw new HttpError(409, 'not_due_yet');
  const note = str(req.body?.note, { max: 500, field: 'note' });
  tx(() => {
    run("UPDATE cards SET stage='approved', action_taken=?, approved_by=?, approved_at=datetime('now'), updated_at=datetime('now') WHERE id = ?",
      JSON.stringify({ disp: c.disposition, note }), req.user.name, c.id);
    audit(req.user, inst(req), 'approval', J('card.approved', { id: c.id, ref: c.ref_code, disp: c.disposition, note }));
    // Tell the people concerned (card author, archive director, archivists), with a link to the card itself.
    const recipients = all(`SELECT id FROM users WHERE institution_id = ? AND active = 1 AND id <> ?
                              AND (role IN ('admin','supervisor') OR id = ?)`, inst(req), req.user.id, c.created_by || 0);
    const title = J('card.approved', { ref: c.ref_code, subject: c.subject, disp: c.disposition, by: req.user.name });
    recipients.forEach(u => notify(u.id, title, '', `#/lifecycle/card/${c.id}`));
  });
  res.json({ ok: true });
}));

/**
 * Batch approval: several due cards approved at once under one record reference (one PV for a
 * destruction / transfer campaign). Cards that cannot be approved are skipped and reported.
 */
router.post('/workflow/approve-batch', A.requirePerm('workflow.approve'), wrap((req, res) => {
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw bad('required', { field: 'ids' });
  if (ids.length > 500) throw bad('too_many', { field: 'ids' });
  const note = str(req.body?.note, { max: 500, field: 'note' });
  const scope = scopeUnitIds(req.user);
  const approved = [];
  const skipped = [];
  tx(() => {
    for (const id of ids) {
      const c = get(`SELECT c.*, r.current_years, r.intermediate_years, r.disposition FROM cards c JOIN tgda_rules r ON r.id = c.rule_id
                     WHERE c.id = ? AND c.institution_id = ?`, id, inst(req));
      if (!c || !inScope(scope, c.unit_id)) { skipped.push({ id, reason: 'not_found' }); continue; }
      if (c.stage === 'approved') { skipped.push({ id, ref: c.ref_code, reason: 'already_approved' }); continue; }
      if (computeLifecycle(c, c).yearsRemaining > 0) { skipped.push({ id, ref: c.ref_code, reason: 'not_due_yet' }); continue; }
      run("UPDATE cards SET stage='approved', action_taken=?, approved_by=?, approved_at=datetime('now'), updated_at=datetime('now') WHERE id = ?",
        JSON.stringify({ disp: c.disposition, note, batch: ids.length }), req.user.name, c.id);
      audit(req.user, inst(req), 'approval', J('card.approved', { id: c.id, ref: c.ref_code, disp: c.disposition, note }));
      approved.push({ id: c.id, ref: c.ref_code, subject: c.subject, disp: c.disposition, created_by: c.created_by });
    }
    if (!approved.length) return;
    const byDisp = {};
    approved.forEach(a => { byDisp[a.disp] = (byDisp[a.disp] || 0) + 1; });
    audit(req.user, inst(req), 'approval', J('batch.approved', { n: approved.length, note, refs: approved.map(a => a.ref) }));
    // One notification per person concerned (archive director, archivists, authors of the cards).
    const creators = [...new Set(approved.map(a => a.created_by).filter(Boolean))];
    const recipients = all(`SELECT id FROM users WHERE institution_id = ? AND active = 1 AND id <> ?
                              AND (role IN ('admin','supervisor') ${creators.length ? `OR id IN (${creators.map(() => '?').join(',')})` : ''})`,
      inst(req), req.user.id, ...creators);
    const title = approved.length === 1
      ? J('card.approved', { ref: approved[0].ref, subject: approved[0].subject, disp: approved[0].disp, by: req.user.name })
      : J('batch.approved', { n: approved.length, note, by: req.user.name });
    const link = approved.length === 1 ? `#/lifecycle/card/${approved[0].id}` : '#/workflow';
    recipients.forEach(u => notify(u.id, title, '', link));
  });
  if (!approved.length) throw new HttpError(409, 'nothing_to_approve', { skipped });
  res.json({ approved: approved.map(({ id, ref, disp }) => ({ id, ref, disp })), skipped });
}));

/** Audit filters shared by the list, its count and the CSV export. */
function auditWhere(req) {
  const where = ['institution_id = ?'];
  const args = [inst(req)];
  const q = String(req.query.q || '').trim().slice(0, 100);
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, m => '\\' + m)}%`;
    where.push("(action LIKE ? ESCAPE '\\' OR user_name LIKE ? ESCAPE '\\')"); args.push(like, like);
  }
  if (req.query.user) { where.push('user_name = ?'); args.push(String(req.query.user).slice(0, 200)); }
  if (req.query.category) { where.push('category = ?'); args.push(String(req.query.category).slice(0, 40)); }
  const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  if (day(req.query.from)) { where.push('created_at >= ?'); args.push(`${day(req.query.from)} 00:00:00`); }
  if (day(req.query.to)) { where.push("created_at < datetime(?, '+1 day')"); args.push(day(req.query.to)); }
  return { sql: where.join(' AND '), args };
}

router.get('/audit', A.requirePerm('audit.read'), (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, req.query.export ? 20000 : 500);
  const before = Number(req.query.before) || Number.MAX_SAFE_INTEGER;
  const w = auditWhere(req);
  const rows = all(`SELECT * FROM audit_log WHERE ${w.sql} AND id < ? ORDER BY id DESC LIMIT ?`, ...w.args, before, limit);
  // Link card entries to their card (by id, or by reference code for older entries) so the list can open it.
  const refs = new Map(all('SELECT id, ref_code FROM cards WHERE institution_id = ?', inst(req)).map(c => [c.ref_code, c.id]));
  const ids = new Set(refs.values());
  rows.forEach(r => {
    if (r.category !== 'card' && r.category !== 'approval') return;
    let a = null; try { a = JSON.parse(r.action); } catch (_) { return; }
    if (!a?.p || a.k === 'card.deleted' || a.k === 'batch.approved') return;
    const id = ids.has(a.p.id) ? a.p.id : refs.get(a.p.ref);
    if (id) r.card_id = id;
  });
  const out = { logs: rows };
  if (!req.query.before) out.total = get(`SELECT COUNT(*) AS n FROM audit_log WHERE ${w.sql}`, ...w.args).n;
  res.json(out);
});

/** Values offered by the audit filters. */
router.get('/audit/facets', A.requirePerm('audit.read'), (req, res) => {
  res.json({
    users: all("SELECT DISTINCT user_name FROM audit_log WHERE institution_id = ? AND user_name IS NOT NULL AND user_name <> '' ORDER BY user_name", inst(req)).map(r => r.user_name),
    categories: all('SELECT DISTINCT category FROM audit_log WHERE institution_id = ? ORDER BY category', inst(req)).map(r => r.category),
  });
});

router.post('/reports/exported', wrap((req, res) => {
  const format = oneOf(req.body.format, ['csv', 'pdf', 'audit'], 'format');
  audit(req.user, inst(req), 'export', J(`export.${format}`, { rows: Number(req.body.rows) || 0 }));
  res.json({ ok: true });
}));

// =========================================================================
// SEARCH (logged-in only)
// =========================================================================
router.get('/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q.length < 2) return res.json({ results: [] });
  const has = (...vals) => vals.some(v => String(v || '').toLowerCase().includes(q));
  const results = [];
  enrichedCards(inst(req), req.user).forEach(c => {
    if (has(c.ref_code, c.subject, c.unit_name, c.location)) results.push({ type: 'card', id: c.id, title: `${c.ref_code} — ${c.subject}`, sub: c.unit_name, view: 'lifecycle', status: c.status });
  });
  visibleRules(inst(req), req.user).forEach(r => {
    if (has(r.code, r.title, r.description)) results.push({ type: 'rule', id: r.id, title: `${r.code} — ${r.title}`, sub: `${r.current_years}+${r.intermediate_years}`, view: 'tgda', disp: r.disposition });
  });
  all('SELECT * FROM org_units WHERE institution_id = ?', inst(req)).forEach(u => {
    if (has(u.code, u.name, u.correspondent)) results.push({ type: 'unit', id: u.id, title: `${u.name} (${u.code})`, sub: u.correspondent || '', view: 'structure' });
  });
  res.json({ results: results.slice(0, 30), q });
});

// =========================================================================
// USERS (institution admin)
// =========================================================================
const INST_ROLES = ['admin', 'supervisor', 'approver', 'correspondent', 'viewer'];
const ROLE_LABEL = {
  ar: { admin: 'مدير الأرشيف (صلاحية كاملة)', supervisor: 'أرشيفي (مشرف أرشيف)', approver: 'المسؤول الأول (مصادق نهائي)', correspondent: 'مراسل مديرية / مصلحة', viewer: 'اطلاع فقط على جزئه' },
  fr: { admin: 'Directeur des archives (accès complet)', supervisor: 'Archiviste (superviseur)', approver: 'Premier responsable (validateur final)', correspondent: 'Correspondant de direction / service', viewer: 'Consultation de sa partie' },
  en: { admin: 'Archives director (full access)', supervisor: 'Archivist (supervisor)', approver: 'Head of institution (final approver)', correspondent: 'Directorate / service correspondent', viewer: 'View own part only' },
};

router.get('/users', A.requirePerm('users.manage'), (req, res) => {
  res.json({
    users: all(`SELECT us.id, us.email, us.name, us.title, us.role, us.unit_id, us.active, us.lang, us.last_login, us.created_at,
                  (us.password_hash IS NOT NULL) AS activated, u.name AS unit_name
                FROM users us LEFT JOIN org_units u ON u.id = us.unit_id WHERE us.institution_id = ? ORDER BY us.created_at`, inst(req)),
  });
});

async function sendInvite(user, orgName) {
  const token = A.createAuthToken(user.id, 'set_password', 72);
  const l = lang(user.lang);
  return sendMail({ to: user.email, ...tpl.invitation({ lang: l, name: user.name, orgName, roleLabel: ROLE_LABEL[l][user.role], link: `${tpl.APP_URL()}/#/set-password/${token}` }) });
}

function userInput(req, b) {
  const role = oneOf(b.role, INST_ROLES, 'role');
  const unitId = b.unit_id ? int(b.unit_id, { min: 1, field: 'unit_id' }) : null;
  if (unitId && !get('SELECT id FROM org_units WHERE id = ? AND institution_id = ?', unitId, inst(req))) throw bad('invalid_choice', { field: 'unit_id' });
  if (role === 'correspondent' && !unitId) throw bad('required', { field: 'unit_id' });
  return {
    name: str(b.name, { max: 120, required: true, field: 'name' }),
    title: str(b.title, { max: 120, field: 'title' }),
    role, unit_id: unitId,
    lang: lang(b.lang),
  };
}

router.post('/users', A.requirePerm('users.manage'), wrap(async (req, res) => {
  const u = userInput(req, req.body);
  const em = email(req.body.email);
  if (get('SELECT id FROM users WHERE email = ?', em)) throw bad('email_taken');
  const r = run('INSERT INTO users(institution_id, email, name, title, role, unit_id, lang) VALUES (?,?,?,?,?,?,?)',
    inst(req), em, u.name, u.title, u.role, u.unit_id, u.lang);
  const user = get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid);
  audit(req.user, inst(req), 'users', J('user.invited', { email: em, role: u.role }));
  const orgName = get('SELECT name FROM institutions WHERE id = ?', inst(req)).name;
  await sendInvite(user, orgName);
  res.json({ id: user.id, email: user.email });
}));

router.put('/users/:id', A.requirePerm('users.manage'), wrap((req, res) => {
  const old = get('SELECT * FROM users WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!old) throw notFound();
  const u = userInput(req, { ...old, ...req.body });
  const active = req.body.active === undefined ? old.active : (req.body.active ? 1 : 0);
  if (old.id === req.user.id && (u.role !== 'admin' || !active)) throw bad('cannot_demote_self');
  run('UPDATE users SET name=?, title=?, role=?, unit_id=?, lang=?, active=? WHERE id = ?', u.name, u.title, u.role, u.unit_id, u.lang, active, old.id);
  if (!active) run('DELETE FROM sessions WHERE user_id = ?', old.id);
  audit(req.user, inst(req), 'users', J('user.updated', { email: old.email, role: u.role, active }));
  res.json({ ok: true });
}));

// Set a user's password directly (useful while no email server is configured). Returned once.
router.post('/users/:id/password', A.requirePerm('users.manage'), wrap((req, res) => {
  const u = get('SELECT * FROM users WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!u) throw notFound();
  let pw = String(req.body?.password || '').trim();
  if (!pw) pw = `${require('node:crypto').randomBytes(8).toString('base64url').replace(/[-_]/g, 'x')}7m`;
  else if (!A.validatePassword(pw)) throw bad('weak_password');
  run('UPDATE users SET password_hash = ? WHERE id = ?', A.hashPassword(pw), u.id);
  if (u.id !== req.user.id) run('DELETE FROM sessions WHERE user_id = ?', u.id);
  audit(req.user, inst(req), 'users', J('user.password_set', { email: u.email }));
  res.json({ email: u.email, password: pw });
}));

router.post('/users/:id/resend', A.requirePerm('users.manage'), wrap(async (req, res) => {
  const user = get('SELECT * FROM users WHERE id = ? AND institution_id = ?', req.params.id, inst(req));
  if (!user) throw notFound();
  const orgName = get('SELECT name FROM institutions WHERE id = ?', inst(req)).name;
  await sendInvite(user, orgName);
  res.json({ ok: true });
}));

// =========================================================================
// ME / INSTITUTION / SUBSCRIPTION / PUSH / DIGEST
// =========================================================================
router.put('/me', wrap((req, res) => {
  const b = req.body;
  run('UPDATE users SET name = ?, title = ?, lang = ?, digest_email = ?, digest_push = ? WHERE id = ?',
    str(b.name ?? req.user.name, { max: 120, required: true, field: 'name' }),
    str(b.title ?? req.user.title, { max: 120, field: 'title' }),
    lang(b.lang ?? req.user.lang),
    (b.digest_email ?? req.user.digest_email) ? 1 : 0,
    (b.digest_push ?? req.user.digest_push) ? 1 : 0,
    req.user.id);
  res.json({ ok: true });
}));

router.post('/me/password', wrap((req, res) => {
  const row = get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
  if (!A.verifyPassword(String(req.body.current || ''), row.password_hash)) throw bad('invalid_credentials');
  if (!A.validatePassword(req.body.password)) throw bad('weak_password');
  run('UPDATE users SET password_hash = ? WHERE id = ?', A.hashPassword(req.body.password), req.user.id);
  res.json({ ok: true });
}));

router.put('/institution', A.requirePerm('users.manage'), wrap((req, res) => {
  const b = req.body;
  run('UPDATE institutions SET name = ?, phone = ?, address = ? WHERE id = ?',
    str(b.name, { max: 200, required: true, field: 'name' }), str(b.phone, { max: 40 }), str(b.address, { max: 300 }), inst(req));
  audit(req.user, inst(req), 'settings', J('inst.updated'));
  res.json({ ok: true });
}));

router.get('/subscription', (req, res) => {
  res.json({
    current: subscriptionOf(inst(req)),
    history: all('SELECT * FROM subscriptions WHERE institution_id = ? ORDER BY end_date DESC', inst(req)),
    requests: all("SELECT ref, plan, amount, months, plan_name, status, created_at FROM activation_requests WHERE institution_id = ? ORDER BY id DESC LIMIT 10", inst(req)),
  });
});

router.get('/subscription/invoice/:ref', wrap(async (req, res) => {
  const r = get('SELECT * FROM activation_requests WHERE ref = ? AND institution_id = ?', req.params.ref, inst(req));
  if (!r) throw notFound();
  await require('./public').sendProforma(res, r);
}));

router.post('/subscription/renew', A.requirePerm('subscription.manage'), wrap(async (req, res) => {
  const plan = String(req.body.plan || '');            // checked against the Kiosk offers in createRequest
  const i = get('SELECT * FROM institutions WHERE id = ?', inst(req));
  const pending = get("SELECT ref FROM activation_requests WHERE institution_id = ? AND kind = 'renewal' AND status = 'awaiting_payment'", i.id);
  if (pending) throw new HttpError(409, 'renewal_pending', { ref: pending.ref });
  const ref = await createRequest({
    kind: 'renewal', orgName: i.name, orgType: i.type, plan, contactName: req.user.name,
    emailAddr: req.user.email, phone: i.phone, message: '', lng: lang(req.user.lang), institutionId: i.id,
  });
  audit(req.user, inst(req), 'subscription', J('sub.renewal_requested', { plan, ref }));
  res.json({ ok: true, ref });
}));

router.post('/push/subscribe', wrap((req, res) => {
  const s = req.body || {};
  if (!s.endpoint || !s.keys?.p256dh || !s.keys?.auth) throw bad('invalid_subscription');
  run(`INSERT INTO push_subscriptions(user_id, endpoint, p256dh, auth) VALUES (?,?,?,?)
       ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    req.user.id, String(s.endpoint), String(s.keys.p256dh), String(s.keys.auth));
  res.json({ ok: true });
}));

router.post('/push/unsubscribe', wrap((req, res) => {
  run('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?', req.user.id, String(req.body.endpoint || ''));
  res.json({ ok: true });
}));

router.post('/digest/send', wrap(async (req, res) => {
  const scope = req.body.scope === 'all' && A.can(req.user, 'digest.send') ? 'all' : 'me';
  const n = await runDigest({ institutionId: inst(req), userId: scope === 'me' ? req.user.id : null });
  if (scope === 'all') audit(req.user, inst(req), 'settings', J('digest.sent', { n }));
  res.json({ ok: true, users: n });
}));

module.exports = { router, ROLE_LABEL };
