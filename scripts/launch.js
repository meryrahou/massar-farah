#!/usr/bin/env node
'use strict';
/*
 * MASSAR one-command launcher (macOS / Windows / Linux).
 *
 *   npm run launch            install if needed, create .env + demo data on first run, start, open browser
 *   npm run launch -- --reset     wipe the local database first (fresh start)
 *   npm run launch -- --no-open   don't open the browser
 *   npm run launch -- --no-demo   don't create the demo institution
 *   npm run launch -- --share     also create a public https link (Cloudflare quick tunnel, free, no account)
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

// ---- public link (Cloudflare quick tunnel): downloads the official cloudflared binary once into .tools/
const TOOLS = path.join(ROOT, '.tools');
async function cloudflaredPath() {
  const exe = path.join(TOOLS, isWin ? 'cloudflared.exe' : 'cloudflared');
  if (fs.existsSync(exe)) return exe;
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  const base = 'https://github.com/cloudflare/cloudflared/releases/latest/download/';
  const file = process.platform === 'darwin' ? `cloudflared-darwin-${arch}.tgz` : isWin ? 'cloudflared-windows-amd64.exe' : `cloudflared-linux-${arch}`;
  step('Downloading Cloudflare tunnel tool (first time only)…');
  fs.mkdirSync(TOOLS, { recursive: true });
  const res = await fetch(base + file);
  if (!res.ok) fail(`Could not download cloudflared (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (file.endsWith('.tgz')) {
    const tgz = path.join(TOOLS, file);
    fs.writeFileSync(tgz, buf);
    const r = spawnSync('tar', ['-xzf', tgz, '-C', TOOLS]);
    fs.rmSync(tgz, { force: true });
    if (r.status !== 0) fail('Could not unpack cloudflared.');
  } else {
    fs.writeFileSync(exe, buf);
  }
  if (!isWin) fs.chmodSync(exe, 0o755);
  return exe;
}

/** Start a quick tunnel to the local port; resolves with its https URL. */
async function startTunnel(port) {
  const exe = await cloudflaredPath();
  step('Opening the public link…');
  const proc = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${port}`], { stdio: ['ignore', 'pipe', 'pipe'] });
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 45000);
    const scan = d => {
      const m = d.toString().match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (m) { clearTimeout(timer); resolve(m[0]); }
    };
    proc.stdout.on('data', scan);
    proc.stderr.on('data', scan);
    proc.on('exit', code => { clearTimeout(timer); reject(new Error(`cloudflared exited (${code})`)); });
  }).catch(e => { proc.kill(); fail(`Could not open the public link: ${e.message}. Check your internet connection and try again.`); });
  return { url, proc };
}

// 5) find a free port (another app may already use 3000), start, wait until MASSAR answers, open browser
const net = require('node:net');
// A port counts as free only if it is free on IPv4 loopback AND on all interfaces: some programs
// (e.g. VS Code) hold 127.0.0.1 only, others hold only the dual-stack address.
const bindable = (port, host) => new Promise(res => {
  const srv = net.createServer().once('error', () => res(false)).once('listening', () => srv.close(() => res(true)));
  srv.listen(port, host);
});
const portFree = async port => (await bindable(port, '127.0.0.1')) && (await bindable(port));

(async () => {
const wanted = Number(process.env.PORT || 3000);
let PORT = wanted;
while (!(await portFree(PORT))) PORT++;
if (PORT !== wanted) step(`Port ${wanted} is already used by another program — using ${PORT} instead.`);
const URL_ = `http://localhost:${PORT}`;
const childEnv = { ...process.env, PORT: String(PORT), DOTENV_CONFIG_QUIET: 'true' };
const inCodespace = process.env.CODESPACE_NAME && process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN;
const tunnel = args.has('--share') && !inCodespace ? await startTunnel(PORT) : null;
const PUBLIC_URL = tunnel ? tunnel.url
  : inCodespace ? `https://${process.env.CODESPACE_NAME}-${PORT}.${process.env.GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}` : URL_;
if (tunnel || !process.env.APP_URL || /localhost|127\.0\.0\.1/.test(process.env.APP_URL)) childEnv.APP_URL = PUBLIC_URL;
if (tunnel) childEnv.TRUST_PROXY = 'true';

step('Starting MASSAR…');
const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: childEnv, stdio: ['ignore', 'pipe', 'inherit'] });
server.stdout.on('data', d => {
  const text = d.toString();
  // keep the server log, but hide the noisy startup lines
  text.split('\n').filter(l => l && !/injected env|^\[(mailer|push|digest|massar)\]/.test(l)).forEach(l => console.log(c.dim(l)));
});
server.on('exit', code => { if (code) fail(`Server stopped (code ${code}). If port ${PORT} is busy, change PORT in .env.`); process.exit(0); });
const stop = () => { server.kill('SIGINT'); if (tunnel) tunnel.proc.kill(); setTimeout(() => process.exit(0), 500); };
if (tunnel) tunnel.proc.on('exit', () => { console.error(c.red('✖ The public link closed. Run again to get a new link.')); });
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

  let up = false;
  for (let i = 0; i < 80 && !up; i++) {
    try { up = 'prices' in (await (await fetch(`${URL_}/api/config`)).json()); } catch (_) { /* not up yet */ }
    if (!up) await new Promise(r => setTimeout(r, 250));
  }
  if (!up) { server.kill(); if (tunnel) tunnel.proc.kill(); fail('MASSAR did not start — see the messages above.'); }
  const line = '─'.repeat(58);
  console.log(`\n${line}\n  ${c.bold('MASSAR is running →')} ${c.teal(PUBLIC_URL)}\n${line}`);
  if (tunnel) console.log(`  ${c.bold('Send this link')} — it works on any device while this window stays open.\n  ${c.dim('A new link is created each time you start sharing.')}`);
  if (inCodespace) console.log(`  ${c.dim('Codespaces: open the "Ports" tab → MASSAR → globe icon. To share with others: right-click → Port Visibility → Public.')}`);
  console.log(`  Platform admin : ${c.bold(process.env.SUPERADMIN_EMAIL || 'admin@massar.dz')}  /  ${process.env.SUPERADMIN_PASSWORD || c.dim('(set-password link printed above)')}`);
  if (process.env.DEMO_ENABLED === 'true') console.log(`  Demo account   : ${c.bold(process.env.DEMO_EMAIL || 'demo@massar.dz')}  /  ${process.env.DEMO_PASSWORD}`);
  console.log(`  ${c.dim('Passwords are stored in .env  •  Ctrl+C to stop  •  "npm run launch -- --reset" for a fresh start')}\n${line}\n`);
  if (!args.has('--no-open')) {
    const opener = isWin ? ['cmd', ['/c', 'start', '', URL_]] : process.platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]];
    spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  }
})();
