'use strict';
// E-books: tools/lib/epub.js turns a novel's chapters into an EPUB 3 file any e-reader opens.
// Set EPUBCHECK_JAR=/path/to/epubcheck.jar to also run the official W3C checker on the example books.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { buildEpub, epubFileName, crc32 } = require('../tools/lib/epub');
const { EX } = require('./helpers');

const vectors = require('./vectors/serial-markdown.json');

// ---------- reading the ZIP back ----------

function unzip(bytes) {
  const buf = Buffer.from(bytes);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'has an end-of-central-directory record');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const files = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50);
    const method = buf.readUInt16LE(at + 10);
    const crc = buf.readUInt32LE(at + 16);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const localNameLen = buf.readUInt16LE(local + 26);
    const localExtraLen = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + localNameLen + localExtraLen, local + 30 + localNameLen + localExtraLen + size);
    assert.equal(crc32(data), crc, `${name}: checksum matches`);
    files.push({ name, method, data, localExtraLen, offset: local });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}
const fileMap = (bytes) => Object.fromEntries(unzip(bytes).map((f) => [f.name, f.data.toString('utf8')]));

// A small well-formedness check: every tag closes in order, attributes are quoted, entities are known.
function assertWellFormed(xml, name) {
  const body = xml.replace(/^<\?xml[^?]*\?>\s*/, '').replace(/<!DOCTYPE html>\s*/, '');
  const stack = [];
  const re = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|<|&(?!(?:amp|lt|gt|quot|#\d+|#x[0-9a-fA-F]+);)/g;
  let m;
  while ((m = re.exec(body))) {
    assert.ok(m[2], `${name}: stray "${m[0]}" at ${m.index}: ${body.slice(Math.max(0, m.index - 40), m.index + 40)}`);
    if (m[4]) continue;
    if (m[1]) assert.equal(stack.pop(), m[2], `${name}: </${m[2]}> closes the wrong element`);
    else stack.push(m[2]);
  }
  assert.deepEqual(stack, [], `${name}: unclosed elements`);
}

const salt = path.join(EX, 'the-salt-lantern');
const book = (over = {}) => ({
  id: 'urn:uuid:5a1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f40',
  title: 'The Salt Lantern',
  subtitle: 'A Saltmere Story',
  language: 'en',
  authors: [{ name: 'Tamsin Vale' }],
  summary: 'A lighthouse that burns salt.',
  tags: ['fantasy', 'ghosts'],
  rights: '© 2026 Tamsin Vale',
  license: { id: 'CC-BY-4.0' },
  source: 'https://saltlantern.example/',
  modified: '2026-11-23T10:00:00+05:30',
  chapters: [
    { id: 'one', label: 'Chapter 1', title: 'The Bell', text: 'First *line*.\n\n* * *\n\nSecond.', published: '2026-11-01T00:00:00Z' },
    { id: 'two', label: 'Chapter 2', title: 'The Path', text: '> A letter\n>\n> Signed', published: '2026-11-08T00:00:00Z' },
  ],
  ...over,
});

// ---------- tests ----------

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('container rules: mimetype first, stored, no extra field; container.xml points at the package', () => {
  const files = unzip(buildEpub(book()));
  assert.equal(files[0].name, 'mimetype');
  assert.equal(files[0].offset, 0);
  assert.equal(files[0].method, 0);
  assert.equal(files[0].localExtraLen, 0);
  assert.equal(files[0].data.toString('ascii'), 'application/epub+zip');
  assert.ok(files.every((f) => f.method === 0));
  const map = fileMap(buildEpub(book()));
  assert.match(map['META-INF/container.xml'], /full-path="OEBPS\/package\.opf"/);
  assert.ok(map['OEBPS/package.opf']);
});

test('every manifest item exists, every spine item is in the manifest, nav and ncx are declared', () => {
  const map = fileMap(buildEpub(book()));
  const opf = map['OEBPS/package.opf'];
  const items = [...opf.matchAll(/<item id="([^"]+)" href="([^"]+)" media-type="([^"]+)"/g)];
  assert.ok(items.length >= 5);
  for (const [, , href] of items) assert.ok(map[`OEBPS/${href}`] !== undefined, `${href} is in the file`);
  const ids = new Set(items.map((i) => i[1]));
  for (const [, idref] of opf.matchAll(/<itemref idref="([^"]+)"/g)) assert.ok(ids.has(idref), `${idref} is declared`);
  assert.match(opf, /href="nav.xhtml" media-type="application\/xhtml\+xml" properties="nav"/);
  assert.match(opf, /<spine toc="ncx">/);
  assert.match(opf, /<meta property="dcterms:modified">2026-11-23T04:30:00Z<\/meta>/);
  assert.match(opf, /<dc:identifier id="book-id">urn:uuid:5a1e7a4e/);
  assert.match(opf, /<dc:creator id="a1">Tamsin Vale<\/dc:creator>/);
  assert.match(opf, /<dc:title id="t2">A Saltmere Story<\/dc:title>/);
  assert.match(opf, /<dc:subject>ghosts<\/dc:subject>/);
  // Nothing outside the manifest except the container files.
  const declared = new Set(items.map((i) => `OEBPS/${i[2]}`));
  for (const name of Object.keys(map)) assert.ok(declared.has(name) || ['mimetype', 'META-INF/container.xml', 'OEBPS/package.opf'].includes(name), `${name} is declared`);
});

test('every XML file is well formed', () => {
  for (const [name, text] of Object.entries(fileMap(buildEpub(book())))) {
    if (/\.(xhtml|opf|ncx|xml)$/.test(name)) assertWellFormed(text, name);
  }
});

test('chapter text becomes XHTML from the parsed structure: styles, scene breaks, set-apart blocks', () => {
  const map = fileMap(buildEpub(book()));
  const c1 = map['OEBPS/text/c001.xhtml'];
  assert.match(c1, /<p class="label">Chapter 1<\/p>\n<h1 id="h">The Bell<\/h1>/);
  assert.match(c1, /<p>First <em>line<\/em>.<\/p>\n<hr class="scene"\/>\n<p>Second.<\/p>/);
  assert.match(map['OEBPS/text/c002.xhtml'], /<blockquote><p>A letter<\/p>\n<p>Signed<\/p><\/blockquote>/);
  assert.match(map['OEBPS/nav.xhtml'], /<li><a href="text\/c001.xhtml">Chapter 1: The Bell<\/a><\/li>/);
  assert.match(map['OEBPS/toc.ncx'], /<navPoint id="n2" playOrder="2"><navLabel><text>Chapter 2: The Path<\/text>/);
});

test('every shared text vector gives well-formed XHTML', () => {
  const chapters = vectors.text.map((v, i) => ({ id: `v${i}`, title: v.name, text: v.input }));
  const map = fileMap(buildEpub(book({ chapters })));
  chapters.forEach((c, i) => assertWellFormed(map[`OEBPS/text/c${String(i + 1).padStart(3, '0')}.xhtml`], c.title));
});

test('hostile text stays text: no scripts, no event handlers, no outside pictures, no javascript: links', () => {
  const text = [
    '<script>alert(1)</script>',
    '',
    '<img src=x onerror="alert(1)">',
    '',
    '![x](https://evil.example/track.png)',
    '',
    '![y](javascript:alert(1))',
    '',
    '[click](javascript:alert(1)) & "quotes" \u0000\u0007 \uFFFF control characters',
  ].join('\n');
  const notes = [{ text: 'See [my page](javascript:alert(1)) and [the wiki](https://wiki.example/x).', position: 'after' }];
  const map = fileMap(buildEpub(book({ chapters: [{ id: 'h', title: '<b>Title</b>', text, notes }] })));
  const c = map['OEBPS/text/c001.xhtml'];
  assertWellFormed(c, 'hostile');
  assert.doesNotMatch(c, /<script|<img src=x|\sonerror="|<b>|href="javascript/);
  assert.match(c, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(c, /&lt;b&gt;Title&lt;\/b&gt;/);
  assert.match(c, /<a href="https:\/\/wiki.example\/x">the wiki<\/a>/);
  assert.doesNotMatch(c, /[\u0000\u0007\uFFFF]/);
  assert.doesNotMatch(c, /src="(https?:|javascript:|\/\/)/, "no picture loads from outside the book");
  assert.doesNotMatch(Object.keys(map).join(' '), /evil/);
});

test('author notes appear before or after the chapter, marked as the author\'s', () => {
  const notes = [{ text: 'Before we start…', position: 'before' }, { text: 'Thanks for **reading**!' }];
  const c = fileMap(buildEpub(book({ chapters: [{ id: 'n', title: 'T', text: 'Story.', notes }] })))['OEBPS/text/c001.xhtml'];
  const before = c.indexOf('Before we start');
  const story = c.indexOf('<p>Story.</p>');
  const after = c.indexOf('Thanks for <strong>reading</strong>!');
  assert.ok(before > 0 && before < story && story < after);
  assert.equal((c.match(/class="note"/g) || []).length, 2);
});

test('pictures: included when given, stored once when reused, alt text when missing or unsupported', () => {
  const png = { bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) };
  const chapters = [
    { id: 'a', title: 'A', text: '![A rabbit](images/rabbit.png)\n\n![Missing](images/gone.png)', images: { 'images/rabbit.png': png } },
    { id: 'b', title: 'B', text: '![The rabbit again](images/rabbit.png)\n\n![New format](pic.avif)', images: { 'images/rabbit.png': png, 'pic.avif': { bytes: Uint8Array.from([1]) } } },
  ];
  const bytes = buildEpub(book({ chapters }));
  const map = fileMap(bytes);
  assert.match(map['OEBPS/text/c001.xhtml'], /<img src="..\/images\/p001.png" alt="A rabbit"\/>/);
  assert.match(map['OEBPS/text/c001.xhtml'], /<p class="picture-missing">\[Picture: Missing\]<\/p>/);
  assert.match(map['OEBPS/text/c002.xhtml'], /<img src="..\/images\/p001.png" alt="The rabbit again"\/>/);
  assert.match(map['OEBPS/text/c002.xhtml'], /\[Picture: New format\]/);
  assert.equal(Object.keys(map).filter((n) => n.startsWith('OEBPS/images/')).length, 1);
  assert.match(map['OEBPS/package.opf'], /<item id="p001" href="images\/p001.png" media-type="image\/png"\/>/);
});

test('a cover becomes the first page and is marked as the cover image', () => {
  const svg = fs.readFileSync(path.join(salt, 'cover.svg'));
  const map = fileMap(buildEpub(book({ cover: { bytes: svg, alt: 'A lighthouse' } })));
  const opf = map['OEBPS/package.opf'];
  assert.match(opf, /href="images\/cover.svg" media-type="image\/svg\+xml" properties="cover-image"/);
  assert.match(opf, /<meta name="cover" content="cover-image"\/>/);
  assert.match(opf, /<spine toc="ncx">\n<itemref idref="cover"\/>\n<itemref idref="title"\/>/);
  assert.match(map['OEBPS/text/cover.xhtml'], /alt="A lighthouse"/);
  assert.match(map['OEBPS/nav.xhtml'], /epub:type="cover" href="text\/cover.xhtml"/);
});

test('volumes group their chapters in the contents', () => {
  const chapters = [
    { id: '1', title: 'One', text: 'a', volume: 'Book One' },
    { id: '2', title: 'Two', text: 'b', volume: 'Book One' },
    { id: '3', title: 'Three', text: 'c', volume: 'Book Two' },
  ];
  const nav = fileMap(buildEpub(book({ chapters })))['OEBPS/nav.xhtml'];
  assertWellFormed(nav, 'nav');
  assert.match(nav, /<li><a href="text\/c001.xhtml">Book One<\/a>\n<ol>\n<li><a href="text\/c001.xhtml">One<\/a><\/li>\n<li><a href="text\/c002.xhtml">Two<\/a><\/li>\n<\/ol><\/li>/);
  assert.match(nav, /<li><a href="text\/c003.xhtml">Book Two<\/a>/);
});

test('right-to-left novels turn pages the other way', () => {
  const map = fileMap(buildEpub(book({ language: 'ar', direction: 'rtl', title: 'الفانوس' })));
  assert.match(map['OEBPS/package.opf'], /page-progression-direction="rtl"/);
  assert.match(map['OEBPS/text/c001.xhtml'], /xml:lang="ar" lang="ar" dir="rtl"/);
});

test('the same book always gives the same bytes; a new modified time changes them', () => {
  const a = buildEpub(book());
  assert.deepEqual(buildEpub(book()), a);
  assert.notDeepEqual(buildEpub(book({ modified: '2026-12-01T00:00:00Z' })), a);
  const { modified, ...rest } = book();
  assert.match(fileMap(buildEpub(rest))['OEBPS/package.opf'], /dcterms:modified">2026-11-08T00:00:00Z</, 'defaults to the newest chapter');
});

test('it refuses a book without an id, a title or chapters', () => {
  assert.throws(() => buildEpub(book({ id: '' })), /id and title/);
  assert.throws(() => buildEpub(book({ title: '' })), /id and title/);
  assert.throws(() => buildEpub(book({ chapters: [] })), /at least one chapter/);
});

test('download names are safe', () => {
  assert.equal(epubFileName("The Cartographer's Fox"), 'The-Cartographer-s-Fox.epub');
  assert.equal(epubFileName('Ève / ../../etc'), 'Eve-etc.epub');
  assert.equal(epubFileName('नमक की लालटेन'), 'नमक-की-लालटेन.epub'.normalize('NFKD'));
  assert.equal(epubFileName(''), 'novel.epub');
  assert.equal(epubFileName('***'), 'novel.epub');
});

test('the example novel builds, and passes EPUBCheck when EPUBCHECK_JAR is set', (t) => {
  const novel = JSON.parse(fs.readFileSync(path.join(salt, 'novel.json'), 'utf8'));
  const chapters = novel.entries
    .filter((e) => e.type !== 'notice' && e.content)
    .map((e) => ({ id: e.id, title: e.title, label: e.label || `Chapter ${e.number}`, published: e.published, notes: e.extras && e.extras.notes, text: fs.readFileSync(path.join(salt, e.content), 'utf8') }));
  const bytes = buildEpub({ ...novel, source: novel.page, chapters, cover: { bytes: fs.readFileSync(path.join(salt, novel.cover)), alt: novel.cover_alt } });
  for (const [name, text] of Object.entries(fileMap(bytes))) if (/\.(xhtml|opf|ncx|xml)$/.test(name)) assertWellFormed(text, name);
  if (!process.env.EPUBCHECK_JAR) return t.skip('set EPUBCHECK_JAR to run the W3C checker');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'epub-')), 'salt.epub');
  fs.writeFileSync(file, bytes);
  const out = execFileSync('java', ['-jar', process.env.EPUBCHECK_JAR, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  assert.match(out, /0 fatals \/ 0 errors \/ 0 warnings/);
});
