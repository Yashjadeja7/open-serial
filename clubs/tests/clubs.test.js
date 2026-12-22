'use strict';
// Clubs (spec 8-discovery.md §10) over real HTTP, on both ways of keeping them: a file and Postgres.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { PGlite } = require('@electric-sql/pglite');
const { memoryStore } = require('../lib/store-memory');
const { sqlStore } = require('../lib/store-sql');
const { novelReader } = require('../lib/read-novel');
const { createApp } = require('../lib/app');
const { newKey, exampleKey, sign, hash } = require('../../tools/lib/integrity');
const { validate } = require('../../tools/lib/schemas');

const MAIN = '100000';
const OWNER = 'the-main-clubs-owner-key';
const id = (n) => `urn:uuid:00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// The authors' own websites: files at addresses, each author with a key.
async function websites() {
  const files = new Map();
  const server = http.createServer((req, res) => { const f = files.get(req.url); res.statusCode = f === undefined ? 404 : f === 410 ? 410 : 200; res.end(typeof f === 'string' ? f : ''); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://localhost:${server.address().port}`;
  const keys = {};
  const author = (who, key = newKey()) => {
    keys[who] = key;
    files.set(`/${who}/author.json`, JSON.stringify({ spec: '1.0', kind: 'author', self: `${base}/${who}/author.json`, name: who, keys: [{ id: 'main', type: 'ed25519', public_key: key.publicKeyB64 }] }));
  };
  const put = (path, change = {}, { by = 'ana', signed = true, chapters = 2, text = path } = {}) => {
    const at = `${base}${path}novel.json`;
    const entries = Array.from({ length: chapters }, (_, i) => ({ id: `c${i + 1}`, number: i + 1, title: `Chapter ${i + 1}`, published: `2026-0${i + 1}-01T00:00:00Z`, access: 'free', word_count: 1000, content: `c${i + 1}.md`, content_hash: hash(`${text} ${i}`) }));
    const novel = { spec: '1.0', kind: 'novel', id: id(1), self: at, title: 'The Fox', language: 'en', rating: 'teen', authors: [{ name: by, profile: `${base}/${by}/author.json` }], updated: '2026-02-01T00:00:00Z', entries, ...change };
    const body = JSON.stringify(novel);
    files.set(`${path}novel.json`, body);
    if (signed) files.set(`${path}novel.json.sig`, JSON.stringify({ spec: '1.0', kind: 'signature', key: `${base}/${by}/author.json#main`, algorithm: 'ed25519', signature: sign(Buffer.from(body), keys[by].privateKey), signed: '2026-02-01T00:00:00Z' }));
    else files.delete(`${path}novel.json.sig`);
    return at;
  };
  author('ana');
  author('bo');
  return { base, files, put, author, close: () => { server.close(); server.closeAllConnections(); } };
}

async function service(t, store) {
  const web = await websites();
  t.after(web.close);
  let time = Date.parse('2026-12-22T12:00:00Z');
  const config = { url: 'https://clubs.example/', reader: 'https://reader.example/', contact: 'https://clubs.example/help', cronSecret: 'cron-secret' };
  const errors = [];
  const app = createApp({ config, store, reader: novelReader({ allowLoopback: true }), main: { code: MAIN, name: 'Open Serial', about: '', ownerKey: OWNER }, now: () => new Date(time), log: (e) => errors.push(e) });
  const server = http.createServer(app.handle);
  t.after(() => { server.close(); server.closeAllConnections(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const call = async (method, path, { body, key } = {}) => {
    const res = await fetch(`http://localhost:${server.address().port}${path}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: body && JSON.stringify(body) });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* a page */ }
    return { status: res.status, data, text, headers: res.headers };
  };
  const start = async (more = {}) => { const r = await call('POST', '/clubs', { body: { name: 'Night Readers', ...more } }); return { ...r.data, code: r.data.club.join.code, key: r.data.owner_key }; };
  const add = (code, novel, key) => call('POST', `/c/${code}/add`, { body: { novel }, key });
  const items = async (code) => (await call('GET', `/c/${code}/catalog.json`)).data.items;
  return { ...web, app, call, start, add, items, errors, later: (hours) => { time += hours * 3600e3; } };
}

const databases = [];
test.after(() => Promise.all(databases.map((db) => db.close())));
const STORES = { file: async () => memoryStore(), postgres: async () => { const db = new PGlite(); databases.push(db); return sqlStore(async (sql, params) => (await db.query(sql, params)).rows); } };

for (const [kind, open] of Object.entries(STORES)) {
  test(`${kind}: start a club with a name, join it with a code, a link or a picture`, async (t) => {
    const s = await service(t, await open());
    const c = await s.start({ name: '  Night \u202e  Readers\n' });
    assert.match(c.code, /^\d{6}$/);
    assert.equal(c.club.name, 'Night Readers');
    assert.deepEqual(validate(c.club), []);
    assert.equal(c.club.join.link, `https://clubs.example/${c.code}`);
    for (const typed of [c.code, `${c.code.slice(0, 3)}%20${c.code.slice(3)}`, `${c.code.slice(0, 3)}-${c.code.slice(3)}`]) {
      const page = await s.call('GET', `/${typed}`);
      assert.equal(page.status, 200);
      assert.match(page.text, new RegExp(`type="application/vnd.openserial\\+json" href="https://clubs.example/c/${c.code}/"`));
      assert.match(page.text, /http-equiv="refresh" content="0;url=https:\/\/reader\.example\/#\/join\?c=/);
    }
    const qr = await s.call('GET', `/c/${c.code}/qr.svg`);
    assert.match(qr.headers.get('content-type'), /svg/);
    assert.equal((await s.call('GET', '/123')).status, 404);
    assert.equal((await s.call('GET', '/c/999999/')).data.error, 'no-club');
    assert.equal((await s.call('POST', '/clubs', { body: { name: '  ' } })).data.error, 'no-name');
    const odd = await s.start({ name: '<script>alert(1)</script>' });
    assert.ok(!(await s.call('GET', `/${odd.code}`)).text.includes('<script'));
    assert.deepEqual(s.errors, []);
  });

  test(`${kind}: a novel appears once, however and however often it is added`, async (t) => {
    const s = await service(t, await open());
    const { code } = await s.start();
    const at = s.put('/fox/', { summary: 'A fox.' });
    const first = await s.add(code, at);
    assert.deepEqual([first.data.state, first.data.already], ['listed', false]);
    for (const same of [at, `${s.base}/fox/`, `${at}#entry=c1`]) assert.equal((await s.add(code, same)).data.already, true, same);
    // A copy on another site leads to the author's own address.
    s.files.set('/mirror/novel.json', s.files.get('/fox/novel.json'));
    assert.equal((await s.add(code, `${s.base}/mirror/`)).data.item.novel, at);
    const catalog = (await s.call('GET', `/c/${code}/catalog.json`)).data;
    assert.deepEqual(validate(catalog), []);
    assert.deepEqual(catalog.items.map((i) => [i.novel, i.title, i.chapters, i.signed]), [[at, 'The Fox', 2, true]]);
    // Many people adding it in the same moment.
    const two = await s.start();
    await Promise.all(Array.from({ length: 8 }, () => s.add(two.code, at)));
    assert.equal((await s.items(two.code)).length, 1);
    assert.deepEqual(s.errors, []);
  });

  test(`${kind}: an author's move or second upload replaces the old one`, async (t) => {
    const s = await service(t, await open());
    const { code } = await s.start();
    await s.add(code, s.put('/old/'));
    // Moved, with the old address saying so: the club follows by itself.
    const next = s.put('/new/');
    s.put('/old/', { moved_to: next });
    s.later(2);
    await s.app.clubs.refreshStale({});
    assert.deepEqual((await s.items(code)).map((i) => i.novel), [next]);
    // Moved without a word, then added again from the new place.
    const third = s.put('/third/');
    await s.add(code, third);
    assert.deepEqual((await s.items(code)).map((i) => i.novel), [third]);
    // Made again from scratch (a new id) by the same author: still one.
    const again = s.put('/again/', { id: id(9) });
    await s.add(code, again);
    assert.deepEqual((await s.items(code)).map((i) => i.novel), [again]);
    // A translation is a novel of its own.
    await s.add(code, s.put('/es/', { id: id(10), language: 'es' }));
    assert.equal((await s.items(code)).length, 2);
  });

  test(`${kind}: copies by somebody else never take a novel's place`, async (t) => {
    const s = await service(t, await open());
    const { code, key } = await s.start();
    const real = s.put('/fox/');
    await s.add(code, real);
    const forged = await s.add(code, s.put('/forged/', {}, { by: 'bo' }));
    assert.equal(forged.data.error, 'already-listed');
    // Same title and name with a new id, unsigned; and the same text under another title.
    const lookalike = await s.add(code, s.put('/like/', { id: id(2), authors: [{ name: 'Ana' }], title: 'the FOX' }, { signed: false }));
    assert.deepEqual([lookalike.data.state, lookalike.data.why], ['waiting', 'same-title']);
    const stolen = await s.add(code, s.put('/stolen/', { id: id(3), title: 'My Fox' }, { by: 'bo', text: '/fox/' }));
    assert.deepEqual([stolen.data.state, stolen.data.why], ['waiting', 'same-text']);
    assert.deepEqual((await s.items(code)).map((i) => i.novel), [real]);
    // The owner sees both side by side and decides; "no" stays "no".
    const manage = (await s.call('GET', `/c/${code}/manage`, { key })).data;
    assert.deepEqual(manage.waiting.map((w) => w.like.novel), [real, real]);
    await s.call('POST', `/c/${code}/decide`, { key, body: { novel: stolen.data.item.novel, keep: false } });
    assert.equal((await s.add(code, stolen.data.item.novel)).data.error, 'removed');
    // Someone who takes over the address can't replace the author's novel.
    s.put('/fox/', { title: 'Buy my things' }, { by: 'bo' });
    s.later(2);
    await s.app.clubs.refreshStale({});
    assert.equal((await s.items(code))[0].title, 'The Fox');
    assert.equal((await s.add(code, real)).data.error, 'author-changed');
  });

  test(`${kind}: the list keeps itself up to date`, async (t) => {
    const s = await service(t, await open());
    const { code } = await s.start();
    const at = s.put('/fox/');
    await s.add(code, at);
    const before = (await s.call('GET', `/c/${code}/catalog.json`)).data.updated;
    s.put('/fox/', {}, { chapters: 3 });
    await s.call('GET', `/c/${code}/catalog.json`); // read again only once it's an hour old
    assert.equal((await s.items(code))[0].chapters, 2);
    s.later(2);
    await s.app.clubs.refreshStale({ code });
    const after = (await s.call('GET', `/c/${code}/catalog.json`)).data;
    assert.equal(after.items[0].chapters, 3);
    assert.ok(after.updated > before);
    // The site is down for a day: nothing changes. For a week: left out. Back again: listed again.
    const kept = s.files.get('/fox/novel.json');
    s.files.delete('/fox/novel.json');
    s.later(24);
    await s.app.clubs.refreshStale({});
    assert.equal((await s.items(code)).length, 1);
    s.later(24 * 7);
    await s.app.clubs.refreshStale({});
    assert.equal((await s.items(code)).length, 0);
    s.files.set('/fox/novel.json', kept);
    s.later(2);
    await s.app.clubs.refreshStale({});
    assert.equal((await s.items(code)).length, 1);
    // The author wants out: gone from every club at the next look, and it can't be added back.
    s.put('/fox/', { unlisted: true });
    s.later(2);
    assert.equal((await s.call('GET', '/cron')).status, 403);
    assert.equal((await s.call('GET', '/cron', { key: 'cron-secret' })).data.checked, 0); // two hours old: not yet
    s.later(5);
    assert.equal((await s.call('GET', '/cron', { key: 'cron-secret' })).data.checked, 1);
    assert.equal((await s.items(code)).length, 0);
    assert.equal((await s.add(code, at)).data.error, 'unlisted');
    assert.deepEqual(s.errors, []);
  });

  test(`${kind}: only the owner runs the club`, async (t) => {
    const s = await service(t, await open());
    const c = await s.start({ adding: 'checked' });
    const at = s.put('/fox/');
    assert.equal((await s.add(c.code, at)).data.state, 'waiting');
    assert.equal((await s.items(c.code)).length, 0);
    for (const [method, path, body] of [['PATCH', '', { name: 'Mine now' }], ['DELETE', ''], ['GET', 'manage'], ['POST', 'decide', { novel: at, keep: true }]]) {
      assert.equal((await s.call(method, `/c/${c.code}/${path}`, { body })).status, 403);
      assert.equal((await s.call(method, `/c/${c.code}/${path}`, { body, key: 'not-the-owner-key' })).status, 403);
    }
    await s.call('POST', `/c/${c.code}/decide`, { key: c.key, body: { novel: at, keep: true } });
    assert.equal((await s.items(c.code)).length, 1);
    assert.equal((await s.call('PATCH', `/c/${c.code}/`, { key: c.key, body: { name: 'Day Readers', adding: 'owner' } })).data.name, 'Day Readers');
    assert.equal((await s.add(c.code, s.put('/b/', { id: id(2), title: 'B' }))).data.error, 'owner-only');
    for (let i = 0; i < 3; i++) await s.call('POST', `/c/${c.code}/report`, { body: { novel: at } });
    assert.equal((await s.call('GET', `/c/${c.code}/manage`, { key: c.key })).data.reported[0].reports, 1); // one person, one report
    assert.equal((await s.call('DELETE', `/c/${c.code}/`, { key: c.key })).status, 200);
    assert.equal((await s.call('GET', `/c/${c.code}/`)).status, 404);
  });

  test(`${kind}: the main club takes sealed, rated novels with a chapter out`, async (t) => {
    const s = await service(t, await open());
    const no = async (...a) => (await s.add(MAIN, s.put(...a))).data.error;
    assert.equal(await no('/a/', {}, { signed: false }), 'not-signed');
    assert.equal(await no('/a/', { rating: undefined }), 'no-rating');
    assert.equal(await no('/a/', {}, { chapters: 0 }), 'no-chapters');
    s.author('demo', exampleKey());
    assert.equal(await no('/a/', {}, { by: 'demo' }), 'practice');
    assert.equal((await s.add(MAIN, s.put('/a/', { tags: ['fantasy'] }))).data.state, 'listed');
    const info = (await s.call('GET', '/.well-known/openserial-directory.json')).data;
    assert.deepEqual(validate(info), []);
    const found = (await s.call('GET', `/c/${MAIN}/search?q=fox&tags=fantasy`)).data;
    assert.deepEqual(validate(found), []);
    assert.equal(found.total, 1);
    assert.equal((await s.call('GET', `/c/${MAIN}/lists/genre/fantasy`)).data.total, 1);
    assert.equal((await s.call('GET', `/c/${MAIN}/lists/popular`)).data.total, 0); // no counts, no "popular"
    assert.equal((await s.call('DELETE', `/c/${MAIN}/`, { key: OWNER })).status, 403);
    assert.deepEqual(s.errors, []);
  });

  test(`${kind}: only public web addresses are read, and visitors are slowed down`, async (t) => {
    const s = await service(t, await open());
    const { code } = await s.start();
    for (const bad of ['http://10.0.0.1/novel.json', 'http://169.254.169.254/latest/', 'file:///etc/passwd', 'nonsense', 'https://user:pass@example.com/novel.json']) assert.ok([400, 422].includes((await s.add(code, bad)).status), bad);
    let last;
    for (let i = 0; i < 61; i++) last = await s.call('GET', `/c/${900000 + i}/`);
    assert.equal(last.status, 429);
    for (let i = 0; i < 11; i++) last = await s.call('POST', '/clubs', { body: { name: 'Again' } });
    assert.equal(last.status, 429);
    assert.equal((await s.call('GET', `/c/${code}/`)).status, 200);
    assert.deepEqual(s.errors, []);
  });
}
