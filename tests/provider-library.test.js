'use strict';
// Library sync at the reference account provider (readers §7, 7.3, 8.8): versions, conflicts,
// size, validation, and the rules for private addresses (personal links to bought chapters).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { validate } = require('../tools/lib/schemas');
const { mergeLibraries } = require('../tools/lib/library-merge');
const { combine } = require('../provider/lib/library');
const { parseTags } = require('../provider/lib/http');
const { makeBox } = require('../provider/lib/secure');
const { startProvider, Browser, field, signUp, signInApp, api } = require('../provider/test-support');
const { readJson, clone } = require('./helpers');

const T = '2026-12-01T10:00:00Z';
const LINK = 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json';
const SCOPES = { all: 'openid profile openserial:library openserial:library-private', plain: 'openid profile openserial:library' };

async function setup(t, opts) {
  const p = await startProvider(opts);
  t.after(() => p.close());
  const b = new Browser(p.base);
  await signUp(b);
  const full = await signInApp(p.base, b, { scope: SCOPES.all });
  const plain = await signInApp(p.base, b, { scope: SCOPES.plain });
  const get = (s, headers) => api(p.base, 'GET', '/api/library', { token: s.access_token, headers });
  const put = (s, lib, etag, headers = {}) => api(p.base, 'PUT', '/api/library', { token: s.access_token, json: lib, headers: { ...(etag ? { 'if-match': etag } : {}), ...headers } });
  return { p, b, full, plain, get, put };
}

test('GET, PUT with If-Match, and 412 when another device changed it', async (t) => {
  const { full, get, put } = await setup(t);
  const first = await get(full);
  assert.equal(first.status, 200);
  assert.equal(first.etag, '"empty"');
  assert.deepEqual(validate(first.json), []);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.match(first.headers.get('access-control-expose-headers'), /ETag/);
  const lib = readJson('library-export.json');
  const saved = await put(full, lib, first.etag);
  assert.equal(saved.status, 204);
  assert.match(saved.etag, /^"[A-Za-z0-9_-]{20,}"$/);
  const again = await get(full);
  assert.equal(again.etag, saved.etag);
  assert.deepEqual(again.json, lib, 'exactly what was saved');
  // A second device still holding the old ETag is refused, and told the current one.
  const stale = await put(full, { ...lib, follows: [] }, first.etag);
  assert.equal(stale.status, 412);
  assert.equal(stale.etag, saved.etag);
  assert.equal(stale.json.error, 'conflict');
  // Without If-Match: 428. If-None-Match: * only creates.
  assert.equal((await put(full, lib, null)).status, 428);
  assert.equal((await put(full, lib, null, { 'if-none-match': '*' })).status, 412);
  // Saving the same content again keeps the same ETag, so other devices aren't disturbed.
  assert.equal((await put(full, lib, saved.etag)).etag, saved.etag);
  // A list of tags, or *, also matches. So does our tag marked "weak" by a host that compressed the answer.
  assert.equal((await put(full, lib, `W/${saved.etag}`)).status, 204);
  assert.equal((await put(full, lib, `"nope", ${saved.etag}`)).status, 204);
  // If-None-Match on GET saves downloading an unchanged Library.
  const notChanged = await get(full, { 'if-none-match': saved.etag });
  assert.equal(notChanged.status, 304);
  assert.equal(notChanged.etag, saved.etag);
  // Every answer about the Library is private to the token that asked (readers 7.4).
  const signedOut = await get({});
  for (const [what, r] of Object.entries({ first, saved, stale, notChanged, signedOut, tooLate: await put(full, lib, null) })) {
    assert.equal(r.headers.get('cache-control'), 'no-store', `${what}: no-store`);
    assert.equal(r.headers.get('vary'), 'Authorization', `${what}: Vary: Authorization`);
  }
  assert.equal(signedOut.status, 401);
});

test('If-Match and If-None-Match parsing', () => {
  assert.deepEqual(parseTags('"abc"'), ['abc']);
  assert.deepEqual(parseTags('"a", "b"'), ['a', 'b']);
  assert.deepEqual(parseTags('*'), ['*']);
  assert.equal(parseTags(undefined), null);
  assert.deepEqual(parseTags('W/"abc"'), ['abc'], 'we never send weak tags: a host on the way added the W/');
  assert.deepEqual(parseTags('abc'), ['abc']);
});

test('two devices, one conflict: GET, merge, PUT again, and both end up the same', async (t) => {
  const { full, plain, get, put } = await setup(t);
  const start = await get(full);
  const phone = { spec: '1.0', kind: 'library', exported: T, follows: [{ novel: 'https://a.test/novel.json', followed: T, updated: T, read_through: 2 }] };
  const laptop = { spec: '1.0', kind: 'library', exported: T, follows: [{ novel: 'https://b.test/novel.json', followed: T, updated: T, read_through: 5 }] };
  assert.equal((await put(full, phone, start.etag)).status, 204);
  const conflict = await put(plain, laptop, start.etag);
  assert.equal(conflict.status, 412);
  const latest = await get(plain);
  const merged = mergeLibraries(laptop, latest.json, { now: '2026-12-01T11:00:00Z' });
  assert.equal((await put(plain, merged, latest.etag)).status, 204);
  const phoneView = await get(full);
  const laptopView = await get(plain);
  assert.equal(phoneView.etag, laptopView.etag);
  assert.deepEqual(phoneView.json.follows.map((f) => f.novel), ['https://a.test/novel.json', 'https://b.test/novel.json']);
});

test('accepts Libraries up to the size limit (at least 5 MB) and refuses larger ones', async (t) => {
  const { full, get, put } = await setup(t, { overrides: { library: { max_bytes: 6 * 1024 * 1024 } } });
  const follows = [];
  for (let i = 0; follows.length < 17500; i++) {
    follows.push({ novel: `https://novel-${i}.example/novel.json`, title: `A novel with a fairly long title, number ${i}`, followed: T, updated: T, read_through: i % 300, read: [`extra-${i}-a`, `extra-${i}-b`], progress: { entry: `chapter-${i % 300}`, position: 0.5, updated: T, number: i % 300 } });
  }
  const big = { spec: '1.0', kind: 'library', exported: T, follows };
  const size = Buffer.byteLength(JSON.stringify(big));
  assert.ok(size > 5 * 1024 * 1024 && size < 6 * 1024 * 1024, `test Library is ${size} bytes`);
  const saved = await put(full, big, (await get(full)).etag);
  assert.equal(saved.status, 204);
  assert.equal((await get(full)).json.follows.length, 17500);
  const tooBig = { ...big, follows: [...follows, ...follows.slice(0, 2000).map((f) => ({ ...f, novel: f.novel.replace('novel-', 'other-') }))] };
  assert.equal((await put(full, tooBig, saved.etag)).status, 413);
});

test('refuses Libraries that break the schema or follow a novel twice', async (t) => {
  const { p, full, get, put } = await setup(t);
  const etag = (await get(full)).etag;
  const bad = await put(full, { spec: '1.0', kind: 'library', exported: T, follows: [{ novel: 'http://evil.test/novel.json', updated: T }] }, etag);
  assert.equal(bad.status, 422);
  assert.equal(bad.json.error, 'invalid_library');
  assert.match(bad.json.problems[0], /follows\/0\/novel/);
  const twice = await put(full, { spec: '1.0', kind: 'library', exported: T, follows: [{ novel: 'https://a.test/n.json', updated: T }, { novel: 'https://b.test/n.json', previous: ['https://a.test/n.json'], updated: T }] }, etag);
  assert.equal(twice.status, 422);
  assert.match(twice.json.problems[0], /E_DUP_FOLLOW/);
  const notJson = await api(p.base, 'PUT', '/api/library', { token: full.access_token, body: '{"spec":', headers: { 'if-match': etag, 'content-type': 'application/json' } });
  assert.equal(notJson.status, 400);
  assert.equal(notJson.json.error, 'invalid_json');
});

test('private addresses: encrypted when stored, only returned with the private scope, kept when an app without it saves', async (t) => {
  const { p, full, plain, get, put } = await setup(t);
  const lib = readJson('library-export.json');
  assert.equal(lib.follows[0].private, LINK);
  await put(full, lib, (await get(full)).etag);
  // Nowhere on disk in plain text.
  await p.ctx.store.queue;
  const onDisk = fs.readdirSync(path.join(p.cfg.store.dir, 'lib')).map((f) => fs.readFileSync(path.join(p.cfg.store.dir, 'lib', f), 'utf8')).join('');
  assert.ok(onDisk.length > 100);
  assert.ok(!onDisk.includes('k7Qx2mPz9wLsT4vB8nYc'), 'the personal link is not readable on disk');
  assert.match(onDisk, /"private_sealed":"v1\.k1\./);
  // The app without the scope sees no personal link, and no sign that there is one.
  const plainView = await get(plain);
  assert.equal(plainView.json.follows[0].private, undefined);
  assert.equal(plainView.json.follows[0].private_updated, undefined);
  assert.deepEqual(validate(plainView.json), []);
  // It changes progress and saves: the stored link is kept.
  const changed = clone(plainView.json);
  changed.follows[0].progress = { entry: 'second-path', position: 0.9, updated: '2026-12-02T09:00:00+05:30' };
  changed.follows[0].updated = '2026-12-02T09:00:00+05:30';
  assert.equal((await put(plain, changed, plainView.etag)).status, 204);
  const fullView = await get(full);
  assert.equal(fullView.json.follows[0].private, LINK, 'still there for the app that may see it');
  assert.equal(fullView.json.follows[0].private_updated, lib.follows[0].private_updated);
  assert.equal(fullView.json.follows[0].progress.entry, 'second-path');
  // It can't wipe or replace the link either: what it sends in `private` is ignored.
  const attempt = clone((await get(plain)).json);
  attempt.follows[0].private = 'https://saltlantern.example/r/attackerattackerattack/novel.json';
  attempt.follows[0].private_updated = '2030-01-01T00:00:00Z';
  await put(plain, attempt, (await get(plain)).etag);
  assert.equal((await get(full)).json.follows[0].private, LINK);
  // Even dropping the follow entirely doesn't lose it (readers 8.8: never delete a follow holding a link).
  const dropped = clone((await get(plain)).json);
  dropped.follows = dropped.follows.slice(1);
  await put(plain, dropped, (await get(plain)).etag);
  const kept = (await get(full)).json.follows.find((f) => f.novel === lib.follows[0].novel);
  assert.equal(kept.private, LINK);
  // The novel moved, and the scope-less app saves it under its new address: the link follows the move.
  const moved = clone((await get(plain)).json);
  const f0 = moved.follows.find((f) => f.novel === lib.follows[0].novel);
  f0.previous = [f0.novel];
  f0.novel = 'https://new-home.example/novel.json';
  await put(plain, moved, (await get(plain)).etag);
  const afterMove = (await get(full)).json.follows;
  assert.equal(afterMove.filter((f) => f.private === LINK).length, 1);
  assert.equal(afterMove.find((f) => f.private === LINK).novel, 'https://new-home.example/novel.json');
  // The app with the scope is trusted: it can remove a link deliberately.
  const removed = clone((await get(full)).json);
  for (const f of removed.follows) { delete f.private; delete f.private_updated; }
  await put(full, removed, (await get(full)).etag);
  assert.ok((await get(full)).json.follows.every((f) => !f.private));
});

test('a sealed personal link only opens for the account it belongs to', () => {
  const box = makeBox([{ id: 'k1', key: Buffer.alloc(32, 7).toString('base64') }]);
  const sealed = box.seal(LINK, 'u-alice');
  assert.equal(box.open(sealed, 'u-alice'), LINK);
  assert.throws(() => box.open(sealed, 'u-mallory'));
  assert.notEqual(box.seal(LINK, 'u-alice'), sealed, 'a fresh nonce each time');
  const tampered = sealed.slice(0, -3) + (sealed.endsWith('AAA') ? 'BBB' : 'AAA');
  assert.throws(() => box.open(tampered, 'u-alice'));
  // Key rotation: a new first key encrypts; the old one still decrypts.
  const rotated = makeBox([{ id: 'k2', key: Buffer.alloc(32, 9).toString('base64') }, { id: 'k1', key: Buffer.alloc(32, 7).toString('base64') }]);
  assert.equal(rotated.open(sealed, 'u-alice'), LINK);
  assert.match(rotated.seal(LINK, 'u-alice'), /^v1\.k2\./);
});

test('turning off "sync personal links" deletes the stored copies and stops new ones', async (t) => {
  const { b, full, get, put } = await setup(t);
  await put(full, readJson('library-export.json'), (await get(full)).etag);
  const account = await b.get('/account');
  await b.post('/account/settings', { csrf: field(account.text, 'csrf'), count: '1' });
  const view = await get(full);
  assert.ok(view.json.follows.every((f) => f.private === undefined), 'gone, even for the app with the scope');
  await put(full, readJson('library-export.json'), view.etag);
  assert.ok((await get(full)).json.follows.every((f) => f.private === undefined), 'and new ones are not stored');
});

test('combine(): the private-address rules on their own', () => {
  const stored = { spec: '1.0', kind: 'library', exported: T, follows: [{ novel: 'https://a.test/n.json', private: 'https://a.test/r/x/n.json', private_updated: T, updated: T }] };
  const incoming = { spec: '1.0', kind: 'library', exported: T, follows: [{ novel: 'https://a.test/n.json', updated: '2026-12-02T00:00:00Z', read_through: 4 }] };
  assert.equal(combine(incoming, stored, { appSeesPrivate: false, syncPrivate: true }).follows[0].private, 'https://a.test/r/x/n.json');
  assert.equal(combine(incoming, stored, { appSeesPrivate: true, syncPrivate: true }).follows[0].private, undefined, 'an app that saw it may remove it');
  assert.equal(combine({ ...stored }, null, { appSeesPrivate: true, syncPrivate: false }).follows[0].private, undefined);
  assert.equal(combine({ ...incoming, follows: [] }, stored, { appSeesPrivate: false, syncPrivate: true }).follows.length, 1);
});
