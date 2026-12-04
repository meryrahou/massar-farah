'use strict';
// API tests against a real server and a fresh demo institution (see helpers.js).
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client } = require('./helpers');

describe('MASSAR API (demo institution)', () => {
  let srv;
  let admin;          // demo@ — archive director
  before(async () => {
    srv = await startServer();
    admin = client(srv.url);
    assert.equal((await admin.demo()).status, 200);
  });
  after(() => srv.stop());

  test('demo login opens the demo institution; wrong passwords are refused', async () => {
    const me = await admin.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, 'demo@massar.dz');
    assert.equal((await client(srv.url).login('demo@massar.dz', 'wrong-password-1')).status, 401);
  });

  test('dashboard counters add up to the number of cards', async () => {
    const { body: d } = await admin.get('/api/app/dashboard');
    const { body: c } = await admin.get('/api/app/cards');
    assert.equal(d.total, c.cards.length);
    const k = d.kpis;
    assert.equal(k.active + k.near + k.due + k.overdue + k.done, d.total);
    const p = d.phases;
    assert.equal(p.current + p.intermediate + p.final + p.permanent + p.eliminate, d.total);
    assert.ok(d.total > 50, 'the demo institution has its record cards');
  });

  test('a correspondent only sees their own part of the schedule', async () => {
    const rh = client(srv.url);
    assert.equal((await rh.login('rh@massar.dz')).status, 200);
    const mine = (await rh.get('/api/app/cards')).body.cards;
    const all = (await admin.get('/api/app/cards')).body.cards;
    assert.ok(mine.length > 0 && mine.length < all.length);
    const outside = all.find(c => !mine.some(m => m.id === c.id));
    assert.equal((await rh.get(`/api/app/cards/${outside.id}`)).status, 403);
    assert.equal((await rh.get(`/api/app/cards/${mine[0].id}`)).status, 200);
    assert.equal((await rh.get('/api/app/cards/999999')).status, 404);
  });

  test('read-only and non-approver roles cannot write or approve', async () => {
    const viewer = client(srv.url);
    assert.equal((await viewer.login('consultation@massar.dz')).status, 200);
    assert.equal((await viewer.post('/api/app/cards', { ref_code: 'X-1', subject: 'x', rule_id: 1, unit_id: 1, closing_year: 2020 })).status, 403);
    assert.equal((await viewer.post('/api/app/workflow/approve-batch', { ids: [1] })).status, 403);
    const archivist = client(srv.url);
    await archivist.login('archiviste@massar.dz');
    assert.equal((await archivist.post('/api/app/workflow/approve-batch', { ids: [1] })).status, 403);
  });

  test('a card keeps its history across create, update (even of its code) and approval', async () => {
    const { rules } = (await admin.get('/api/app/rules')).body;
    const rule = rules.find(r => r.unit_id);
    const created = await admin.post('/api/app/cards', { ref_code: 'TEST-HIST-1', subject: 'Test history', rule_id: rule.id, unit_id: rule.unit_id, closing_year: 2000 });
    assert.equal(created.status, 200);
    const id = created.body.id;
    let d = (await admin.get(`/api/app/cards/${id}`)).body;
    assert.equal(d.card.ref_code, 'TEST-HIST-1');
    assert.equal(d.rule.id, rule.id);
    assert.deepEqual(d.history.map(h => JSON.parse(h.action).k), ['card.created']);

    assert.equal((await admin.put(`/api/app/cards/${id}`, { ref_code: 'TEST-HIST-2', location: 'Room 1' })).status, 200);
    d = (await admin.get(`/api/app/cards/${id}`)).body;
    assert.equal(d.card.ref_code, 'TEST-HIST-2');
    assert.deepEqual(d.history.map(h => JSON.parse(h.action).k).sort(), ['card.created', 'card.updated']);

    assert.equal((await admin.post('/api/app/workflow/approve-batch', { ids: [id], note: 'PV 1' })).status, 200);
    d = (await admin.get(`/api/app/cards/${id}`)).body;
    assert.equal(d.card.stage, 'approved');
    assert.ok(d.history.some(h => JSON.parse(h.action).k === 'card.approved'));
    assert.equal((await admin.put(`/api/app/cards/${id}`, { location: 'Room 2' })).status, 409, 'approved cards are locked');
  });

  test('batch approval approves due cards and reports the others', async () => {
    const pending = (await admin.get('/api/app/workflow')).body.pending;
    const due = pending.filter(x => x.yearsRemaining <= 0).slice(0, 2).map(x => x.id);
    const notDue = (await admin.get('/api/app/cards')).body.cards.find(c => c.status === 'active').id;
    assert.equal(due.length, 2);
    const r = await admin.post('/api/app/workflow/approve-batch', { ids: [...due, notDue, 999999], note: 'PV 2026/99' });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.approved.map(a => a.id).sort(), [...due].sort());
    assert.deepEqual(r.body.skipped.map(s => s.reason).sort(), ['not_due_yet', 'not_found']);

    const again = await admin.post('/api/app/workflow/approve-batch', { ids: due });
    assert.equal(again.status, 409);
    assert.equal(again.body.error, 'nothing_to_approve');
    assert.equal((await admin.post('/api/app/workflow/approve-batch', { ids: [] })).status, 400);

    const cards = (await admin.get('/api/app/cards')).body.cards.filter(c => due.includes(c.id));
    assert.ok(cards.every(c => c.stage === 'approved' && JSON.parse(c.action_taken).note === 'PV 2026/99'));
    const audit = (await admin.get('/api/app/audit?category=approval&q=' + encodeURIComponent('PV 2026/99'))).body;
    assert.equal(audit.logs.filter(l => JSON.parse(l.action).k === 'batch.approved').length, 1);
    assert.equal(audit.logs.filter(l => JSON.parse(l.action).k === 'card.approved').length, 2);

    // the archivist is told once, with a link to the queue
    const archivist = client(srv.url);
    await archivist.login('archiviste@massar.dz');
    const items = (await archivist.get('/api/app/notifications')).body.items;
    const batch = items.filter(n => JSON.parse(n.title).k === 'batch.approved');
    assert.equal(batch.length, 1);
    assert.equal(batch[0].link, '#/workflow');
  });

  test('audit trail filters, count and facets', async () => {
    const all = (await admin.get('/api/app/audit?limit=500')).body;
    assert.equal(all.total, all.logs.length < 500 ? all.logs.length : all.total);
    const cat = (await admin.get('/api/app/audit?limit=500&category=card')).body;
    assert.ok(cat.total > 0 && cat.total < all.total);
    assert.ok(cat.logs.every(l => l.category === 'card'));
    assert.ok(cat.logs.some(l => l.card_id), 'card entries are linked to their card');
    const ref = cat.logs.find(l => l.card_id);
    const q = JSON.parse(ref.action).p.ref;
    const byText = (await admin.get('/api/app/audit?limit=500&q=' + encodeURIComponent(q))).body;
    assert.ok(byText.logs.length > 0 && byText.logs.every(l => l.action.includes(q) || (l.user_name || '').includes(q)));
    assert.equal((await admin.get('/api/app/audit?q=%25')).body.total, 0, '% is searched literally');
    assert.equal((await admin.get('/api/app/audit?from=2099-01-01')).body.total, 0);
    const today = new Date().toISOString().slice(0, 10);
    const fromToday = (await admin.get(`/api/app/audit?limit=500&from=${today}&to=${today}`)).body;
    assert.ok(fromToday.logs.every(l => l.created_at.startsWith(today)));
    const facets = (await admin.get('/api/app/audit/facets')).body;
    assert.ok(facets.categories.includes('card') && facets.users.length > 0);
    const viewer = client(srv.url);
    await viewer.login('consultation@massar.dz');
    assert.equal((await viewer.get('/api/app/audit')).status, 403);
  });

  test('search results carry the id of what they point to', async () => {
    const card = (await admin.get('/api/app/cards')).body.cards[5];
    const { results } = (await admin.get('/api/app/search?q=' + encodeURIComponent(card.ref_code))).body;
    const hit = results.find(r => r.type === 'card');
    assert.equal(hit.id, card.id);
    const rule = (await admin.get('/api/app/rules')).body.rules[0];
    const r2 = (await admin.get('/api/app/search?q=' + encodeURIComponent(rule.title))).body.results;
    assert.ok(r2.some(r => r.type === 'rule' && r.id === rule.id));
    assert.deepEqual((await admin.get('/api/app/search?q=x')).body.results, [], 'at least two characters');
  });

  test('setup progress is given to the archive team only', async () => {
    const su = (await admin.get('/api/app/dashboard')).body.setup;
    assert.ok(su.units > 0 && su.unitsWithCorrespondent === su.units && su.rules > 0 && su.cards > 0 && su.team > 0);
    const rh = client(srv.url);
    await rh.login('rh@massar.dz');
    assert.equal((await rh.get('/api/app/dashboard')).body.setup, null);
  });
});

describe('login rate limits', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.stop());

  test('the password login locks after 20 attempts, the demo button keeps working', async () => {
    const c = client(srv.url);
    for (let i = 0; i < 20; i++) assert.equal((await c.login('demo@massar.dz', 'wrong-password-' + i)).status, 401);
    const locked = await c.login('demo@massar.dz', 'wrong-password-x');
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error, 'too_many_attempts');
    for (let i = 0; i < 40; i++) assert.equal((await client(srv.url).demo()).status, 200, `demo login ${i + 1}`);
  });
});

describe('platform admin login follows SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD', () => {
  test('changing the settings updates the existing account on the next start', async () => {
    let srv = await startServer();
    const old = client(srv.url);
    assert.equal((await old.login('owner@test.massar.dz', 'OwnerTest2026pass')).status, 200);
    assert.equal((await old.get('/api/admin/overview')).status, 200);
    await srv.stop();

    srv = await startServer({ dir: srv.dir, env: { SUPERADMIN_EMAIL: '  New.Owner@Test.Massar.dz ', SUPERADMIN_PASSWORD: ' NewOwner2026pass\n' } });
    try {
      assert.equal((await client(srv.url).login('new.owner@test.massar.dz', 'NewOwner2026pass')).status, 200);
      assert.equal((await client(srv.url).login('owner@test.massar.dz', 'OwnerTest2026pass')).status, 401);
      assert.equal((await client(srv.url, old.cookie()).get('/api/admin/overview')).status, 401, 'sessions of the old login end');
    } finally { await srv.stop(); }

    // an email that belongs to someone else is refused; the admin keeps their login
    srv = await startServer({ dir: srv.dir, env: { SUPERADMIN_EMAIL: 'demo@massar.dz', SUPERADMIN_PASSWORD: 'NewOwner2026pass' } });
    try {
      assert.equal((await client(srv.url).login('new.owner@test.massar.dz', 'NewOwner2026pass')).status, 200);
      assert.match(srv.log(), /already used by another account/);
    } finally { await srv.stop(); }
  });
});

describe('hosted demo reloads itself when its content changes', () => {
  test('an older demo version is replaced on start; other data is kept', async () => {
    let srv = await startServer();
    const c = client(srv.url);
    await c.demo();
    const before = (await c.get('/api/app/cards')).body.cards;
    assert.equal((await c.del(`/api/app/cards/${before[0].id}`)).status, 200);
    await srv.stop();

    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(srv.dbPath);
    db.prepare("UPDATE settings SET value = 'old-version' WHERE key = 'demo_data_version'").run();
    db.close();

    srv = await startServer({ dir: srv.dir });
    try {
      assert.match(srv.log(), /demo content updated \(old-version/);
      const c2 = client(srv.url);
      await c2.demo();
      assert.equal((await c2.get('/api/app/cards')).body.cards.length, before.length, 'the deleted card is back');
      assert.equal((await client(srv.url).login('owner@test.massar.dz', 'OwnerTest2026pass')).status, 200, 'platform admin kept');
    } finally { await srv.stop(); }

    srv = await startServer({ dir: srv.dir });
    try { assert.doesNotMatch(srv.log(), /demo content updated/, 'no reload when the version is current'); } finally { await srv.stop(); }
  });
});
