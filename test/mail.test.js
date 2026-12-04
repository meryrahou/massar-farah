'use strict';
// Email through the Gmail relay (docs/gmail-relay.gs). The real script runs here with Google's mail services
// replaced by recorders, behind a small server that answers through a redirect like script.google.com does.
const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');
const { startServer, client, ROOT } = require('./helpers');

const SECRET = 'relay-test-secret-0123456789';

/** Load the Apps Script with fake MailApp / Utilities / ContentService. */
function loadScript({ secret = SECRET, quota = 100 } = {}) {
  const sent = [];
  const sandbox = {
    MailApp: { sendEmail: (...a) => sent.push(a.length === 1 ? a[0] : { to: a[0], subject: a[1], body: a[2] }), getRemainingDailyQuota: () => quota },
    Utilities: {
      base64Decode: b64 => [...Buffer.from(b64, 'base64')],
      newBlob: (bytes, type, name) => ({ bytes: Buffer.from(bytes), type, name }),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ text, setMimeType() { return this; } }) },
    Session: { getActiveUser: () => ({ getEmail: () => 'me@gmail.com' }) },
    Logger: { log() {} },
  };
  const code = fs.readFileSync(path.join(ROOT, 'docs', 'gmail-relay.gs'), 'utf8').replace(/const SECRET = '[^']*';/, `const SECRET = ${JSON.stringify(secret)};`);
  vm.runInNewContext(code + '\nthis.doPost = doPost; this.doGet = doGet; this.testRelay = testRelay;', sandbox);
  return { ...sandbox, sent, post: body => JSON.parse(sandbox.doPost({ postData: { contents: JSON.stringify(body) } }).text) };
}

describe('Gmail relay script (docs/gmail-relay.gs)', () => {
  test('sends with the right secret, HTML body, sender name, reply-to and attachments', () => {
    const s = loadScript();
    const r = s.post({ secret: SECRET, to: 'a@b.dz', subject: 'Hello', html: '<p>Bonjour<br>MASSAR</p>', name: 'MASSAR', replyTo: 'contact@massar.dz',
      attachments: [{ name: 'PF-1.pdf', mimeType: 'application/pdf', content: Buffer.from('%PDF-1.4 test').toString('base64') }] });
    assert.deepEqual(r, { ok: true, remaining: 99 });
    const m = s.sent[0];
    assert.deepEqual([m.to, m.subject, m.name, m.replyTo, m.htmlBody], ['a@b.dz', 'Hello', 'MASSAR', 'contact@massar.dz', '<p>Bonjour<br>MASSAR</p>']);
    assert.equal(m.body, 'Bonjour\nMASSAR', 'a plain-text version is made from the HTML');
    assert.equal(m.attachments[0].name, 'PF-1.pdf');
    assert.equal(m.attachments[0].bytes.toString(), '%PDF-1.4 test');
  });
  test('refuses a wrong or missing secret, and an unconfigured script', () => {
    assert.equal(loadScript().post({ secret: 'nope', to: 'a@b.dz', subject: 'x' }).ok, false);
    assert.equal(loadScript().post({ to: 'a@b.dz', subject: 'x' }).ok, false);
    const unconfigured = loadScript({ secret: 'PASTE_THE_SAME_SECRET_AS_GMAIL_SCRIPT_SECRET_ON_RENDER' });
    assert.match(unconfigured.post({ secret: 'PASTE_THE_SAME_SECRET_AS_GMAIL_SCRIPT_SECRET_ON_RENDER', to: 'a@b.dz', subject: 'x' }).error, /unauthorized/);
    assert.equal(unconfigured.sent.length, 0);
  });
  test('reports the daily Gmail limit instead of failing silently', () => {
    const s = loadScript({ quota: 0 });
    assert.match(s.post({ secret: SECRET, to: 'a@b.dz', subject: 'x', html: 'x' }).error, /daily Gmail limit/);
    assert.equal(s.sent.length, 0);
  });
  test('test function and status page work', () => {
    const s = loadScript();
    s.testRelay();
    assert.equal(s.sent[0].to, 'me@gmail.com');
    assert.deepEqual(JSON.parse(s.doGet().text), { ok: true, service: 'MASSAR Gmail relay', remainingToday: 100 });
  });
});

describe('MASSAR sends through the Gmail relay', () => {
  let relay; let relayUrl; let script; let srv;
  before(async () => {
    script = loadScript();
    // like script.google.com: POST /exec → 302 to another URL that returns the script's answer
    const answers = new Map(); let n = 0;
    relay = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/exec') {
        let body = '';
        req.on('data', d => { body += d; });
        req.on('end', () => {
          const id = String(++n);
          answers.set(id, script.doPost({ postData: { contents: body } }).text);
          res.writeHead(302, { Location: `/echo?id=${id}` }); res.end();
        });
      } else if (req.url.startsWith('/echo')) {
        res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(answers.get(new URL(req.url, 'http://x').searchParams.get('id')));
      } else { res.writeHead(404); res.end(); }
    });
    await new Promise(r => relay.listen(0, '127.0.0.1', r));
    relayUrl = `http://127.0.0.1:${relay.address().port}/exec`;
    srv = await startServer({ env: { GMAIL_SCRIPT_URL: relayUrl, GMAIL_SCRIPT_SECRET: SECRET, MAIL_FROM: 'MASSAR <sender@gmail.com>', BREVO_API_KEY: 'ignored-when-the-relay-is-set' } });
  });
  after(async () => { await srv.stop(); relay.close(); });

  test('the platform reports email as on, and uses the relay (not Brevo)', async () => {
    assert.equal((await client(srv.url).get('/api/config')).body.emailEnabled, true);
    assert.match(srv.log(), /\[mailer\] mode=gmail/);
  });

  test('an activation request emails the client (with the proforma PDF) and the platform admin', async () => {
    const before = script.sent.length;
    const r = await client(srv.url).post('/api/requests', { org_name: 'Org relay', org_type: 'public_institution', contact_name: 'Client', email: 'client@example.dz', phone: '0550000000', plan: '1y', lang: 'fr' });
    assert.equal(r.status, 200);
    const mails = script.sent.slice(before);
    const toClient = mails.find(m => m.to === 'client@example.dz');
    assert.ok(toClient, 'the client gets the confirmation');
    assert.match(toClient.subject, /REQ-/);
    assert.equal(toClient.name, 'MASSAR');
    assert.equal(toClient.replyTo, 'massarrr2026@gmail.com', 'replies go to the public contact');
    assert.match(toClient.attachments[0].name, /^PF-.*\.pdf$/);
    assert.equal(toClient.attachments[0].bytes.subarray(0, 4).toString(), '%PDF');
    assert.ok(mails.some(m => m.to === 'owner@test.massar.dz' || /Activation/.test(m.subject)), 'the platform admin is told');
    const owner = client(srv.url); await owner.login('owner@test.massar.dz', 'OwnerTest2026pass');
    const outbox = (await owner.get('/api/admin/outbox')).body.emails;
    assert.ok(outbox.filter(e => e.to_addr === 'client@example.dz').every(e => e.status === 'sent'));
  });

  test('a wrong secret is reported in the console (Sent emails) instead of being lost', async () => {
    const bad = await startServer({ env: { GMAIL_SCRIPT_URL: relayUrl, GMAIL_SCRIPT_SECRET: 'wrong-secret', MAIL_FROM: 'MASSAR <sender@gmail.com>' } });
    try {
      await client(bad.url).post('/api/requests', { org_name: 'Org bad', org_type: 'public_institution', contact_name: 'C', email: 'bad@example.dz', phone: '0550000000', plan: '1y', lang: 'fr' });
      const owner = client(bad.url); await owner.login('owner@test.massar.dz', 'OwnerTest2026pass');
      const row = (await owner.get('/api/admin/outbox')).body.emails.find(e => e.to_addr === 'bad@example.dz');
      assert.equal(row.status, 'failed');
      assert.match(row.error, /Gmail relay: unauthorized/);
    } finally { await bad.stop(); }
  });
});
