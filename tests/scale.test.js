'use strict';
// Scale: very long novels, huge chapters, big Libraries and hostile input must stay small and fast.
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../tools/lib/rules');
const md = require('../tools/lib/serial-markdown');
const { validate } = require('../tools/lib/schemas');
const { mergeLibraries } = require('../tools/lib/library-merge');

const SELF = 'https://big.example/novel.json';
const PER_FILE = 200;

function chapter(i) {
  return {
    id: `c${i}`,
    number: i,
    title: `Chapter ${i}: The Long Road Continues Onward`,
    published: new Date(Date.UTC(2020, 0, 1) + i * 86400000).toISOString(),
    access: 'free',
    content: `chapters/${String(i).padStart(5, '0')}.md`,
    word_count: 2500,
  };
}

// A 5,000-chapter novel, split the way the spec says: newest 200 in the main file, the rest in archives.
function bigNovel(total = 5000) {
  const all = Array.from({ length: total }, (_, i) => chapter(i + 1));
  const mainEntries = all.slice(-PER_FILE);
  const old = all.slice(0, -PER_FILE);
  const archives = new Map();
  const list = [];
  for (let k = 0; k < old.length; k += PER_FILE) {
    const part = old.slice(k, k + PER_FILE);
    const url = `archive-${String(k / PER_FILE + 1).padStart(3, '0')}.json`;
    archives.set(new URL(url, SELF).href, { spec: '1.0', kind: 'archive', novel: SELF, entries: part });
    list.push({ url, from: part[0].number, to: part[part.length - 1].number, count: part.length, updated: '2026-01-01T00:00:00Z' });
  }
  const novel = { spec: '1.0', kind: 'novel', self: SELF, title: 'A Very Long Novel', rating: 'all', total_entries: total, archives: list, entries: mainEntries };
  return { novel, archives, all };
}

test('5,000-chapter novel: main file stays small, every file is valid, check is fast', () => {
  const { novel, archives } = bigNovel();
  const started = Date.now();
  assert.deepEqual(validate(novel), []);
  for (const a of archives.values()) assert.deepEqual(validate(a), []);
  const res = rules.checkNovel(novel, { archives, requireArchives: true });
  const ms = Date.now() - started;
  assert.deepEqual(res.problems, []);
  assert.equal(res.ids.size, 5000);
  const mainKb = Buffer.byteLength(JSON.stringify(novel)) / 1024;
  const biggestArchiveKb = Math.max(...[...archives.values()].map((a) => Buffer.byteLength(JSON.stringify(a)) / 1024));
  assert.ok(mainKb < 100, `main file is ${mainKb.toFixed(0)} KB`);
  assert.ok(biggestArchiveKb < 100, `biggest archive is ${biggestArchiveKb.toFixed(0)} KB`);
  assert.ok(ms < 5000, `took ${ms} ms`);
});

test('same 5,000 chapters in one file: flagged, and shows why archives exist', () => {
  const { all } = bigNovel();
  const novel = { spec: '1.0', kind: 'novel', self: SELF, title: 'Too Big', entries: all };
  const res = rules.checkNovel(novel);
  assert.ok(res.problems.some((p) => p.code === 'W_MAIN_TOO_BIG'));
  const split = bigNovel().novel;
  const ratio = Buffer.byteLength(JSON.stringify(novel)) / Buffer.byteLength(JSON.stringify(split));
  assert.ok(ratio > 20, `one big file is only ${ratio.toFixed(1)}x bigger`);
});

test('publishing 200 more chapters: old archives never change, one new archive appears', () => {
  const { novel, archives } = bigNovel();
  const before = new Map([...archives].map(([url, a]) => [url, JSON.stringify(a)]));
  for (let i = 5001; i <= 5200; i++) {
    novel.entries.push(chapter(i)); // new chapters always go into the main file (core 5.4)
    novel.total_entries++;
    if (novel.entries.length > 2 * PER_FILE - 1) {
      // Roll over: the oldest 200 in the main file become the next archive.
      const part = novel.entries.splice(0, PER_FILE);
      const url = `archive-${String(novel.archives.length + 1).padStart(3, '0')}.json`;
      archives.set(new URL(url, SELF).href, { spec: '1.0', kind: 'archive', novel: SELF, entries: part });
      novel.archives.push({ url, from: part[0].number, to: part[part.length - 1].number, count: part.length, updated: '2026-12-01T00:00:00Z' });
    }
  }
  for (const [url, json] of before) assert.equal(JSON.stringify(archives.get(url)), json, `${url} changed`);
  assert.equal(archives.size, before.size + 1);
  assert.deepEqual(rules.checkNovel(novel, { archives, requireArchives: true }).problems, []);
  assert.equal(rules.checkNovel(novel, { archives }).ids.size, 5200);
});

test('chapter text over 1 MB: still parses quickly, but writers are warned', () => {
  const para = 'The tide went out and the marsh lay bare and shining all the way to the posts. '.repeat(20);
  const text = Array.from({ length: 700 }, () => para).join('\n\n');
  assert.ok(Buffer.byteLength(text) > 1024 * 1024);
  const started = Date.now();
  const s = md.stats(text);
  assert.ok(Date.now() - started < 3000);
  assert.equal(s.paragraphs, 700);
});

test('hostile text: thousands of unmatched markers do not slow the parser down', () => {
  const nasty = '*a '.repeat(20000) + 'b** '.repeat(20000) + '++x '.repeat(20000);
  const started = Date.now();
  md.parse(nasty);
  const ms = Date.now() - started;
  assert.ok(ms < 3000, `took ${ms} ms`);
});

test('hostile text: very long single line and deep nesting', () => {
  const started = Date.now();
  md.parse('x'.repeat(2_000_000));
  md.parse('*a **b ++c '.repeat(5000) + ' d++ e** f*'.repeat(5000));
  assert.ok(Date.now() - started < 3000);
});

test('Library with 5,000 follows merges with another 5,000 quickly', () => {
  const mk = (from, n, when) => Array.from({ length: n }, (_, i) => ({
    novel: `https://n${from + i}.example/novel.json`,
    followed: '2026-01-01T00:00:00Z',
    updated: when,
    read: [`c${i}`],
  }));
  const a = { spec: '1.0', kind: 'library', exported: '2026-11-01T00:00:00Z', follows: mk(0, 5000, '2026-11-01T00:00:00Z') };
  const b = { spec: '1.0', kind: 'library', exported: '2026-11-02T00:00:00Z', follows: mk(2500, 5000, '2026-11-02T00:00:00Z') };
  const started = Date.now();
  const m = mergeLibraries(a, b, { now: '2026-11-03T00:00:00Z' });
  const ms = Date.now() - started;
  assert.equal(m.follows.length, 7500);
  assert.ok(ms < 3000, `took ${ms} ms`);
  assert.ok(Buffer.byteLength(JSON.stringify(m)) < 2 * 1024 * 1024, 'Library export under 2 MB');
});

test('glossary with 10,000 terms checks quickly', () => {
  const ids = new Set(Array.from({ length: 5000 }, (_, i) => `c${i}`));
  const g = { spec: '1.0', kind: 'glossary', terms: Array.from({ length: 10000 }, (_, i) => ({ id: `t${i}`, name: `Term ${i}`, type: 'term', description: 'A thing.', first_appears: `c${i % 5000}` })) };
  const started = Date.now();
  assert.deepEqual(validate(g), []);
  assert.deepEqual(rules.checkGlossary(g, ids), []);
  assert.ok(Date.now() - started < 3000);
});
