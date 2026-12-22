// End-to-end: the real author app publishes a novel with locked chapters, the reference author host
// (host/) serves it, and a reader goes through the whole connect flow over real HTTP the way a
// reader app does (PKCE, the browser page, the code swap), then the reader app's own code opens
// the private copy and the locked chapter. Then comments, revocation and restore.
//
// The author app exports only public files. Given the host's address (Readers & money), it also
// writes connect and comments into novel.json and lays out the released locked chapters for the
// host in its private folder (workspace/private/<host>/texts/<id>.md), which the host reads.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { makeWorld, reader, at } from '../lib/world.mjs';
import { normalizeConfig } from '../../host/lib/config.mjs';
import { createHost } from '../../host/lib/host.mjs';
import { FileStore } from '../../host/lib/store.mjs';
import { Browser, request, formsIn } from '../../host/tests/helpers.mjs';
import schemas from '../../tools/lib/schemas.js';

const T0 = '2026-12-01T10:00:00.000Z';
const PAGE = 'https://vell.example/';
const NOVEL = 'https://vell.example/novel.json';
const CLIENT_ID = 'https://reader.example/client.json';
const RETURN_TO = 'https://reader.example/connected';
const ADMIN = 'e2e-admin-token-0123456789-abcdefghij';

const w = await makeWorld({ authorName: 'Ada Quill', authorHost: 'adaquill.example' });
let host = null;
let server = null;
let base = null;
let clientServer = null;
let slug;
const ids = {};
let now = Date.parse(at(T0, { days: 1 }));

test.after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
  if (clientServer) await new Promise((r) => clientServer.close(r));
  if (host) await host.close();
  await w.close();
});

// The reader app's client info (monetization 7.1), on its own pretend website.
async function startClientInfo() {
  clientServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ spec: '1.0', kind: 'client', client_id: CLIENT_ID, name: 'Serial Reader', website: 'https://reader.example/', return_to: [RETURN_TO] }));
  });
  await new Promise((r) => clientServer.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${clientServer.address().port}`;
}

async function startAuthorHost() {
  const clientBase = await startClientInfo();
  const config = normalizeConfig(
    {
      data: path.join(w.root, 'host-data'),
      dev: { outbound: { 'reader.example': clientBase } },
      admin_token_sha256: crypto.createHash('sha256').update(ADMIN).digest('base64url'),
      fees: { platform: { percent: 5 }, payment: { percent: 3, fixed: { USD: 30 } } },
      scrypt_cost: 1024,
      sites: [
        { origin: 'https://vell.example', public: path.join(w.outDir, 'vell.example'), private: path.join(w.store.dir, 'private', 'vell.example') },
        { origin: 'https://adaquill.example', public: path.join(w.outDir, 'adaquill.example') },
      ],
    },
    w.root,
    { env: {} },
  );
  const store = await new FileStore(config.data, { now: () => now }).open();
  host = await createHost({ config, store, now: () => now, env: {} });
  server = http.createServer((req, res) => host.handle(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
}

// After each publish the world points the reader app at the static test server; point it here.
async function publish(when) {
  const res = await w.publish(when);
  assert.equal(res.written, true, JSON.stringify(res.problems.filter((p) => p.level === 'error')));
  assert.deepEqual(w.validate(when).errors, []);
  if (base) reader.net.setTestHosts(w.server.hosts(), base);
}

const local = (u) => u.replace(/^https:\/\/(vell\.example|adaquill\.example)/, `${base}/sites/$1`);
const browserWorld = () => ({ base, origin: base, url: (u) => (/^https:\/\/(vell|adaquill)\.example/.test(u) ? local(u) : u) });

// What a reader app does for the connect flow (monetization §7), around a system browser.
async function connect(browser, data, params, steps) {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const state = crypto.randomBytes(16).toString('base64url');
  const u = new URL(data.connect.page);
  for (const [k, v] of Object.entries({ ...params, novel: data.self, client_id: CLIENT_ID, return_to: RETURN_TO, state, code_challenge: challenge, code_challenge_method: 'S256' })) u.searchParams.set(k, v);
  let page = await browser.go(local(u.href));
  assert.equal(page.status, 200, page.text.slice(0, 500));
  page = await steps(page);
  assert.ok(page.redirectTo, `expected a return to the app, got ${page.status}`);
  const back = new URL(page.redirectTo);
  assert.equal(back.origin + back.pathname, RETURN_TO);
  assert.equal(back.searchParams.get('state'), state);
  // Step 5 as apps SHOULD send it: a form (monetization 7.8).
  const form = new URLSearchParams({ code: back.searchParams.get('code'), client_id: CLIENT_ID, return_to: RETURN_TO, code_verifier: verifier });
  const tok = await request(local(data.connect.token), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form.toString() });
  assert.equal(tok.status, 200, tok.text);
  return tok.json();
}

test('1. the author publishes a novel with locked chapters; the host serves it and the reader app reads it', async () => {
  slug = w.createNovel({ title: 'The Lamp at Vell', address: PAGE, novel: { volumes: [{ id: 'one', number: 1, title: 'Part One' }] } });
  w.update(slug, (p) => {
    p.host = { address: PAGE };
    p.novel.offers = [
      { id: 'club', type: 'subscription', tier: 1, title: 'Lamp Club', period: 'month', price: [{ amount: 300, currency: 'USD' }] },
      { id: 'wait', type: 'wait', title: 'Free every 23 hours', interval: 'PT23H' },
      { id: 'whole', type: 'book', title: 'The whole story', price: [{ amount: 1500, currency: 'USD' }] },
    ];
  });
  ids.c1 = w.addEntry(slug, { title: 'The Keeper', number: 1, volume: 'one', published: at(T0, { days: -2 }), text: 'The lamp burned.\n\nMara watched the boats.\n' });
  ids.c2 = w.addEntry(slug, { title: 'Low Water', number: 2, volume: 'one', published: at(T0, { hours: -1 }), access: 'locked', tier: 1, price: [{ amount: 50, currency: 'USD' }], text: 'SECRET-LOW-WATER first paragraph.\n\nThe second paragraph, where the bell rings.\n\nA third.\n' });
  ids.c3 = w.addEntry(slug, { title: 'The Bell', number: 3, volume: 'one', published: at(T0, { hours: -1 }), access: 'locked', tier: 1, price: [{ amount: 50, currency: 'USD' }], text: 'SECRET-THE-BELL.\n' });
  await publish(T0);
  await startAuthorHost();
  reader.net.setTestHosts(w.server.hosts(), base);

  // Locked text is nowhere in the public files.
  for (const [file] of w.exportSnapshot()) {
    const bytes = w.exportFile('https://' + file.split(/[\\/]/).join('/'));
    if (bytes) assert.ok(!bytes.toString('utf8').includes('SECRET-'), `locked text in ${file}`);
  }
  const loaded = await w.load(NOVEL);
  assert.equal(loaded.error, undefined, JSON.stringify(loaded));
  assert.equal(loaded.signature.state, 'verified', 'signature checked through the host');
  // The author app wrote the host's addresses and the locked chapters for it.
  assert.deepEqual(loaded.data.connect, { page: 'https://vell.example/unlock', token: 'https://vell.example/unlock/token' });
  assert.deepEqual(loaded.data.comments, { api: 'https://vell.example/api/comments' });
  assert.deepEqual(fs.readdirSync(path.join(w.store.dir, 'private', 'vell.example', 'texts')).sort(), [`${ids.c2}.md`, `${ids.c3}.md`].sort());
  const c2 = loaded.entries.find((e) => e.id === ids.c2);
  assert.equal(c2.access, 'locked');
  assert.ok(!c2.contentAddress);
  assert.deepEqual(
    reader.offers.unlockOptions(loaded.data, c2).map((o) => (o.offer ? `${o.route}:${o.offer.id}` : o.route)),
    ['chapter', 'subscription:club', 'wait:wait', 'book:whole'],
  );
  // The host's admin view sees the text it will sell.
  const ov = await request(`${base}/sites/vell.example/admin/api/overview`, { headers: { Authorization: `Bearer ${ADMIN}` } });
  assert.deepEqual(ov.json().novels[0].locked_without_text, []);
  w.follow(NOVEL, loaded.data.title, at(T0, { days: 1 }));
});

const browser = new Browser(browserWorld());

test('2. unlock one chapter: connect page, test card, code swap; the reader app opens the private copy', async () => {
  Object.assign(browser.t, browserWorld());
  const loaded = await w.load(NOVEL);
  const result = await connect(browser, loaded.data, { action: 'unlock', entry: ids.c2 }, async (page) => {
    assert.match(page.text, /Serial Reader<\/strong> wants to unlock this/);
    assert.match(page.text, /\$0\.50/);
    const signedUp = await browser.submit(page, '/unlock/register', { name: 'Mara', email: 'mara@example.com', password: 'correct horse battery' });
    const pay = await browser.submit(signedUp, '/unlock/choose', {}, { match: { option: 'entry' } });
    assert.match(pay.text, /test mode/i);
    return browser.submit(pay, '/unlock/return', { card: '4242 4242 4242 4242' });
  });
  assert.match(result.private, /^https:\/\/vell\.example\/r\/[A-Za-z0-9_-]{32}\/novel\.json$/);
  w.lib = reader.library.setPrivate(w.lib, NOVEL, result.private, { now: at(T0, { days: 1 }) });

  const withCopy = await w.load(NOVEL);
  assert.equal(withCopy.privateCopy.problem, undefined, JSON.stringify(withCopy.privateCopy));
  // The file the host sent is a valid private copy (the reader app keeps only what it needs of it).
  const raw = (await request(local(result.private))).json();
  assert.deepEqual(schemas.validate(raw), []);
  assert.equal(raw.public, NOVEL);
  assert.equal(raw.private, true);
  const c2 = withCopy.entries.find((e) => e.id === ids.c2);
  assert.ok(c2.contentAddress, 'the locked chapter now has text');
  const text = await reader.service.loadChapterText(c2);
  assert.equal(text.error, undefined, JSON.stringify(text));
  assert.match(text.text, /^SECRET-LOW-WATER first paragraph\./);
  const c3 = withCopy.entries.find((e) => e.id === ids.c3);
  assert.ok(!c3.contentAddress, 'only what was bought');
  assert.deepEqual(withCopy.privateCopy.data.reader, { level: 1, label: 'Supporter', since: at(T0, { days: 1 }).replace('.000Z', 'Z') });
});

let token;
test('3. sign in from the app and comment on a paragraph of the locked chapter', async () => {
  const loaded = await w.load(NOVEL);
  const signin = await connect(browser, loaded.data, { action: 'signin' }, async (page) => {
    assert.match(page.text, /Signed in as <strong>Mara/);
    return browser.submit(page, '/unlock/allow');
  });
  token = signin.access_token;
  assert.equal(signin.token_type, 'Bearer');
  const api = loaded.data.comments.api;
  const posted = await request(local(api), { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: { entry: ids.c2, paragraph: 2, revision: 1, text: 'The *bell*! I knew it.' } });
  assert.equal(posted.status, 201, posted.text);
  const page = await request(local(`${api}?entry=${ids.c2}`));
  assert.deepEqual(schemas.validate(page.json(), 'comments'), []);
  const [c] = page.json().items;
  assert.equal(c.paragraph, 2);
  assert.equal(c.text, 'The *bell*! I knew it.');
  assert.deepEqual(c.author, { name: 'Mara', level: 1, label: 'Supporter' });
  // The reader app draws comment text with its own safe renderer: inline styles only.
  assert.match(w.renderText(c.text).html, /<em>bell<\/em>/);
});

test('4. the author stops a leaked link; the reader app says so; Restore gives a new link with everything', async () => {
  const links = (await request(`${base}/sites/vell.example/admin/api/links`, { headers: { Authorization: `Bearer ${ADMIN}` } })).json().items;
  const mine = links.find((l) => l.account);
  const r = await request(`${base}/sites/vell.example/admin/api/links/${mine.id}/revoke`, { method: 'POST', headers: { Authorization: `Bearer ${ADMIN}` }, body: { reason: 'posted on a forum' } });
  assert.equal(r.status, 200);
  let loaded = await w.load(NOVEL);
  assert.equal(loaded.privateCopy.problem, 'private-stopped', 'the app shows "Your access link stopped working"');

  const restored = await connect(browser, loaded.data, { action: 'restore' }, async (page) => {
    assert.match(page.text, /wants your access to/);
    return browser.submit(page, '/unlock/allow');
  });
  assert.notEqual(restored.private, reader.library.findFollow(w.lib, NOVEL).private);
  w.lib = reader.library.setPrivate(w.lib, NOVEL, restored.private, { now: at(T0, { days: 1 }) });
  loaded = await w.load(NOVEL);
  const c2 = loaded.entries.find((e) => e.id === ids.c2);
  assert.match((await reader.service.loadChapterText(c2)).text, /SECRET-LOW-WATER/);
});

test('5. free after waiting, kept with the account; the next one after 23 hours', async () => {
  const loaded = await w.load(NOVEL);
  const got = await connect(browser, loaded.data, { action: 'unlock', entry: ids.c3 }, async (page) => {
    const form = formsIn(page.text).find((f) => f.fields.option === 'offer:wait');
    assert.ok(form, 'the free option is offered to a signed-in reader');
    return browser.submit(page, '/unlock/choose', {}, { match: { option: 'offer:wait' } });
  });
  assert.equal(got.private, reader.library.findFollow(w.lib, NOVEL).private, 'the same personal link');
  const after = await w.load(NOVEL);
  assert.match((await reader.service.loadChapterText(after.entries.find((e) => e.id === ids.c3))).text, /SECRET-THE-BELL/);
  assert.match(after.privateCopy.data.reader.wait_until, /^2026-12-03T09:00:00Z$/);
  now += 23 * 3600 * 1000;
});

test('6. the author deletes a bought chapter and a waited-for one: the owner keeps the bought one, marked removed', async () => {
  w.deleteEntry(slug, ids.c2);
  w.deleteEntry(slug, ids.c3);
  await publish(at(T0, { days: 2 }));
  assert.ok(!fs.existsSync(path.join(w.store.dir, 'private', 'vell.example', 'texts')), 'the author app emptied the private folder');
  const loaded = await w.load(NOVEL);
  assert.equal(loaded.privateCopy.problem, undefined, 'the reader app accepts the private copy');
  assert.ok(!loaded.data.entries.some((e) => e.id === ids.c2 || e.id === ids.c3));
  const url = reader.library.findFollow(w.lib, NOVEL).private;
  const raw = (await request(local(url))).json();
  assert.deepEqual(schemas.validate(raw), []);
  assert.deepEqual(raw.entries.map((e) => [e.id, e.removed, e.title]), [[ids.c2, true, 'Low Water']], 'bought: kept; waited for: borrowed, so gone');
  const text = await request(local(url.replace(/novel\.json$/, raw.entries[0].content)));
  assert.equal(text.status, 200);
  assert.match(text.text, /^SECRET-LOW-WATER first paragraph\./);
});
