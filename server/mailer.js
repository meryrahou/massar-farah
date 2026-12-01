'use strict';
const nodemailer = require('nodemailer');
const { run } = require('./db');

let transport = null;
let mode = 'log';

function init() {
  if (process.env.SMTP_HOST) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
    mode = 'smtp';
  } else {
    // No SMTP configured: messages are recorded in the outbox (visible in the
    // platform console) and printed to the server log, never silently dropped.
    transport = nodemailer.createTransport({ jsonTransport: true });
    mode = 'log';
  }
  console.log(`[mailer] mode=${mode}`);
}

async function sendMail({ to, subject, html, text, attachments }) {
  if (!transport) init();
  const from = process.env.MAIL_FROM || 'MASSAR <no-reply@massar.dz>';
  try {
    await transport.sendMail({ from, to, subject, html, text, attachments });
    run('INSERT INTO email_outbox(to_addr, subject, html, status, attachments) VALUES (?,?,?,?,?)', to, subject, html, mode === 'smtp' ? 'sent' : 'logged',
      attachments?.length ? attachments.map(a => a.filename).join(', ') : null);
    if (mode === 'log') console.log(`[mailer] (not sent — no SMTP) to=${to} subject="${subject}"`);
    return true;
  } catch (err) {
    console.error('[mailer] failed', to, err.message);
    run('INSERT INTO email_outbox(to_addr, subject, html, status, error) VALUES (?,?,?,?,?)', to, subject, html, 'failed', String(err.message).slice(0, 500));
    return false;
  }
}

module.exports = { sendMail, init, getMode: () => mode };
