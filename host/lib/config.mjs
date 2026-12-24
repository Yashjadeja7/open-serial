// The host's configuration: a file (host.config.json) or environment variables (for hosts with no
// file to edit, like Vercel or Netlify). See host/README.md for every field.
// Relative folder paths are resolved from the folder the configuration file is in (or, for
// environment variables, from the current folder).
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './secure.mjs';
import { checkSplits } from './money.mjs';
import { parseDuration } from './durations.mjs';

const DEFAULT_LEVELS = [
  { level: 1, label: 'Supporter', when: 'paid' },
  { level: 2, label: 'Subscriber', when: 'subscriber' },
];

export function loadConfig(file, { env = process.env } = {}) {
  const abs = path.resolve(file);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    throw new Error(`Can't read the configuration file ${abs}: ${e.message}`);
  }
  return normalizeConfig(raw, path.dirname(abs), { env });
}

const json = (text, name) => {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`Configuration: ${name} is not valid JSON (${e.message})`);
  }
};

// From environment variables:
//   OPEN_SERIAL_CONFIG        the whole configuration as JSON, or
//   OPEN_SERIAL_CONFIG_FILE   the path of a configuration file, or
//   OPEN_SERIAL_ORIGIN        one site: its address (https://my-novel.example), with
//   OPEN_SERIAL_PUBLIC        its public files (default ./site) and
//   OPEN_SERIAL_PRIVATE       its private folder (default ./private)
//   plus OPEN_SERIAL_FEES, OPEN_SERIAL_PAYMENTS, OPEN_SERIAL_LEVELS, OPEN_SERIAL_SPLITS (JSON),
//   OPEN_SERIAL_AUTHOR_EMAILS (comma-separated), OPEN_SERIAL_ADMIN_TOKEN, OPEN_SERIAL_HOST_SECRET.
export function configFromEnv(env = process.env, baseDir = process.cwd()) {
  if (env.OPEN_SERIAL_CONFIG) return normalizeConfig(json(env.OPEN_SERIAL_CONFIG, 'OPEN_SERIAL_CONFIG'), baseDir, { env });
  if (env.OPEN_SERIAL_CONFIG_FILE) return loadConfig(path.resolve(baseDir, env.OPEN_SERIAL_CONFIG_FILE), { env });
  if (!env.OPEN_SERIAL_ORIGIN) throw new Error('Configuration: set OPEN_SERIAL_ORIGIN (the novel site address), OPEN_SERIAL_CONFIG or OPEN_SERIAL_CONFIG_FILE');
  const site = { origin: env.OPEN_SERIAL_ORIGIN, public: env.OPEN_SERIAL_PUBLIC || 'site', private: env.OPEN_SERIAL_PRIVATE || 'private' };
  if (env.OPEN_SERIAL_LEVELS) site.levels = json(env.OPEN_SERIAL_LEVELS, 'OPEN_SERIAL_LEVELS');
  if (env.OPEN_SERIAL_SPLITS) site.splits = json(env.OPEN_SERIAL_SPLITS, 'OPEN_SERIAL_SPLITS');
  if (env.OPEN_SERIAL_AUTHOR_EMAILS) site.author_emails = env.OPEN_SERIAL_AUTHOR_EMAILS.split(',').map((s) => s.trim()).filter(Boolean);
  const raw = { sites: [site], data: env.OPEN_SERIAL_DATA || 'host-data' };
  if (env.OPEN_SERIAL_FEES) raw.fees = json(env.OPEN_SERIAL_FEES, 'OPEN_SERIAL_FEES');
  if (env.OPEN_SERIAL_PAYMENTS) raw.payments = json(env.OPEN_SERIAL_PAYMENTS, 'OPEN_SERIAL_PAYMENTS');
  if (env.OPEN_SERIAL_TRUST_PROXY) raw.trust_proxy = env.OPEN_SERIAL_TRUST_PROXY === 'true' || env.OPEN_SERIAL_TRUST_PROXY === '1';
  return normalizeConfig(raw, baseDir, { env });
}

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

function novelSettings(n, resolveDir, where) {
  checkSplits(n.splits, where);
  if (n.wait_keep != null && !parseDuration(n.wait_keep)) throw new Error(`${where}: "wait_keep" must be an ISO 8601 duration, such as "P7D"`);
  return {
    locked: n.locked ? resolveDir(n.locked) : null,
    pictures: n.pictures ? resolveDir(n.pictures) : null,
    audio: n.audio ? resolveDir(n.audio) : null,
    splits: n.splits || null,
    tracing: n.tracing === false ? null : { pairs: (n.tracing && n.tracing.pairs) || [] },
    waitKeep: n.wait_keep || null,
  };
}

export function normalizeConfig(raw, baseDir = process.cwd(), { env = process.env } = {}) {
  const fail = (msg) => {
    throw new Error(`Configuration: ${msg}`);
  };
  const resolveDir = (p) => path.resolve(baseDir, p);
  const r = raw || {};
  const dev = r.dev ? { sitesPrefix: r.dev.sites_prefix !== false, outbound: { ...(r.dev.outbound || {}) } } : null;

  // The administrator's token: from an environment variable, or its sha256 in the file (never the token itself).
  let adminTokenHash = r.admin_token_sha256 || null;
  if (env.OPEN_SERIAL_ADMIN_TOKEN) adminTokenHash = sha256(env.OPEN_SERIAL_ADMIN_TOKEN);
  // A second token that can only read the author's numbers, for statistics tools.
  let numbersTokenHash = r.numbers_token_sha256 || null;
  if (env.OPEN_SERIAL_NUMBERS_TOKEN) numbersTokenHash = sha256(env.OPEN_SERIAL_NUMBERS_TOKEN);
  const hashOk = (h) => h === null || h === undefined || /^[A-Za-z0-9_-]{43}$/.test(h);
  if (!hashOk(r.admin_token_sha256)) fail('"admin_token_sha256" must be the sha256 of your admin token: make one with  node host/server.mjs --new-admin-token');
  if (!hashOk(r.numbers_token_sha256)) fail('"numbers_token_sha256" must be the sha256 of a token (node host/server.mjs --new-admin-token makes one)');
  if (r.admin_token) fail('put the sha256 of the admin token in "admin_token_sha256" (node host/server.mjs --new-admin-token makes one), not the token itself');

  const sites = (r.sites || []).map((s, i) => {
    const where = `sites[${i}]`;
    let u;
    try {
      u = new URL(s.origin);
    } catch {
      fail(`${where}.origin "${s.origin}" is not a web address`);
    }
    if (u.pathname !== '/' || u.search || u.hash) fail(`${where}.origin must be just the scheme and host, like https://my-novel.example`);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) fail(`${where}.origin must start with https:// (http:// only for localhost)`);
    if (!s.public) fail(`${where}.public is missing (the folder with the site's public files)`);
    const pub = resolveDir(s.public);
    if (!isDir(pub)) fail(`${where}.public folder ${pub} doesn't exist`);
    const priv = s.private ? resolveDir(s.private) : null;
    const novels = {};
    for (const [p, n] of Object.entries(s.novels || {})) {
      if (!/^\/(?:[^/.][^/]*\/)*novel\.json$/.test(p)) fail(`${where}.novels key "${p}" must be the path of a novel file, like "/novel.json" or "/lamp/novel.json"`);
      novels[p] = novelSettings(n, resolveDir, `${where}.novels["${p}"]`);
    }
    checkSplits(s.splits, where);
    const levels = (s.levels || DEFAULT_LEVELS).map((l) => ({ level: Number(l.level), label: String(l.label || ''), when: String(l.when || 'paid') }));
    for (const l of levels) if (!Number.isInteger(l.level) || l.level < 0 || !/^(paid|subscriber|book|tier:\d+|sales:\d+)$/.test(l.when)) fail(`${where}.levels: each level needs a whole number "level" and a known "when" (paid, subscriber, book, tier:N, sales:N)`);
    if (!hashOk(s.admin_token_sha256)) fail(`${where}.admin_token_sha256 must be the sha256 of a token (node host/server.mjs --new-admin-token)`);
    if (!hashOk(s.numbers_token_sha256)) fail(`${where}.numbers_token_sha256 must be the sha256 of a token (node host/server.mjs --new-admin-token)`);
    const site = {
      index: i,
      origin: u.origin,
      host: u.host,
      public: pub,
      private: priv,
      novels,
      splits: s.splits || null,
      levels: levels.sort((a, b) => a.level - b.level),
      authorEmails: (s.author_emails || []).map((e) => String(e).trim().toLowerCase()),
      adminTokenHash: s.admin_token_sha256 || null,
      numbersTokenHash: s.numbers_token_sha256 || null,
      comments: { open: !(s.comments && s.comments.open === false), perMinute: (s.comments && s.comments.per_minute) || 5, perDay: (s.comments && s.comments.per_day) || 200 },
      gone: (s.gone || []).map(String),
      moved: (s.moved || []).map((m) => ({ from: String(m.from), to: String(m.to) })),
      leakThreshold: s.leak_threshold || 30,
    };
    // A novel without its own settings uses the site's private folder, laid out like the public one:
    //   <private>/<novel folder>/texts/<entry id>.md   locked chapter text
    //   <private>/<novel folder>/images/…               pictures used by locked chapters
    //   <private>/<novel folder>/audio/<entry id>.mp3   paid narration
    site.settingsFor = (novelPath) => {
      if (novels[novelPath]) return novels[novelPath];
      if (!priv) return novelSettings({}, resolveDir, where);
      const dir = path.join(priv, ...novelPath.split('/').slice(1, -1));
      return novelSettings({ locked: path.join(dir, 'texts'), pictures: dir, audio: path.join(dir, 'audio'), tracing: s.tracing }, resolveDir, where);
    };
    if (priv && (priv === pub || priv.startsWith(pub + path.sep))) fail(`${where}.private must not be inside the public folder: locked text would be served to everyone`);
    for (const n of Object.values(novels)) for (const d of [n.locked, n.pictures, n.audio]) if (d && (d === pub || d.startsWith(pub + path.sep))) fail(`${where}: a private folder (${d}) is inside the public folder: locked text would be served to everyone`);
    return site;
  });
  if (!sites.length) fail('add at least one site to "sites"');
  const hosts = new Set();
  for (const s of sites) {
    if (hosts.has(s.host)) fail(`the site ${s.host} is listed twice`);
    hosts.add(s.host);
  }

  return {
    listen: { host: (r.listen && r.listen.host) || '127.0.0.1', port: r.listen && r.listen.port !== undefined ? r.listen.port : 7100 },
    data: resolveDir(r.data || './host-data'),
    store: r.store || {},
    trustProxy: Boolean(r.trust_proxy),
    dev,
    adminTokenHash,
    numbersTokenHash,
    payments: { adapter: 'test', ...(r.payments || {}) },
    fees: r.fees || {},
    tokenTtl: Number(r.token_ttl_seconds || 30 * 24 * 3600),
    sessionTtl: Number(r.session_ttl_seconds || 30 * 24 * 3600),
    scryptCost: Number(r.scrypt_cost || 32768),
    sites,
  };
}
