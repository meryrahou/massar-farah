'use strict';
require('dotenv').config();
// On Render, the public address is provided automatically; use it for links in emails.
if (!process.env.APP_URL && process.env.RENDER_EXTERNAL_URL) process.env.APP_URL = process.env.RENDER_EXTERNAL_URL;
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');

const { HttpError } = require('./util');
const auth = require('./auth');
const mailer = require('./mailer');
const push = require('./push');
const digest = require('./digest');
const { bootstrap } = require('./seed');

mailer.init();
push.init();
bootstrap();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
});
app.use(express.json({ limit: '200kb' }));
app.use(cookieParser());
app.use(auth.loadUser);

// CSRF defence for cookie-authenticated JSON API: state-changing requests must
// come from our own origin (browsers always send Origin on cross-site POSTs).
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next();
  // Hosts this server is reachable under: direct, behind a proxy (Codespaces, tunnel, nginx), or APP_URL.
  // A cross-site page cannot set X-Forwarded-Host on a victim's request, so accepting it keeps CSRF protection.
  const allowed = new Set([req.get('host'), req.get('x-forwarded-host'), process.env.APP_URL && new URL(process.env.APP_URL).host].filter(Boolean));
  let host = '';
  try { host = new URL(origin).host; } catch (_) { /* malformed */ }
  if (!allowed.has(host)) return res.status(403).json({ error: 'bad_origin' });
  next();
});

// External scheduler (e.g. GitHub Actions) — sends the weekly summary once per week.
// Protected by CRON_SECRET; disabled when no secret is configured.
app.post('/api/cron/digest', async (req, res) => {
  const secret = process.env.CRON_SECRET || '';
  const given = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const ok = secret.length >= 16 && given.length === secret.length &&
    require('node:crypto').timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return res.status(403).json({ error: 'forbidden' });
  try { res.json(await digest.runScheduledDigest()); } catch (e) { console.error('[cron]', e); res.status(500).json({ error: 'server_error' }); }
});

app.use('/api', require('./routes/public').router);
app.use('/api/app', require('./routes/app').router);
app.use('/api/admin', require('./routes/admin').router);
app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

// Pages, scripts and styles are revalidated on every load (cheap 304 via ETag), so a deploy is visible
// immediately; images and PDFs may be cached for an hour.
app.use(express.static(path.join(__dirname, '..', 'public'), {
  maxAge: '1h', index: 'index.html',
  setHeaders: (res, file) => { if (/\.(html|js|css|json)$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); },
}));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, ...(err.extra || {}) });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json' });
  console.error('[error]', req.method, req.path, err);
  res.status(500).json({ error: 'server_error' });
});

digest.schedule();

const PORT = Number(process.env.PORT || 3000);
app.listen(PORT, () => console.log(`[massar] listening on http://localhost:${PORT}`));
