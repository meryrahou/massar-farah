'use strict';
const webpush = require('web-push');
const { all, run, getSetting, setSetting } = require('./db');

let ready = false;

function init() {
  let pub = process.env.VAPID_PUBLIC_KEY || getSetting('vapid_public');
  let priv = process.env.VAPID_PRIVATE_KEY || getSetting('vapid_private');
  if (!pub || !priv) {
    const keys = webpush.generateVAPIDKeys();
    pub = keys.publicKey;
    priv = keys.privateKey;
    setSetting('vapid_public', pub);
    setSetting('vapid_private', priv);
    console.log('[push] generated VAPID keys (stored in DB settings)');
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${process.env.PLATFORM_ADMIN_EMAIL || 'admin@massar.dz'}`, pub, priv);
  ready = true;
  return pub;
}

function publicKey() {
  return process.env.VAPID_PUBLIC_KEY || getSetting('vapid_public');
}

async function sendToUser(userId, payload) {
  if (!ready) init();
  const subs = all('SELECT * FROM push_subscriptions WHERE user_id = ?', userId);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
      sent++;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) run('DELETE FROM push_subscriptions WHERE id = ?', s.id);
      else console.error('[push] error', err.statusCode || '', err.message);
    }
  }
  return sent;
}

module.exports = { init, publicKey, sendToUser };
