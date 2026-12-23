'use strict';
// Settings, all from environment variables (see clubs/README.md). Everything has a sensible default
// except the public address and, on function hosts, the database.
const { memoryStore } = require('./store-memory');
const { sqlStore, neonQuery } = require('./store-sql');
const { novelReader } = require('./read-novel');
const { createApp } = require('./app');

// Where people can write to whoever runs this: a page, or an email address with or without "mailto:".
function contactLink(v) {
  const s = String(v || '').trim();
  if (/^(https:\/\/|mailto:)\S+$/i.test(s)) return s;
  return /^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(s) ? `mailto:${s}` : null;
}

function fromEnv(env = process.env, { background, log, port } = {}) {
  const slash = (v) => v.replace(/\/*$/, '/');
  const url = env.CLUBS_URL || (env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : port ? `http://localhost:${port}` : null);
  if (!url) throw new Error('Set CLUBS_URL to the public address of this service.');
  const databaseUrl = env.DATABASE_URL || env.POSTGRES_URL;
  if (!databaseUrl && env.VERCEL) throw new Error('Connect a Postgres database (DATABASE_URL): function hosts keep nothing between visits.');
  const main = env.CLUBS_OWNER_KEY ? { code: env.CLUBS_MAIN_CODE || '100000', name: env.CLUBS_MAIN_NAME || 'Open Serial', about: env.CLUBS_MAIN_ABOUT || 'Every story whose author wants it found.', ownerKey: env.CLUBS_OWNER_KEY } : null;
  const config = { url: slash(url), reader: slash(env.READER_URL || 'https://serial-reader-woad.vercel.app/'), contact: contactLink(env.CLUBS_CONTACT), trustProxy: env.VERCEL ? 'first' : env.CLUBS_TRUST_PROXY === '1', cronSecret: env.CRON_SECRET || null };
  const app = createApp({ config, main, background, log, store: databaseUrl ? sqlStore(neonQuery(databaseUrl)) : memoryStore({ file: env.CLUBS_FILE || null }), reader: novelReader({ allowLoopback: env.CLUBS_ALLOW_LOCALHOST === '1' }) });
  return { ...app, config };
}

module.exports = { fromEnv };
