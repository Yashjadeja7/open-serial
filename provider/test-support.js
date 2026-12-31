'use strict';
// Helpers for the provider's tests (tests/provider-*.test.js): a provider on a local port, a
// browser that keeps cookies, the full sign-in with PKCE, and a tiny fake Redis REST server.
// Not part of the provider itself.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert/strict');
const { loadConfig, newSecrets } = require('./lib/config');
const { createProvider } = require('./lib/app');
const { SCRIPTS } = require('./lib/store-redis');
const { crc32 } = require('./lib/zip');
const { SqlStore } = require('./lib/store-sql');

const ISSUER = 'https://accounts.test';
const APP = { spec: '1.0', kind: 'client', client_id: 'https://reader.test/openserial-client.json', name: 'Test Reader', website: 'https://reader.test/', return_to: ['https://reader.test/signed-in', 'testreader://signed-in'] };

const deepMerge = (a, b) => {
  const out = { ...a };
  for (const [k, v] of Object.entries(b || {})) out[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? deepMerge(a[k], v) : v;
  return out;
};

function testConfig(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osp-test-'));
  const lots = [100000, 60];
  return loadConfig({
    env: {},
    overrides: deepMerge({
      issuer: ISSUER, data_dir: dir, secrets: newSecrets(),
      passwords: { scrypt_n: 1024 },
      reviews: { min_account_age_hours: 0, verified_after_hours: 0 },
      stats: { min_account_age_days: 0, cache_seconds: 0 },
      limits: { signin_per_ip: lots, signin_per_email: lots, signup_per_ip: lots, token_per_ip: lots, library_writes_per_user: lots, api_per_ip: lots, reports_per_ip: lots, desk_writes_per_user: lots, file_writes_per_user: lots, site_writes_per_user: lots, name_writes_per_user: lots, reset_per_ip: lots, reset_per_email: lots },
    }, overrides),
  });
}

// A clock tests can move forward.
function clock(start = Date.parse('2026-12-01T10:00:00Z')) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  now.set = (ms) => { t = ms; };
  return now;
}

// clients: { client_id: client info } served by the fake "fetch the app's file" function.
// realFetch: use this instead of the pretend files (for example the real guarded fetch).
async function startProvider({ overrides, clients = [APP], now, store, mail, fetchFile: realFetch } = {}) {
  const cfg = testConfig(overrides);
  const files = new Map(clients.map((c) => [c.client_id, c]));
  const fetchFile = realFetch || (async (url) => (files.has(url) ? { status: 200, body: JSON.stringify(files.get(url)) } : { status: 404, body: 'not found' }));
  const errors = [];
  const work = []; // what goes on after an answer
  const provider = createProvider(cfg, { fetchFile, now, store, ...(mail ? { mail } : {}), log: (level, err) => errors.push(err), background: (promise) => work.push(promise) });
  const server = http.createServer(provider.handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    cfg, provider, ctx: provider.ctx, base, files, errors, server,
    idle: () => Promise.all(work.splice(0)),
    async close() { await new Promise((r) => server.close(r)); await provider.close(); },
  };
}

// A browser: keeps cookies, never follows redirects by itself, and sends what browsers send with
// a form post on the provider's own page (Origin and Sec-Fetch-Site).
class Browser {
  constructor(base, { origin = ISSUER } = {}) { this.base = base; this.origin = origin; this.jar = new Map(); }
  cookieHeader() { return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '); }
  async request(method, p, { form, headers = {} } = {}) {
    const res = await fetch(this.base + p, {
      method, redirect: 'manual',
      headers: { cookie: this.cookieHeader(), ...(method === 'POST' ? { origin: this.origin, 'sec-fetch-site': 'same-origin' } : {}), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...headers },
      body: form ? new URLSearchParams(form).toString() : undefined,
    });
    for (const c of res.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(';');
      const i = kv.indexOf('=');
      if (attrs.some((a) => /max-age=0/i.test(a.trim()))) this.jar.delete(kv.slice(0, i));
      else this.jar.set(kv.slice(0, i), kv.slice(i + 1));
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, location: res.headers.get('location') };
  }
  get(p, opts) { return this.request('GET', p, opts); }
  post(p, form, opts = {}) { return this.request('POST', p, { ...opts, form }); }
}

const field = (html, name) => {
  const m = new RegExp(`name="${name}" value="([^"]*)"`).exec(html);
  return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : null;
};

async function signUp(browser, { name = 'Mira', email = 'mira@example.com', password = 'correct horse battery', count = true } = {}) {
  const page = await browser.get('/signup');
  const res = await browser.post('/signup', { csrf: field(page.text, 'csrf'), name, email, password, ...(count ? { count: '1' } : {}) });
  if (res.status !== 303) throw new Error(`sign-up failed: ${res.status} ${res.text.slice(0, 300)}`);
  return res;
}

function pkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

function authorizePath({ client = APP, redirectUri = client.return_to[0], scope = 'openid profile openserial:library', state = crypto.randomBytes(8).toString('hex'), challenge, nonce, extra = {} }) {
  const q = new URLSearchParams({ response_type: 'code', client_id: client.client_id, redirect_uri: redirectUri, scope, state, code_challenge: challenge, code_challenge_method: 'S256', ...(nonce ? { nonce } : {}), ...extra });
  return `/authorize?${q}`;
}

// The whole sign-in an app does: authorize -> (browser) consent -> code -> token.
async function signInApp(base, browser, { client = APP, scope = 'openid profile openserial:library', allowPrivate = true, nonce = 'n-123' } = {}) {
  const { verifier, challenge } = pkce();
  const state = crypto.randomBytes(8).toString('hex');
  const redirectUri = client.return_to[0];
  const page = await browser.get(authorizePath({ client, redirectUri, scope, state, challenge, nonce }));
  if (page.status !== 200) throw new Error(`authorize answered ${page.status}: ${page.location || page.text.slice(0, 200)}`);
  const answer = await browser.post('/authorize/decision', { csrf: field(page.text, 'csrf'), request: field(page.text, 'request'), decision: 'allow', ...(allowPrivate ? { private: '1' } : {}) });
  const back = new URL(answer.location);
  if (back.searchParams.get('state') !== state) throw new Error('state changed');
  const code = back.searchParams.get('code');
  if (!code) throw new Error(`no code: ${answer.location}`);
  const res = await fetch(`${base}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: client.client_id, code_verifier: verifier }) });
  const tokens = await res.json();
  if (res.status !== 200) throw new Error(`token answered ${res.status}: ${JSON.stringify(tokens)}`);
  return { ...tokens, code, verifier, consent: page };
}

async function api(base, method, p, { token, json, body, headers = {} } = {}) {
  const res = await fetch(base + p, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: json !== undefined ? JSON.stringify(json) : body,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, headers: res.headers, json: data, etag: res.headers.get('etag') };
}

// ---------- a tiny Redis REST server (Upstash / Vercel KV style), for testing the Redis store ----------

function startFakeRedis({ token = 'test-token' } = {}) {
  const data = new Map(); // key -> { v: string | Set, exp }
  const live = (k) => { const e = data.get(k); if (e && e.exp && e.exp <= Date.now()) { data.delete(k); return null; } return e || null; };
  const str = (k) => { const e = live(k); return e && typeof e.v === 'string' ? e.v : null; };
  const hash = (k) => { const e = live(k); return e && e.v instanceof Map ? e.v : new Map(); };
  const commands = {
    PING: () => 'PONG',
    GET: ([k]) => str(k),
    MGET: (keys) => keys.map(str),
    SET: ([k, v, ...opts]) => {
      const up = opts.map((o) => String(o).toUpperCase());
      if (up.includes('NX') && live(k)) return null;
      const ex = up.indexOf('EX');
      data.set(k, { v, exp: ex >= 0 ? Date.now() + Number(opts[ex + 1]) * 1000 : null });
      return 'OK';
    },
    DEL: (keys) => keys.filter((k) => live(k) && data.delete(k)).length,
    INCR: ([k]) => { const e = live(k); const n = (e ? Number(e.v) : 0) + 1; data.set(k, { v: String(n), exp: e ? e.exp : null }); return n; },
    EXPIRE: ([k, s]) => { const e = live(k); if (!e) return 0; e.exp = Date.now() + Number(s) * 1000; return 1; },
    SADD: ([k, ...m]) => { const e = live(k) || { v: new Set(), exp: null }; const before = e.v.size; m.forEach((x) => e.v.add(x)); data.set(k, e); return e.v.size - before; },
    SREM: ([k, ...m]) => { const e = live(k); if (!e) return 0; let n = 0; m.forEach((x) => { if (e.v.delete(x)) n++; }); if (!e.v.size) data.delete(k); return n; },
    SMEMBERS: ([k]) => { const e = live(k); return e ? [...e.v] : []; },
    HGETALL: ([k]) => [...hash(k)].flat(),
    // Lua isn't available here: the provider's own scripts are recognised and run as JavaScript.
    EVAL: ([script, numKeys, ...rest]) => {
      const keys = rest.slice(0, Number(numKeys));
      const argv = rest.slice(Number(numKeys));
      if (script === SCRIPTS.putIfVersion) {
        const cur = str(keys[1]);
        if ((cur === null && argv[0] === '') || cur === argv[0]) { commands.SET([keys[0], argv[1]]); commands.SET([keys[1], argv[2]]); return 1; }
        return 0;
      }
      if (script === SCRIPTS.incr) { const n = commands.INCR([keys[0]]); if (n === 1) commands.EXPIRE([keys[0], argv[0]]); return n; }
      if (script === SCRIPTS.count) {
        const there = hash(keys[0]);
        let fresh = 0;
        for (let i = 0; i < argv.length; i += 2) {
          const n = Number(there.get(argv[i]) || 0) + Number(argv[i + 1]);
          there.set(argv[i], String(n));
          if (n === Number(argv[i + 1])) fresh = 1;
        }
        data.set(keys[0], { v: there, exp: null });
        return fresh;
      }
      if (script === SCRIPTS.putBlob) {
        const there = hash(keys[0]);
        if (there.has(argv[0])) { there.set(argv[0], `${there.get(argv[0]).split(' ')[0]} ${argv[2]}`); return 'kept'; }
        if (Number(str(keys[1]) || 0) + Number(argv[1]) > Number(argv[3])) return 'full';
        commands.SET([keys[2], argv[4]]);
        there.set(argv[0], `${argv[1]} ${argv[2]}`);
        data.set(keys[0], { v: there, exp: null });
        commands.SET([keys[1], String(Number(str(keys[1]) || 0) + Number(argv[1]))]);
        return 'new';
      }
      if (script === SCRIPTS.holdBlobs) {
        const there = hash(keys[0]);
        return argv.slice(2).filter((n) => there.has(n)).flatMap((n) => {
          const [size, at] = there.get(n).split(' ');
          if (Number(at) < Number(argv[1])) there.set(n, `${size} ${argv[0]}`);
          return [n, size];
        });
      }
      if (script === SCRIPTS.delBlobs) {
        const there = hash(keys[0]);
        const out = [];
        for (const [n, v] of [...there]) {
          const [size, at] = v.split(' ');
          if (argv.slice(3).includes(n) || (argv[0] !== '' && Number(at) >= Number(argv[0]))) continue;
          there.delete(n);
          if ((str(argv[1] + n) || '').length <= Number(argv[2])) out.push(str(argv[1] + n));
          data.delete(argv[1] + n);
          commands.SET([keys[1], String(Number(str(keys[1])) - Number(size))]);
        }
        if (!there.size) commands.DEL([keys[0], keys[1]]);
        return out;
      }
      if (script === SCRIPTS.take) { const v = str(keys[0]); if (v !== null) data.delete(keys[0]); return v; }
      throw new Error('unknown script');
    },
  };
  const log = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const reply = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== `Bearer ${token}`) return reply(401, { error: 'Unauthorized' });
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reply(400, { error: 'bad body' }); }
    const run = (args) => {
      if (!Array.isArray(args) || args.some((a) => typeof a !== 'string')) return { error: 'ERR arguments must be strings' };
      const name = String(args[0]).toUpperCase();
      log.push(name);
      if (!commands[name]) return { error: `ERR unknown command '${name}'` };
      try { return { result: commands[name](args.slice(1)) }; } catch (err) { return { error: `ERR ${err.message}` }; }
    };
    if (req.url === '/pipeline') {
      log.push('PIPELINE');
      return Array.isArray(body) ? reply(200, body.map(run)) : reply(400, { error: 'ERR a pipeline is a list of commands' });
    }
    const out = run(body);
    return reply(out.error ? 400 : 200, out);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}`, token, data, log,
    close: () => new Promise((r) => server.close(r)),
  })));
}

// ---------- a Postgres inside the tests, for testing the SQL store ----------

async function openTestPostgres() {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  const store = new SqlStore(async (sql, params) => (await db.query(sql, params)).rows);
  return { db, store, close: () => db.close() };
}

// ---------- an author's tool: files, lists, saving ----------

const digest = (bytes) => crypto.createHash('sha256').update(bytes).digest();
const hashInList = (bytes) => `sha256-${digest(bytes).toString('base64')}`;
const hashInAddress = (bytes) => `sha256-${digest(bytes).toString('base64url')}`;
// { path: text or bytes } -> a file list
const fileList = (files) => Object.fromEntries(Object.entries(files).map(([p, b]) => [p, { hash: hashInList(b), size: Buffer.byteLength(b) }]));
const sendFile = (base, token, bytes, at = '/api/desk') => api(base, 'PUT', `${at}/files/${hashInAddress(bytes)}`, { token, body: bytes, headers: { 'content-type': 'application/octet-stream' } });

// An author with an app that publishes. address: the name to choose first.
async function author(p, { name = 'Rhea Castell', email = 'rhea@example.com', address, scope = 'openid profile openserial:desk openserial:publish' } = {}) {
  const browser = new Browser(p.base);
  await signUp(browser, { name, email });
  const { access_token: token } = await signInApp(p.base, browser, { scope });
  const call = (method, at, json, headers = {}) => api(p.base, method, at, { token, json, headers });
  const me = {
    browser, token, call,
    state: async () => (await call('GET', '/api/publish')).json,
    // From all files of each version to what a tool sends: everything first, then only what's different (publishing 5.1).
    versions: (...list) => ({ spec: '1.0', kind: 'site', versions: list.map((v, i) => {
      const [now, old] = [fileList(v.files), i ? fileList(list[i - 1].files) : {}];
      if (!i) return { files: now };
      return { from: v.from, files: Object.fromEntries(Object.entries(now).filter(([p, f]) => !old[p] || old[p].hash !== f.hash)), remove: Object.keys(old).filter((p) => !now[p]) };
    }) }),
    // What an author's tool does: put the list, send what's missing, put it again.
    async publish(etag, ...list) {
      const body = me.versions(...list);
      const first = await call('PUT', '/api/publish/site', body, { 'if-match': etag });
      if (first.status !== 409) return first;
      const bytes = new Map(list.flatMap((v) => Object.values(v.files)).map((b) => [fileList({ x: b }).x.hash, b]));
      for (const hash of first.json.missing) assert.ok([201, 204].includes((await sendFile(p.base, token, bytes.get(hash), '/api/publish')).status));
      return call('PUT', '/api/publish/site', body, { 'if-match': etag });
    },
  };
  if (address) assert.equal((await call('PUT', '/api/publish/name', { name: address })).status, 200);
  return me;
}

// A plain request, so the path and the headers go out exactly as written.
const raw = (p, at, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: new URL(p.base).port, method, path: at, headers }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c)).on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks), text: Buffer.concat(chunks).toString() }));
  });
  req.on('error', reject).end();
});

// Reads back a ZIP of stored files, checking its directory against what it holds.
function unzip(zip) {
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  const out = new Map();
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    assert.equal(zip.readUInt32LE(at), 0x02014b50);
    const [crc, size, nameLength, local] = [zip.readUInt32LE(at + 16), zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28), zip.readUInt32LE(at + 42)];
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength);
    assert.equal(zip.readUInt32LE(local), 0x04034b50);
    const bytes = zip.subarray(local + 30 + nameLength, local + 30 + nameLength + size);
    assert.equal(crc32(bytes), crc);
    out.set(name, bytes);
    at += 46 + nameLength;
  }
  assert.equal(at, end);
  return out;
}

// Pretend file storage: PUT, GET and DELETE under one bucket, checking the signature's shape and the fingerprint.
async function startFakeBucket() {
  const objects = new Map();
  const log = [];
  const control = { fail: [] }; // answers to give first, like [503, 503]
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    log.push(`${req.method} ${req.url}`);
    const answer = (status, bytes = '') => { res.writeHead(status); res.end(bytes); };
    if (control.fail.length) return answer(control.fail.shift(), '<Error><Code>SlowDown</Code></Error>');
    if (!/^AWS4-HMAC-SHA256 Credential=key-id\/\d{8}\/auto\/s3\/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/.test(req.headers.authorization || '')) return answer(403, '<Error><Code>AccessDenied</Code></Error>');
    if (req.headers['x-amz-content-sha256'] !== crypto.createHash('sha256').update(body).digest('hex')) return answer(400, '<Error><Code>XAmzContentSHA256Mismatch</Code></Error>');
    if (req.method === 'PUT') { objects.set(req.url, body); return answer(200); }
    if (req.method === 'DELETE') { objects.delete(req.url); return answer(204); }
    return objects.has(req.url) ? answer(200, objects.get(req.url)) : answer(404, '<Error><Code>NoSuchKey</Code></Error>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { objects, log, control, settings: { url: `http://127.0.0.1:${server.address().port}/comics`, key_id: 'key-id', secret: 'secret', region: 'auto' }, close: () => new Promise((r) => server.close(r)) };
}

module.exports = { openTestPostgres, author, raw, unzip, hashInList, hashInAddress, fileList, sendFile, ISSUER, APP, testConfig, clock, startProvider, Browser, field, signUp, pkce, authorizePath, signInApp, api, startFakeRedis, startFakeBucket };
