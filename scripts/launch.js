#!/usr/bin/env node
'use strict';
/*
 * MASSAR one-command launcher (macOS / Windows / Linux).
 *
 *   npm run launch            install if needed, create .env + demo data on first run, start, open browser
 *   npm run launch -- --reset     wipe the local database first (fresh start)
 *   npm run launch -- --no-open   don't open the browser
 *   npm run launch -- --no-demo   don't create the demo institution
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const ENV = path.join(ROOT, '.env');
const args = new Set(process.argv.slice(2));
const isWin = process.platform === 'win32';
const npm = isWin ? 'npm.cmd' : 'npm';

const c = { teal: s => `\x1b[36m${s}\x1b[0m`, bold: s => `\x1b[1m${s}\x1b[0m`, red: s => `\x1b[31m${s}\x1b[0m`, dim: s => `\x1b[2m${s}\x1b[0m` };
const step = msg => console.log(`${c.teal('›')} ${msg}`);
const fail = msg => { console.error(c.red(`✖ ${msg}`)); process.exit(1); };

// 1) Node version (built-in SQLite needs 22.13+)
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 13)) fail(`Node.js 22.13 or newer is required (found ${process.versions.node}). Download it from https://nodejs.org`);

// 2) dependencies
if (!fs.existsSync(path.join(ROOT, 'node_modules', 'express'))) {
  step('Installing dependencies (first run only)…');
  const r = spawnSync(npm, ['install', '--no-audit', '--no-fund'], { cwd: ROOT, stdio: 'inherit', shell: isWin });
  if (r.status !== 0) fail('npm install failed.');
}

// 3) .env with generated passwords
const pw = () => crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, 'x') + '7a';
if (!fs.existsSync(ENV)) {
  step('Creating .env with generated passwords (first run only)…');
  let env = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  env = env
    .replace(/^SUPERADMIN_PASSWORD=.*$/m, `SUPERADMIN_PASSWORD=${pw()}`)
    .replace(/^DEMO_PASSWORD=.*$/m, `DEMO_PASSWORD=${pw()}`)
    .replace(/^DEMO_ENABLED=.*$/m, `DEMO_ENABLED=${args.has('--no-demo') ? 'false' : 'true'}                      # "true" shows the demo button on the landing page`);
  fs.writeFileSync(ENV, env);
}
require('dotenv').config({ path: ENV, quiet: true });

// 4) database: optional reset, demo data on first run
const dbPath = process.env.DB_PATH ? path.resolve(ROOT, process.env.DB_PATH) : path.join(ROOT, 'data', 'massar.db');
if (args.has('--reset') && fs.existsSync(path.dirname(dbPath))) {
  step('Resetting the local database…');
  for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) fs.rmSync(f, { force: true });
}
const firstRun = !fs.existsSync(dbPath);
if (firstRun && process.env.DEMO_ENABLED === 'true' && !args.has('--no-demo')) {
  step('Creating the demo institution…');
  const r = spawnSync(process.execPath, ['server/seed.js', '--demo'], { cwd: ROOT, stdio: 'ignore' });
  if (r.status !== 0) fail('Could not create demo data.');
}

// 5) find a free port (another app may already use 3000), start, wait until MASSAR answers, open browser
const net = require('node:net');
const portFree = port => new Promise(res => {
  const srv = net.createServer().once('error', () => res(false)).once('listening', () => srv.close(() => res(true)));
  srv.listen(port); // same address the server uses (all interfaces), so IPv4- and IPv6-only listeners are both detected
});

(async () => {
const wanted = Number(process.env.PORT || 3000);
let PORT = wanted;
while (!(await portFree(PORT))) PORT++;
if (PORT !== wanted) step(`Port ${wanted} is already used by another program — using ${PORT} instead.`);
const URL_ = `http://localhost:${PORT}`;
const childEnv = { ...process.env, PORT: String(PORT), DOTENV_CONFIG_QUIET: 'true' };
const inCodespace = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
const PUBLIC_URL = inCodespace ? `https://${process.env.CODESPACE_NAME}-${PORT}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}` : URL_;
if (!process.env.APP_URL || /localhost|127\.0\.0\.1/.test(process.env.APP_URL)) childEnv.APP_URL = PUBLIC_URL;

step('Starting MASSAR…');
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: childEnv, stdio: ['ignore', 'pipe', 'inherit'] });
server.stdout.on('data', d => {
  const text = d.toString();
  // keep the server log, but hide the noisy startup lines
  text.split('\n').filter(l => l && !/injected env|^\[(mailer|push|digest|massar)\]/.test(l)).forEach(l => console.log(c.dim(l)));
});
server.on('exit', code => { if (code) fail(`Server stopped (code ${code}). If port ${PORT} is busy, change PORT in .env.`); process.exit(0); });
const stop = () => { server.kill('SIGINT'); setTimeout(() => process.exit(0), 500); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

  let up = false;
  for (let i = 0; i < 80 && !up; i++) {
    try { up = 'prices' in (await (await fetch(`${URL_}/api/config`)).json()); } catch (_) { /* not up yet */ }
    if (!up) await new Promise(r => setTimeout(r, 250));
  }
  if (!up) { server.kill(); fail('MASSAR did not start — see the messages above.'); }
  const line = '─'.repeat(58);
  console.log(`\n${line}\n  ${c.bold('MASSAR is running →')} ${c.teal(PUBLIC_URL)}\n${line}`);
  if (inCodespace) console.log(`  ${c.dim('Codespaces: open the "Ports" tab → MASSAR → globe icon. To share with others: right-click → Port Visibility → Public.')}`);
  console.log(`  Platform admin : ${c.bold(process.env.SUPERADMIN_EMAIL || 'admin@massar.dz')}  /  ${process.env.SUPERADMIN_PASSWORD || c.dim('(set-password link printed above)')}`);
  if (process.env.DEMO_ENABLED === 'true') console.log(`  Demo account   : ${c.bold(process.env.DEMO_EMAIL || 'demo@massar.dz')}  /  ${process.env.DEMO_PASSWORD}`);
  console.log(`  ${c.dim('Passwords are stored in .env  •  Ctrl+C to stop  •  "npm run launch -- --reset" for a fresh start')}\n${line}\n`);
  if (!args.has('--no-open')) {
    const opener = isWin ? ['cmd', ['/c', 'start', '', URL_]] : process.platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]];
    spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
})();
