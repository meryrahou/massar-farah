'use strict';

class HttpError extends Error {
  constructor(status, code, extra) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const bad = (code, extra) => new HttpError(400, code, extra);

function str(v, { max = 500, required = false, field = 'field' } = {}) {
  const s = (v === undefined || v === null ? '' : String(v)).trim();
  if (required && !s) throw bad('required', { field });
  if (s.length > max) throw bad('too_long', { field, max });
  return s;
}

function int(v, { min = -Infinity, max = Infinity, field = 'field' } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw bad('invalid_number', { field, min, max });
  return n;
}

function oneOf(v, list, field = 'field') {
  if (!list.includes(v)) throw bad('invalid_choice', { field });
  return v;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function email(v, field = 'email') {
  const s = str(v, { max: 200, required: true, field }).toLowerCase();
  if (!EMAIL_RE.test(s)) throw bad('invalid_email', { field });
  return s;
}

const wrap = fn => (req, res, next) => {
  try {
    const out = fn(req, res, next);
    if (out && typeof out.catch === 'function') out.catch(next);
  } catch (e) {
    next(e);
  }
};

const LANGS = ['ar', 'fr', 'en'];
const lang = v => (LANGS.includes(v) ? v : 'ar');

module.exports = { HttpError, bad, str, int, oneOf, email, wrap, lang, LANGS };
