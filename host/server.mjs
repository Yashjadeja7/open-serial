#!/usr/bin/env node
// Runs the Open Serial reference author host as a long-running server (your own computer, a VPS,
// Docker, Fly, Render, Railway…). Put it behind HTTPS (see host/README.md).
//
//   node host/server.mjs --config host.config.json [--port 7100] [--listen 0.0.0.0]
//   node host/server.mjs                         settings from environment variables only
//   node host/server.mjs --new-admin-token       make an admin token and print its sha256
//   node host/server.mjs --hash-token <token>    print the sha256 of a token you chose
import http from 'node:http';
import { loadConfig, configFromEnv } from './lib/config.mjs';
import { createHost } from './lib/host.mjs';
import { randomSecret, sha256 } from './lib/secure.mjs';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write(
    'Usage: node host/server.mjs [--config host.config.json] [--port n] [--listen address]\n' +
      '       node host/server.mjs --new-admin-token\n' +
      '       node host/server.mjs --hash-token <token>\n' +
      'Without --config, settings come from environment variables (see host/README.md).\n',
  );
  process.exit(0);
}
if (args.includes('--new-admin-token')) {
  const token = randomSecret(32);
  process.stdout.write(
    `Admin token (keep it secret; it is shown only now):\n  ${token}\n` +
      `Put this in the configuration file:\n  "admin_token_sha256": "${sha256(token)}"\n` +
      'or set the environment variable OPEN_SERIAL_ADMIN_TOKEN to the token itself.\n',
  );
  process.exit(0);
}
if (args.includes('--hash-token')) {
  const token = flag('--hash-token');
  if (!token || token.length < 24) {
    process.stderr.write('Give a token of at least 24 characters.\n');
    process.exit(2);
  }
  process.stdout.write(`${sha256(token)}\n`);
  process.exit(0);
}

let config;
try {
  const file = flag('--config') || process.env.OPEN_SERIAL_CONFIG_FILE;
  config = file ? loadConfig(file) : configFromEnv(process.env);
} catch (err) {
  process.stderr.write(`${err.message}\n`);
  process.exit(2);
}
if (flag('--port') !== undefined) config.listen.port = Number(flag('--port'));
else if (process.env.PORT) config.listen.port = Number(process.env.PORT);
if (flag('--listen')) config.listen.host = flag('--listen');
else if (process.env.OPEN_SERIAL_LISTEN) config.listen.host = process.env.OPEN_SERIAL_LISTEN;

const host = await createHost({ config });
const server = http.createServer((req, res) => host.handle(req, res));
server.headersTimeout = 20000;
server.requestTimeout = 30000;

// Now and then: expired codes, sessions and rate-limit counters are dropped (the file store only;
// Redis forgets them by itself), and once a day the author's finished analytics files are made.
async function tidy() {
  try {
    await host.store.sweep();
    await host.analytics.tidy();
  } catch (err) {
    console.error('[host] tidying up:', err.message);
  }
}
const sweeper = setInterval(tidy, 10 * 60 * 1000);
sweeper.unref();

server.listen(config.listen.port, config.listen.host, () => {
  const { port } = server.address();
  const where = `http://${config.listen.host.includes(':') ? `[${config.listen.host}]` : config.listen.host}:${port}`;
  process.stdout.write(`Open Serial host listening on ${where}\n`);
  for (const s of config.sites) process.stdout.write(`  ${s.origin}  ->  ${s.public}${config.dev ? `  (test address ${where}/sites/${s.host}/)` : ''}\n`);
  process.stdout.write(`  store: ${host.store.kind}${host.store.kind === 'file' ? ` (${config.data})` : ''}, payments: ${host.adapter.name}${host.adapter.live ? '' : ' (test mode, no real money)'}\n`);
});

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(sweeper);
  server.close();
  server.closeIdleConnections?.();
  await host.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
