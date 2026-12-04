'use strict';
/*
 * Test helpers: start a real MASSAR server on a throw-away database, and talk to it like a browser would
 * (cookies kept per client). The server is started from an empty temporary folder, so a developer's own
 * `.env` is never read and real data is never touched.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');

const ROOT = path.join(__dirname, '..');
const DEMO_PASSWORD = 'DemoTest2026pass';
const ADMIN = { email: 'owner@test.massar.dz', password: 'OwnerTest2026pass' };

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
  });
}

/**
 * Start a server. `dir` keeps the same database across restarts (pass the `dir` of a previous server);
 * `port` fixes the port (browser tests), otherwise a free one is used.
 * @returns {Promise<{url:string, port:number, dir:string, dbPath:string, log:()=>string, stop:()=>Promise<void>}>}
 */
async function startServer({ env = {}, dir, port } = {}) {
  dir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'massar-test-'));
  port = port || await freePort();
  const dbPath = path.join(dir, 'massar.db');
  const child = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], {
    cwd: dir,
    env: {
      PATH: process.env.PATH,
      NODE_ENV: 'development',
      PORT: String(port),
      APP_URL: `http://127.0.0.1:${port}`,
      DB_PATH: dbPath,
      TURSO_DATABASE_URL: '',
      TURSO_AUTH_TOKEN: '',
      SMTP_HOST: '',
      BREVO_API_KEY: '',
      DEMO_ENABLED: 'true',
      DEMO_EMAIL: 'demo@massar.dz',
      DEMO_PASSWORD,
      SUPERADMIN_EMAIL: ADMIN.email,
      SUPERADMIN_PASSWORD: ADMIN.password,
      TRUST_PROXY: 'false',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`server did not start:\n${out}`)), 30000);
    const check = () => { if (out.includes('[massar] listening')) { clearTimeout(timer); resolve(); } };
    child.stdout.on('data', check);
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`server exited (${code}):\n${out}`)); });
  });
  return {
    url: `http://127.0.0.1:${port}`, port, dir, dbPath,
    log: () => out,
    stop: () => new Promise(resolve => {
      if (child.exitCode !== null) return resolve();
      child.removeAllListeners('exit');
      child.once('exit', () => resolve());
      child.kill();
    }),
  };
}

/** A browser-like client: keeps its session cookie, sends JSON, returns { status, body }.
 *  `cookie` lets a test carry a session over to a restarted server. */
function client(base, cookie = '') {
  async function req(method, url, body) {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map(c => c.split(';')[0]).join('; ');
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch (_) { json = text; }
    return { status: res.status, body: json };
  }
  return {
    get: url => req('GET', url),
    post: (url, body = {}) => req('POST', url, body),
    put: (url, body = {}) => req('PUT', url, body),
    del: url => req('DELETE', url),
    login: (email, password = DEMO_PASSWORD) => req('POST', '/api/auth/login', { email, password }),
    demo: () => req('POST', '/api/auth/demo', {}),
    cookie: () => cookie,
  };
}

module.exports = { startServer, client, DEMO_PASSWORD, ADMIN, ROOT };
