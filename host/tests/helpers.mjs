// Shared pieces for the host's tests: a novel with every kind of offer, a running host on a free
// port, and a tiny "browser" that keeps cookies and fills in the connect pages' forms.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { normalizeConfig } from '../lib/config.mjs';
import { createHost } from '../lib/host.mjs';
import { FileStore } from '../lib/store.mjs';

const require = createRequire(import.meta.url);
export const integrity = require('../../tools/lib/integrity.js');
export const schemas = require('../../tools/lib/schemas.js');
export const rules = require('../../tools/lib/rules.js');

export const ORIGIN = 'https://vell.example';
export const NOVEL = `${ORIGIN}/novel.json`;
export const CLIENT_ID = 'https://reader.example/client.json';
export const RETURN_TO = 'https://reader.example/connected';
export const CLIENT_INFO = { spec: '1.0', kind: 'client', client_id: CLIENT_ID, name: 'Test Reader', website: 'https://reader.example/', return_to: [RETURN_TO, 'testreader://connected'] };
export const ADMIN_TOKEN = 'test-admin-token-0123456789abcdefghij';
export const DAY = 24 * 3600 * 1000;
export const HOUR = 3600 * 1000;

export const T0 = Date.parse('2026-12-01T12:00:00Z');

export function tmp(prefix = 'os-host-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export const CHAPTER_TEXT = (n) =>
  `The lamp at Vell burned for the ${n}th night.\n\nMara counted the boats as they came in, one by one, and wrote each name in the keeper's book.\n\n"Not yet," said the old keeper. "The tide is still turning."\n\nShe waited until the last light went out on the water, then climbed the stairs again.\n`;

// The test novel: one free chapter, locked chapters in two volumes and tiers, and every offer type.
export function fixtureNovel({ updated = '2026-11-30T10:00:00Z' } = {}) {
  const free = CHAPTER_TEXT(1);
  return {
    spec: '1.0',
    kind: 'novel',
    id: 'urn:uuid:6b1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f41',
    self: NOVEL,
    page: `${ORIGIN}/`,
    title: 'The Lamp at Vell',
    language: 'en',
    authors: [{ name: 'Ada Quill', role: 'author' }],
    status: 'ongoing',
    rating: 'all',
    connect: { page: `${ORIGIN}/unlock`, token: `${ORIGIN}/unlock/token` },
    comments: { api: `${ORIGIN}/api/comments` },
    volumes: [
      { id: 'v1', number: 1, title: 'Part One' },
      { id: 'v2', number: 2, title: 'Part Two' },
    ],
    offers: [
      { id: 'sub1', type: 'subscription', tier: 1, title: 'Lamplighter', period: 'month', giftable: true, price: [{ amount: 300, currency: 'USD' }, { amount: 9900, currency: 'INR' }] },
      { id: 'sub2', type: 'subscription', tier: 2, title: 'Keeper', period: 'month', includes: ['text', 'audio'], price: [{ amount: 600, currency: 'USD' }] },
      { id: 'day', type: 'pass', title: 'Day pass', duration: 'P1D', price: [{ amount: 100, currency: 'USD' }] },
      { id: 'wait', type: 'wait', title: 'Free every 23 hours', interval: 'PT23H' },
      { id: 'part-one', type: 'bundle', title: 'All of Part One', volume: 'v1', giftable: true, price: [{ amount: 400, currency: 'USD', was: 500, until: '2099-01-01T00:00:00Z' }] },
      { id: 'pair', type: 'bundle', title: 'Chapters 3 and 4', entries: ['c3', 'c4'], price: [{ amount: 200, currency: 'USD' }] },
      { id: 'book', type: 'book', title: 'The whole story', giftable: true, price: [{ amount: 1500, currency: 'USD' }] },
      { id: 'tip', type: 'tip', title: 'Buy Ada a tea', flexible: true, price: [{ amount: 200, currency: 'USD' }] },
    ],
    updated,
    entries: [
      { id: 'c1', number: 1, volume: 'v1', title: 'The Keeper', published: '2026-11-01T10:00:00Z', access: 'free', content: 'chapters/c1.md', content_hash: integrity.hash(Buffer.from(free)) },
      { id: 'c2', number: 2, volume: 'v1', title: 'Low Water', published: '2026-11-08T10:00:00Z', access: 'locked', tier: 1, price: [{ amount: 50, currency: 'USD' }, { amount: 1500, currency: 'INR' }] },
      { id: 'c3', number: 3, volume: 'v1', title: 'The Bell', published: '2026-11-15T10:00:00Z', access: 'locked', tier: 1, price: [{ amount: 50, currency: 'USD' }] },
      {
        id: 'c4',
        number: 4,
        volume: 'v2',
        title: 'Salt',
        published: '2026-11-22T10:00:00Z',
        access: 'locked',
        tier: 2,
        price: [{ amount: 80, currency: 'USD' }],
        extras: { narration: { type: 'audio/mpeg', access: 'locked', duration_seconds: 3 } },
      },
      { id: 'c5', number: 5, volume: 'v2', title: 'Old Light', published: '2026-11-29T10:00:00Z', access: 'locked', free_on: '2026-12-10T00:00:00Z', price: [{ amount: 80, currency: 'USD' }] },
    ],
  };
}

// An author's export folder (public) and the locked texts next to it (private), like the author
// app leaves them: workspace/export/<host>/ and workspace/novels/<slug>/texts/.
export function makeSite({ novel = fixtureNovel(), extraPublic = {}, picture = true, texts = {} } = {}) {
  const root = tmp();
  const pub = path.join(root, 'export', 'vell.example');
  const priv = path.join(root, 'private');
  const write = (base, rel, body) => {
    const f = path.join(base, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body, null, 2));
  };
  write(pub, 'novel.json', novel);
  write(pub, 'chapters/c1.md', CHAPTER_TEXT(1));
  write(pub, 'index.html', '<!doctype html><title>The Lamp at Vell</title><h1>The Lamp at Vell</h1>');
  write(pub, '.open-serial-author-export', 'marker');
  for (const [rel, body] of Object.entries(extraPublic)) write(pub, rel, body);
  write(priv, 'texts/c2.md', CHAPTER_TEXT(2) + (picture ? '\n![The bell in the mud](images/bell.png)\n' : ''));
  write(priv, 'texts/c3.md', CHAPTER_TEXT(3));
  write(priv, 'texts/c4.md', CHAPTER_TEXT(4));
  write(priv, 'texts/c5.md', CHAPTER_TEXT(5));
  for (const [id, body] of Object.entries(texts)) write(priv, `texts/${id}.md`, body);
  write(priv, 'images/bell.png', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  write(priv, 'images/secret.png', Buffer.from('89504e470d0a1a0a', 'hex'));
  write(priv, 'audio/c4.mp3', Buffer.alloc(2048, 7));
  return { root, pub, priv };
}

export function makeConfig(site, overrides = {}) {
  const { siteOverrides = {}, ...rest } = overrides;
  return normalizeConfig(
    {
      data: path.join(site.root, 'data'),
      dev: { outbound: {} },
      admin_token_sha256: crypto.createHash('sha256').update(ADMIN_TOKEN).digest('base64url'),
      fees: { platform: { percent: 5 }, payment: { percent: 3, fixed: { USD: 30 } } },
      scrypt_cost: 1024,
      ...rest,
      sites: [
        {
          origin: ORIGIN,
          public: site.pub,
          novels: { '/novel.json': { locked: path.join(site.priv, 'texts'), pictures: site.priv, audio: path.join(site.priv, 'audio') } },
          author_emails: ['ada@vell.example'],
          ...siteOverrides,
        },
      ],
    },
    site.root,
    { env: {} },
  );
}

export class Clock {
  constructor(t = T0) {
    this.t = t;
    this.now = () => this.t;
  }
  advance(ms) {
    this.t += ms;
  }
}

// A host on a free local port. Client info for CLIENT_ID is answered without the network.
export async function startHost({ site = makeSite(), config, clock = new Clock(), store, clients = { [CLIENT_ID]: CLIENT_INFO }, env = {}, adapter } = {}) {
  config = config || makeConfig(site);
  store = store || (await new FileStore(config.data, { now: clock.now }).open());
  const fetchClientText = async (id) => {
    if (!clients[id]) throw new Error('answered 404');
    return JSON.stringify(clients[id]);
  };
  const host = await createHost({ config, store, now: clock.now, fetchClientText, env, adapter });
  const server = http.createServer((req, res) => host.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    host,
    site,
    config,
    clock,
    store,
    base,
    origin: base,
    // https://vell.example/x  ->  http://127.0.0.1:port/sites/vell.example/x (the host's own sites only)
    url: (u) => {
      const m = /^https:\/\/([^/]+)(.*)$/.exec(u);
      return m && config.sites.some((s) => s.host === m[1]) ? `${base}/sites/${m[1]}${m[2]}` : u;
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      await host.close();
    },
  };
}

// One HTTP request with Node's own client (so any header can be sent).
export function request(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const data = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const h = { ...headers };
    if (data && !Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['Content-Type'] = typeof body === 'string' ? 'application/x-www-form-urlencoded' : 'application/json';
    if (data) h['Content-Length'] = data.length;
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          buf,
          text,
          json() {
            return JSON.parse(text);
          },
        });
      });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

export function pkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function formsIn(html) {
  const out = [];
  const re = /<form method="post" action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g;
  let m;
  while ((m = re.exec(html))) {
    const fields = {};
    const inner = m[2];
    for (const i of inner.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) fields[unescape(i[1])] = unescape(i[2]);
    const inputs = [...inner.matchAll(/<input id="[^"]*" name="([^"]+)"/g)].map((x) => x[1]);
    out.push({ action: unescape(m[1]), fields, inputs, html: inner });
  }
  return out;
}

// A browser: keeps cookies, follows redirects on the host, stops at redirects elsewhere (the app).
export class Browser {
  constructor(t) {
    this.t = t;
    this.jar = new Map();
  }
  cookieHeader() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  keep(res) {
    for (const c of [].concat(res.headers['set-cookie'] || [])) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      if (attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === '') this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }
  async go(url, { method = 'GET', form = null, headers = {}, follow = true } = {}) {
    let target = this.t.url(url);
    let opts = { method, headers: { ...headers } };
    if (form) {
      opts.body = new URLSearchParams(form).toString();
      opts.headers.Origin = opts.headers.Origin || this.t.origin;
    }
    for (let i = 0; i < 12; i++) {
      if (this.jar.size) opts.headers.Cookie = this.cookieHeader();
      const res = await request(target, opts);
      this.keep(res);
      res.url = target;
      if (res.status >= 300 && res.status < 400 && res.headers.location && follow) {
        const absolute = new URL(res.headers.location, target).href;
        const next = this.t.url(absolute);
        if (!next.startsWith(this.t.base)) return { ...res, redirectTo: absolute };
        target = next;
        opts = { method: 'GET', headers: { ...headers } };
        continue;
      }
      return res;
    }
    throw new Error('too many redirects');
  }
  // Submit the form on `page` whose action ends with `action` (and whose hidden fields match `match`).
  async submit(page, action, extra = {}, { match = {}, headers = {} } = {}) {
    const forms = formsIn(page.text).filter((f) => f.action.endsWith(action) && Object.entries(match).every(([k, v]) => f.fields[k] === v));
    if (!forms.length) throw new Error(`No form ${action} ${JSON.stringify(match)} on the page:\n${page.text.slice(0, 3000)}`);
    return this.go(new URL(forms[0].action, page.url).href, { method: 'POST', form: { ...forms[0].fields, ...extra }, headers });
  }
}

export function connectUrl(t, params) {
  const u = new URL(`${ORIGIN}/unlock`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return t.url(u.href);
}

// The app's side of the connect flow, up to the code (monetization 7.1-7.2).
export async function startFlow(t, browser, params, { client = true } = {}) {
  const p = pkce();
  const state = crypto.randomBytes(12).toString('base64url');
  const q = { novel: NOVEL, ...params };
  if (client) Object.assign(q, { client_id: CLIENT_ID, return_to: RETURN_TO, state, code_challenge: p.challenge, code_challenge_method: 'S256' });
  const page = await browser.go(connectUrl(t, q));
  return { page, pkce: p, state };
}

export function codeFrom(res, state) {
  if (!res.redirectTo) throw new Error(`Expected a redirect to the app, got ${res.status}:\n${res.text.slice(0, 2000)}`);
  const u = new URL(res.redirectTo);
  if (state !== undefined && u.searchParams.get('state') !== state) throw new Error('state changed');
  return { code: u.searchParams.get('code'), error: u.searchParams.get('error'), url: u };
}

// Step 5: swap the code at the token address, as a form (what apps SHOULD send, 7.8), or as JSON.
export async function swapCode(t, { code, verifier, extra = {}, asJson = false }) {
  const body = { code, client_id: CLIENT_ID, return_to: RETURN_TO, code_verifier: verifier, ...extra };
  return request(t.url(`${ORIGIN}/unlock/token`), { method: 'POST', body: asJson ? body : new URLSearchParams(body).toString() });
}

export async function register(browser, page, { name = 'Mara', email = 'mara@example.com', password = 'correct horse battery' } = {}) {
  return browser.submit(page, '/unlock/register', { name, email, password });
}

// Pay with the test card on the page the payment step shows.
export async function payWithCard(browser, page, card = '4242 4242 4242 4242') {
  return browser.submit(page, '/unlock/return', { card });
}

// Buy something through the whole flow and return the personal link (token reply).
export async function buy(t, browser, { entry, offer, option, account = null, card, amount, currency, extra } = {}) {
  const { page, pkce: p, state } = await startFlow(t, browser, { action: 'unlock', entry, offer });
  let cur = page;
  if (account) cur = await register(browser, cur, account);
  const fields = amount !== undefined ? { amount } : {};
  if (currency) fields.currency = currency;
  const pay = await browser.submit(cur, '/unlock/choose', fields, { match: { option: option || (offer ? `offer:${offer}` : 'entry') } });
  let done = await payWithCard(browser, pay, card);
  let recovery = null;
  if (!done.redirectTo && /Your recovery code/.test(done.text)) {
    recovery = /<p class="code">([^<]+)<\/p>/.exec(done.text)[1];
    done = await browser.submit(done, '/unlock/continue');
  }
  const { code } = codeFrom(done, state);
  const tok = await swapCode(t, { code, verifier: p.verifier, extra });
  return { token: tok, recovery, privateUrl: tok.status === 200 ? tok.json().private : null };
}

export async function getJson(t, url, headers = {}) {
  const r = await request(t.url(url), { headers });
  return { ...r, body: r.status < 300 && /json/.test(r.headers['content-type'] || '') ? r.json() : null };
}
