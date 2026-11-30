'use strict';
const crypto = require('node:crypto');
const { get, run } = require('./db');

const SESSION_COOKIE = 'massar_sid';
const SESSION_DAYS = 7;

// ---------- passwords (scrypt) ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, saltB64, hashB64] = stored.split('$');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(expected, actual);
}
function validatePassword(pw) {
  return typeof pw === 'string' && pw.length >= 10 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
}

// ---------- tokens ----------
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
const randomToken = () => crypto.randomBytes(32).toString('base64url');

function isoIn(ms) {
  return new Date(Date.now() + ms).toISOString();
}

function createSession(res, userId) {
  const token = randomToken();
  run('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?,?,?)', sha256(token), userId, isoIn(SESSION_DAYS * 864e5));
  run("UPDATE users SET last_login = datetime('now') WHERE id = ?", userId);
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: SESSION_DAYS * 864e5,
    path: '/',
  });
}

function destroySession(req, res) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha256(token));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

function createAuthToken(userId, purpose, hours = 72) {
  const token = randomToken();
  run('UPDATE auth_tokens SET used_at = datetime(\'now\') WHERE user_id = ? AND purpose = ? AND used_at IS NULL', userId, purpose);
  run('INSERT INTO auth_tokens(token_hash, user_id, purpose, expires_at) VALUES (?,?,?,?)', sha256(token), userId, purpose, isoIn(hours * 36e5));
  return token;
}

function consumeAuthToken(token) {
  const row = get('SELECT * FROM auth_tokens WHERE token_hash = ?', sha256(String(token || '')));
  if (!row || row.used_at || row.expires_at < new Date().toISOString()) return null;
  run("UPDATE auth_tokens SET used_at = datetime('now') WHERE token_hash = ?", row.token_hash);
  return row;
}

function peekAuthToken(token) {
  const row = get('SELECT * FROM auth_tokens WHERE token_hash = ?', sha256(String(token || '')));
  if (!row || row.used_at || row.expires_at < new Date().toISOString()) return null;
  return row;
}

// ---------- middleware ----------
function loadUser(req, _res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    const row = get(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
      sha256(token), new Date().toISOString()
    );
    if (row) {
      delete row.password_hash;
      req.user = row;
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  next();
}

function requireSuperadmin(req, res, next) {
  if (!req.user || req.user.role !== 'superadmin') return res.status(403).json({ error: 'forbidden' });
  next();
}

function requireInstitution(req, res, next) {
  if (!req.user || !req.user.institution_id) return res.status(403).json({ error: 'forbidden' });
  next();
}

// ---------- role permissions ----------
const PERMS = {
  'units.write': ['admin', 'supervisor'],
  'rules.write': ['admin', 'supervisor'],
  'cards.write': ['admin', 'supervisor', 'correspondent'],
  'cards.delete': ['admin', 'supervisor'],
  'workflow.approve': ['admin', 'approver'],
  'audit.read': ['admin', 'supervisor', 'approver'],
  'users.manage': ['admin'],
  'subscription.manage': ['admin'],
  'digest.send': ['admin'],
};

function can(user, perm) {
  return !!user && (PERMS[perm] || []).includes(user.role);
}

function requirePerm(perm) {
  return (req, res, next) => {
    if (!can(req.user, perm)) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}

module.exports = {
  SESSION_COOKIE, hashPassword, verifyPassword, validatePassword,
  createSession, destroySession, createAuthToken, consumeAuthToken, peekAuthToken,
  loadUser, requireAuth, requireSuperadmin, requireInstitution, requirePerm, can, PERMS, sha256,
};
