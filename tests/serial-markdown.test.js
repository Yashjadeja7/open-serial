'use strict';
// Serial Markdown: every rule in spec/2-text.md, as input -> expected HTML.
const test = require('node:test');
const assert = require('node:assert/strict');
const md = require('../tools/lib/serial-markdown');

const html = (s) => md.render(md.parse(s));
const note = (s) => md.render(md.parseNote(s));

// The cases live in tests/vectors/serial-markdown.json so apps in any language can reuse them.
const VECTORS = require("./vectors/serial-markdown.json");
for (const c of VECTORS.text) test(`text: ${c.name}`, () => assert.equal(html(c.input), c.html));
for (const c of VECTORS.words) test(`words: ${c.name}`, () => assert.equal(md.stats(c.text).words, c.words));
for (const c of VECTORS.notes) test(`notes: ${c.name}`, () => assert.equal(note(c.input), c.html));

test('text: nesting deeper than 5 levels shows the extra markers as text', () => {
  const out = html('*1 **2 ++3 *4 **5 ++6++ 5** 4* 3++ 2** 1*');
  const maxDepth = (s) => { let d = 0, m = 0; for (const t of s.match(/<\/?(em|strong|u)>/g)) { d += t[1] === '/' ? -1 : 1; m = Math.max(m, d); } return m; };
  assert.ok(maxDepth(out) <= md.MAX_NESTING, out);
  assert.ok(out.includes('*') || out.includes('+'), 'some markers shown as text');
});

test('text: only the first 1,000 style markers in a paragraph count', () => {
  const out = html('*a* '.repeat(600));
  assert.equal((out.match(/<em>/g) || []).length, 500);
  assert.ok(out.endsWith('*a* </p>') || out.includes('*a*'));
});

test('stats: scenes, paragraphs and words', () => {
  assert.deepEqual(md.stats('One two.\n\n* * *\n\n# Head\n\nThree four five.\n\n* * *\n\n> Six'), { scenes: 3, paragraphs: 4, words: 7 });
  assert.equal(md.stats('').scenes, 1);
  assert.equal(md.stats('* * *\n\n* * *').scenes, 1);
});

const lintCodes = (s) => md.lint(s).map((p) => `${p.level}:${p.message.split(' ').slice(0, 3).join(' ')}`);
const LINT = [
  ['front-matter is an error', '---\ntitle: x\n---\nText', 'error'],
  ['*** as a scene break is untidy, not wrong', 'A\n\n***\n\nB', 'warning'],
  ['--- as a scene break is untidy, not wrong', 'A\n\n---\n\nB', 'warning'],
  ['image with full address is an error', '![x](https://e.example/a.png)', 'error'],
  ['image without alt is an error', '![](a.png)', 'error'],
  ['HTML is a warning', 'a <i>b</i>', 'warning'],
  ['link is a warning', '[a](https://b.example)', 'warning'],
  ['list is a warning', '- item', 'warning'],
  ['#### is a warning', '#### deep', 'warning'],
  ['unmatched marker is a warning', '**open', 'warning'],
  ['invisible characters are a warning', 'a\u200bb', 'warning'],
  ['scene break at start is a warning', '* * *\n\nA', 'warning'],
  ['scene break at end is a warning', 'A\n\n* * *', 'warning'],
  ['unusual image type is a warning', '![x](a.bmp)', 'warning'],
];
for (const [name, input, level] of LINT) {
  test(`lint: ${name}`, () => {
    const found = md.lint(input);
    assert.ok(found.some((p) => p.level === level), `expected a ${level}, got ${JSON.stringify(lintCodes(input))}`);
  });
}
test('lint: clean text has no problems', () => {
  assert.deepEqual(md.lint('Hello *there*.\n\n* * *\n\n> A letter.\n\n![A bell](bell.png)'), []);
});
