'use strict';
// API tests against a real server and a fresh demo institution (see helpers.js).
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, client, ADMIN } = require('./helpers');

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

describe('platform admin settings', () => {
  test('profile and password can be changed; a changed password survives restarts until Render changes it', async () => {
    let srv = await startServer();
    try {
      const me = client(srv.url);
      assert.equal((await me.login(ADMIN.email, ADMIN.password)).status, 200);
      assert.equal((await me.put('/api/admin/me', { name: 'Owner Name', title: 'CEO', lang: 'en' })).status, 200);
      const who = (await me.get('/api/auth/me')).body.user;
      assert.deepEqual([who.name, who.title, who.lang], ['Owner Name', 'CEO', 'en']);
      assert.equal((await me.post('/api/admin/me/password', { current: 'wrong-one-1', password: 'Another2026pass' })).status, 400);
      assert.equal((await me.post('/api/admin/me/password', { current: ADMIN.password, password: 'short' })).status, 400);
      assert.equal((await me.post('/api/admin/me/password', { current: ADMIN.password, password: 'Another2026pass' })).status, 200);
      assert.equal((await me.get('/api/admin/overview')).status, 200, 'still signed in on this device');
      const inst = client(srv.url); await inst.demo();
      assert.equal((await inst.put('/api/admin/me', { name: 'x' })).status, 403, 'institution users cannot use it');
    } finally { await srv.stop(); }

    // restart with the same Render settings: the password changed in Settings is kept
    srv = await startServer({ dir: srv.dir });
    try {
      assert.equal((await client(srv.url).login(ADMIN.email, 'Another2026pass')).status, 200);
      assert.equal((await client(srv.url).login(ADMIN.email, ADMIN.password)).status, 401);
    } finally { await srv.stop(); }

    // the Render value changes: it applies (once)
    srv = await startServer({ dir: srv.dir, env: { SUPERADMIN_PASSWORD: 'FromRender2026pass' } });
    try { assert.equal((await client(srv.url).login(ADMIN.email, 'FromRender2026pass')).status, 200); } finally { await srv.stop(); }
  });
});

describe('platform contact', () => {
  test('defaults to the platform address, is edited by the platform admin only, and is published', async () => {
    const srv = await startServer({ env: { PLATFORM_ADMIN_EMAIL: 'private.owner@example.dz' } });
    try {
      const cfg = (await client(srv.url).get('/api/config')).body;
      assert.equal(cfg.contact.email, 'massarrr2026@gmail.com');
      assert.equal(cfg.adminContact, 'massarrr2026@gmail.com', 'the private notification address is never shown');
      assert.ok(!JSON.stringify(cfg).includes('private.owner@example.dz'));
      const owner = client(srv.url); await owner.login(ADMIN.email, ADMIN.password);
      assert.equal((await owner.put('/api/admin/contact', { email: 'not-an-email', phone: '' })).status, 400);
      assert.equal((await owner.put('/api/admin/contact', { email: 'hello@massar.dz', phone: 'abc' })).status, 400);
      assert.equal((await owner.put('/api/admin/contact', { email: 'hello@massar.dz', phone: '+213 550 12 34 56' })).status, 200);
      assert.deepEqual((await client(srv.url).get('/api/config')).body.contact, { email: 'hello@massar.dz', phone: '+213 550 12 34 56' });
      const inst = client(srv.url); await inst.demo();
      assert.equal((await inst.put('/api/admin/contact', { email: 'x@y.dz' })).status, 403);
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

describe('Kiosk offers (platform admin) — clients keep their terms', () => {
  let srv; let owner; let demo;
  const visitorRequest = (plan, email) => client(srv.url).post('/api/requests', { org_name: `Org ${email}`, org_type: 'public_institution', contact_name: 'Contact', email, phone: '0550000000', plan, lang: 'fr' });
  before(async () => {
    srv = await startServer();
    owner = client(srv.url); assert.equal((await owner.login(ADMIN.email, ADMIN.password)).status, 200);
    demo = client(srv.url); await demo.demo();
  });
  after(() => srv.stop());

  test('the original offers are published, in order', async () => {
    const { offers } = (await client(srv.url).get('/api/config')).body;
    assert.deepEqual(offers.map(o => o.code), ['1y', '2y']);
    assert.deepEqual(offers.map(o => o.months), [12, 24]);
    assert.ok(offers.every(o => o.names.ar && o.names.fr && o.names.en && o.features.fr.length));
    assert.equal(offers.find(o => o.code === '2y').featured, true);
  });

  test('only the platform admin manages offers', async () => {
    assert.equal((await demo.get('/api/admin/offers')).status, 403);
    assert.equal((await client(srv.url).post('/api/admin/offers', {})).status, 401);
    const bad = await owner.post('/api/admin/offers', { months: 6, price: 1, names: { ar: 'x', fr: '' , en: 'x' } });
    assert.equal(bad.status, 400, 'a name is required in every language');
  });

  test('editing an offer only changes new requests; existing subscriptions and pending requests keep their terms', async () => {
    const created = await owner.post('/api/admin/offers', { months: 6, price: 90000, names: { ar: 'باقة 6 أشهر', fr: 'Formule 6 mois', en: '6-month plan' }, features: { ar: ['أ'], fr: ['a', 'b'], en: ['a'] }, featured: false, visible: true });
    assert.equal(created.status, 200);
    const code = created.body.offer.code;
    assert.match(code, /^o\d+$/);
    assert.ok((await client(srv.url).get('/api/config')).body.offers.some(o => o.code === code));

    // a visitor asks for it → the request records its terms
    assert.equal((await visitorRequest(code, 'six@example.dz')).status, 200);
    let req = (await owner.get('/api/admin/overview')).body.requests.find(r => r.email === 'six@example.dz');
    assert.deepEqual([req.plan, req.amount, req.months, JSON.parse(req.plan_name).fr], [code, 90000, 6, 'Formule 6 mois']);

    // the demo institution's current subscription, before any change
    const before = (await demo.get('/api/app/subscription')).body.current;

    // the admin raises the price, renames, shortens the 1-year offer too
    const all = (await owner.get('/api/admin/offers')).body.offers;
    const six = all.find(o => o.code === code); const year = all.find(o => o.code === '1y');
    assert.equal((await owner.put(`/api/admin/offers/${six.id}`, { ...six, price: 120000, names: { ...six.names, fr: 'Formule semestrielle' } })).status, 200);
    assert.equal((await owner.put(`/api/admin/offers/${year.id}`, { ...year, price: 999999, months: 11 })).status, 200);

    // pending request: unchanged
    req = (await owner.get('/api/admin/overview')).body.requests.find(r => r.email === 'six@example.dz');
    assert.deepEqual([req.amount, req.months, JSON.parse(req.plan_name).fr], [90000, 6, 'Formule 6 mois']);
    // activation uses the quoted terms
    const act = await owner.post(`/api/admin/requests/${req.id}/activate`, { payment_method: 'ccp' });
    assert.equal(act.status, 200);
    const inst = (await owner.get('/api/admin/overview')).body.institutions.find(i => i.id === act.body.institution_id);
    assert.deepEqual([inst.subscription.amount, inst.subscription.months, JSON.parse(inst.subscription.plan_name).fr], [90000, 6, 'Formule 6 mois']);
    const start = new Date(`${inst.subscription.start_date}T00:00:00Z`); start.setUTCMonth(start.getUTCMonth() + 6); start.setUTCDate(start.getUTCDate() - 1);
    assert.equal(inst.subscription.end_date, start.toISOString().slice(0, 10), 'six months, as quoted');

    // the demo institution: unchanged
    const after = (await demo.get('/api/app/subscription')).body.current;
    for (const k of ['plan', 'amount', 'start_date', 'end_date', 'months', 'plan_name']) assert.deepEqual(after[k], before[k], k);

    // a new request gets the new terms
    await visitorRequest(code, 'six2@example.dz');
    const req2 = (await owner.get('/api/admin/overview')).body.requests.find(r => r.email === 'six2@example.dz');
    assert.deepEqual([req2.amount, JSON.parse(req2.plan_name).fr], [120000, 'Formule semestrielle']);
  });

  test('hidden offers leave the Kiosk but the admin can still use them; the last visible offer cannot go', async () => {
    const created = (await owner.post('/api/admin/offers', { months: 36, price: 400000, names: { ar: 'ثلاث سنوات', fr: '3 ans', en: '3 years' }, visible: true })).body.offer;
    assert.equal((await owner.post(`/api/admin/offers/${created.id}/visibility`, { visible: false })).status, 200);
    assert.ok(!(await client(srv.url).get('/api/config')).body.offers.some(o => o.code === created.code));
    assert.equal((await visitorRequest(created.code, 'hidden@example.dz')).status, 400, 'visitors cannot ask for a hidden offer');
    const demoInst = (await demo.get('/api/auth/me')).body.institution.id;
    assert.equal((await owner.post(`/api/admin/institutions/${demoInst}/subscription`, { plan: created.code })).status, 200, 'the admin can');

    const visible = (await owner.get('/api/admin/offers')).body.offers.filter(o => o.visible && !o.retired);
    for (const o of visible.slice(1)) assert.equal((await owner.post(`/api/admin/offers/${o.id}/visibility`, { visible: false })).status, 200);
    const last = visible[0];
    assert.equal((await owner.post(`/api/admin/offers/${last.id}/visibility`, { visible: false })).status, 409);
    assert.equal((await owner.del(`/api/admin/offers/${last.id}`)).status, 409);
    for (const o of visible.slice(1)) await owner.post(`/api/admin/offers/${o.id}/visibility`, { visible: true });
  });

  test('removing: a used offer is retired (history keeps its name), an unused one is deleted; retired offers can be restored', async () => {
    // the demo institution subscribes to 1y, so removing it retires it
    const used = (await owner.get('/api/admin/offers')).body.offers.find(o => o.code === '1y');
    const r1 = await owner.del(`/api/admin/offers/${used.id}`);
    assert.deepEqual([r1.status, r1.body.retired], [200, true]);
    const cfg = (await client(srv.url).get('/api/config')).body;
    assert.ok(!cfg.offers.some(o => o.code === '1y'));
    assert.ok(cfg.planNames['1y'].fr, 'its name is still known for history');
    assert.equal((await visitorRequest('1y', 'retired@example.dz')).status, 400);
    assert.equal((await owner.post(`/api/admin/offers/${used.id}/restore`)).status, 200);
    const restored = (await owner.get('/api/admin/offers')).body.offers.find(o => o.code === '1y');
    assert.deepEqual([restored.retired, restored.visible], [false, false], 'restored hidden, to review first');
    await owner.post(`/api/admin/offers/${used.id}/visibility`, { visible: true });

    const fresh = (await owner.post('/api/admin/offers', { months: 1, price: 10, names: { ar: 'ت', fr: 't', en: 't' } })).body.offer;
    const r2 = await owner.del(`/api/admin/offers/${fresh.id}`);
    assert.deepEqual([r2.status, r2.body.retired], [200, false]);
    assert.ok(!(await owner.get('/api/admin/offers')).body.offers.some(o => o.id === fresh.id), 'never used: deleted');
  });

  test('order and payment details follow the console', async () => {
    const list = (await owner.get('/api/admin/offers')).body.offers.filter(o => !o.retired);
    const lastId = list[list.length - 1].id;
    await owner.post(`/api/admin/offers/${lastId}/move`, { dir: 'up' });
    const order = (await owner.get('/api/admin/offers')).body.offers.filter(o => !o.retired).map(o => o.id);
    assert.equal(order[order.length - 2], lastId);

    const saved = await owner.put('/api/admin/payment', { ccpAccount: '0012345678 clé 99', ccpHolder: 'SARL MASSAR', chequePayee: 'SARL MASSAR', confirmEmail: 'pay@massar.dz', bankDetails: 'BNA — RIB 001 00000 0000000000 00', note: 'Prix hors taxes' });
    assert.equal(saved.status, 200);
    const pay = (await client(srv.url).get('/api/config')).body.payment;
    assert.deepEqual([pay.ccpAccount, pay.bankDetails, pay.note], ['0012345678 clé 99', 'BNA — RIB 001 00000 0000000000 00', 'Prix hors taxes']);
    assert.equal((await owner.put('/api/admin/payment', { confirmEmail: 'not-an-email' })).status, 400);
  });
});

describe('database from before editable offers', () => {
  test('the old 1y / 2y constraint is removed without losing rows, and rows get their snapshot', async () => {
    let srv = await startServer();
    await srv.stop();
    // rebuild both tables the way they were (CHECK on plan, no snapshot columns) with some rows
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(srv.dbPath);
    db.exec(`
      DROP TABLE subscriptions;
      CREATE TABLE subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
        plan TEXT NOT NULL CHECK (plan IN ('1y','2y')), start_date TEXT NOT NULL, end_date TEXT NOT NULL, payment_method TEXT, invoice_ref TEXT, amount INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO subscriptions(id, institution_id, plan, start_date, end_date, amount) SELECT 41, id, '2y', '2026-01-01', '2027-12-31', 320000 FROM institutions LIMIT 1;
      DROP TABLE activation_requests;
      CREATE TABLE activation_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'new' CHECK (kind IN ('new','renewal')),
        org_name TEXT NOT NULL, org_type TEXT NOT NULL, plan TEXT NOT NULL CHECK (plan IN ('1y','2y')), contact_name TEXT, email TEXT NOT NULL, phone TEXT, message TEXT,
        lang TEXT NOT NULL DEFAULT 'ar', status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','payment_received','activated','rejected')),
        admin_notes TEXT, institution_id INTEGER REFERENCES institutions(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')));
      INSERT INTO activation_requests(id, ref, org_name, org_type, plan, email) VALUES (7, 'REQ-OLD-1', 'Old org', 'public_institution', '1y', 'old@example.dz');`);
    db.close();

    srv = await startServer({ dir: srv.dir });
    try {
      assert.match(srv.log(), /subscriptions: plan no longer limited/);
      assert.match(srv.log(), /activation_requests: plan no longer limited/);
      const db2 = new DatabaseSync(srv.dbPath);
      const sub = db2.prepare('SELECT * FROM subscriptions WHERE id = 41').get();
      const req = db2.prepare('SELECT * FROM activation_requests WHERE id = 7').get();
      const checks = db2.prepare("SELECT sql FROM sqlite_master WHERE name IN ('subscriptions','activation_requests')").all().map(r => r.sql);
      db2.close();
      assert.deepEqual([sub.plan, sub.amount, sub.start_date, sub.end_date, sub.months], ['2y', 320000, '2026-01-01', '2027-12-31', 24]);
      assert.equal(JSON.parse(sub.plan_name).fr, 'Formule 2 ans (24 mois)');
      assert.deepEqual([req.ref, req.plan, req.amount, req.months], ['REQ-OLD-1', '1y', 180000, 12]);
      assert.ok(checks.every(sql => !/check\s*\(\s*plan\s+in/i.test(sql)));
    } finally { await srv.stop(); }
    srv = await startServer({ dir: srv.dir });
    try { assert.doesNotMatch(srv.log(), /plan no longer limited/, 'runs once'); } finally { await srv.stop(); }
  });
});
