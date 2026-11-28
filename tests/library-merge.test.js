'use strict';
// Library sync: two devices change the Library offline, then merge (spec/3-readers.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeLibraries, isFollowing } = require('../tools/lib/library-merge');
const { validate } = require('../tools/lib/schemas');

const NOW = '2026-12-01T00:00:00Z';
const lib = (follows, authors = []) => ({ spec: '1.0', kind: 'library', exported: NOW, follows, authors });
const N1 = 'https://a.example/novel.json';
const N2 = 'https://b.example/novel.json';
const f = (novel, extra) => ({ novel, followed: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z', ...extra });
const merge = (a, b) => mergeLibraries(a, b, { now: NOW });
const find = (l, novel) => l.follows.find((x) => x.novel === novel);

test('different novels on each device: both kept', () => {
  const m = merge(lib([f(N1)]), lib([f(N2)]));
  assert.deepEqual(m.follows.map((x) => x.novel).sort(), [N1, N2]);
});

test('newest reading position wins, even if the other device changed something later', () => {
  const phone = lib([f(N1, { updated: '2026-11-10T00:00:00Z', progress: { entry: 'c5', position: 0.2, updated: '2026-11-09T00:00:00Z' } })]);
  const laptop = lib([f(N1, { updated: '2026-11-05T00:00:00Z', progress: { entry: 'c7', position: 0.5, updated: '2026-11-09T12:00:00Z' } })]);
  assert.equal(find(merge(phone, laptop), N1).progress.entry, 'c7');
  assert.equal(find(merge(laptop, phone), N1).progress.entry, 'c7');
});

test('finished chapters from both devices are combined', () => {
  const m = merge(lib([f(N1, { read: ['c1', 'c2'] })]), lib([f(N1, { read: ['c2', 'c3'] })]));
  assert.deepEqual(find(m, N1).read.sort(), ['c1', 'c2', 'c3']);
});

test('unfollow on one device after following: unfollowed everywhere', () => {
  const a = lib([f(N1)]);
  const b = lib([f(N1, { unfollowed: '2026-11-20T00:00:00Z', updated: '2026-11-20T00:00:00Z' })]);
  assert.equal(isFollowing(find(merge(a, b), N1)), false);
  assert.equal(isFollowing(find(merge(b, a), N1)), false);
});

test('follow again after unfollowing: following', () => {
  const a = lib([f(N1, { unfollowed: '2026-11-20T00:00:00Z', updated: '2026-11-20T00:00:00Z' })]);
  const b = lib([f(N1, { followed: '2026-11-25T00:00:00Z', updated: '2026-11-25T00:00:00Z' })]);
  assert.equal(isFollowing(find(merge(a, b), N1)), true);
});

test('old unfollow records are cleaned up after 90 days', () => {
  const a = lib([f(N1, { unfollowed: '2026-08-01T00:00:00Z', updated: '2026-08-01T00:00:00Z' })]);
  assert.equal(merge(a, lib([])).follows.length, 0);
});

test('private address: kept from whichever device has it; newer one wins', () => {
  const a = lib([f(N1)]);
  const b = lib([f(N1, { private: 'https://a.example/r/old/novel.json' })]);
  assert.equal(find(merge(a, b), N1).private, 'https://a.example/r/old/novel.json');
  const c = lib([f(N1, { private: 'https://a.example/r/new/novel.json', updated: '2026-11-30T00:00:00Z' })]);
  assert.equal(find(merge(b, c), N1).private, 'https://a.example/r/new/novel.json');
});

test('novel moved: old address on one device, new on the other, becomes one follow', () => {
  const NEW = 'https://new-host.example/novel.json';
  const a = lib([f(N1, { read: ['c1'] })]);
  const b = lib([f(NEW, { previous: [N1], read: ['c2'], updated: '2026-11-15T00:00:00Z' })]);
  for (const m of [merge(a, b), merge(b, a)]) {
    assert.equal(m.follows.length, 1);
    assert.equal(m.follows[0].novel, NEW);
    assert.deepEqual(m.follows[0].previous, [N1]);
    assert.deepEqual(m.follows[0].read.sort(), ['c1', 'c2']);
  }
});

test('followed authors merge the same way', () => {
  const A = 'https://author.example/author.json';
  const a = lib([], [{ profile: A, followed: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z' }]);
  const b = lib([], [{ profile: A, unfollowed: '2026-11-10T00:00:00Z', updated: '2026-11-10T00:00:00Z' }]);
  assert.equal(isFollowing(merge(a, b).authors[0]), false);
});

test('merging is order-independent and repeatable', () => {
  const a = lib([f(N1, { read: ['c1'], progress: { entry: 'c2', position: 0.1, updated: '2026-11-02T00:00:00Z' } }), f(N2)]);
  const b = lib([f(N1, { read: ['c2'], updated: '2026-11-03T00:00:00Z' })]);
  const strip = (m) => JSON.stringify(m.follows.map((x) => ({ ...x, read: [...(x.read || [])].sort() })).sort((p, q) => p.novel.localeCompare(q.novel)));
  assert.equal(strip(merge(a, b)), strip(merge(b, a)));
  const once = merge(a, b);
  assert.equal(strip(merge(once, once)), strip(once));
  assert.equal(strip(merge(once, b)), strip(once));
});

test('merged Library is still a valid Library file', () => {
  const m = merge(lib([f(N1, { read: ['c1'] })]), lib([f(N2, { unfollowed: '2026-11-30T00:00:00Z', updated: '2026-11-30T00:00:00Z' })]));
  assert.deepEqual(validate(m), []);
});

// ---- fixes from the independent review
const { isRead } = require('../tools/lib/library-merge');

test('a new private address is never lost because the other device changed progress later', () => {
  const phone = lib([f(N1, { private: 'https://a.example/r/NEW/novel.json', private_updated: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z' })]);
  const laptop = lib([f(N1, { private: 'https://a.example/r/OLD/novel.json', private_updated: '2026-10-01T00:00:00Z', updated: '2026-11-02T00:00:00Z', progress: { entry: 'c9', position: 0.5, updated: '2026-11-02T00:00:00Z' } })]);
  for (const m of [merge(phone, laptop), merge(laptop, phone)]) {
    assert.equal(find(m, N1).private, 'https://a.example/r/NEW/novel.json');
    assert.equal(find(m, N1).progress.entry, 'c9');
  }
});

test('an old unfollow that still holds a private address is never cleaned up (paid access kept)', () => {
  const a = lib([f(N1, { unfollowed: '2026-01-01T00:00:00Z', updated: '2026-01-01T00:00:00Z', private: 'https://a.example/r/k/novel.json' })]);
  assert.equal(merge(a, lib([])).follows.length, 1);
});

test('ties are broken the same way whichever copy comes first', () => {
  const same = '2026-11-05T00:00:00Z';
  const a = lib([f(N1, { updated: same, private: 'https://a.example/r/A/novel.json', progress: { entry: 'c1', position: 0.1, updated: same } })]);
  const b = lib([f(N1, { updated: same, private: 'https://a.example/r/B/novel.json', progress: { entry: 'c2', position: 0.2, updated: same } })]);
  assert.deepEqual(merge(a, b).follows, merge(b, a).follows);
});

test('two devices saw different moves (X to Y, X to Z): one follow, nothing dropped', () => {
  const X = 'https://x.example/novel.json', Y = 'https://y.example/novel.json', Z = 'https://z.example/novel.json';
  const a = lib([f(Y, { previous: [X], updated: '2026-11-02T00:00:00Z', read: ['c1'] })]);
  const b = lib([f(Z, { previous: [X], updated: '2026-11-03T00:00:00Z', read: ['c2'] })]);
  const m1 = merge(a, b), m2 = merge(b, a);
  assert.deepEqual(m1.follows, m2.follows);
  assert.equal(m1.follows.length, 1);
  assert.equal(m1.follows[0].novel, Z);
  assert.deepEqual(m1.follows[0].previous, [X, Y]);
  assert.deepEqual(m1.follows[0].read, ['c1', 'c2']);
});

test('long novels: "read through chapter N" keeps the Library small', () => {
  const m = merge(lib([f(N1, { read_through: 1200 })]), lib([f(N1, { read_through: 1350, read: ['side-7'] })]));
  const follow = find(m, N1);
  assert.equal(follow.read_through, 1350);
  assert.equal(isRead(follow, { id: 'c1300', number: 1300 }), true);
  assert.equal(isRead(follow, { id: 'c1400', number: 1400 }), false);
  assert.equal(isRead(follow, { id: 'side-7', number: 1301.5, type: 'extra' }), true);
  assert.equal(isRead(follow, { id: 'side-8', number: 1302.5, type: 'extra' }), false, 'extras are tracked by id');
  const kb = Buffer.byteLength(JSON.stringify(m)) / 1024;
  assert.ok(kb < 1, `a 1,350-chapter follow is ${kb.toFixed(2)} KB`);
});
