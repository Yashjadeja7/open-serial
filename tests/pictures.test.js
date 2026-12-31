'use strict';
// Comics (a draft: spec/drafts.md D10): the picture list, its checks, and a seal that covers the pictures.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { validate } = require('../tools/lib/schemas');
const { picturesOf, wordsOf, pageDirection, sheetsOf } = require('../tools/lib/pictures');
const { checkPictures } = require('../tools/lib/picture-rules');
const { exampleKey } = require('../tools/lib/integrity');
const { validateFolder } = require('../tools/validate');
const { seal } = require('../tools/seal');
const { EX, readJson, clone, codes } = require('./helpers');
const vectors = require('./vectors/pictures.json');
const pages = require('./vectors/comic-pages.json');

const COMIC = 'tamsin-vale/star-that-slipped/';
const LIST = 'chapters/001.pictures.json';
const now = '2027-01-01T00:00:00Z';

for (const c of vectors.cases) {
  test(`pictures of a chapter: ${c.name}`, () => {
    const got = picturesOf(c.text, c.chapter, c.list, c.listAddress);
    assert.deepEqual(got, c.expect);
    assert.deepEqual(got.map(wordsOf), c.say);
  });
}

for (const c of pages.cases) test(`pages side by side: ${c.name}`, () => assert.deepEqual(sheetsOf(c.items, c.direction), c.expect));

test('which way the pages turn', () => {
  for (const c of pages.directions) assert.equal(pageDirection(c.novel), c.expect, JSON.stringify(c.novel));
});

test('the example with pages: English text, pages from right to left, one drawing over two pages', () => {
  const at = 'tamsin-vale/soot-borrows-an-umbrella/';
  const novel = readJson(at + 'novel.json');
  assert.deepEqual([novel.layout, novel.language, novel.direction, pageDirection(novel)], ['pages', 'en', undefined, 'rtl']);
  const text = fs.readFileSync(path.join(EX, at, 'chapters/001.md'), 'utf8');
  const pictures = picturesOf(text, novel.self.replace('novel.json', 'chapters/001.md'), readJson(at + LIST), novel.self.replace('novel.json', LIST));
  assert.deepEqual(sheetsOf(pictures, pageDirection(novel)), [[0], [1, 2], [3], [4, 5]]);
  const { results, signed } = validateFolder(path.join(EX, 'tamsin-vale'), { now });
  assert.deepEqual(results.find((r) => r.file === 'soot-borrows-an-umbrella/novel.json').problems, []);
  assert.equal(signed.length, 2);
});

test('new words for the direction and for a page are warnings, not errors', () => {
  const novel = { self: 'https://a.example/novel.json', layout: 'pages', page_direction: 'upwards', entries: [{ id: 'a', access: 'free', content: 'a.md', pictures: { url: 'a.pictures.json' } }] };
  const list = { spec: '1.0', kind: 'pictures', items: [{ url: '1.webp', width: 800, height: 5000, page: 'middle', transcript: [] }] };
  assert.deepEqual(validate(list, 'pictures'), []);
  const said = checkPictures(novel, { texts: new Map([['https://a.example/a.md', '![A](1.webp)\n']]), lists: new Map([['https://a.example/a.pictures.json', { list, bytes: Buffer.from('x') }]]) });
  assert.deepEqual(said.map((p) => p.code), ['W_UNKNOWN_VALUE', 'W_PICTURE_SIZE', 'W_UNKNOWN_VALUE']);
  assert.match(said[1].message, /Make it smaller/);
});

// A copy of the author's folder, changed by a test, and what the validator says about the comic then.
function changed(t, change, { reseal = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openserial-comic-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(EX, 'tamsin-vale'), dir, { recursive: true });
  const at = (f) => path.join(dir, 'star-that-slipped', f);
  const edit = (f, fn) => { const d = JSON.parse(fs.readFileSync(at(f), 'utf8')); fn(d); fs.writeFileSync(at(f), JSON.stringify(d, null, 2) + '\n'); };
  change({ at, edit });
  if (reseal) seal(at('novel.json'), { key: exampleKey() });
  const { results, signed } = validateFolder(dir, { now });
  return { problems: results.find((r) => r.file === 'star-that-slipped/novel.json').problems, signed, at };
}

test('the example comic has no errors, no warnings, and a seal that fits', (t) => {
  const { problems, signed } = changed(t, () => {});
  assert.deepEqual(problems, []);
  assert.equal(signed.length, 2);
});

test('the sizes in the example are the real ones, so nothing jumps', () => {
  for (const item of readJson(COMIC + LIST).items) {
    const b = fs.readFileSync(path.join(EX, COMIC, 'chapters', item.url));
    assert.equal(b.toString('latin1', 12, 16), 'VP8L', item.url); // WebP, exact pixels: 14 bits each for width and height
    const bits = b.readUInt32LE(21);
    assert.deepEqual([(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1], [item.width, item.height], item.url);
  }
});

test('without the new fields it is the same novel, so older apps open it', () => {
  const n = readJson(COMIC + 'novel.json');
  assert.equal(n.kind, 'novel');
  delete n.layout;
  delete n.entries[0].pictures;
  assert.deepEqual(validate(n), []);
  const text = fs.readFileSync(path.join(EX, COMIC, n.entries[0].content), 'utf8');
  assert.equal(picturesOf(text, new URL(n.entries[0].content, n.self).href).filter((p) => p.alt).length, 8);
});

// ---------- the seal ----------

test('one swapped picture is noticed', (t) => {
  const { problems } = changed(t, ({ at }) => fs.copyFileSync(at('chapters/001/04.webp'), at('chapters/001/05.webp')));
  assert.ok(problems.some((p) => p.code === 'E_HASH_MISMATCH' && p.message.includes('05.webp')));
});

test('a changed line of the transcript is noticed', (t) => {
  const { problems } = changed(t, ({ edit }) => edit(LIST, (l) => (l.items[4].transcript[1].text = 'Ooh. A friend?')));
  assert.ok(problems.some((p) => p.code === 'E_HASH_MISMATCH' && p.message.includes('picture list')));
});

test('swapping a picture together with its fingerprint is noticed too', (t) => {
  const { problems } = changed(t, ({ at, edit }) => {
    fs.copyFileSync(at('chapters/001/04.webp'), at('chapters/001/05.webp'));
    edit(LIST, (l) => (l.items[4].hash = l.items[3].hash));
  });
  assert.ok(codes(problems).includes('E_HASH_MISMATCH'));
});

test('sealing again after an edit fills in every fingerprint, the size and a later date', (t) => {
  const before = readJson(COMIC + 'novel.json');
  const { problems, signed, at } = changed(t, ({ at: f, edit }) => {
    fs.copyFileSync(f('chapters/001/04.webp'), f('chapters/001/05.webp'));
    edit(LIST, (l) => l.items.forEach((i) => delete i.hash));
    edit('novel.json', (n) => { delete n.entries[0].pictures.hash; delete n.entries[0].pictures.size; });
  }, { reseal: true });
  assert.deepEqual(problems, []);
  assert.equal(signed.length, 2);
  const after = JSON.parse(fs.readFileSync(at('novel.json'), 'utf8'));
  assert.ok(Date.parse(after.updated) > Date.parse(before.updated));
  assert.notEqual(after.entries[0].pictures.size, before.entries[0].pictures.size);
});

test('sealing twice changes nothing but the seal', (t) => {
  const { at } = changed(t, () => {}, { reseal: true });
  for (const f of ['novel.json', LIST]) assert.equal(fs.readFileSync(at(f), 'utf8'), fs.readFileSync(path.join(EX, COMIC, f), 'utf8'), f);
});

// ---------- the checks ----------

const ADDRESS = 'https://tamsinvale.example/star-that-slipped/';
const check = (change, opts = {}) => {
  const novel = clone(readJson(COMIC + 'novel.json'));
  const list = clone(readJson(COMIC + LIST));
  const texts = new Map([[ADDRESS + 'chapters/001.md', fs.readFileSync(path.join(EX, COMIC, 'chapters/001.md'), 'utf8')]]);
  delete novel.entries[0].pictures.hash; // each test changes the list
  change({ novel, list, texts, entry: novel.entries[0] });
  return codes(checkPictures(novel, { texts, lists: new Map([[ADDRESS + LIST, { list, bytes: Buffer.from('') }]]), ...opts }));
};

const CHECKS = [
  ['nothing wrong', () => {}, []],
  ['a layout from a later version', ({ novel }) => (novel.layout = 'spiral'), ['W_UNKNOWN_VALUE']],
  ['a comic without a picture list', ({ entry }) => delete entry.pictures, ['W_NO_PICTURE_LIST']],
  ['a novel with pictures and no list, as always', ({ novel, entry }) => { delete novel.layout; delete entry.pictures; }, []],
  ['a novel may have a picture list without being a comic', ({ novel, list }) => { delete novel.layout; delete list.items[0].transcript; }, []],
  ['a chapter of a comic that is only text', ({ entry, texts }) => { delete entry.pictures; texts.set(ADDRESS + 'chapters/001.md', 'A letter to my readers.\n'); }, []],
  ['a picture list on another host', ({ entry }) => (entry.pictures.url = 'https://elsewhere.example/1.json'), ['E_PICTURES_ORIGIN']],
  ['a picture list by its full address on the same host', ({ entry }) => (entry.pictures.url = ADDRESS + LIST), []],
  ['a picture list in another author\'s folder of a shared host', ({ novel, entry, texts }) => { novel.self = 'https://host.example/@rhea/novel.json'; entry.pictures.url = '/@someone/1.json'; texts.clear(); }, ['E_PICTURES_ORIGIN']],
  ['a picture listed twice', ({ list }) => list.items.push(clone(list.items[0])), ['E_DUP_PICTURE']],
  ['a picture missing from the list', ({ list }) => list.items.pop(), ['W_PICTURE_UNLISTED']],
  ['a picture nobody sees', ({ list }) => list.items.push({ ...clone(list.items[0]), url: '001/99.webp' }), ['W_PICTURE_UNUSED']],
  ['a webtoon that was never cut', ({ list }) => (list.items[0].height = 20000), ['W_PICTURE_SIZE']],
  ['no words written down for one picture', ({ list }) => delete list.items[3].transcript, ['W_NO_TRANSCRIPT']],
];
for (const [name, change, expected] of CHECKS) test(`comic: ${name}`, () => assert.deepEqual(check(change), expected));

test('a picture over 2 MB, and a "size" that is wrong', () => {
  assert.deepEqual([...new Set(check(() => {}, { bytesAt: () => Buffer.alloc(2 * 1024 * 1024 + 1) }))].sort(), ['E_HASH_MISMATCH', 'W_PICTURES_TOTAL', 'W_PICTURE_SIZE']);
});

test('a sealed comic needs the fingerprint of the list and of every picture', () => {
  assert.deepEqual(check(() => {}, { signed: true }), ['E_SIGNED_NO_HASH']);
  assert.deepEqual(check(({ list, entry }) => { entry.pictures.hash = require('../tools/lib/integrity').hash(''); delete list.items[2].hash; }, { signed: true }), ['E_SIGNED_NO_HASH']);
});

test('chapters in an archive are checked too, from the archive\'s own address', () => {
  const novel = clone(readJson(COMIC + 'novel.json'));
  const entry = { ...novel.entries.pop(), content: '001.md', pictures: { url: '001.pictures.json' } };
  const list = clone(readJson(COMIC + LIST));
  list.items.pop();
  const texts = new Map([[ADDRESS + 'chapters/001.md', fs.readFileSync(path.join(EX, COMIC, 'chapters/001.md'), 'utf8')]]);
  const archives = new Map([[ADDRESS + 'chapters/old.json', { entries: [entry] }]]);
  assert.deepEqual(codes(checkPictures(novel, { archives, texts, lists: new Map([[ADDRESS + LIST, { list, bytes: Buffer.from('') }]]) })), ['W_PICTURE_UNLISTED']);
});

// ---------- the schemas ----------

const novel = () => clone(readJson(COMIC + 'novel.json'));
const list = () => clone(readJson(COMIC + LIST));
const lock = (n) => { const e = n.entries[0]; e.access = 'locked'; e.price = [{ amount: 1, currency: 'USD' }]; delete e.content; delete e.content_hash; };
const SCHEMA = [
  ['a layout from a later version', novel, (n) => (n.layout = 'spiral'), true],
  ['pictures without a url', novel, (n) => delete n.entries[0].pictures.url, false],
  ['a locked chapter without its picture list', novel, (n) => { lock(n); delete n.entries[0].pictures; }, true],
  ['a locked chapter with its picture list in the public file', novel, lock, false],
  ['a planned chapter', novel, (n) => (n.upcoming = [{ published: '2027-02-01T12:00:00Z' }]), true],
  ['a planned chapter with its picture list', novel, (n) => (n.upcoming = [{ published: '2027-02-01T12:00:00Z', pictures: { url: '2.json' } }]), false],
  ['a private copy with the picture list of a bought chapter', () => ({ spec: '1.0', kind: 'novel', private: true, self: `${ADDRESS}r/abc/novel.json`, public: `${ADDRESS}novel.json`, entries: [{ id: 'two', access: 'locked', owned: true, content: '2.md', pictures: { url: '2.pictures.json' } }] }), () => {}, true],
  ['a list without fingerprints, as in a private copy', list, (l) => l.items.forEach((i) => delete i.hash), true],
  ['an empty list', list, (l) => (l.items = []), false],
  ['a picture without its height', list, (l) => delete l.items[0].height, false],
  ['a height in words', list, (l) => (l.items[0].height = '1280px'), false],
  ['a height of nothing', list, (l) => (l.items[0].height = 0), false],
  ['a backslash in a link', list, (l) => (l.items[0].url = '001\\01.webp'), false],
  ['an empty transcript', list, (l) => (l.items[0].transcript = []), true],
  ['an empty line in a transcript', list, (l) => (l.items[0].transcript = [{ who: 'Pim', text: '' }]), false],
  ['a field from a later version', list, (l) => (l.items[0].panels = [[0, 0, 800, 600]]), true],
];
for (const [name, load, change, ok] of SCHEMA) {
  test(`comic schema: ${name} is ${ok ? 'fine' : 'refused'}`, () => {
    const d = load();
    change(d);
    assert.equal(validate(d).length === 0, ok, validate(d).join('\n'));
  });
}

test('the reason a locked picture list is refused is said in plain words', () => {
  const n = novel();
  lock(n);
  assert.ok(validate(n).some((m) => /locked, so this public file must not link to its picture list/.test(m)));
});
