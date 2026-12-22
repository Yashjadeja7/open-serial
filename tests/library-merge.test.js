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

// ---- bookmarks, highlights, notes and shelves (readers §11–12)
const { findQuote } = require('../tools/lib/library-merge');
const { readJson } = require('./helpers');
const ann = (id, extra) => ({ id, novel: N1, entry: 'c1', type: 'highlight', quote: { exact: 'Once. Twice.' }, created: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z', ...extra });

test('highlights made on two devices are combined; the later edit of the same one wins', () => {
  const phone = { ...lib([]), annotations: [ann('aaaaaaaa1'), ann('bbbbbbbb2', { note: 'old note', type: 'note' })] };
  const laptop = { ...lib([]), annotations: [ann('cccccccc3'), ann('bbbbbbbb2', { note: 'new note', type: 'note', updated: '2026-11-05T00:00:00Z' })] };
  for (const m of [merge(phone, laptop), merge(laptop, phone)]) {
    assert.deepEqual(m.annotations.map((x) => x.id), ['aaaaaaaa1', 'bbbbbbbb2', 'cccccccc3']);
    assert.equal(m.annotations.find((x) => x.id === 'bbbbbbbb2').note, 'new note');
  }
});

test('a highlight removed on one device is removed everywhere, and the record is cleaned up later', () => {
  const a = { ...lib([]), annotations: [ann('aaaaaaaa1')] };
  const b = { ...lib([]), annotations: [ann('aaaaaaaa1', { deleted: '2026-11-20T00:00:00Z', updated: '2026-11-20T00:00:00Z' })] };
  assert.ok(merge(a, b).annotations[0].deleted);
  const old = { ...lib([]), annotations: [ann('aaaaaaaa1', { deleted: '2026-08-01T00:00:00Z', updated: '2026-08-01T00:00:00Z' })] };
  assert.equal(merge(old, lib([])).annotations, undefined);
});

test('shelves merge by id; renaming on one device wins if it is newer', () => {
  const s = (name, updated) => ({ id: 'fav', name, novels: [N1], updated });
  const m = merge({ ...lib([]), shelves: [s('Favs', '2026-11-01T00:00:00Z')] }, { ...lib([]), shelves: [s('Favourites', '2026-11-03T00:00:00Z')] });
  assert.equal(m.shelves[0].name, 'Favourites');
});

test('the example Library with bookmarks, highlights and shelves is valid, and stays valid after merging', () => {
  const ex = readJson('library-export.json');
  assert.deepEqual(validate(ex), []);
  assert.deepEqual(validate(merge(ex, ex)), []);
  const bad = JSON.parse(JSON.stringify(ex));
  delete bad.annotations[1].quote;
  assert.notDeepEqual(validate(bad), [], 'a highlight needs its words');
});

test('a highlight is found again after the author edits the chapter, or reported as changed', () => {
  const q = { exact: 'Once. Twice. Like a signal.', prefix: 'flashed at her. ' };
  const before = 'something out there had flashed at her. Once. Twice. Like a signal.';
  const edited = 'A new opening line.\n\nsomething out there had flashed at her. Once. Twice. Like a signal.';
  assert.equal(findQuote(before, q), before.indexOf('Once.'));
  assert.equal(findQuote(edited, q), edited.indexOf('Once.'));
  assert.equal(findQuote('The passage was rewritten completely.', q), -1);
  const twice = 'Once. Twice. Like a signal. And later: flashed at her. Once. Twice. Like a signal.';
  assert.equal(findQuote(twice, q), twice.lastIndexOf('Once.'), 'the surrounding text picks the right one of two');
});

test('extensions are kept, known or not; per key the later export wins, in either order (8.10)', () => {
  const STATS = 'https://reader.example/ext/reading-stats';
  const OTHER = 'https://other-app.example/ext/v1';
  const phone = { ...lib([f(N1)]), exported: '2026-11-20T00:00:00Z', extensions: { [STATS]: { days: 9 }, [OTHER]: { colour: 'sepia' } } };
  const laptop = { ...lib([f(N1)]), exported: '2026-11-21T00:00:00Z', extensions: { [STATS]: { days: 12 } } };
  for (const m of [merge(phone, laptop), merge(laptop, phone)]) {
    assert.deepEqual(m.extensions, { [OTHER]: { colour: 'sepia' }, [STATS]: { days: 12 } });
    assert.deepEqual(validate(m), []);
  }
  assert.deepEqual(merge(merge(phone, laptop), laptop).extensions, merge(phone, laptop).extensions, 'merging again changes nothing');
  const tieA = { ...phone, exported: NOW, extensions: { [STATS]: { days: 1 } } };
  const tieB = { ...laptop, exported: NOW, extensions: { [STATS]: { days: 2 } } };
  assert.deepEqual(merge(tieA, tieB).extensions, merge(tieB, tieA).extensions, 'a tie never depends on order');
  assert.equal('extensions' in merge(lib([f(N1)]), lib([f(N2)])), false, 'no extensions: none added');
});
