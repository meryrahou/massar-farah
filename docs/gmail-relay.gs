/**
 * MASSAR — Gmail relay (Google Apps Script)
 *
 * Lets the MASSAR platform send its emails (confirmations, invoices, password links, weekly summary) from this
 * Gmail account, over HTTPS — Render's free plan blocks the usual SMTP route. Free, no third-party review; Gmail
 * allows about 100 recipients a day for a personal account.
 *
 * Setup (5 minutes) — signed in to the Gmail account that should send the emails:
 *   1. https://script.google.com → New project → replace everything with this file → name it "MASSAR relay".
 *   2. Put the secret below (the same value as GMAIL_SCRIPT_SECRET on Render) and save (Ctrl/⌘ + S).
 *   3. Choose the function "testRelay" at the top → Run → allow the permissions. You receive a test email.
 *   4. Deploy → New deployment → type "Web app" → Execute as: Me → Who has access: Anyone → Deploy.
 *   5. Copy the "Web app" URL (https://script.google.com/macros/s/…/exec) into GMAIL_SCRIPT_URL on Render.
 * After editing this script later: Deploy → Manage deployments → edit (pencil) → Version: New version → Deploy
 * (the URL stays the same).
 */

const SECRET = 'PASTE_THE_SAME_SECRET_AS_GMAIL_SCRIPT_SECRET_ON_RENDER';

/** Called by MASSAR for every email. */
function doPost(e) {
  try {
    const req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!SECRET || SECRET.indexOf('PASTE_') === 0 || req.secret !== SECRET) return reply({ ok: false, error: 'unauthorized (secret does not match GMAIL_SCRIPT_SECRET)' });
    if (!req.to || !req.subject) return reply({ ok: false, error: 'missing recipient or subject' });
    const remaining = MailApp.getRemainingDailyQuota();
    if (remaining < 1) return reply({ ok: false, error: 'daily Gmail limit reached (about 100 recipients a day) — it resets within 24 hours' });

    const options = {
      to: String(req.to),
      subject: String(req.subject),
      body: req.text || toText(req.html),
      name: req.name || 'MASSAR',
    };
    if (req.html) options.htmlBody = String(req.html);
    if (req.replyTo) options.replyTo = String(req.replyTo);
    const files = (req.attachments || []).map(a => Utilities.newBlob(Utilities.base64Decode(a.content), a.mimeType || 'application/octet-stream', a.name || 'attachment'));
    if (files.length) options.attachments = files;

    MailApp.sendEmail(options);
    return reply({ ok: true, remaining: remaining - 1 });
  } catch (err) {
    return reply({ ok: false, error: String((err && err.message) || err) });
  }
}

/** Opening the web app link in a browser shows that it is running (and how many emails are left today). */
function doGet() {
  return reply({ ok: true, service: 'MASSAR Gmail relay', remainingToday: MailApp.getRemainingDailyQuota() });
}

/** Run once from the editor: grants the permission to send, and emails this account a test message. */
function testRelay() {
  const me = Session.getActiveUser().getEmail();
  MailApp.sendEmail(me, 'MASSAR — Gmail relay works', 'If you can read this, the relay can send MASSAR emails.\n\nEmails left today: ' + MailApp.getRemainingDailyQuota());
  Logger.log('Test email sent to ' + me);
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function toText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|h\d|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').trim();
}
