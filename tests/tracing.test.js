'use strict';
// Tracing marks (spec/5-monetization.md §9.2): per-reader copies, and finding who leaked one.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { mark, identify, canonical } = require('../tools/lib/tracing');
const md = require('../tools/lib/serial-markdown');
const { SL } = require('./helpers');

// A realistic web-novel chapter length (about 2,000 words): the example chapters joined together.
const chapter = ['chapters/001-low-tide.md', 'chapters/002-the-second-path.md', 'chapters/003-what-ilse-kept.md', 'chapters/003b-ilse-at-twenty-two.md', 'private/004-the-drowned-bell.md']
  .map((f) => fs.readFileSync(path.join(SL, f), 'utf8')).join('\n\n* * *\n\n')
  + "\n\nShe didn't look back... She walked toward the grey water. It wasn't far... Nobody's light reached it, and she didn't care.\n";
const PAIRS = [['toward', 'towards'], ['grey', 'gray']];
const SECRET = 'host-secret-never-published';
const readers = Array.from({ length: 50 }, (_, i) => `reader-key-${i}`);
const opts = (extra) => ({ secret: SECRET, chapter: 'second-path', pairs: PAIRS, ...extra });

test('each reader gets a different copy; the same reader always gets the same copy', () => {
  const a = mark(chapter, opts({ reader: readers[1] }));
  const b = mark(chapter, opts({ reader: readers[2] }));
  assert.notEqual(a, b);
  assert.equal(mark(chapter, opts({ reader: readers[1] })), a);
});

test('the words are unchanged: every copy reads the same once normalised', () => {
  for (const r of readers.slice(0, 5)) assert.equal(canonical(mark(chapter, opts({ reader: r })), PAIRS), canonical(chapter, PAIRS));
});

test('formatting, scenes and picture lines are untouched', () => {
  const copy = mark(chapter, opts({ reader: readers[3] }));
  const shape = (t) => md.parse(t).map((b) => b.type).join(',');
  assert.equal(shape(copy), shape(chapter));
  const pictures = (t) => t.split('\n').filter((l) => l.startsWith('!['));
  assert.deepEqual(pictures(copy), pictures(chapter));
});

test('a picture keeps its address and its description, even with a word pair or an ellipsis in it', () => {
  const line = '![Pim: “It’s far…”](images/walking-towards-gray….webp)';
  const text = `${line}\n\nShe went towards it... "Far," he said.\n\n${line}\n`;
  for (const reader of readers) {
    const copy = mark(text, opts({ reader }));
    assert.deepEqual(copy.split('\n').filter((l) => l.startsWith('![')), [line, line]);
    assert.equal(canonical(copy, PAIRS), canonical(text, PAIRS));
  }
});

test('a whole leaked chapter is traced to the right reader, among 50', () => {
  const leaked = mark(chapter, opts({ reader: readers[17] }));
  const res = identify(leaked, opts({ original: chapter, candidates: readers }));
  assert.equal(res.reader, readers[17], JSON.stringify(res.ranking.slice(0, 3)));
  assert.ok(res.observed >= 20, `observed ${res.observed} spots`);
});

test('a partial excerpt (a third of the chapter, pasted with different line breaks) still traces', () => {
  const leaked = mark(chapter, opts({ reader: readers[33] }));
  const excerpt = leaked.slice(Math.floor(leaked.length * 0.4), Math.floor(leaked.length * 0.75)).replace(/\n+/g, ' ');
  const res = identify(excerpt, opts({ original: chapter, candidates: readers }));
  assert.equal(res.reader, readers[33], JSON.stringify(res.ranking.slice(0, 3)));
});

test('a leaker who normalises only the ellipses is still traced (apostrophes and word pairs remain)', () => {
  const leaked = mark(chapter, opts({ reader: readers[8] })).replace(/…/g, '...');
  const res = identify(leaked, opts({ original: chapter, candidates: readers }));
  assert.equal(res.reader, readers[8]);
});

test('honest limit: normalising everything removes the marks, and the tool says it cannot tell', () => {
  const leaked = canonical(mark(chapter, opts({ reader: readers[5] })), PAIRS);
  const res = identify(leaked, opts({ original: chapter, candidates: readers }));
  assert.equal(res.reader, null, 'no false accusation');
});

test('a short quote is never enough to accuse anyone', () => {
  const leaked = mark(chapter, opts({ reader: readers[9] }));
  const res = identify(leaked.slice(0, 200), opts({ original: chapter, candidates: readers }));
  assert.equal(res.reader, null);
});

test('the wrong host secret cannot identify anyone (marks cannot be forged by others)', () => {
  const leaked = mark(chapter, opts({ reader: readers[12] }));
  const res = identify(leaked, opts({ original: chapter, candidates: readers, secret: 'someone-elses-guess' }));
  assert.equal(res.reader, null);
});

test('each copy has its own fingerprint (private copies may differ per reader)', () => {
  const { hash } = require('../tools/lib/integrity');
  assert.notEqual(hash(Buffer.from(mark(chapter, opts({ reader: readers[0] })))), hash(Buffer.from(mark(chapter, opts({ reader: readers[1] })))));
});
