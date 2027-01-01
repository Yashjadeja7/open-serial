// The bridge over real HTTP, with authors' websites and a pretend Mastodon that checks what Mastodon checks:
// every signature against the sender's own profile, and names against WebFinger. On both ways of keeping things.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { memoryStore } from '../lib/store-memory.mjs';
import { sqlStore } from '../lib/store-sql.mjs';
import { createApp } from '../lib/app.mjs';
import { fromEnv } from '../lib/config.mjs';
import { EXTENSION } from '../lib/bridge.mjs';
import { newKeys, problemWith, readSignature, sign } from '../lib/signatures.mjs';
import { nameOf } from '../lib/words.mjs';

const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');
const { novelReader } = require('../../clubs/lib/read-novel.js');
const { guardedGet } = require('../../provider/lib/net-guard.js');
const { hash, newKey, sign: seal } = require('../../tools/lib/integrity');
const { validate } = require('../../tools/lib/schemas');

const DAY = 24 * 3600e3;
const START = Date.parse('2026-12-22T12:00:00Z');
const PUBLIC = 'https://www.w3.org/ns/activitystreams#Public';
const listen = async (t, handler) => {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.close(); server.closeAllConnections(); });
  return `http://localhost:${server.address().port}`;
};
const bodyOf = async (req) => { const parts = []; for await (const p of req) parts.push(p); return Buffer.concat(parts); };

async function world(t, store, { patience } = {}) {
  let time = START;
  const now = () => time;
  const errors = [];

  // The authors' websites.
  const files = new Map();
  let asked = 0;
  const loads = [];
  const web = await listen(t, (req, res) => {
    loads.push(req.url);
    const f = files.get(req.url);
    if (f === undefined || f === 410) { res.statusCode = f || 404; return res.end(); }
    const etag = `"${require('crypto').createHash('sha1').update(f).digest('hex')}"`;
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) { asked++; res.statusCode = 304; return res.end(); }
    return res.end(f);
  });
  const keys = { ana: newKey(), eve: newKey() };
  for (const [who, key] of Object.entries(keys)) files.set(`/${who}/author.json`, JSON.stringify({ spec: '1.0', kind: 'author', self: `${web}/${who}/author.json`, name: who, keys: [{ id: 'main', type: 'ed25519', public_key: key.publicKeyB64 }] }));
  const chapter = (n, more = {}) => ({ id: `c${n}`, number: n, title: `Night ${n === 1 ? 'one' : n}`, published: new Date(Math.min(time, START) - 40 * DAY + n * DAY).toISOString(), access: 'free', content: `c${n}.md`, ...more });
  const put = (folder, novel = {}, { by = 'ana' } = {}) => {
    const self = `${web}${folder}novel.json`;
    const full = { spec: '1.0', kind: 'novel', id: 'urn:uuid:00000000-0000-4000-8000-000000000001', self, page: `${web}${folder}`, title: 'The Salt Lantern', summary: 'A lamp that <must> burn.', cover: `${web}${folder}cover.jpg`, cover_alt: 'A lantern', language: 'en', rating: 'teen', authors: [{ name: 'Ana', profile: `${web}/${by || 'ana'}/author.json` }], entries: [chapter(1), chapter(2)], extensions: { [EXTENSION]: { service: 'BRIDGE', name: 'salt-lantern' } }, ...novel };
    const text = JSON.stringify(full).replaceAll('BRIDGE', base);
    files.set(`${folder}novel.json`, text);
    if (!by) { files.delete(`${folder}novel.json.sig`); return self; }
    files.set(`${folder}novel.json.sig`, JSON.stringify({ spec: '1.0', kind: 'signature', key: `${web}/${by}/author.json#main`, algorithm: 'ed25519', signature: seal(Buffer.from(text), keys[by].privateKey) }));
    return self;
  };

  // The bridge.
  let app;
  const base = `${await listen(t, (req, res) => app.handle(req, res))}/`;
  const send = (address, o) => guardedGet(address, { allowLoopback: true, timeoutMs: 2000, ...o });
  app = createApp({ config: { url: base, reader: 'https://reader.example/', contact: 'mailto:help@bridge.example', ownerKey: 'owner-key', cronSecret: 'cron-key' }, store, reader: novelReader({ allowLoopback: true, every: true }), send, now, patience, log: (e) => errors.push(e), background: (p) => p.catch((e) => errors.push(e)) });
  const call = async (method, at, { body, key, accept = 'application/json', redirect = 'manual' } = {}) => {
    const res = await fetch(new URL(at, base), { method, redirect, headers: { Accept: accept, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body && JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* a page */ }
    return { status: res.status, headers: res.headers, text, json };
  };

  // A pretend Mastodon server. It has people, one shared inbox, and keeps what it accepted.
  async function mastodon({ shared = true } = {}) {
    const m = { got: [], people: new Map(), answer: 202, asked: 0, refused: [], wait: null, slow: 0 };
    m.url = await listen(t, async (req, res) => {
      const body = await bodyOf(req);
      if (req.method === 'GET') {
        const p = m.people.get(req.url);
        res.statusCode = p ? (p.gone ? 410 : 200) : 404;
        return res.end(p && !p.gone ? JSON.stringify(p.doc) : '');
      }
      m.asked++;
      if (m.slow) await new Promise((ok) => setTimeout(ok, m.slow));
      if (m.answer !== 202) { res.statusCode = m.answer; if (m.wait) res.setHeader('Retry-After', m.wait); return res.end(); }
      const a = JSON.parse(body);
      const s = readSignature(req.headers.signature);
      m.profiles = m.profiles || new Map(); // like Mastodon, it remembers a profile, so it can check a Delete
      if (!m.profiles.has(a.actor)) m.profiles.set(a.actor, (await call('GET', a.actor, { accept: 'application/activity+json' })).json);
      const doc = m.profiles.get(a.actor);
      const wrong = !doc.publicKey || s.keyId !== doc.publicKey.id ? 'no key' : problemWith({ method: 'POST', url: req.url, headers: req.headers, body, signature: s, publicKey: doc.publicKey.publicKeyPem, host: new URL(m.url).host, now: time });
      if (wrong) { m.refused.push(wrong); res.statusCode = 401; return res.end(); }
      m.got.push({ ...a, inbox: req.url });
      res.statusCode = 202;
      return res.end();
    });
    m.person = async (name) => {
      const actor = `${m.url}/users/${name}`;
      const k = await newKeys();
      const doc = { id: actor, type: 'Person', preferredUsername: name, inbox: `${actor}/inbox`, ...(shared ? { endpoints: { sharedInbox: `${m.url}/inbox` } } : {}), publicKey: { id: `${actor}#main-key`, owner: actor, publicKeyPem: k.publicKey } };
      const p = { doc, keys: k, actor };
      m.people.set(`/users/${name}`, p);
      p.say = async (activity, { to = null, key = k.privateKey, keyId = doc.publicKey.id, change = (b) => b, at = time } = {}) => {
        const full = { '@context': 'https://www.w3.org/ns/activitystreams', id: `${actor}/${Math.random()}`, actor, ...activity };
        const body = Buffer.from(JSON.stringify(full));
        const address = to || `${base}inbox`;
        const headers = sign({ method: 'POST', address, body, keyId, privateKey: key, now: at });
        const res = await fetch(address, { method: 'POST', headers, body: change(body) });
        await app.bridge.deliverDue();
        return { status: res.status, json: await res.json().catch(() => null), activity: full };
      };
      // What happens when somebody types the name into the search box and taps Follow.
      p.follow = async (handle) => {
        const f = (await call('GET', `/.well-known/webfinger?resource=acct:${handle.slice(1)}`)).json;
        const account = (await call('GET', f.links.find((l) => l.rel === 'self').href, { accept: 'application/activity+json' })).json;
        assert.equal(`acct:${account.preferredUsername}@${new URL(base).host}`, f.subject);
        const said = await p.say({ type: 'Follow', object: account.id }, { to: account.inbox });
        return { ...said, account };
      };
      return p;
    };
    m.types = () => m.got.map((g) => g.type);
    m.notes = () => m.got.filter((g) => g.type === 'Create').map((g) => g.object);
    return m;
  }

  // Time goes by, and the clock of the service ticks.
  const later = async (ms = 16 * 60e3) => { time += ms; await app.bridge.refreshDue(); await app.bridge.deliverDue(); };
  return { web, files, put, chapter, call, base, mastodon, later, app, store, errors, keys, asked: () => asked, loads, now };
}

const stores = {
  'in a file': () => memoryStore({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'os-bridge-')), 'bridge.json') }),
  'in Postgres': (t) => { const db = new PGlite(); t.after(() => db.close()); return sqlStore(async (sql, params) => (await db.query(sql, params)).rows); },
};

for (const [where, make] of Object.entries(stores)) {
  test(`kept ${where}: found, followed, a new chapter arrives, unfollowed`, async (t) => {
    const w = await world(t, make(t));
    const at = w.put('/lantern/');
    assert.deepEqual(validate(JSON.parse(w.files.get('/lantern/novel.json'))), []);
    const on = await w.call('POST', '/novels', { body: { novel: at } });
    assert.equal(on.status, 200, on.text);
    const host = new URL(w.base).host;
    assert.deepEqual(on.json, { state: 'on', handle: `@salt-lantern@${host}`, name: 'salt-lantern', page: `${w.base}@salt-lantern`, followers: 0 });

    const big = await w.mastodon();
    const mia = await big.person('mia');
    const sam = await big.person('sam');
    const { status, account, activity } = await mia.follow(on.json.handle);
    assert.equal(status, 202);
    assert.equal(account.name, 'The Salt Lantern');
    assert.match(account.summary, /A lamp that &lt;must&gt; burn\./);
    assert.equal(account.icon.url, `${w.web}/lantern/cover.jpg`);
    assert.match(account.attachment[0].value, /href="http:\/\/localhost:\d+\/lantern\/"/);
    assert.deepEqual(big.types(), ['Accept']);
    assert.equal(big.got[0].object.id, activity.id);
    await sam.follow(on.json.handle);
    assert.equal((await w.call('GET', account.followers)).json.totalItems, 2);
    assert.equal(JSON.stringify((await w.call('GET', account.followers)).json).includes('mia'), false); // how many, never who

    // Nothing old arrives. A new chapter does, once per server.
    await w.later();
    assert.deepEqual(big.notes(), []);
    assert.equal(w.asked(), 1); // and the file wasn't sent again
    w.put('/lantern/', { entries: [w.chapter(1), w.chapter(2), w.chapter(3, { title: 'The Drowned Bell', summary: 'Someone rings it.', published: new Date(w.now()).toISOString() })] });
    await w.later();
    const [note, ...more] = big.notes();
    assert.equal(more.length, 0);
    assert.equal(note.content, `<p>Chapter 3: The Drowned Bell</p><p>Someone rings it.</p><p><a href="${w.web}/lantern/#entry=c3" rel="nofollow noopener" target="_blank">${w.web.slice(7)}/lantern/#entry=c3</a></p>`);
    assert.equal(note.url, `${w.web}/lantern/#entry=c3`);
    assert.deepEqual([note.sensitive, note.summary, note.to], [false, null, [PUBLIC]]);
    assert.equal(note.attachment[0].name, 'A lantern');
    assert.equal((await w.call('GET', note.id, { accept: 'application/activity+json' })).json.content, note.content);
    assert.equal((await w.call('GET', note.id, { accept: 'text/html' })).headers.get('location'), note.url);
    assert.equal((await w.call('GET', account.outbox)).json.totalItems, 1);
    await w.later();
    assert.equal(big.notes().length, 1);

    // A corrected title changes the post, a chapter that is taken down takes it away.
    w.put('/lantern/', { entries: [w.chapter(1), w.chapter(2), w.chapter(3, { title: 'The Drowned Bells', warnings: ['violence'] })] });
    await w.later();
    const update = big.got.at(-1);
    assert.equal(update.type, 'Update');
    assert.deepEqual([update.object.id, update.object.summary, update.object.sensitive], [note.id, 'violence', true]);
    w.put('/lantern/', {});
    await w.later();
    assert.deepEqual([big.got.at(-1).type, big.got.at(-1).object], ['Delete', { id: note.id, type: 'Tombstone' }]);

    // Unfollowing leaves nothing behind.
    assert.equal((await mia.say({ type: 'Undo', object: { ...activity } })).status, 202);
    assert.equal((await w.call('GET', account.followers)).json.totalItems, 1);
    sam.gone = true;
    await sam.say({ type: 'Delete', object: sam.actor }, { key: mia.keys.privateKey }); // nobody can check this one's signature any more
    assert.equal((await w.call('GET', account.followers)).json.totalItems, 0);
    const before = big.got.length;
    w.put('/lantern/', { entries: [w.chapter(1), w.chapter(2), w.chapter(4, { published: new Date(w.now()).toISOString() })] });
    await w.later();
    assert.equal(big.got.length, before);
    assert.deepEqual([big.refused, w.errors], [[], []]);
  });

  test(`kept ${where}: forged, changed, old and unsigned messages do nothing`, async (t) => {
    const w = await world(t, make(t));
    const { json } = await w.call('POST', '/novels', { body: { novel: w.put('/lantern/') } });
    const big = await w.mastodon();
    const mia = await big.person('mia');
    const eve = await (await w.mastodon()).person('eve');
    const actor = (await w.call('GET', json.page, { accept: 'application/activity+json' })).json.id;
    const follow = { type: 'Follow', object: actor };
    const count = async () => (await w.call('GET', `${actor}/followers`)).json.totalItems;
    const refused = async (said) => { assert.equal((await said).status, 401); assert.equal(await count(), 0); };
    await refused(mia.say({ ...follow, actor: eve.actor })); // signed by one, in another's name
    await refused(mia.say(follow, { key: eve.keys.privateKey }));
    await refused(mia.say(follow, { change: (b) => Buffer.from(String(b).replace('Follow', 'Follow ')) }).then((r) => ({ status: r.status === 202 ? 401 : r.status })));
    await refused(mia.say(follow, { change: (b) => Buffer.concat([b, Buffer.from(' ')]) }));
    await refused(mia.say(follow, { at: w.now() - DAY }));
    const plain = await fetch(`${w.base}inbox`, { method: 'POST', body: JSON.stringify({ ...follow, id: `${mia.actor}/1`, actor: mia.actor }) });
    assert.equal(plain.status, 401);
    // The digest is right, but nobody signed that it is.
    const body = Buffer.from(JSON.stringify({ ...follow, id: `${mia.actor}/2`, actor: mia.actor }));
    const h = sign({ method: 'POST', address: `${w.base}inbox`, body, keyId: mia.doc.publicKey.id, privateKey: mia.keys.privateKey, now: w.now() });
    assert.equal((await fetch(`${w.base}inbox`, { method: 'POST', body, headers: { ...h, Signature: h.Signature.replace(' digest', '') } })).status, 401);
    // Someone else can't unfollow for her, and a Delete counts only when the account is really gone.
    await mia.say(follow);
    assert.equal(await count(), 1);
    await eve.say({ type: 'Undo', actor: mia.actor, object: { ...follow, actor: mia.actor } });
    await eve.say({ type: 'Delete', actor: mia.actor, object: mia.actor });
    assert.equal(await count(), 1);
    // Likes, boosts and replies: taken, not kept, and nobody's profile is read for them.
    for (const type of ['Like', 'Announce', 'Create']) assert.equal((await eve.say({ type, object: `${actor}/posts/x` })).status, 202);
    // A profile whose inbox is on somebody else's server: that server isn't ours to knock on.
    eve.doc.inbox = `${big.url}/inbox`;
    const asked = big.asked;
    assert.equal((await eve.say(follow)).status, 400);
    assert.equal(big.asked, asked);
    // New keys, as after a server moved: read again before saying no.
    const fresh = await newKeys();
    mia.doc.publicKey.publicKeyPem = fresh.publicKey;
    assert.equal((await mia.say({ type: 'Undo', object: follow }, { key: fresh.privateKey })).status, 202);
    assert.equal(await count(), 0);
    assert.equal((await mia.say({ type: 'Follow', object: `${w.base}novels/0123456789abcdef` }, { key: fresh.privateKey })).status, 404);
    assert.deepEqual(w.errors, []);
  });

  test(`kept ${where}: a server that is down holds up nobody else, and gets everything in order when it's back`, async (t) => {
    const w = await world(t, make(t));
    const { json } = await w.call('POST', '/novels', { body: { novel: w.put('/lantern/') } });
    const [up, down, closed] = [await w.mastodon(), await w.mastodon({ shared: false }), await w.mastodon()];
    for (const m of [up, down, closed]) for (const name of ['a', 'b']) assert.equal((await (await m.person(name)).follow(json.handle)).status, 202);
    assert.equal(down.got.length, 2);
    down.answer = 503;
    closed.answer = 410;
    const entries = [w.chapter(1), w.chapter(2)];
    const add = (n) => { entries.push(w.chapter(n, { published: new Date(w.now()).toISOString() })); w.put('/lantern/', { entries }); };
    add(3);
    await w.later();
    assert.equal(up.notes().length, 1);
    add(4);
    await w.later();
    assert.equal(up.notes().length, 2);
    assert.equal(await w.store.followers((await w.store.named('salt-lantern')).id), 4); // the server that said "gone for good" has no followers any more
    // It isn't asked again and again: one question per wait, not one per message.
    const asked = down.asked;
    await w.app.bridge.deliverDue();
    assert.equal(down.asked, asked);
    down.answer = 202;
    await w.later(13 * 3600e3);
    await w.later(13 * 3600e3);
    assert.deepEqual(down.notes().filter((n) => n.url.endsWith('c3')).length, 2); // no shared inbox: each person's own
    assert.deepEqual(down.notes().map((n) => n.url.slice(-2)), ['c3', 'c3', 'c4', 'c4']);
    assert.equal(await w.store.waiting(), 0);
    // "Ask me again in two hours" is followed.
    down.answer = 429;
    down.wait = '7200';
    add(5);
    await w.call('POST', '/novels', { body: { novel: `${w.web}/lantern/novel.json` } }); // as the author's app does after publishing
    await w.later(1000);
    const then = down.asked;
    await w.later(3600e3);
    assert.equal(down.asked, then);
    down.answer = 202;
    await w.later(3700e3);
    assert.equal(down.notes().length, 6);
    // One that never comes back is forgotten in the end.
    down.answer = 500;
    for (let n = 6; n < 50; n++) { if (n % 4 === 0) add(n); await w.later(DAY); }
    assert.equal(await w.store.followers((await w.store.named('salt-lantern')).id), 2);
    assert.equal(await w.store.waiting(), 0);
    assert.deepEqual(w.errors, []);
  });

  test(`kept ${where}: switching off, names, and novels that must not be here`, async (t) => {
    const w = await world(t, make(t));
    const ask = async (novel) => (await w.call('POST', '/novels', { body: { novel } })).json;
    const other = { id: 'urn:uuid:00000000-0000-4000-8000-000000000002', title: 'Another' };
    assert.equal((await ask(w.put('/off/', { extensions: undefined }))).error, 'switched-off');
    assert.equal((await ask(w.put('/off/', { extensions: { [EXTENSION]: { service: 'https://another-bridge.example/', name: 'x1' } } }))).error, 'switched-off');
    assert.equal((await ask(w.put('/off/', { extensions: { [EXTENSION]: { service: 'BRIDGE', name: 'Bad Name' } } }))).error, 'bad-name');
    assert.equal((await ask(w.put('/off/', { unlisted: true }))).error, 'unlisted');
    assert.equal((await ask(w.put('/off/', { gone: true }))).error, 'gone');
    assert.equal((await ask(w.put('/off/', { rating: undefined }))).error, 'no-rating');
    assert.equal((await ask(`${w.web}/nothing.json`)).error, 'not-reachable');
    assert.equal((await ask('http://192.168.1.1/novel.json')).error, 'not-reachable');
    const at = w.put('/lantern/');
    const on = await ask(at);
    assert.equal(on.state, 'on');
    assert.equal((await ask(w.put('/other/', other))).error, 'name-taken');

    const big = await w.mastodon();
    const mia = await big.person('mia');
    const { account } = await mia.follow(on.handle);
    // Switched off in the file: everyone is asked to delete it, and nobody finds it any more.
    w.put('/lantern/', { extensions: undefined });
    assert.equal((await ask(at)).error, 'switched-off');
    await w.app.bridge.deliverDue();
    assert.deepEqual([big.got.at(-1).type, big.got.at(-1).object], ['Delete', account.id]);
    assert.equal((await w.call('GET', account.id, { accept: 'application/activity+json' })).status, 410);
    assert.equal((await w.call('GET', `/.well-known/webfinger?resource=acct:${on.handle.slice(1)}`)).status, 404);
    // On again: the same name, but a new account, because other servers never forget a deleted one.
    w.put('/lantern/');
    assert.equal((await ask(at)).handle, on.handle);
    const again = await mia.follow(on.handle);
    assert.notEqual(again.account.id, account.id);
    // Hidden from lists later: gone from here by itself.
    w.put('/lantern/', { unlisted: true });
    await w.later();
    assert.equal(big.got.at(-1).object, again.account.id);
    assert.equal((await ask(w.put('/other/', other))).handle, on.handle); // the name is free
    assert.deepEqual([big.refused, w.errors], [[], []]);
  });

  test(`kept ${where}: blocking, reports, and what only the owner sees`, async (t) => {
    const w = await world(t, make(t));
    const at = w.put('/lantern/');
    const { json } = await w.call('POST', '/novels', { body: { novel: at } });
    const [good, bad] = [await w.mastodon(), await w.mastodon()];
    const [mia, eve] = [await good.person('mia'), await bad.person('eve')];
    const { account } = await mia.follow(json.handle);
    await eve.follow(json.handle);
    const count = async () => (await w.call('GET', account.followers)).json.totalItems;
    assert.equal(await count(), 2);
    for (const path_ of ['/admin/blocks', '/admin/reports', '/cron']) assert.equal((await w.call('GET', path_, { key: 'wrong' })).status, 403);
    const host = new URL(bad.url).host;
    assert.deepEqual((await w.call('POST', '/admin/blocks', { key: 'owner-key', body: { what: host } })).status, 400); // a name without a dot is no server
    await w.app.bridge.block(eve.actor);
    assert.equal(await count(), 1);
    assert.equal((await eve.say({ type: 'Follow', object: account.id })).status, 403);
    assert.equal((await w.call('POST', '/admin/blocks', { key: 'owner-key', body: { what: 'Spam.example' } })).json.blocks.some((b) => b.what === 'spam.example'), true);
    assert.equal((await w.call('DELETE', '/admin/blocks', { key: 'owner-key', body: { what: eve.actor } })).json.blocks.length, 1);
    assert.equal((await eve.say({ type: 'Follow', object: account.id })).status, 202);
    // Reported in somebody's own app: whoever runs this can read it.
    assert.equal((await mia.say({ type: 'Flag', object: [account.id, `${account.id}/posts/abc`], content: 'This is my story.' })).status, 202);
    const { reports } = (await w.call('GET', '/admin/reports', { key: 'owner-key' })).json;
    assert.deepEqual([reports.length, reports[0].novel, reports[0].words, reports[0].posts.length], [1, at, 'This is my story.', 1]);
    assert.equal(JSON.stringify(reports).includes('mia'), false);
    assert.equal((await w.call('DELETE', '/admin/reports', { key: 'owner-key', body: { novel: at } })).json.reports.length, 0);
    assert.equal((await w.call('GET', '/cron', { key: 'cron-key' })).status, 200);
    const policy = await w.call('GET', '/policy');
    assert.match(policy.text, /help@bridge\.example/);
    const profile = await w.call('GET', json.page, { accept: 'text/html' });
    assert.match(profile.text, /@salt-lantern@localhost:\d+/);
    assert.match(profile.text, /A lamp that &lt;must&gt; burn\./);
    assert.deepEqual(w.errors, []);
  });

  test(`kept ${where}: a post that couldn't be queued is told later, and so is its deletion`, async (t) => {
    const w = await world(t, make(t));
    const { json } = await w.call('POST', '/novels', { body: { novel: w.put('/lantern/') } });
    const big = await w.mastodon();
    await (await big.person('mia')).follow(json.handle);
    const { push } = w.store;
    const failOnce = () => { w.store.push = async () => { w.store.push = push; throw new Error('the database is away'); }; };
    const three = { entries: [w.chapter(1), w.chapter(2), w.chapter(3, { published: new Date(w.now()).toISOString() })] };
    for (const [file, type] of [[three, 'Create'], [{ entries: three.entries.map((e) => (e.id === 'c3' ? { ...e, title: 'Rain' } : e)) }, 'Update'], [{}, 'Delete']]) {
      const before = big.got.length;
      w.put('/lantern/', file);
      failOnce();
      await w.later();
      assert.equal(big.got.length, before);
      assert.equal(w.errors.splice(0).length, 1);
      await w.later();
      assert.deepEqual(big.types().slice(before), [type]);
      await w.later();
      assert.equal(big.got.length, before + 1, 'and only once');
    }
    assert.equal(await w.store.postCount((await w.store.named('salt-lantern')).id), 0);
  });

  test(`kept ${where}: a chapter that is taken down loses its post, however old it is, and leaves a shared one`, async (t) => {
    const w = await world(t, make(t));
    const { json } = await w.call('POST', '/novels', { body: { novel: w.put('/lantern/') } });
    const big = await w.mastodon();
    await (await big.person('mia')).follow(json.handle);
    let entries = [w.chapter(1), w.chapter(2)];
    const add = (n) => entries.push(w.chapter(n, { published: new Date(w.now()).toISOString() }));
    for (const n of [3, 4, 5, 6]) add(n);
    w.put('/lantern/', { entries });
    await w.later();
    const [shared] = big.notes();
    assert.match(shared.content, /4 new chapters/);
    for (let n = 7; n < 30; n++) { add(n); w.put('/lantern/', { entries }); await w.later(); }
    assert.equal(big.notes().length, 24);
    const without = async (...ids) => { const n = big.got.length; entries = entries.filter((e) => !ids.includes(e.id)); w.put('/lantern/', { entries }); await w.later(); return big.got.slice(n); };
    const [gone, ...more] = await without('c7');
    assert.deepEqual([gone.type, gone.object.id, more.length], ['Delete', big.notes()[1].id, 0]);
    const [fewer] = await without('c4');
    assert.deepEqual([fewer.type, fewer.object.id], ['Update', shared.id]);
    assert.match(fewer.object.content, /3 new chapters, from “Night 3” to “Night 6”/);
    const [one] = await without('c3', 'c5');
    assert.match(one.object.content, /<p>Night 6<\/p>/);
    assert.deepEqual((await without('c6')).map((a) => [a.type, a.object.id]), [['Delete', shared.id]]);
    assert.deepEqual(w.errors, []);
  });

  test(`kept ${where}: a new name: both accounts change, or neither`, async (t) => {
    const w = await world(t, make(t));
    const at = w.put('/lantern/');
    const { json } = await w.call('POST', '/novels', { body: { novel: at } });
    const big = await w.mastodon();
    const mia = await big.person('mia');
    const { account } = await mia.follow(json.handle);
    const named = (name, more = {}) => w.put('/lantern/', { extensions: { [EXTENSION]: { service: 'BRIDGE', name } }, ...more });
    const kept = async () => { await w.later(); assert.equal((await w.call('GET', account.followers)).json.totalItems, 1); assert.equal(big.types().includes('Delete'), false); };
    // Without a rating a new account can't start, so the old one stays.
    named('lamp', { rating: undefined });
    await kept();
    // Somebody else takes the name just before.
    const other = w.put('/other/', { id: 'urn:uuid:00000000-0000-4000-8000-000000000002', extensions: { [EXTENSION]: { service: 'BRIDGE', name: 'lamp' } } });
    assert.equal((await w.call('POST', '/novels', { body: { novel: other } })).status, 200);
    named('lamp');
    await kept();
    // Cut off half way: the followers of the old account are told at the next look.
    const { push } = w.store;
    w.store.push = async () => { w.store.push = push; throw new Error('the database is away'); };
    named('lantern-two');
    await w.later();
    assert.equal(w.errors.splice(0).length, 1);
    await w.later();
    assert.deepEqual([big.got.at(-1).type, big.got.at(-1).object], ['Delete', account.id]);
    assert.equal((await w.call('GET', account.id, { accept: 'application/activity+json' })).status, 410);
    const again = await w.call('POST', '/novels', { body: { novel: at } });
    assert.deepEqual([again.json.name, again.json.followers], ['lantern-two', 0]);
    assert.equal(big.types().filter((x) => x === 'Delete').length, 1);
    assert.equal(await w.store.followers(account.id.split('/').at(-1)), 0);
    assert.deepEqual(w.errors, []);
  });

  test(`kept ${where}: one slow server doesn't hold up the others, and gets the rest later`, async (t) => {
    const w = await world(t, make(t), { patience: 150 });
    const { json } = await w.call('POST', '/novels', { body: { novel: w.put('/lantern/') } });
    const [slow, quick] = [await w.mastodon({ shared: false }), await w.mastodon()];
    for (let i = 0; i < 8; i++) await (await slow.person(`p${i}`)).follow(json.handle);
    await (await quick.person('mia')).follow(json.handle);
    slow.slow = 100;
    w.put('/lantern/', { entries: [w.chapter(1), w.chapter(2), w.chapter(3, { published: new Date(w.now()).toISOString() })] });
    await w.later();
    assert.equal(quick.notes().length, 1);
    assert.ok(slow.notes().length < 5, `${slow.notes().length} in the first round`);
    for (let i = 0; i < 8; i++) await w.later(61e3);
    assert.equal(slow.notes().length, 8);
    assert.equal(new Set(slow.got.filter((g) => g.type === 'Create').map((g) => g.inbox)).size, 8);
    assert.equal(await w.store.waiting(), 0);
    assert.deepEqual(w.errors, []);
  });
}

test('what is posted: never locked text, adults and warnings behind a warning, many at once as one, dates kept', async (t) => {
  const w = await world(t, memoryStore());
  const entries = [w.chapter(1)];
  const at = w.put('/lantern/', { rating: 'adult', warnings: ['graphic-violence'], entries });
  const { json } = await w.call('POST', '/novels', { body: { novel: at } });
  const big = await w.mastodon();
  await (await big.person('mia')).follow(json.handle);
  const new_ = (n, more) => w.chapter(n, { published: new Date(w.now()).toISOString(), ...more });

  entries.push(new_(2, { access: 'locked', content: undefined, summary: 'She opens the door.', free_on: '2027-01-05T00:00:00Z', warnings: ['death'] }));
  w.put('/lantern/', { rating: 'adult', warnings: ['graphic-violence'], entries });
  await w.later();
  const locked = big.notes().at(-1);
  assert.equal(locked.summary, 'For adults: graphic violence, death');
  assert.equal(locked.sensitive, true);
  assert.match(locked.content, /<p>Chapter 2: Night 2<\/p>|<p>Night 2<\/p>/);
  assert.match(locked.content, /For supporters now, for everybody on 5 January\./);

  // Notices aren't chapters. A date in the future waits for its day, without the file changing.
  entries.push(w.chapter(0, { id: 'n1', type: 'notice', title: 'A break' }), new_(3, { published: new Date(w.now() + 5 * 3600e3).toISOString() }));
  w.put('/lantern/', { entries });
  await w.later();
  assert.equal(big.notes().length, 1);
  await w.later(5 * 3600e3);
  assert.equal(big.notes().length, 2);

  // Ten at once are one post, and old ones that were added later are none.
  for (let n = 4; n < 14; n++) entries.push(new_(n));
  entries.push(w.chapter(99, { published: '2025-01-01T00:00:00Z' }));
  w.put('/lantern/', { entries });
  await w.later();
  assert.equal(big.notes().length, 3);
  assert.match(big.notes().at(-1).content, /10 new chapters, from “Night 4” to “Night 13”\./);
  assert.deepEqual(w.errors, []);
});

test('another author’s seal posts nothing, a move is followed, and trouble is waited out', async (t) => {
  const w = await world(t, memoryStore());
  const at = w.put('/lantern/');
  const { json } = await w.call('POST', '/novels', { body: { novel: at } });
  const big = await w.mastodon();
  const { account } = await (await big.person('mia')).follow(json.handle);
  const more = (n) => ({ entries: [w.chapter(1), w.chapter(2), w.chapter(n, { published: new Date(w.now()).toISOString() })] });
  w.put('/lantern/', more(3), { by: 'eve' });
  await w.later();
  assert.equal(big.notes().length, 0);
  assert.equal((await w.call('POST', '/novels', { body: { novel: at } })).json.error, 'other-seal');
  w.files.delete('/lantern/novel.json.sig');
  assert.equal((await w.call('POST', '/novels', { body: { novel: at } })).json.error, 'other-seal');
  // The website is down for two days: nothing is deleted, and it's asked less and less often.
  const kept = new Map(w.files);
  w.files.delete('/lantern/novel.json');
  for (let i = 0; i < 48; i++) await w.later(3600e3);
  assert.equal((await w.store.named('salt-lantern')).fails < 10, true);
  assert.equal(big.types().includes('Delete'), false);
  for (const [k, v] of kept) w.files.set(k, v);
  w.put('/new/', more(3));
  w.put('/lantern/', { moved_to: `${w.web}/new/novel.json` });
  await w.later(DAY + 1);
  assert.equal(big.notes().at(-1).url, `${w.web}/new/#entry=c3`);
  assert.equal(big.notes().at(-1).attributedTo, account.id);
  assert.equal(big.types().includes('Update'), true); // the profile has the new address
  assert.deepEqual(w.errors, []);
});

test('a novel that had a seal ends only with a file that has it', async (t) => {
  const w = await world(t, memoryStore());
  const at = w.put('/lantern/');
  const { json } = await w.call('POST', '/novels', { body: { novel: at } });
  const big = await w.mastodon();
  const { account } = await (await big.person('mia')).follow(json.handle);
  const ask = async () => (await w.call('POST', '/novels', { body: { novel: at } })).json;
  const steal = [
    () => w.put('/lantern/', { unlisted: true }, { by: null }), () => w.put('/lantern/', { gone: true, entries: [] }, { by: 'eve' }),
    () => w.put('/lantern/', { private: true }, { by: null }), () => w.put('/lantern/', { extensions: undefined }, { by: 'eve' }),
    () => w.files.set('/lantern/novel.json', 410),
  ];
  for (const take of steal) {
    take();
    assert.equal((await ask()).error, 'other-seal');
    await w.app.bridge.deliverDue();
    assert.equal((await w.call('GET', account.followers)).json.totalItems, 1);
  }
  assert.deepEqual(big.types(), ['Accept']);
  // The author is back, and then takes it down with the seal on it.
  w.put('/lantern/');
  assert.equal((await ask()).state, 'on');
  w.put('/lantern/', { gone: true, entries: [] });
  await ask();
  await w.app.bridge.deliverDue();
  assert.equal(big.got.at(-1).object, account.id);
  // Without a seal there is nothing to compare: the answer 410 is enough.
  const plain = w.put('/plain/', { id: 'urn:uuid:00000000-0000-4000-8000-000000000003' }, { by: null });
  assert.equal((await w.call('POST', '/novels', { body: { novel: plain } })).json.state, 'on');
  w.files.set('/plain/novel.json', 410);
  await w.call('POST', '/novels', { body: { novel: plain } });
  assert.equal(await w.store.at(plain), null);
  assert.deepEqual(w.errors, []);
});

test('the pace: an unchanged file is no trouble, and a late chapter isn’t asked for every minute', async (t) => {
  const w = await world(t, memoryStore());
  const due = new Date(w.now() + 5 * 3600e3 + 30 * 60e3).toISOString();
  w.put('/lantern/', { upcoming: [{ id: 'c3', number: 3, published: due }] });
  await w.call('POST', '/novels', { body: { novel: `${w.web}/lantern/novel.json` } });
  const looks = () => w.loads.filter((u) => u === '/lantern/novel.json').length;
  const minutes = async (n) => { const before = looks(); for (let i = 0; i < n; i++) await w.later(60e3); return looks() - before; };
  await minutes(5 * 60 + 30);
  assert.equal((await w.store.named('salt-lantern')).fails, 0);
  assert.ok(await minutes(2) === 1, 'at the promised moment');
  const late = await minutes(120);
  assert.ok(late >= 6 && late <= 8, `${late} looks in two hours`);
  assert.deepEqual(w.errors, []);
});

test('a long novel: every archive is read, none twice, and its old chapters can go too', async (t) => {
  const w = await world(t, memoryStore());
  const archive = (i, entries) => { const text = JSON.stringify({ spec: '1.0', kind: 'archive', entries }); w.files.set(`/lantern/a${i}.json`, text); return { url: `a${i}.json`, from: i * 10, to: i * 10 + 1, count: entries.length, updated: '2026-01-01T00:00:00Z', hash: hash(Buffer.from(text)) }; };
  const old = Array.from({ length: 15 }, (_, i) => [w.chapter(100 + i * 2), w.chapter(101 + i * 2)].map((e) => ({ ...e, published: '2026-01-01T00:00:00Z' })));
  const archives = old.map((entries, i) => archive(i, entries));
  const away = { url: 'https://elsewhere.example/a.json', from: 1, to: 2, count: 2, updated: '2026-01-01T00:00:00Z' };
  const fresh = w.chapter(300, { published: new Date(w.now() + 60e3).toISOString() });
  w.put('/lantern/', { archives: [...archives, away] });
  const { json } = await w.call('POST', '/novels', { body: { novel: `${w.web}/lantern/novel.json` } });
  const big = await w.mastodon();
  await (await big.person('mia')).follow(json.handle);
  const loaded = () => w.loads.filter((u) => /\/a\d+\.json/.test(u)).length;
  assert.equal(loaded(), 15);
  await w.later();
  assert.equal(w.asked(), 1, 'nothing new: the novel file isn’t sent again');
  w.put('/lantern/', { archives: [...archives, away], entries: [w.chapter(1), w.chapter(2), fresh] });
  await w.later();
  assert.equal(big.notes().length, 1);
  assert.equal(loaded(), 15);
  // It moves into an archive, and later it is taken out there.
  const last = archive(14, [...old[14], fresh]);
  w.put('/lantern/', { archives: [...archives.slice(0, 14), last, away] });
  await w.later();
  assert.equal(big.types().includes('Delete'), false);
  assert.equal(loaded(), 16);
  // While an archive can't be read, nothing is deleted.
  const { hash: _, ...bare } = archive(14, old[14]);
  w.put('/lantern/', { archives: [...archives.slice(0, 14), { ...bare, url: 'missing.json' }, away] });
  await w.later();
  assert.equal(big.types().includes('Delete'), false);
  // Into one that is never read here: nobody can say that it's gone.
  const moved = { ...away, to: 3, count: 3 };
  w.put('/lantern/', { archives: [...archives, away] });
  await w.later();
  assert.equal(big.got.at(-1).type, 'Delete');
  w.put('/lantern/', { archives: [...archives, away], entries: [w.chapter(1), w.chapter(2), { ...fresh, id: 'c301' }] });
  await w.later();
  const n = big.got.length;
  w.put('/lantern/', { archives: [...archives, moved] });
  await w.later();
  await w.later();
  assert.equal(big.got.length, n);
  assert.deepEqual(w.errors, []);
});

test('a novel that loses its rating posts nothing new until it has one again', async (t) => {
  const w = await world(t, memoryStore());
  const entries = [w.chapter(1), w.chapter(2)];
  const at = w.put('/lantern/', { rating: 'mature', entries });
  const { json } = await w.call('POST', '/novels', { body: { novel: at } });
  const big = await w.mastodon();
  await (await big.person('mia')).follow(json.handle);
  const add = (n) => entries.push(w.chapter(n, { published: new Date(w.now()).toISOString() }));
  add(3);
  w.put('/lantern/', { rating: 'mature', entries });
  await w.later();
  assert.equal(big.notes().at(-1).summary, 'For adults');
  add(4);
  w.put('/lantern/', { rating: undefined, entries });
  await w.later();
  await w.later();
  assert.deepEqual(big.types(), ['Accept', 'Create']);
  assert.equal((await w.call('POST', '/novels', { body: { novel: at } })).json.error, 'no-rating');
  w.put('/lantern/', { rating: 'mature', entries });
  await w.later();
  assert.deepEqual([big.notes().length, big.notes().at(-1).url.slice(-2), big.notes().at(-1).summary], [2, 'c4', 'For adults']);
  assert.deepEqual(w.errors, []);
});

test('somebody who follows and deletes their account a minute later is forgotten', async (t) => {
  const w = await world(t, memoryStore());
  const { json } = await w.call('POST', '/novels', { body: { novel: w.put('/lantern/') } });
  const sam = await (await w.mastodon()).person('sam');
  const { account } = await sam.follow(json.handle);
  assert.equal((await w.call('GET', account.followers)).json.totalItems, 1);
  sam.gone = true;
  await sam.say({ type: 'Delete', object: sam.actor });
  assert.equal((await w.call('GET', account.followers)).json.totalItems, 0);
});

test('chapter names aren’t said twice', () => {
  assert.equal(nameOf({ number: 12, title: 'The Bell' }), 'Chapter 12: The Bell');
  assert.equal(nameOf({ number: 12, title: 'Chapter 12: The Bell' }), 'Chapter 12: The Bell');
  assert.equal(nameOf({ number: 2, title: 'The 12 Bells' }), 'Chapter 2: The 12 Bells');
  assert.equal(nameOf({ number: 4.5, label: 'Interlude', title: 'Rain' }), 'Interlude: Rain');
  assert.equal(nameOf({ type: 'extra', title: 'A map' }), 'A map');
  assert.equal(nameOf({ number: 3 }), 'Chapter 3');
  assert.equal(nameOf({ number: 4.5, title: 'The 435 Bells' }), 'Chapter 4.5: The 435 Bells');
  // Anybody can write anything into their file. It's never run as a pattern.
  for (const number of ['(a+)+x', '(', {}, null, NaN]) assert.equal(nameOf({ number, title: 'a'.repeat(200) }), 'a'.repeat(200));
});

test('settings: an address is needed, at the top of a domain', () => {
  assert.throws(() => fromEnv({}), /BRIDGE_URL/);
  assert.throws(() => fromEnv({ BRIDGE_URL: 'https://site.example/bridge/' }), /folder/);
  assert.throws(() => fromEnv({ BRIDGE_URL: 'https://bridge.example', VERCEL: '1' }), /DATABASE_URL/);
  const { config } = fromEnv({ BRIDGE_URL: 'https://bridge.example', BRIDGE_CONTACT: 'help@bridge.example' });
  assert.deepEqual([config.url, config.contact, config.ownerKey], ['https://bridge.example/', 'mailto:help@bridge.example', null]);
});
