'use strict';
// Settings come from a JSON config file, from environment variables, or both (variables win).
// Function hosts (Vercel, Netlify) use variables only; a server can use a file.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { generateSigningKey } = require('./tokens');

const DEFAULTS = {
  name: 'Open Serial accounts',
  listen: { host: '127.0.0.1', port: 7200 },
  trust_proxy: false, // true: behind one reverse proxy (use the last X-Forwarded-For hop); "first": a platform that overwrites it
  signing_alg: 'ES256',
  dev: { allow_localhost: false }, // allow http://localhost issuer and apps, for development only
  tokens: { code_seconds: 300, access_seconds: 3600, refresh_days: 60, id_seconds: 3600, refresh_grace_seconds: 10 },
  sessions: { days: 30 },
  passwords: { min_length: 10, scrypt_n: 32768 },
  library: { max_bytes: 10 * 1024 * 1024 },
  // An author's files: the largest one (Vercel takes requests up to 4.5 MB), all of them together per
  // account, the largest file list, and how many dated versions of a site can wait their turn.
  space: { file_bytes: 4000000, total_bytes: 200000000, list_bytes: 12000000, versions: 60 },
  bucket: null, // { url, key_id, secret, region }: big files go to S3-style file storage instead of the database
  email: null, // { resend_key, from }: lets people who lost their recovery code get a link by email
  contact: null, // the owner's public email address: shown on "How it works", and told about reports
  reviews: { min_account_age_hours: 24, per_hour: 5, per_day: 20, verified_after_hours: 24, page_size: 20, max_page_size: 100 },
  stats: { threshold: 10, min_account_age_days: 7, count_by_default: true, cache_seconds: 900 },
  limits: {
    signin_per_ip: [30, 900], signin_per_email: [10, 900], signup_per_ip: [10, 3600],
    token_per_ip: [120, 60], library_writes_per_user: [240, 3600], api_per_ip: [600, 60], reports_per_ip: [20, 3600],
    reset_per_ip: [10, 3600], reset_per_email: [3, 3600],
    desk_writes_per_user: [1200, 3600], file_writes_per_user: [20000, 3600], site_writes_per_user: [30, 3600], name_writes_per_user: [30, 3600],
  },
  admin: { token_sha256: null },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function deepMerge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k], v) : v;
  return out;
}

const b64json = (s) => JSON.parse(Buffer.from(s, 'base64').toString('utf8'));
const isLocalhost = (u) => ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);

// "id:base64,id:base64" or one plain base64 key (given the id "k1").
function parseEncryptionKeys(text) {
  return String(text).split(',').map((s) => s.trim()).filter(Boolean).map((part, i) => {
    const at = part.indexOf(':');
    return at > 0 ? { id: part.slice(0, at), key: part.slice(at + 1) } : { id: `k${i + 1}`, key: part };
  });
}

function newSecrets(alg = 'ES256') {
  return {
    signing_keys: [generateSigningKey(alg)],
    encryption_keys: [{ id: 'k1', key: crypto.randomBytes(32).toString('base64') }],
    cookie_secret: crypto.randomBytes(32).toString('base64'),
  };
}

// The same secrets as environment variable lines, for serverless hosts.
function secretsAsEnv(secrets) {
  return [
    `OPENSERIAL_SIGNING_KEY=${secrets.signing_keys.map((k) => Buffer.from(JSON.stringify(k)).toString('base64')).join(',')}`,
    `OPENSERIAL_ENCRYPTION_KEY=${secrets.encryption_keys.map((k) => `${k.id}:${k.key}`).join(',')}`,
    `OPENSERIAL_COOKIE_SECRET=${secrets.cookie_secret}`,
  ].join('\n');
}

const databaseUrl = (env) => env.DATABASE_URL || env.POSTGRES_URL || '';
const kvUrl = (env) => env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
const kvToken = (env) => env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;

// For function hosts, where everything comes from environment variables: what still has to be set,
// as [variable, how to get it].
function missingVariables(env) {
  const keys = 'run "node provider/server.mjs keys" on your computer and copy the line it prints';
  return [
    ['OPENSERIAL_ISSUER', 'this site\'s public address, like https://accounts.example.org', env.OPENSERIAL_ISSUER || env.VERCEL_PROJECT_PRODUCTION_URL],
    ['DATABASE_URL', 'connect a Neon Postgres database (on Vercel: Storage, Create Database, Neon)', databaseUrl(env) || (kvUrl(env) && kvToken(env)) || env.OPENSERIAL_ALLOW_FILE_STORE],
    ['OPENSERIAL_SIGNING_KEY', keys, env.OPENSERIAL_SIGNING_KEY],
    ['OPENSERIAL_ENCRYPTION_KEY', keys, env.OPENSERIAL_ENCRYPTION_KEY],
    ['OPENSERIAL_COOKIE_SECRET', keys, env.OPENSERIAL_COOKIE_SECRET],
  ].filter(([, , value]) => !value).map(([name, how]) => [name, how]);
}

// file: path of a JSON config file (optional). env: process.env. generateSecrets: this is a server,
// not a function host: create the secrets file on first run, and without an address, run for testing
// on this computer only.
function loadConfig({ file = null, env = process.env, overrides = {}, generateSecrets = false } = {}) {
  let fromFile = {};
  let baseDir = process.cwd();
  if (file) {
    fromFile = JSON.parse(fs.readFileSync(file, 'utf8'));
    baseDir = path.dirname(path.resolve(file));
  }
  const c = deepMerge(deepMerge(DEFAULTS, fromFile), overrides);
  const rel = (p) => (p ? path.resolve(baseDir, p) : p);

  // ---------- environment variables ----------
  if (env.OPENSERIAL_ISSUER) c.issuer = env.OPENSERIAL_ISSUER;
  else if (!c.issuer && env.VERCEL_PROJECT_PRODUCTION_URL) c.issuer = `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (env.OPENSERIAL_NAME) c.name = env.OPENSERIAL_NAME;
  if (env.PORT) c.listen = { ...c.listen, port: Number(env.PORT) };
  if (env.HOST) c.listen = { ...c.listen, host: env.HOST };
  if (env.OPENSERIAL_TRUST_PROXY) c.trust_proxy = { true: true, false: false, last: true, first: 'first' }[env.OPENSERIAL_TRUST_PROXY] ?? c.trust_proxy;
  if (env.VERCEL || env.NETLIFY) c.trust_proxy = 'first'; // these platforms set X-Forwarded-For themselves
  if (env.OPENSERIAL_DEV_LOCALHOST === '1') c.dev = { ...c.dev, allow_localhost: true };
  if (env.OPENSERIAL_ADMIN_TOKEN_SHA256) c.admin = { ...c.admin, token_sha256: env.OPENSERIAL_ADMIN_TOKEN_SHA256 };

  if (env.OPENSERIAL_SPACE_MB) c.space = { ...c.space, total_bytes: Number(env.OPENSERIAL_SPACE_MB) * 1e6 };
  if (env.OPENSERIAL_CONTACT) c.contact = env.OPENSERIAL_CONTACT;
  if (env.RESEND_API_KEY && env.OPENSERIAL_EMAIL_FROM) c.email = { resend_key: env.RESEND_API_KEY, from: env.OPENSERIAL_EMAIL_FROM };
  if (!c.issuer && generateSecrets && ['127.0.0.1', 'localhost', '::1'].includes(c.listen.host)) {
    c.issuer = `http://localhost:${c.listen.port}`;
    c.dev = { ...c.dev, allow_localhost: true };
  }

  // Redis first if it's set, so adding a database for something else never swaps a running provider's storage.
  const storeType = env.OPENSERIAL_STORE || (c.store && c.store.type) || (kvUrl(env) ? 'redis' : databaseUrl(env) ? 'postgres' : 'file');
  if (storeType === 'postgres') {
    c.store = { type: 'postgres', url: databaseUrl(env) || (c.store && c.store.url) };
    if (!/^postgres(ql)?:\/\//.test(c.store.url || '')) throw new Error('The Postgres store needs DATABASE_URL (or POSTGRES_URL), like postgres://user:password@ep-name.region.aws.neon.tech/name');
  } else if (storeType === 'redis') {
    c.store = { type: 'redis', url: kvUrl(env) || (c.store && c.store.url), token: kvToken(env) || (c.store && c.store.token), prefix: env.OPENSERIAL_KV_PREFIX || (c.store && c.store.prefix) || 'osp:' };
    if (!c.store.url || !c.store.token) throw new Error('The Redis store needs KV_REST_API_URL and KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)');
  } else {
    c.store = { type: 'file', dir: env.OPENSERIAL_DATA_DIR ? path.resolve(env.OPENSERIAL_DATA_DIR) : rel((c.store && c.store.dir) || c.data_dir || './provider-data') };
  }

  if (env.OPENSERIAL_BUCKET_URL) c.bucket = { ...c.bucket, url: env.OPENSERIAL_BUCKET_URL };
  if (c.bucket) c.bucket = { region: env.OPENSERIAL_BUCKET_REGION || 'auto', ...c.bucket, key_id: env.OPENSERIAL_BUCKET_KEY_ID || c.bucket.key_id, secret: env.OPENSERIAL_BUCKET_SECRET || c.bucket.secret };

  // ---------- secrets ----------
  let secrets = {};
  // Where keys live on a server: the secrets file, by default next to the data (made on first run).
  const secretsFile = env.OPENSERIAL_SECRETS_FILE ? path.resolve(env.OPENSERIAL_SECRETS_FILE)
    : c.secrets_file ? rel(c.secrets_file) : c.store.type === 'file' ? path.join(c.store.dir, 'secrets.json') : null;
  if (secretsFile) {
    if (fs.existsSync(secretsFile)) secrets = JSON.parse(fs.readFileSync(secretsFile, 'utf8'));
    else if (generateSecrets && !env.OPENSERIAL_SIGNING_KEY) {
      secrets = newSecrets(c.signing_alg);
      fs.mkdirSync(path.dirname(secretsFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(secretsFile, JSON.stringify(secrets, null, 2), { mode: 0o600, flag: 'wx' });
      c.generated_secrets = secretsFile;
    }
  }
  if (c.secrets) secrets = { ...secrets, ...c.secrets };
  if (env.OPENSERIAL_SIGNING_KEY) secrets.signing_keys = env.OPENSERIAL_SIGNING_KEY.split(',').map((s) => b64json(s.trim()));
  if (env.OPENSERIAL_ENCRYPTION_KEY) secrets.encryption_keys = parseEncryptionKeys(env.OPENSERIAL_ENCRYPTION_KEY);
  if (env.OPENSERIAL_COOKIE_SECRET) secrets.cookie_secret = env.OPENSERIAL_COOKIE_SECRET;
  c.secrets = secrets;

  return check(c);
}

function check(c) {
  const problems = [];
  let issuer;
  try { issuer = new URL(c.issuer); } catch { problems.push('"issuer" must be the provider\'s web address, like https://accounts.example.org'); }
  if (issuer) {
    if (issuer.pathname !== '/' || issuer.search || issuer.hash) problems.push('"issuer" must be just an origin, with no path (https://accounts.example.org)');
    if (issuer.protocol !== 'https:' && !(c.dev.allow_localhost && issuer.protocol === 'http:' && isLocalhost(issuer))) {
      problems.push('"issuer" must use https (plain http only for localhost with "dev": { "allow_localhost": true })');
    }
    c.issuer = issuer.origin;
    c.secure = issuer.protocol === 'https:';
  }
  const s = c.secrets;
  if (!Array.isArray(s.signing_keys) || !s.signing_keys.length) problems.push('No signing key: set OPENSERIAL_SIGNING_KEY or "secrets_file" (run: node provider/server.mjs keys)');
  if (!Array.isArray(s.encryption_keys) || !s.encryption_keys.length) problems.push('No encryption key for private addresses: set OPENSERIAL_ENCRYPTION_KEY or "secrets_file"');
  if (!s.cookie_secret || Buffer.from(String(s.cookie_secret), 'base64').length < 32) problems.push('No cookie secret (32 bytes, base64): set OPENSERIAL_COOKIE_SECRET or "secrets_file"');
  if (!(Number.isInteger(c.stats.threshold) && c.stats.threshold >= 10)) problems.push('"stats.threshold" must be at least 10 (community 4.2.2)');
  if (!(c.tokens.code_seconds > 0 && c.tokens.code_seconds <= 600)) problems.push('"tokens.code_seconds" must be at most 600 (codes expire within 10 minutes)');
  const g = c.tokens.refresh_grace_seconds;
  if (!(Number.isInteger(g) && g >= 0 && g <= 60)) problems.push('"tokens.refresh_grace_seconds" must be a whole number from 0 to 60 (a few seconds, readers 6.7)');
  if (!(c.library.max_bytes >= 5 * 1024 * 1024)) problems.push('"library.max_bytes" must be at least 5 MB (readers 7.2)');
  const { file_bytes: file, total_bytes: total, versions } = c.space;
  if (!(file > 0 && total >= file && Number.isInteger(versions) && versions >= 1)) problems.push('"space" must allow at least one file ("total_bytes", or OPENSERIAL_SPACE_MB) and one version');
  if (c.bucket) {
    let u = null;
    try { u = new URL(c.bucket.url); } catch { /* said below */ }
    if (!u || !(u.protocol === 'https:' || isLocalhost(u)) || !/^\/[\w.-]+\/?$/.test(u.pathname) || u.search || u.username) problems.push('"bucket.url" (OPENSERIAL_BUCKET_URL) must be the bucket\'s https address, like https://<account>.r2.cloudflarestorage.com/<bucket>');
    if (!c.bucket.key_id || !c.bucket.secret) problems.push('File storage needs OPENSERIAL_BUCKET_KEY_ID and OPENSERIAL_BUCKET_SECRET');
  }
  if (c.contact && !/^[^\s@]+@[^\s@]+$/.test(c.contact)) problems.push('"contact" (OPENSERIAL_CONTACT) must be an email address');
  if (problems.length) throw new Error(`Provider settings:\n  - ${problems.join('\n  - ')}`);
  return c;
}

module.exports = { loadConfig, missingVariables, newSecrets, secretsAsEnv, DEFAULTS };
