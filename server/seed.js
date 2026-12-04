'use strict';
if (require.main === module) require('dotenv').config();
const crypto = require('node:crypto');
const { get, all, run, tx, getSetting, setSetting } = require('./db');
const A = require('./auth');
const { ensureOffers } = require('./offers');

/** Ensure a platform super-admin exists. Runs on every boot; idempotent. */
function bootstrap() {
  ensureSuperadmin();
  ensureOffers();
  // Hosted without the launcher (e.g. Render): create the demo institution on first start, and reload it
  // once when the demo content shipped with the code is newer than the one stored in the database.
  if (process.env.DEMO_ENABLED === 'true' && process.env.DEMO_PASSWORD) {
    const { VERSION } = require('./demo-data');
    const exists = get('SELECT id FROM users WHERE email = ?', (process.env.DEMO_EMAIL || 'demo@massar.dz').toLowerCase());
    if (!exists) seedDemo();
    else if (getSetting('demo_data_version') !== VERSION) {
      console.log(`[seed] demo content updated (${getSetting('demo_data_version') || 'none'} → ${VERSION}): reloading the demo institution`);
      resetDemo();
    }
    setSetting('demo_data_version', VERSION);
  }
  ensureOffers();                        // snapshots for anything the demo just created
}

/**
 * The platform admin's login comes from SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD. A value is applied when it CHANGES
 * (e.g. edited in Render → Environment, which restarts the service): a fingerprint of the last applied value is kept,
 * so a plain restart never overwrites an email or password the admin changed in Settings.
 */
const fingerprint = v => require('node:crypto').createHash('sha256').update(String(v)).digest('hex');
function syncSuperadmin(u, email, pw) {
  let changed = false;
  if (email && fingerprint(email) !== getSetting('superadmin_env_email')) {
    if (email !== u.email) {
      if (get('SELECT id FROM users WHERE email = ? AND id <> ?', email, u.id)) {
        console.warn(`[seed] SUPERADMIN_EMAIL ${email} is already used by another account — platform admin kept as ${u.email}`);
      } else {
        run('UPDATE users SET email = ? WHERE id = ?', email, u.id);
        console.log(`[seed] platform admin email changed: ${u.email} → ${email}`);
        changed = true;
        setSetting('superadmin_env_email', fingerprint(email));
      }
    } else setSetting('superadmin_env_email', fingerprint(email));
  }
  if (pw && fingerprint(pw) !== getSetting('superadmin_env_password')) {
    if (!A.verifyPassword(pw, u.password_hash)) {
      run('UPDATE users SET password_hash = ? WHERE id = ?', A.hashPassword(pw), u.id);
      console.log('[seed] platform admin password updated from SUPERADMIN_PASSWORD');
      if (!A.validatePassword(pw)) console.warn('[seed] SUPERADMIN_PASSWORD is weak: use at least 10 characters with letters and digits');
      changed = true;
    }
    setSetting('superadmin_env_password', fingerprint(pw));
  }
  if (!u.active) { run('UPDATE users SET active = 1 WHERE id = ?', u.id); changed = true; }
  if (changed) run('DELETE FROM sessions WHERE user_id = ?', u.id);    // old sessions end with the old login
}

function ensureSuperadmin() {
  // Pasted values may carry spaces or line breaks around them.
  const envEmail = String(process.env.SUPERADMIN_EMAIL || '').trim().toLowerCase();
  const envPw = process.env.SUPERADMIN_PASSWORD ? String(process.env.SUPERADMIN_PASSWORD).replace(/^\s+|\s+$/g, '') : '';
  const existing = get("SELECT * FROM users WHERE role = 'superadmin' ORDER BY id LIMIT 1");
  if (existing) { syncSuperadmin(existing, envEmail, envPw); return; }
  const email = envEmail || 'admin@massar.dz';
  const pw = envPw;
  if (envEmail) setSetting('superadmin_env_email', fingerprint(envEmail));
  if (pw) setSetting('superadmin_env_password', fingerprint(pw));
  const r = run("INSERT INTO users(email, name, role, lang, password_hash) VALUES (?, ?, 'superadmin', ?, ?)",
    email, process.env.SUPERADMIN_NAME || 'مدير منصة مسار', ['ar', 'fr', 'en'].includes(process.env.SUPERADMIN_LANG) ? process.env.SUPERADMIN_LANG : 'ar', pw ? A.hashPassword(pw) : null);
  if (pw) {
    console.log(`[seed] super-admin created: ${email} (password from SUPERADMIN_PASSWORD)`);
  } else {
    const token = A.createAuthToken(Number(r.lastInsertRowid), 'set_password', 24 * 7);
    const url = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
    console.log(`[seed] super-admin created: ${email}\n[seed] set its password here (valid 7 days): ${url}/#/set-password/${token}`);
  }
}

/** Insert many rows with few round trips (matters with the cloud database). */
function insertMany(table, cols, rows, chunk = 40) {
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const ph = part.map(() => `(${cols.map(() => '?').join(',')})`).join(',');
    run(`INSERT INTO ${table}(${cols.join(',')}) VALUES ${ph}`, ...part.flat());
  }
}

/**
 * Demo institution: classification plan, retention schedule with realistic (CNAC-based) durations,
 * ~80 record cards in every lifecycle status, a demo team for each role, and a back-dated history.
 * Content lives in demo-data.js.
 */
function seedDemo() {
  const D = require('./demo-data');
  const email = (process.env.DEMO_EMAIL || 'demo@massar.dz').toLowerCase();
  if (get('SELECT id FROM users WHERE email = ?', email)) {
    console.log('[seed] demo already present');
    return;
  }
  const pw = process.env.DEMO_PASSWORD || crypto.randomBytes(9).toString('base64url') + '1a';
  const pwHash = A.hashPassword(pw);
  const now = new Date();
  const year = now.getFullYear();
  const today = now.toISOString().slice(0, 10);
  const end = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  const stamp = (daysAgo, h = 9) => {
    const d = new Date(Date.now() - daysAgo * 864e5);
    d.setUTCHours(h, (daysAgo * 7) % 60, (daysAgo * 13) % 60);
    return d.toISOString().slice(0, 19).replace('T', ' ');
  };
  const J = (k, p = {}) => JSON.stringify({ k, p });
  const ADMIN = 'د. مريم بن علي';
  const DG = 'أ. كريم بوزيد';

  tx(() => {
    const instId = Number(run("INSERT INTO institutions(name, type, email) VALUES (?, 'central_admin', ?)", D.INSTITUTION, email).lastInsertRowid);
    run("INSERT INTO subscriptions(institution_id, plan, start_date, end_date, payment_method, invoice_ref, amount) VALUES (?, '1y', ?, ?, 'bank_transfer', 'FAC-MASSAR-DEMO', 180000)",
      instId, today, end);

    // ---- classification plan (directions first so children can point to them)
    const unitId = new Map();
    for (const [code, name, corr] of D.PLAN) {
      const parent = code.includes('.') ? unitId.get(code.split('.')[0]) : null;
      const isDir = !code.includes('.');
      const id = Number(run('INSERT INTO org_units(institution_id, code, name, type, parent_id, correspondent, role) VALUES (?,?,?,?,?,?,?)',
        instId, code, name, isDir ? 'directorate' : 'service', parent, corr, isDir ? 'supervisor' : 'correspondent').lastInsertRowid);
      unitId.set(code, id);
    }
    insertMany('org_history', ['institution_id', 'type', 'unit_label', 'note', 'user_name', 'created_at'],
      D.PLAN.map(([code, name, corr], i) => [instId, 'created', `${name} (${code})`, JSON.stringify({ corr }), ADMIN, stamp(420 - i)]));

    // ---- retention schedule
    const ruleRows = D.RULES.map(([code, title, desc, medium, sec, cy, iy, disp, hv, notes]) =>
      [instId, code, title, desc, medium, unitId.get(code.split('.').slice(0, 2).join('.')), sec, cy, iy, disp, hv, notes]);
    insertMany('tgda_rules', ['institution_id', 'code', 'title', 'description', 'medium', 'unit_id', 'secondary_holder', 'current_years', 'intermediate_years', 'disposition', 'historical_value', 'notes'], ruleRows);
    const ruleId = new Map(all('SELECT id, code FROM tgda_rules WHERE institution_id = ?', instId).map(r => [r.code, r.id]));
    insertMany('rule_log', ['institution_id', 'rule_code', 'change_type', 'details', 'reason', 'user_name', 'created_at'],
      D.RULES.map(([code, title, , , , cy, iy, disp], i) => [instId, code, 'created', JSON.stringify({ title, cy, iy, disp }), 'إدراج بنود جدول التسيير المصادق عليه', ADMIN, stamp(400 - i)])
        .concat(D.RULE_UPDATES.map(([code, prev, reason, monthsAgo]) => {
          const r = D.RULES.find(x => x[0] === code);
          return [instId, code, 'updated', JSON.stringify({ title: r[1], cy: r[5], iy: r[6], disp: r[7], prev, affected: r[10].length }), reason, ADMIN, stamp(monthsAgo * 30)];
        })));

    // ---- record cards
    const cards = [];
    let seq = 0;
    for (const [code, , , , , cy, iy, disp, , , list] of D.RULES) {
      const service = code.split('.').slice(0, 2).join('.');
      const total = cy + iy;
      const serviceName = D.PLAN.find(p => p[0] === service)[1];
      for (const [ago, subject, approval] of list) {
        seq++;
        const closing = year - ago;
        const location = approval && disp !== 'eliminate'
          ? `مخزن الأرشيف النهائي — الرف ${String(10 + (seq % 30)).padStart(2, '0')} — العلبة ${String(seq * 7 % 900 + 1).padStart(3, '0')}`
          : ago < cy ? `مكتب ${serviceName} — خزانة ${String(seq % 9 + 1).padStart(2, '0')}`
            : `قاعة الأرشيف الوسيط — الرف ${String(seq % 40 + 1).padStart(2, '0')} — العلبة ${String(seq * 11 % 400 + 1).padStart(3, '0')}`;
        cards.push([instId, `${D.PREFIX[code[0]]}-${closing}-${String(seq).padStart(3, '0')}`, subject.replace('{y}', closing),
          ruleId.get(code), unitId.get(service), closing, location,
          approval ? 'approved' : 'normal', approval ? JSON.stringify({ disp, note: approval }) : null,
          approval ? DG : null, approval ? stamp(20 + seq % 150, 11) : null, stamp(360 - (seq * 4) % 330, 10), total]);
      }
    }
    insertMany('cards', ['institution_id', 'ref_code', 'subject', 'rule_id', 'unit_id', 'closing_year', 'location', 'stage', 'action_taken', 'approved_by', 'approved_at', 'created_at'],
      cards.map(c => c.slice(0, 12)));

    // ---- demo team (same password as the demo account)
    run("INSERT INTO users(institution_id, email, name, title, role, lang, password_hash) VALUES (?,?,?,?, 'admin', 'ar', ?)",
      instId, email, ADMIN, 'مديرة الأرشيف والتوثيق', pwHash);
    insertMany('users', ['institution_id', 'email', 'name', 'title', 'role', 'unit_id', 'lang', 'password_hash'],
      D.TEAM.filter(([em]) => !get('SELECT id FROM users WHERE email = ?', em))
        .map(([em, name, title, role, unit]) => [instId, em, name, title, role, unitId.get(unit), 'ar', pwHash]));

    // ---- back-dated audit trail
    const audit = [[instId, 'MASSAR', 'subscription', J('sub.activated', { plan: '1y', end, invoice: 'FAC-MASSAR-DEMO' }), stamp(430)]];
    D.PLAN.forEach(([code, name, corr], i) => audit.push([instId, ADMIN, 'org', J('unit.created', { name, code, corr }), stamp(420 - i)]));
    D.RULES.forEach(([code, title, , , , cy, iy], i) => audit.push([instId, ADMIN, 'rule', J('rule.created', { code, title, cy, iy }), stamp(400 - i)]));
    D.RULE_UPDATES.forEach(([code, , reason, monthsAgo]) => {
      const r = D.RULES.find(x => x[0] === code);
      audit.push([instId, ADMIN, 'rule', J('rule.updated', { code, cy: r[5], iy: r[6], reason }), stamp(monthsAgo * 30)]);
    });
    cards.forEach(c => audit.push([instId, c[9] ? DG : 'أ. سليم قاسمي', 'card', J('card.created', { ref: c[1], subject: c[2], due: c[5] + c[12] }), c[11]]));
    cards.filter(c => c[7] === 'approved').forEach(c => audit.push([instId, DG, 'approval', J('card.approved', { ref: c[1], disp: JSON.parse(c[8]).disp, note: JSON.parse(c[8]).note }), c[10]]));
    [3, 9, 17, 30].forEach(d => audit.push([instId, 'أ. خديجة بلعيد', 'export', J('export.pdf', { rows: cards.length }), stamp(d, 14)]));
    audit.sort((a, b) => (a[4] < b[4] ? -1 : 1));
    insertMany('audit_log', ['institution_id', 'user_name', 'category', 'action', 'created_at'], audit);
  });
  console.log(`[seed] demo institution created — login: ${email} / ${pw} (demo team: ${require('./demo-data').TEAM.map(t => t[0]).join(', ')}; same password)`);
}

/**
 * Remove an institution and everything it owns, in dependency order.
 * The audit log is append-only per institution; it goes only together with the institution itself.
 */
function deleteInstitution(id) {
  tx(() => {
    run('DELETE FROM cards WHERE institution_id = ?', id);
    run('DELETE FROM tgda_rules WHERE institution_id = ?', id);
    run('DELETE FROM users WHERE institution_id = ?', id);          // sessions, tokens, notifications, push cascade
    run('DELETE FROM org_history WHERE institution_id = ?', id);
    run('DELETE FROM rule_log WHERE institution_id = ?', id);
    run('DELETE FROM subscriptions WHERE institution_id = ?', id);
    run('UPDATE activation_requests SET institution_id = NULL WHERE institution_id = ?', id);
    run('UPDATE org_units SET parent_id = NULL WHERE institution_id = ?', id);
    run('DELETE FROM org_units WHERE institution_id = ?', id);
    run('DELETE FROM institutions WHERE id = ?', id);                // audit_log cascades with it
  });
}

/** Wipe the demo institution and recreate it with fresh sample data (same demo login). */
function resetDemo() {
  const email = (process.env.DEMO_EMAIL || 'demo@massar.dz').toLowerCase();
  const u = get('SELECT institution_id FROM users WHERE email = ?', email);
  if (u && u.institution_id) deleteInstitution(u.institution_id);
  seedDemo();
  setSetting('demo_data_version', require('./demo-data').VERSION);
  ensureOffers();
}

module.exports = { bootstrap, seedDemo, resetDemo, deleteInstitution };

if (require.main === module && process.argv.includes('--demo')) {
  bootstrap();
  seedDemo();
}
