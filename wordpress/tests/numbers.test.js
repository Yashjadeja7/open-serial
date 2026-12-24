'use strict';
// Which number a post gets as a chapter, and what is left of its title.
const test = require('node:test');
const assert = require('node:assert/strict');
const { php, hasPhp } = require('./helpers');

const skip = hasPhp ? false : 'PHP is not installed';
const upTo = (n, from = 1) => Array.from({ length: n }, (_, i) => [`Chapter ${from + i}: Something`]);

// [what it is about, posts as [title, number it already has, side story?], the numbers the others get, names in front of titles]
const NUMBERS = [
  ['titles without numbers are counted', [['The Bell'], ['The Marsh'], ['Home']], [1, 2, 3]],
  ['titles that say their number', [['Chapter 1: The Bell'], ['Ch. 2 - The Marsh'], ['3. Home'], ['Episode 4']], [1, 2, 3, 4]],
  ['a story that starts at 200', upTo(3, 200), [200, 201, 202]],
  ['the novel in front', [['My Novel – Chapter 7'], ['my novel, chapter 8: X']], [7, 8], ['My Novel']],
  ['a prologue is before chapter 1', [['Prologue'], ['Chapter 1'], ['Chapter 2'], ['Epilogue']], [0, 1, 2, 2.5]],
  ['a prologue all alone', [['Prologue']], [0]],
  ['an interlude moves nobody', [['Chapter 1'], ['Interlude: Rain'], ['Chapter 2']], [1, 1.5, 2]],
  ['a post without a number among posts with one', [['Chapter 1'], ['Chapter 2'], ['A short walk'], ['Another walk'], ['Chapter 3']], [1, 2, 2.5, 2.6, 3]],
  ['many of them', [['Chapter 1'], ...Array.from({ length: 12 }, () => ['A walk']), ['Chapter 2']], [1, 1.5, 1.6, 1.7, 1.8, 1.9, 1.91, 1.92, 1.93, 1.94, 1.95, 1.96, 1.97, 2]],
  ['one that fills a gap', [['Chapter 2'], ['The Duel'], ['Chapter 4']], [2, 3, 4]],
  ['an author who stops writing the number', [['Chapter 1'], ['Chapter 2'], ['The Bell'], ['The Marsh'], ['Home'], ['Rain']], [1, 2, 2.5, 2.6, 3, 4]],
  ['and goes on without it', [['Chapter 2: X', 2], ['The Bell', 2.5], ['The Marsh', 2.6], ['Home']], [3]],
  ['a side story moves nobody', [['The Bell'], ['Pell’s day', null, true], ['The Marsh']], [1, 1.5, 2]],
  ['a second volume that starts at 1 again', [...upTo(12), ...upTo(15)], Array.from({ length: 27 }, (_, i) => i + 1)],
  ['a mistyped number', [['Chapter 1'], ['Chapter 2'], ['Chapter 30'], ['Chapter 4'], ['Chapter 5']], [1, 2, 3, 4, 5]],
  ['the same number twice', [['Chapter 1'], ['Chapter 2'], ['Chapter 2'], ['Chapter 4']], [1, 2, 3, 4]],
  ['two parts of one chapter', [['Chapter 1'], ['Chapter 1 Part 2'], ['Chapter 2']], [1, 1.5, 2]],
  ['decimals', [['Chapter 1'], ['Chapter 1.5'], ['Chapter 2']], [1, 1.5, 2]],
  ['Japanese and Chinese', [['第1話　始まり'], ['第2章：雨']], [1, 2]],
  ['the next chapter counts on', [['The Bell', 1], ['The Marsh', 2], ['Home']], [3]],
  ['the next one of a second volume', [['Chapter 12', 12], ['Chapter 1', 13], ['Chapter 2']], [14]],
  ['a forgotten chapter goes in between', [['The Bell', 1], ['The Gate'], ['The Marsh', 2]], [1.5]],
  ['a forgotten chapter takes a number that is free', [['Chapter 1', 1], ['Chapter 2'], ['Chapter 3', 3]], [2]],
  ['a jump nobody means', [['Chapter 9', 9], ['Chapter 100']], [10]],
  ['numbers the author turned round', [['A', 5], ['B'], ['C', 2]], [6]],
];
for (const [name, posts, numbers, names] of NUMBERS) test(`numbers: ${name}`, { skip }, () => assert.deepEqual(php([{ assign: posts, names }])[0], numbers));

const TITLES = [
  ['Chapter 12: The Bell', 12, 'The Bell', ''],
  ['Chapter 12 The Bell', 12, 'The Bell', ''],
  ['Chapter 12', 12, 'Chapter 12', ''],
  ['Chapter 12: The Bell', 32, 'Chapter 12: The Bell', ''], // it isn't chapter 12, so its title stays whole
  ['Chapter 12-13: The Bell', 12, 'Chapter 12-13: The Bell', ''],
  ['My Novel | Chapter 3 – Rain', 3, 'Rain', ''],
  ['My Novelty', 3, 'My Novelty', ''],
  ['Prologue: The Fall', 0, 'The Fall', 'Prologue'],
  ['Prologue', 0, 'Prologue', 'Prologue'],
  ['Эпилог', 9, 'Эпилог', 'Эпилог'],
  ['12 Angry Men', 12, '12 Angry Men', ''],
  ['1984', 5, '1984', ''],
  ['Charming', 5, 'Charming', ''],
];
test('titles: what apps show under “Chapter 12”', { skip }, () => {
  const got = php(TITLES.map(([title, number]) => ({ heading: [title, number], names: ['My Novel'] })));
  assert.deepEqual(got, TITLES.map(([, , title, label]) => ({ title, label })));
});

test('numbers: five thousand posts at once', { skip }, () => {
  const start = Date.now();
  assert.equal(php([{ assign: upTo(5000) }])[0].at(-1), 5000);
  assert.ok(Date.now() - start < 3000);
  assert.equal(php([{ assign: Array.from({ length: 5000 }, () => ['Rain']) }])[0].at(-1), 5000);
});
