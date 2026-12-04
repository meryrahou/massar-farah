'use strict';
/*
 * Email sending — four modes, picked automatically from .env / host settings (first one set wins):
 *  1. GMAIL_SCRIPT_URL → your own Gmail, through a small Google Apps Script web app (docs/gmail-relay.gs):
 *                        no third-party review, sent from the Gmail account itself, ~100 recipients a day
 *  2. BREVO_API_KEY    → Brevo HTTP API (works on hosts that block SMTP, e.g. Render's free plan)
 *  3. SMTP_HOST        → classic SMTP (your own server, Gmail app password, paid hosting)
 *  4. none             → nothing is sent; messages are kept in the outbox (platform console) and logged
 * Every message is recorded in the outbox with its status.
 */
const nodemailer = require('nodemailer');
const { run } = require('./db');

const clean = v => String(v || '').trim().replace(/^["']|["']$/g, '');
let transport = null;
let mode = 'log';

function init() {
  if (clean(process.env.GMAIL_SCRIPT_URL)) {
    mode = 'gmail';
  } else if (clean(process.env.BREVO_API_KEY)) {
    mode = 'brevo';
  } else if (clean(process.env.SMTP_HOST)) {
    transport = nodemailer.createTransport({
      host: clean(process.env.SMTP_HOST),
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
      auth: clean(process.env.SMTP_USER)
        ? { user: clean(process.env.SMTP_USER), pass: clean(process.env.SMTP_PASS).replace(/\s+/g, '') } // Gmail app passwords are shown with spaces
        : undefined,
    });
    mode = 'smtp';
  } else {
    transport = nodemailer.createTransport({ jsonTransport: true });
    mode = 'log';
  }
  console.log(`[mailer] mode=${mode}`);
}

/** "MASSAR <a@b.dz>" → { name, email } */
function parseFrom(value) {
  const v = clean(value);
  const m = v.match(/^(.*)<\s*([^>]+)\s*>$/);
  if (m) return { name: m[1].trim().replace(/^["']|["']$/g, '') || 'MASSAR', email: m[2].trim() };
  return { name: 'MASSAR', email: v };
}

async function sendViaBrevo({ to, subject, html, text, attachments }) {
  const sender = parseFrom(process.env.MAIL_FROM || process.env.PLATFORM_ADMIN_EMAIL || '');
  if (!sender.email) throw new Error('MAIL_FROM is not set (the sender address verified in Brevo)');
  const body = {
    sender,
    to: [{ email: to }],
    subject,
    htmlContent: html,
    ...(text ? { textContent: text } : {}),
    ...(attachments?.length ? {
      attachment: attachments.map(a => ({ name: a.filename, content: Buffer.from(a.content).toString('base64') })),
    } : {}),
  };
  const res = await fetch(process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': clean(process.env.BREVO_API_KEY), 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Brevo ${res.status}: ${detail.slice(0, 300)}`);
  }
}

/**
 * Gmail relay: POST the message to the Google Apps Script web app, which sends it with the Gmail account it
 * belongs to. The shared secret makes sure only this platform can use it.
 */
async function sendViaGmailScript({ to, subject, html, text, attachments }) {
  const url = clean(process.env.GMAIL_SCRIPT_URL);
  const secret = clean(process.env.GMAIL_SCRIPT_SECRET);
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw new Error('GMAIL_SCRIPT_URL must be the https://script.google.com/… web app link');
  if (!secret) throw new Error('GMAIL_SCRIPT_SECRET is not set (the same secret as in the Google script)');
  const sender = parseFrom(process.env.MAIL_FROM || 'MASSAR <x@x>');
  let replyTo = '';
  try { replyTo = require('./offers').contactDetails().email; } catch (_) { /* optional */ }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    redirect: 'follow',                                   // Google answers through a redirect
    body: JSON.stringify({
      secret, to, subject, html, text, name: sender.name || 'MASSAR', replyTo,
      attachments: (attachments || []).map(a => ({ name: a.filename, mimeType: a.contentType || 'application/octet-stream', content: Buffer.from(a.content).toString('base64') })),
    }),
  });
  const raw = await res.text();
  let data = null;
  try { data = JSON.parse(raw); } catch (_) { /* not JSON: wrong link or access */ }
  if (!data) throw new Error(`Gmail relay: unexpected answer (HTTP ${res.status}) — check GMAIL_SCRIPT_URL and that the script is deployed as a web app with access "Anyone"`);
  if (!data.ok) throw new Error(`Gmail relay: ${data.error || 'refused'}`);
}

async function sendMail({ to, subject, html, text, attachments }) {
  if (!mode || (mode === 'smtp' && !transport) || (mode === 'log' && !transport)) init();
  const from = process.env.MAIL_FROM || 'MASSAR <no-reply@massar.dz>';
  const names = attachments?.length ? attachments.map(a => a.filename).join(', ') : null;
  try {
    if (mode === 'gmail') await sendViaGmailScript({ to, subject, html, text, attachments });
    else if (mode === 'brevo') await sendViaBrevo({ to, subject, html, text, attachments });
    else await transport.sendMail({ from, to, subject, html, text, attachments });
    run('INSERT INTO email_outbox(to_addr, subject, html, status, attachments) VALUES (?,?,?,?,?)',
      to, subject, html, mode === 'log' ? 'logged' : 'sent', names);
    if (mode === 'log') console.log(`[mailer] (not sent — no email service configured) to=${to} subject="${subject}"`);
    return true;
  } catch (err) {
    console.error('[mailer] failed', to, err.message);
    run('INSERT INTO email_outbox(to_addr, subject, html, status, error, attachments) VALUES (?,?,?,?,?,?)',
      to, subject, html, 'failed', String(err.message).slice(0, 500), names);
    return false;
  }
}

module.exports = { sendMail, init, getMode: () => mode };
