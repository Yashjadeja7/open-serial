#!/usr/bin/env node
// Runs the Open Serial reference account provider as a long-lived server (a VPS, Docker, Fly, Render…).
//
//   node provider/server.mjs --config provider/provider.config.example.json
//   node provider/server.mjs keys [--alg ES256|EdDSA|RS256]    print fresh keys as environment variables
//
// Settings can also come only from environment variables (see provider/README.md).
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { loadConfig, newSecrets, secretsAsEnv } = require('./lib/config.js');
const { createProvider } = require('./lib/app.js');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args[0] === 'keys') {
  process.stdout.write(`${secretsAsEnv(newSecrets(flag('--alg') || 'ES256'))}\n`);
  process.exit(0);
}
if (args.includes('--help') || args.includes('-h')) {
  process.stdout.write('Usage: node provider/server.mjs [--config file.json] [--port n]\n       node provider/server.mjs keys [--alg ES256|EdDSA|RS256]\n');
  process.exit(0);
}

let cfg;
try {
  cfg = loadConfig({ file: flag('--config') || process.env.OPENSERIAL_CONFIG || null, generateSecrets: true });
} catch (err) {
  process.stderr.write(`${err.message}\n`);
  process.exit(1);
}
if (flag('--port')) cfg.listen.port = Number(flag('--port'));
if (cfg.generated_secrets) process.stdout.write(`Created new keys in ${cfg.generated_secrets}. Back this file up and keep it private: without it, stored personal links can't be read.\n`);

const provider = createProvider(cfg, { log: (level, err) => process.stderr.write(`[${level}] ${err && err.stack ? err.stack : err}\n`) });
const server = http.createServer({ requestTimeout: 30000, headersTimeout: 15000 }, provider.handle);
server.listen(cfg.listen.port, cfg.listen.host, () => {
  process.stdout.write(`${cfg.name} is running at http://${cfg.listen.host}:${server.address().port}/ (public address ${cfg.issuer}, ${cfg.store.type} store)\n`);
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.close();
  await provider.close();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
