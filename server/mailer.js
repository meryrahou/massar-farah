'use strict';
/*
 * Email sending — three modes, picked automatically from .env / host settings:
 *  1. BREVO_API_KEY  → Brevo HTTP API (works on hosts that block SMTP, e.g. Render's free plan)
 *  2. SMTP_HOST      → classic SMTP (your own server, Gmail app password, paid hosting)
 *  3. neither        → nothing is sent; messages are kept in the outbox (platform console) and logged
 * Every message is recorded in the outbox with its status.
 */
const nodemailer = require('nodemailer');
const { run } = require('./db');

const clean = v => String(v || '').trim().replace(/^["']|["']$/g, '');
let transport = null;
let mode = 'log';

function init() {
  if (clean(process.env.BREVO_API_KEY)) {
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

async function sendMail({ to, subject, html, text, attachments }) {
  if (!mode || (mode !== 'brevo' && !transport)) init();
  const from = process.env.MAIL_FROM || 'MASSAR <no-reply@massar.dz>';
  const names = attachments?.length ? attachments.map(a => a.filename).join(', ') : null;
  try {
    if (mode === 'brevo') await sendViaBrevo({ to, subject, html, text, attachments });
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
