// Settings, all from environment variables (see bridge/README.md).
import { createRequire } from 'node:module';
import { createApp } from './app.mjs';
import { memoryStore } from './store-memory.mjs';
import { sqlStore } from './store-sql.mjs';

const require = createRequire(import.meta.url);
const { neonQuery } = require('../../clubs/lib/store-sql.js');
const { novelReader } = require('../../clubs/lib/read-novel.js');
const { guardedGet } = require('../../provider/lib/net-guard.js');

export function fromEnv(env = process.env, { background, log, port } = {}) {
  const url = env.BRIDGE_URL || (port ? `http://localhost:${port}` : null);
  if (!url) throw new Error('Set BRIDGE_URL to the public address of this service.');
  const at = new URL(url);
  if (at.pathname !== '/') throw new Error('BRIDGE_URL can’t have a folder: Mastodon looks for names at the top of a domain.');
  const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL;
  if (!databaseUrl && env.VERCEL) throw new Error('Connect a Postgres database (DATABASE_URL): function hosts keep nothing between visits.');
  const contact = String(env.BRIDGE_CONTACT || '').trim();
  const config = {
    url: at.href, reader: (env.READER_URL || 'https://serial-reader-woad.vercel.app/').replace(/\/*$/, '/'),
    contact: /^(https:\/\/|mailto:)\S+$/i.test(contact) ? contact : /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(contact) ? `mailto:${contact}` : null,
    ownerKey: env.BRIDGE_OWNER_KEY || null, cronSecret: env.CRON_SECRET || null, trustProxy: env.VERCEL ? 'first' : env.BRIDGE_TRUST_PROXY === '1',
  };
  const allowLoopback = env.BRIDGE_ALLOW_LOCALHOST === '1';
  const agent = `OpenSerial-Bridge/1.0 (+${config.url})`;
  const send = (address, options) => guardedGet(address, { timeoutMs: 10000, agent, allowLoopback, ...options });
  const store = databaseUrl ? sqlStore(neonQuery(databaseUrl)) : memoryStore({ file: env.BRIDGE_FILE || null });
  return { ...createApp({ config, background, log, store, send, reader: novelReader({ allowLoopback, agent, every: true }) }), config };
}
