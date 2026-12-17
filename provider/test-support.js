'use strict';
// Helpers for the provider's tests (tests/provider-*.test.js): a provider on a local port, a
// browser that keeps cookies, the full sign-in with PKCE, and a tiny fake Redis REST server.
// Not part of the provider itself.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { loadConfig, newSecrets } = require('./lib/config');
const { createProvider } = require('./lib/app');
const { SCRIPTS } = require('./lib/store-redis');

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
      limits: { signin_per_ip: lots, signin_per_email: lots, signup_per_ip: lots, token_per_ip: lots, library_writes_per_user: lots, api_per_ip: lots, reports_per_ip: lots },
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
async function startProvider({ overrides, clients = [APP], now, store, fetchFile: realFetch } = {}) {
  const cfg = testConfig(overrides);
  const files = new Map(clients.map((c) => [c.client_id, c]));
  const fetchFile = realFetch || (async (url) => (files.has(url) ? { status: 200, body: JSON.stringify(files.get(url)) } : { status: 404, body: 'not found' }));
  const errors = [];
  const provider = createProvider(cfg, { fetchFile, now, store, log: (level, err) => errors.push(err) });
  const server = http.createServer(provider.handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    cfg, provider, ctx: provider.ctx, base, files, errors, server,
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

module.exports = { ISSUER, APP, testConfig, clock, startProvider, Browser, field, signUp, pkce, authorizePath, signInApp, api, startFakeRedis };
