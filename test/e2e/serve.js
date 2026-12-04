'use strict';
// Server for the browser tests (started by playwright.config.js): fresh demo data, fixed port, stops with the tests.
const { startServer } = require('../helpers');

const port = Number(process.env.E2E_PORT || 3999);
startServer({ port }).then(srv => {
  console.log(`[e2e] MASSAR test server on ${srv.url}`);
  const stop = () => srv.stop().then(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}).catch(e => { console.error(e); process.exit(1); });
