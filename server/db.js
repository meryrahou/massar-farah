'use strict';
const path = require('node:path');
const fs = require('node:fs');

/*
 * Two storage engines, same SQL and same synchronous API:
 *  - default: a local SQLite file (Node's built-in node:sqlite) — your computer, Codespaces;
 *  - cloud:   when TURSO_DATABASE_URL is set (e.g. on Render's free plan, whose disk is wiped on
 *             every restart), the data lives in Turso. A local copy (embedded replica) is pulled
 *             at start-up; every write goes straight to Turso, and this server sees it immediately.
 *  DB_DRIVER=libsql forces the libsql engine on a plain local file (used to test that engine).
 */
// Values pasted into a hosting dashboard often carry an invisible line break, spaces or quotes;
// an auth token with such characters makes the database library crash at start-up.
const cleanSecret = v => String(v || '').trim().replace(/^["']|["']$/g, '').replace(/^Bearer\s+/i, '').replace(/\s+/g, '');
const TURSO_URL = cleanSecret(process.env.TURSO_DATABASE_URL);
const TURSO_TOKEN = cleanSecret(process.env.TURSO_AUTH_TOKEN);
const DRIVER = TURSO_URL ? 'turso' : process.env.DB_DRIVER === 'libsql' ? 'libsql' : 'node';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', DRIVER === 'turso' ? 'massar-replica.db' : 'massar.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

let db;
if (DRIVER === 'node') {
  const { DatabaseSync } = require('node:sqlite');
  db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
} else {
  const Database = require('libsql');
  if (DRIVER === 'turso') {
    // the replica is disposable: start from a clean copy so it always matches Turso exactly
    for (const f of [DB_PATH, `${DB_PATH}-wal`, `${DB_PATH}-shm`, `${DB_PATH}-info`, `${DB_PATH}-client_wal_index`]) fs.rmSync(f, { force: true });
    if (!/^(libsql|https?):\/\/[^\s/]+/.test(TURSO_URL)) {
      throw new Error(`TURSO_DATABASE_URL looks wrong ("${TURSO_URL.slice(0, 40)}…"); expected libsql://<name>.turso.io`);
    }
    if (TURSO_TOKEN && !/^[A-Za-z0-9._-]+$/.test(TURSO_TOKEN)) {
      throw new Error('TURSO_AUTH_TOKEN contains invalid characters — copy the token again from Turso, without anything around it');
    }
    db = new Database(DB_PATH, { syncUrl: TURSO_URL, authToken: TURSO_TOKEN || undefined });
    db.sync();
    console.log('[db] cloud database (Turso) — local replica synced');
  } else {
    db = new Database(DB_PATH);
  }
  db.exec('PRAGMA foreign_keys = ON;');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS institutions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'public_institution',
  email TEXT,
  phone TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  plan TEXT NOT NULL,                       -- offer code (offers.code)
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  payment_method TEXT,
  invoice_ref TEXT,
  amount INTEGER,                           -- price paid (snapshot)
  months INTEGER,                           -- duration bought (snapshot)
  plan_name TEXT,                           -- offer name in AR/FR/EN at the time (snapshot, JSON)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Le Kiosque: offers edited by the platform admin. Requests and subscriptions keep a snapshot of the terms,
-- so editing or retiring an offer never changes what a client already has.
CREATE TABLE IF NOT EXISTS offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 120),
  price INTEGER NOT NULL CHECK (price >= 0),
  names TEXT NOT NULL,                      -- JSON {ar, fr, en}
  features TEXT NOT NULL DEFAULT '{}',      -- JSON {ar: [...], fr: [...], en: [...]}
  badge TEXT,                               -- JSON {ar, fr, en} or NULL
  featured INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,       -- shown in the Kiosk
  retired INTEGER NOT NULL DEFAULT 0,       -- removed from sale, kept for existing clients' history
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER REFERENCES institutions(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  title TEXT,
  role TEXT NOT NULL CHECK (role IN ('superadmin','admin','supervisor','approver','correspondent','viewer')),
  unit_id INTEGER REFERENCES org_units(id) ON DELETE SET NULL,
  password_hash TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  lang TEXT NOT NULL DEFAULT 'ar',
  digest_email INTEGER NOT NULL DEFAULT 1,
  digest_push INTEGER NOT NULL DEFAULT 1,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('set_password','reset_password')),
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS activation_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL DEFAULT 'new' CHECK (kind IN ('new','renewal')),
  org_name TEXT NOT NULL,
  org_type TEXT NOT NULL,
  plan TEXT NOT NULL,                       -- offer code (offers.code)
  amount INTEGER,                           -- price quoted (snapshot)
  months INTEGER,                           -- duration requested (snapshot)
  plan_name TEXT,                           -- offer name in AR/FR/EN at the time (snapshot, JSON)
  contact_name TEXT,
  email TEXT NOT NULL,
  phone TEXT,
  message TEXT,
  lang TEXT NOT NULL DEFAULT 'ar',
  status TEXT NOT NULL DEFAULT 'awaiting_payment'
    CHECK (status IN ('awaiting_payment','payment_received','activated','rejected')),
  admin_notes TEXT,
  institution_id INTEGER REFERENCES institutions(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS org_units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  parent_id INTEGER REFERENCES org_units(id) ON DELETE RESTRICT,
  correspondent TEXT,
  role TEXT NOT NULL DEFAULT 'correspondent',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (institution_id, code)
);

CREATE TABLE IF NOT EXISTS org_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('created','updated','deleted','merged')),
  unit_label TEXT NOT NULL,
  note TEXT,
  user_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tgda_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  medium TEXT,
  unit_id INTEGER REFERENCES org_units(id) ON DELETE RESTRICT,
  secondary_holder TEXT,
  current_years INTEGER NOT NULL CHECK (current_years >= 0),
  intermediate_years INTEGER NOT NULL CHECK (intermediate_years >= 0),
  disposition TEXT NOT NULL CHECK (disposition IN ('permanent','eliminate','sampling')),
  historical_value TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (institution_id, code)
);

CREATE TABLE IF NOT EXISTS rule_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  rule_code TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK (change_type IN ('created','updated','deleted')),
  details TEXT NOT NULL,
  reason TEXT,
  user_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  ref_code TEXT NOT NULL,
  subject TEXT NOT NULL,
  rule_id INTEGER NOT NULL REFERENCES tgda_rules(id) ON DELETE RESTRICT,
  unit_id INTEGER NOT NULL REFERENCES org_units(id) ON DELETE RESTRICT,
  closing_year INTEGER NOT NULL,
  location TEXT,
  stage TEXT NOT NULL DEFAULT 'normal' CHECK (stage IN ('normal','approved')),
  action_taken TEXT,
  approved_by TEXT,
  approved_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (institution_id, ref_code)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  institution_id INTEGER REFERENCES institutions(id) ON DELETE CASCADE,
  user_id INTEGER,
  user_name TEXT NOT NULL,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS email_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_addr TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cards_inst ON cards(institution_id);
CREATE INDEX IF NOT EXISTS idx_rules_inst ON tgda_rules(institution_id);
CREATE INDEX IF NOT EXISTS idx_units_inst ON org_units(institution_id);
CREATE INDEX IF NOT EXISTS idx_audit_inst ON audit_log(institution_id, id);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, id);
`;

db.exec(SCHEMA);

// migration: attachment names on sent emails
if (!db.prepare("SELECT 1 FROM pragma_table_info('email_outbox') WHERE name = 'attachments'").get()) {
  db.exec('ALTER TABLE email_outbox ADD COLUMN attachments TEXT');
}

// migration: databases created before unit merging existed
{
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'org_history'").get();
  if (row && !row.sql.includes("'merged'")) {
    db.exec(`BEGIN;
      ALTER TABLE org_history RENAME TO org_history_old;
      ${SCHEMA.match(/CREATE TABLE IF NOT EXISTS org_history \([\s\S]*?\);/)[0]}
      INSERT INTO org_history SELECT * FROM org_history_old;
      DROP TABLE org_history_old;
      COMMIT;`);
  }
}

// migration: databases created when only the 1y / 2y plans existed — the plan column had a CHECK constraint.
// The table is rebuilt without it (same rows, same ids), then the snapshot columns are added.
for (const table of ['subscriptions', 'activation_requests']) {
  const row = db.prepare('SELECT sql FROM sqlite_master WHERE type = ? AND name = ?').get('table', table);
  const sql = row && (row.sql ?? row.SQL);
  if (sql && /check\s*\(\s*plan\s+in\s*\(/i.test(sql)) {
    const cols = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all().map(c => c.name ?? c.NAME);
    const def = SCHEMA.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\([\\s\\S]*?\\n\\);`))[0];
    const list = cols.join(', ');
    db.exec('BEGIN');
    try {
      db.exec(`ALTER TABLE ${table} RENAME TO ${table}_old`);
      db.exec(def);
      db.exec(`INSERT INTO ${table} (${list}) SELECT ${list} FROM ${table}_old`);
      db.exec(`DROP TABLE ${table}_old`);
      db.exec('COMMIT');
      console.log(`[db] ${table}: plan no longer limited to 1y / 2y (Kiosk offers)`);
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  for (const [col, type] of [['amount', 'INTEGER'], ['months', 'INTEGER'], ['plan_name', 'TEXT']]) {
    const has = db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE lower(name) = ?`).get(col);
    if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

// The audit log is deletable only when its whole institution is deleted (cascade).
// A row-level delete of a live institution's audit row is refused.
db.exec(`
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
WHEN (SELECT COUNT(*) FROM institutions WHERE id = OLD.institution_id) > 0
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
`);

// ---------- small helpers ----------
// Normalise rows so both engines return identical objects:
//  - libsql adds a `_metadata` field → removed;
//  - Turso may rewrite SQL keywords used as column names in capitals when the schema is created
//    remotely (e.g. `plan` became `PLAN`) → all column names are returned in lowercase.
//    (Every column and alias in MASSAR is lowercase snake_case.)
const clean = r => {
  if (!r || typeof r !== 'object') return r;
  if ('_metadata' in r) delete r._metadata;
  for (const k of Object.keys(r)) {
    const low = k.toLowerCase();
    if (low !== k) { if (!(low in r)) r[low] = r[k]; delete r[k]; }
  }
  return r;
};
const all = (sql, ...p) => db.prepare(sql).all(...p).map(clean);
const get = (sql, ...p) => clean(db.prepare(sql).get(...p));
const run = (sql, ...p) => {
  const r = db.prepare(sql).run(...p);
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
};

function tx(fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function getSetting(key) {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : null;
}
function setSetting(key, value) {
  run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

module.exports = { db, all, get, run, tx, getSetting, setSetting, DB_PATH, DRIVER };
