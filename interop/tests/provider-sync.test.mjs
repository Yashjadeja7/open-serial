// End-to-end: one reader, several devices and apps, one account provider (readers §6-8).
//
// The reference provider runs on a real local port. Each "device" below is a small reader app written
// only from the spec: it discovers the provider, signs in through the system browser with PKCE, checks
// the id_token with the published keys, and syncs its Library with GET / merge / PUT If-Match,
// merging with the spec's reference merge (tools/lib/library-merge.js) on every 412.
// Apps' client info files are served by a pretend web host, fetched by the provider over HTTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';

const require = createRequire(import.meta.url);
const { createProvider } = require('../../provider/lib/app.js');
const { loadConfig, newSecrets } = require('../../provider/lib/config.js');
const { mergeLibraries } = require('../../tools/lib/library-merge.js');
const { validate } = require('../../tools/lib/schemas.js');
const rules = require('../../tools/lib/rules.js');

const PROVIDER = 'https://accounts.openreaders.test';
const NOVEL_A = 'https://saltlantern.example/novel.json';
const NOVEL_B = 'https://tidechoir.example/novel.json';
const LINK_A = 'https://saltlantern.example/r/Zq8vN2kLp4xW7mRt9bYc3d/novel.json';

// ---------- a pretend web: apps' client info files, and the provider behind its https name ----------

const apps = {
  phone: { spec: '1.0', kind: 'client', client_id: 'https://phone-reader.test/openserial-client.json', name: 'Pocket Reader', return_to: ['pocketreader://signed-in'] },
  laptop: { spec: '1.0', kind: 'client', client_id: 'https://desk-reader.test/openserial-client.json', name: 'Desk Reader', return_to: ['https://desk-reader.test/signed-in'] },
  tablet: { spec: '1.0', kind: 'client', client_id: 'https://lite-reader.test/openserial-client.json', name: 'Lite Reader', return_to: ['https://lite-reader.test/back'] },
};
const web = http.createServer((req, res) => {
  const m = /^\/sites\/([^/]+)(\/.*)$/.exec(req.url);
  const app = m && Object.values(apps).find((a) => a.client_id === `https://${m[1]}${m[2]}`);
  res.writeHead(app ? 200 : 404, { 'content-type': 'application/json', connection: 'close' });
  res.end(app ? JSON.stringify(app) : '{}');
});
await new Promise((r) => web.listen(0, '127.0.0.1', r));
const WEB = `http://127.0.0.1:${web.address().port}`;
// The provider fetches https://<host>/<path> from the pretend web, over real HTTP.
const fetchFile = async (address) => {
  const u = new URL(address);
  const res = await fetch(`${WEB}/sites/${u.host}${u.pathname}`);
  return { status: res.status, body: await res.text() };
};

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'os-provider-e2e-'));
const cfg = loadConfig({
  env: {},
  overrides: {
    name: 'Open Readers', issuer: PROVIDER, data_dir: dataDir, secrets: newSecrets('EdDSA'),
    passwords: { scrypt_n: 1024 }, stats: { cache_seconds: 0 },
  },
});
const provider = createProvider(cfg, { fetchFile });
const server = http.createServer(provider.handle);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const LOCAL = `http://127.0.0.1:${server.address().port}`;
test.after(async () => {
  await new Promise((r) => server.close(r));
  await new Promise((r) => web.close(r));
  await provider.close();
});

// The network as an app sees it: the provider's https address reaches the local server. Any request
// carrying a provider token to another host fails the test (readers 6.4: tokens stay where they belong).
const sent = [];
async function net(address, init = {}) {
  const u = new URL(address);
  const auth = init.headers && (init.headers.authorization || init.headers.Authorization);
  if (auth) assert.equal(u.origin, PROVIDER, `a provider token was about to be sent to ${u.origin}`);
  sent.push({ method: init.method || 'GET', path: u.pathname, auth: Boolean(auth) });
  if (u.origin !== PROVIDER) throw new Error(`no network route to ${u.origin}`);
  return fetch(LOCAL + u.pathname + u.search, { ...init, redirect: 'manual' });
}

// ---------- the system browser: keeps the provider's cookies, shows its pages ----------

class SystemBrowser {
  constructor() { this.cookies = new Map(); }
  async go(address, form) {
    const u = new URL(address, PROVIDER);
    const headers = { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (form) Object.assign(headers, { 'content-type': 'application/x-www-form-urlencoded', origin: PROVIDER, 'sec-fetch-site': 'same-origin' });
    const res = await net(u.href, { method: form ? 'POST' : 'GET', headers, body: form ? new URLSearchParams(form).toString() : undefined });
    for (const c of res.headers.getSetCookie()) {
      const kv = c.split(';')[0];
      this.cookies.set(kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1));
    }
    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  }
}
const formValue = (html, name) => (new RegExp(`name="${name}" value="([^"]*)"`).exec(html) || [])[1];

// The reader, in the browser: signs up or signs in, reads the consent page, decides.
async function readerInBrowser(browser, page, { signUp = false, allowPrivate = true, expectApp }) {
  if (/<h1>Sign in/.test(page.html)) {
    if (signUp) {
      const form = await browser.go(`/signup?request=${formValue(page.html, 'request')}`);
      page = await browser.go('/signup', { csrf: formValue(form.html, 'csrf'), request: formValue(form.html, 'request'), name: 'Ana', email: 'ana@example.com', password: 'lanterns over the bay', count: '1' });
    } else {
      page = await browser.go('/signin', { csrf: formValue(page.html, 'csrf'), request: formValue(page.html, 'request'), email: 'ana@example.com', password: 'lanterns over the bay' });
    }
    assert.equal(page.status, 303);
    page = await browser.go(page.location);
    if (signUp) { // the recovery code is shown once, before going on
      page = await browser.go('/account/recovery/kept', { csrf: formValue(page.html, 'csrf') });
      page = await browser.go(page.location);
    }
  }
  assert.match(page.html, new RegExp(`${expectApp} wants to use your Open Readers account`), 'the consent page names the app');
  return browser.go('/authorize/decision', { csrf: formValue(page.html, 'csrf'), request: formValue(page.html, 'request'), decision: 'allow', ...(allowPrivate ? { private: '1' } : {}) });
}

// ---------- a reader app on one device ----------

const b64 = (b) => Buffer.from(b).toString('base64url');
const JWS = { EdDSA: null, ES256: 'sha256', RS256: 'sha256' };

class Device {
  constructor(name, app, { wantsPrivate }) {
    this.name = name;
    this.app = app;
    this.wantsPrivate = wantsPrivate;
    this.library = { spec: '1.0', kind: 'library', exported: '2026-12-01T00:00:00Z', app: { name: app.name }, follows: [] };
    this.etag = null; // the provider's version of the copy we last agreed with
    this.agreed = null; // ...and that copy, to know whether there is anything to upload
    this.conflicts = 0;
  }

  // Readers 6.2-6.3: discover, then sign in at the issuer with PKCE.
  async signIn(browser, opts) {
    const info = await (await net(`${PROVIDER}/.well-known/openserial.json`)).json();
    assert.deepEqual(validate(info), []);
    assert.deepEqual(rules.checkProvider(info), []);
    const oidc = await (await net(`${info.issuer}/.well-known/openid-configuration`)).json();
    assert.equal(oidc.issuer, info.issuer);
    assert.ok(oidc.code_challenge_methods_supported.includes('S256'));
    this.provider = { ...info, oidc };

    const verifier = b64(crypto.randomBytes(32));
    const state = b64(crypto.randomBytes(16));
    const nonce = b64(crypto.randomBytes(16));
    const scope = `openid profile openserial:library${this.wantsPrivate ? ' openserial:library-private' : ''}`;
    const q = new URLSearchParams({
      response_type: 'code', client_id: this.app.client_id, redirect_uri: this.app.return_to[0], scope, state, nonce,
      code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
    });
    const first = await browser.go(`${oidc.authorization_endpoint}?${q}`);
    const back = await readerInBrowser(browser, first, { ...opts, expectApp: this.app.name });
    // Back in the app: the state must be ours, and the answer from our provider (RFC 9207).
    const answer = new URL(back.location);
    assert.equal(`${answer.protocol}//${answer.host}${answer.pathname}`, this.app.return_to[0]);
    assert.equal(answer.searchParams.get('state'), state);
    assert.equal(answer.searchParams.get('iss'), info.issuer);
    const res = await net(oidc.token_endpoint, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code: answer.searchParams.get('code'), redirect_uri: this.app.return_to[0], client_id: this.app.client_id, code_verifier: verifier }).toString(),
    });
    assert.equal(res.status, 200);
    this.tokens = await res.json();
    this.user = await this.checkIdToken(this.tokens.id_token, nonce);
    return this.tokens;
  }

  async checkIdToken(idToken, nonce) {
    const [h, p, s] = idToken.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url'));
    const jwks = await (await net(this.provider.oidc.jwks_uri)).json();
    const jwk = jwks.keys.find((k) => k.kid === header.kid);
    assert.ok(jwk && jwk.alg === header.alg, 'signed with a published key');
    const ok = crypto.verify(JWS[jwk.alg], Buffer.from(`${h}.${p}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
    assert.ok(ok, 'id_token signature checks out');
    const claims = JSON.parse(Buffer.from(p, 'base64url'));
    assert.equal(claims.iss, this.provider.issuer);
    assert.equal(claims.aud, this.app.client_id);
    assert.equal(claims.nonce, nonce);
    assert.ok(claims.exp > Date.now() / 1000);
    return claims;
  }

  async refresh() {
    const res = await net(this.provider.oidc.token_endpoint, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: this.tokens.refresh_token, client_id: this.app.client_id }).toString(),
    });
    assert.equal(res.status, 200);
    const next = await res.json();
    assert.notEqual(next.refresh_token, this.tokens.refresh_token, 'a new refresh token every time');
    this.tokens = { ...this.tokens, ...next };
  }

  auth(extra = {}) { return { authorization: `Bearer ${this.tokens.access_token}`, ...extra }; }

  // Readers §7: GET (skipped if unchanged), merge, PUT with If-Match only if something changed;
  // on 412, again. `meanwhile` runs once between this device's GET and its PUT, to stage a race.
  async sync(now, { meanwhile } = {}) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const got = await net(this.provider.library, { headers: this.auth(this.etag ? { 'if-none-match': this.etag } : {}) });
      let base = this.etag;
      if (got.status === 200) {
        const remote = await got.json();
        assert.deepEqual(validate(remote), [], 'the provider sends a valid Library');
        if (!this.wantsPrivate) assert.ok(remote.follows.every((f) => f.private === undefined && f.private_updated === undefined), 'no personal links without the scope');
        this.library = mergeLibraries(this.library, remote, { now });
        base = got.headers.get('etag');
        this.agreed = remote;
      } else {
        assert.equal(got.status, 304);
      }
      if (this.agreed && sameContent(this.library, this.agreed)) { this.etag = base; return; }
      if (meanwhile) { await meanwhile(); meanwhile = null; }
      const put = await net(this.provider.library, { method: 'PUT', headers: this.auth({ 'content-type': 'application/json', 'if-match': base }), body: JSON.stringify(this.library) });
      if (put.status === 204) {
        this.etag = put.headers.get('etag');
        this.agreed = structuredClone(this.library);
        return;
      }
      assert.equal(put.status, 412, `PUT answered ${put.status}`);
      this.conflicts++;
      this.etag = null; // someone else saved: fetch theirs and merge
    }
    throw new Error(`${this.name} could not sync`);
  }

  follow(novel, now) { this.library.follows.push({ novel, followed: now, updated: now }); }
  change(novel, now, fn) {
    const f = this.library.follows.find((x) => x.novel === novel);
    fn(f);
    f.updated = now;
  }
}

// Two copies say the same thing if they differ only in which app wrote them, and when.
// (Without private addresses, a copy without them can't tell; that's fine: the provider keeps them.)
function sameContent(a, b) { return isDeepStrictEqual({ ...a, exported: null, app: null }, { ...b, exported: null, app: null }); }
const same = (a, b) => assert.ok(sameContent(a, b), 'the two copies are the same');

// ---------- the story ----------

const phone = new Device('phone', apps.phone, { wantsPrivate: true });
const laptop = new Device('laptop', apps.laptop, { wantsPrivate: true });
const tablet = new Device('tablet', apps.tablet, { wantsPrivate: false });
const browserOnPhone = new SystemBrowser();
const browserOnLaptop = new SystemBrowser();

test('1. Ana creates her account from her phone app and signs in on her laptop with another app', async () => {
  await phone.signIn(browserOnPhone, { signUp: true });
  assert.equal(phone.user.name, 'Ana');
  await laptop.signIn(browserOnLaptop, { signUp: false });
  assert.equal(laptop.user.sub, phone.user.sub, 'one account across apps');
  assert.equal(phone.tokens.scope, 'openid profile openserial:library openserial:library-private');
});

test('2. the phone follows and reads, buys a chapter, and syncs; the laptop picks it all up', async () => {
  const t = '2026-12-02T08:00:00Z';
  phone.follow(NOVEL_A, t);
  phone.change(NOVEL_A, t, (f) => { f.read_through = 2; f.progress = { entry: 'what-ilse-kept', position: 0.3, updated: t, number: 3 }; f.private = LINK_A; f.private_updated = t; });
  phone.library.annotations = [{ id: 'hl-phone-0001', novel: NOVEL_A, entry: 'low-tide', type: 'highlight', paragraph: 3, color: 'yellow', quote: { exact: 'Once. Twice. Like a signal.' }, created: t, updated: t }];
  await phone.sync('2026-12-02T08:01:00Z');
  assert.equal(phone.conflicts, 0);
  await laptop.sync('2026-12-02T09:00:00Z');
  const a = laptop.library.follows.find((f) => f.novel === NOVEL_A);
  assert.equal(a.private, LINK_A, 'the laptop app may see personal links: it got the bought chapter too');
  assert.equal(a.progress.entry, 'what-ilse-kept');
  assert.equal(laptop.library.annotations.length, 1);
});

test('3. both change things offline; the second to sync gets 412, merges, and both converge', async () => {
  // Laptop, offline: follows another novel, reads a side story, makes a shelf.
  const tl = '2026-12-03T20:00:00Z';
  laptop.follow(NOVEL_B, tl);
  laptop.change(NOVEL_A, tl, (f) => { f.read = ['before-the-lamps']; });
  laptop.library.shelves = [{ id: 'favourites', name: 'Favourites', novels: [NOVEL_A], updated: tl }];
  // Phone, offline: reads two more chapters and highlights again.
  const tp = '2026-12-03T21:00:00Z';
  phone.change(NOVEL_A, tp, (f) => { f.read_through = 4; f.progress = { entry: 'drowned-bell', position: 0.6, updated: tp, number: 5 }; });
  phone.library.annotations.push({ id: 'hl-phone-0002', novel: NOVEL_A, entry: 'drowned-bell', type: 'bookmark', position: 0.6, created: tp, updated: tp });

  // Both come online at once: the laptop saves between the phone's GET and the phone's PUT.
  await phone.sync('2026-12-03T22:05:00Z', { meanwhile: () => laptop.sync('2026-12-03T22:05:00Z') });
  assert.equal(laptop.conflicts, 0);
  assert.equal(phone.conflicts, 1, 'the phone was told someone else had saved (412), and merged');
  await laptop.sync('2026-12-03T22:10:00Z');
  same(phone.library, laptop.library);
  assert.equal(phone.etag, laptop.etag);
  const a = phone.library.follows.find((f) => f.novel === NOVEL_A);
  assert.equal(a.read_through, 4);
  assert.deepEqual(a.read, ['before-the-lamps']);
  assert.equal(a.progress.entry, 'drowned-bell');
  assert.equal(a.private, LINK_A);
  assert.deepEqual(phone.library.follows.map((f) => f.novel).sort(), [NOVEL_A, NOVEL_B]);
  assert.equal(phone.library.annotations.length, 2);
  assert.equal(phone.library.shelves[0].name, 'Favourites');
  // Syncing again downloads nothing and uploads nothing.
  const count = sent.length;
  await phone.sync('2026-12-03T22:20:00Z');
  await laptop.sync('2026-12-03T22:20:00Z');
  assert.deepEqual(sent.slice(count).map((r) => r.method), ['GET', 'GET']);
});

test('4. an app without the personal-links permission can sync, but never sees or wipes the links', async () => {
  const browser = new SystemBrowser();
  await tablet.signIn(browser, { signUp: false, allowPrivate: false });
  assert.equal(tablet.tokens.scope, 'openid profile openserial:library');
  await tablet.sync('2026-12-04T07:00:00Z'); // asserts no private addresses arrive
  assert.ok(tablet.library.follows.some((f) => f.novel === NOVEL_A));

  // What the provider holds, as an app with the permission would get it (no local copy to hide behind).
  const stored = async () => (await net(phone.provider.library, { headers: phone.auth() })).json();
  const upload = async (library) => {
    const put = await net(tablet.provider.library, { method: 'PUT', headers: tablet.auth({ 'content-type': 'application/json', 'if-match': tablet.etag }), body: JSON.stringify(library) });
    assert.equal(put.status, 204);
    tablet.etag = put.headers.get('etag');
  };

  // The normal case: the tablet reads on in novel A and sends the follow back, without `private`.
  const t1 = '2026-12-04T07:30:00Z';
  tablet.change(NOVEL_A, t1, (f) => { f.read_through = 5; f.progress = { entry: 'the-weir', position: 0.1, updated: t1, number: 6 }; });
  await upload(tablet.library);
  let a = (await stored()).follows.find((f) => f.novel === NOVEL_A);
  assert.equal(a.read_through, 5, 'the tablet\'s reading is saved');
  assert.equal(a.private, LINK_A, '...and the stored link is kept');

  // A careless app: drops novel A from its copy entirely, and tries to slip in a link of its own.
  const t2 = '2026-12-04T07:45:00Z';
  tablet.change(NOVEL_B, t2, (f) => { f.read_through = 1; });
  await upload({
    ...tablet.library,
    follows: tablet.library.follows.filter((f) => f.novel !== NOVEL_A).concat([{ novel: 'https://other.example/novel.json', followed: t2, updated: t2, private: 'https://other.example/r/aaaaaaaaaaaaaaaaaaaaaa/novel.json', private_updated: t2 }]),
  });
  const held = await stored();
  a = held.follows.find((f) => f.novel === NOVEL_A);
  assert.ok(a, 'a follow holding a bought link is not dropped by an app that can\'t see the link');
  assert.equal(a.private, LINK_A);
  assert.equal(held.follows.find((f) => f.novel === 'https://other.example/novel.json').private, undefined, 'links from an app without the permission are ignored');
  assert.equal(held.follows.find((f) => f.novel === NOVEL_B).read_through, 1);

  // And the phone, syncing, ends up with all of it.
  await phone.sync('2026-12-04T08:00:00Z');
  assert.equal(phone.library.follows.find((f) => f.novel === NOVEL_A).private, LINK_A);
  assert.equal(phone.library.follows.find((f) => f.novel === NOVEL_A).read_through, 5);
});

test('5. tokens refresh (and rotate); the provider token never left the provider', async () => {
  await laptop.refresh();
  await laptop.sync('2026-12-05T10:00:00Z');
  same(laptop.library, phone.library);
  assert.ok(sent.filter((r) => r.auth).every((r) => r.path.startsWith('/api/') || r.path === '/userinfo'), 'tokens only went to the provider\'s API');
});

test('6. Ana\'s reading is counted in totals only, never shown about her', async () => {
  const res = await net(`${PROVIDER}/api/stats?novel=${encodeURIComponent(NOVEL_A)}`);
  const stats = await res.json();
  assert.deepEqual(validate(stats), []);
  assert.deepEqual(rules.checkStats(stats), []);
  assert.equal(stats.followers, undefined, 'one reader is below the threshold of 10');
});
