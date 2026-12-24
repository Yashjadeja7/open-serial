'use strict';
// Rules that span several fields or files (tools/lib/rules.js). Each test breaks one rule on purpose.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const rules = require('../tools/lib/rules');
const { validateFolder } = require('../tools/validate');
const { EX, readJson, clone, codes, saltLantern } = require('./helpers');

function check(change, opts = {}) {
  const s = saltLantern();
  change(s);
  return codes(rules.checkNovel(s.novel, { archives: s.archives, texts: s.texts, ...opts }).problems);
}
const entry = (n, id) => n.entries.find((e) => e.id === id);

test('the example novel has no problems', () => assert.deepEqual(check(() => {}), []));

const CASES = [
  ['E_DUP_ID', 'same id in main file and archive', (s) => (s.novel.entries[0].id = 'low-tide')],
  ['W_DUP_NUMBER', 'two chapters share a number', (s) => (s.novel.entries[0].number = 2)],
  ['E_ARCHIVE_COUNT', 'archive count is wrong', (s) => (s.novel.archives[0].count = 3)],
  ['E_ARCHIVE_RANGE', 'archive range is wrong', (s) => (s.novel.archives[0].to = 5)],
  ['E_ARCHIVE_NOVEL', 'archive belongs to another novel', (s) => (s.archive.novel = 'https://other.example/novel.json')],
  ['E_TOTAL_ENTRIES', 'total_entries is wrong', (s) => (s.novel.total_entries = 99)],
  ['E_UNKNOWN_VOLUME', 'entry uses a volume that does not exist', (s) => (s.novel.entries[0].volume = 'part-nine')],
  ['W_FREE_ON_BEFORE_PUBLISHED', 'locked chapter turns free before release', (s) => (entry(s.novel, 'drowned-bell').free_on = '2026-11-01T00:00:00Z')],
  ['W_UPDATED_BEFORE_PUBLISHED', 'edited before it was published', (s) => (s.novel.entries[0].updated = '2020-01-01T00:00:00Z')],
  ['W_REVISION_NO_DATE', 'revision 2 without an updated date', (s) => delete s.novel.entries[0].updated],
  ['E_DUP_CURRENCY', 'price lists INR twice', (s) => entry(s.novel, 'drowned-bell').price.push({ amount: 5, currency: 'INR' })],
  ['E_MOOD_SCENE', 'mood for a scene that does not exist', (s) => (s.archive.entries[1].extras.moods[0].scene = 9)],
  ['E_TEXT', 'chapter text breaks a writing rule', (s) => s.texts.set('https://saltlantern.example/chapters/003-what-ilse-kept.md', '![no such place](https://elsewhere.example/a.png)')],
  ['W_TEXT_TOO_BIG', 'chapter text over 1 MB', (s) => s.texts.set('https://saltlantern.example/chapters/003-what-ilse-kept.md', 'word '.repeat(220000))],
  ['W_NOTE_MARKUP', 'author note with an unmatched marker', (s) => (s.novel.entries[0].extras.notes[0].text = '**oops')],
  ['E_DUP_OFFER', 'two offers with one id', (s) => s.novel.offers.push(clone(s.novel.offers.find((o) => o.id === 'privilege')))],
  ['E_UNKNOWN_OFFER_ENTRY', 'bundle includes a missing chapter', (s) => { delete s.novel.offers.find((o) => o.id === 'part-one-bundle').volume; s.novel.offers.find((o) => o.id === 'part-one-bundle').entries = ['nope']; }],
  ['E_UNKNOWN_OFFER_VOLUME', 'bundle for a missing volume', (s) => (s.novel.offers.find((o) => o.id === 'part-one-bundle').volume = 'part-two')],
  ['E_NO_CONNECT', 'locked chapters but no sign-in/unlock addresses', (s) => delete s.novel.connect],
  ['W_COMMENTS_NO_CONNECT', 'comments API but no way to sign in to post', (s) => { delete s.novel.connect; }],
  ['E_LOCKED_UNREACHABLE', 'locked chapter nobody can buy', (s) => { delete s.novel.entries.find((e) => e.id === 'drowned-bell').price; s.novel.offers = s.novel.offers.filter((o) => o.type === 'tip'); }],
  ['W_UNKNOWN_VALUE', 'a typo in an open value', (s) => (s.novel.status = 'ongoign')],
  ['E_MOVED_TO_SELF', 'moved_to points at itself', (s) => (s.novel.moved_to = s.novel.self)],
  ['E_TRANSLATION_SELF', 'translation points at itself', (s) => (s.novel.translations[0].url = s.novel.self)],
  ['W_TRANSLATION_SAME_LANGUAGE', 'translation in the same language', (s) => (s.novel.translations[0].language = 'en')],
  ['E_RELATED_SELF', 'related novel points at itself', (s) => (s.novel.related[0].url = s.novel.self)],
];

for (const [code, name, change] of CASES) {
  test(`rule ${code}: ${name}`, () => assert.ok(check(change).includes(code), `expected ${code}, got ${JSON.stringify(check(change))}`));
}

test('rule E_ARCHIVE_MISSING: archive listed but missing (when archives are required)', () => {
  const s = saltLantern();
  const res = rules.checkNovel(s.novel, { archives: new Map(), requireArchives: true });
  assert.ok(codes(res.problems).includes('E_ARCHIVE_MISSING'));
});

test('rule E_SCHEDULED_LEAK: scheduled chapter text already public', () => {
  assert.ok(check(() => {}, { now: '2026-11-16T00:00:00Z' }).includes('E_SCHEDULED_LEAK'));
  assert.ok(!check(() => {}, { now: '2026-12-01T00:00:00Z' }).includes('E_SCHEDULED_LEAK'));
});

test('rule E_SCHEDULED_LEAK does not apply to private copies (privilege readers read early)', () => {
  const p = readJson('the-salt-lantern/private/novel.reader-copy.json');
  assert.ok(!codes(rules.checkNovel(p, { now: '2026-11-01T00:00:00Z' }).problems).includes('E_SCHEDULED_LEAK'));
});

test('rule W_MAIN_TOO_BIG: too many entries in the main file', () => {
  const s = saltLantern();
  const base = s.novel.entries[0];
  s.novel.entries = Array.from({ length: rules.MAIN_FILE_ENTRY_LIMIT + 1 }, (_, i) => ({ ...base, id: 'c' + i, number: 100 + i, extras: undefined }));
  delete s.novel.total_entries;
  assert.ok(codes(rules.checkNovel(s.novel, { archives: s.archives }).problems).includes('W_MAIN_TOO_BIG'));
});

test('rule E_PUBLIC_IS_SELF in private copies', () => {
  const p = clone(readJson('the-salt-lantern/private/novel.reader-copy.json'));
  p.public = p.self;
  assert.ok(codes(rules.checkNovel(p).problems).includes('E_PUBLIC_IS_SELF'));
});

test('glossary rules', () => {
  const s = saltLantern();
  const ids = rules.checkNovel(s.novel, { archives: s.archives }).ids;
  const g = clone(readJson('the-salt-lantern/glossary.json'));
  assert.deepEqual(rules.checkGlossary(g, ids), []);
  g.terms[0].first_appears = 'chapter-999';
  g.terms[1].id = g.terms[2].id;
  const c = codes(rules.checkGlossary(g, ids));
  assert.ok(c.includes('E_GLOSSARY_ENTRY'));
  assert.ok(c.includes('E_DUP_TERM'));
});

const privateCheck = (change) => {
  const s = saltLantern();
  const pubIds = rules.checkNovel(s.novel, { archives: s.archives }).ids;
  const p = clone(readJson('the-salt-lantern/private/novel.reader-copy.json'));
  change(p);
  return codes(rules.checkPrivateCopy(s.novel, pubIds, p, p.entries));
};

test('private copy (overlay): the example is clean', () => assert.deepEqual(privateCheck(() => {}), []));

test('private copy must point back to its public copy', () => {
  assert.ok(privateCheck((p) => (p.public = 'https://elsewhere.example/novel.json')).includes('E_PRIVATE_PUBLIC_MISMATCH'));
});

test('a fake personal link on another host is caught (hijack protection)', () => {
  assert.ok(privateCheck((p) => (p.self = 'https://attacker.example/r/abc/novel.json')).includes('E_PRIVATE_ORIGIN'));
});

test('private copy can only add drafts, not invent chapters', () => {
  assert.ok(privateCheck((p) => p.entries.push({ ...p.entries[0], id: 'invented' })).includes('E_PRIVATE_UNKNOWN_ENTRY'));
  assert.ok(!privateCheck((p) => p.entries.push({ ...p.entries[0], id: 'beta-5', draft: true })).includes('E_PRIVATE_UNKNOWN_ENTRY'));
});

test('private copy may keep an owned entry the author removed, marked "removed" (monetization 6.9)', () => {
  const removed = (p) => p.entries.push({ ...p.entries[0], id: 'cut-chapter', number: 3.5, removed: true });
  assert.ok(!privateCheck(removed).includes('E_PRIVATE_UNKNOWN_ENTRY'));
  assert.ok(privateCheck((p) => p.entries.push({ ...p.entries[0], id: 'cut-chapter', removed: 'yes' })).includes('E_PRIVATE_UNKNOWN_ENTRY'));
});

test('payment and community details in a private copy are ignored (taken from the public copy)', () => {
  assert.ok(privateCheck((p) => (p.connect = { page: 'https://attacker.example/pay', token: 'https://attacker.example/t' })).includes('W_PRIVATE_IGNORED_FIELD'));
});

test('reader subscription must name an offer the public copy lists', () => {
  assert.ok(privateCheck((p) => (p.reader.subscription.offer = 'gold')).includes('E_UNKNOWN_SUBSCRIPTION_OFFER'));
});

test('author profile: verified only when both sides point at each other', () => {
  const author = clone(readJson('tamsin-vale/author.json'));
  const novels = new Map([
    ['https://saltlantern.example/novel.json', readJson('the-salt-lantern/novel.json')],
    ['https://tamsinvale.example/glass-orchard/novel.json', readJson('tamsin-vale/glass-orchard/novel.json')],
  ]);
  assert.equal(rules.checkAuthorLinks(author, novels).verified.length, 2);
  const impostor = clone(readJson('tamsin-vale/glass-orchard/novel.json'));
  impostor.authors[0].profile = 'https://someone-else.example/author.json';
  novels.set('https://tamsinvale.example/glass-orchard/novel.json', impostor);
  const res = rules.checkAuthorLinks(author, novels);
  assert.equal(res.verified.length, 1);
  assert.ok(codes(res.problems).includes('W_NOVEL_NOT_CLAIMING'));
});

test('author profile: a novel that claims an author who does not list it is not verified', () => {
  const author = clone(readJson('tamsin-vale/author.json'));
  author.novels = author.novels.filter((u) => !u.includes('glass-orchard'));
  author.series = [];
  const novels = new Map([['https://tamsinvale.example/glass-orchard/novel.json', readJson('tamsin-vale/glass-orchard/novel.json')]]);
  assert.equal(rules.checkAuthorLinks(author, novels).verified.length, 0);
});

test('author profile: an author-wide offer with the same id as a novel\'s offer is warned about (monetization 2.4.1)', () => {
  const author = clone(readJson('tamsin-vale/author.json'));
  const novels = new Map([['https://saltlantern.example/novel.json', readJson('the-salt-lantern/novel.json')]]);
  author.connect = { page: 'https://tamsinvale.example/unlock', token: 'https://tamsinvale.example/unlock/token' };
  author.offers = [{ id: 'membership', type: 'subscription', title: 'All my novels', period: 'month', price: [{ amount: 29900, currency: 'INR' }] }];
  assert.deepEqual(codes(rules.checkAuthorLinks(author, novels).problems), []);
  author.offers[0].id = 'privilege';
  assert.deepEqual(codes(rules.checkAuthorLinks(author, novels).problems), ['W_AUTHOR_OFFER_ID_CLASH']);
});

test('author profile: series and duplicate rules', () => {
  const author = clone(readJson('tamsin-vale/author.json'));
  author.series[0].novels.push('https://unknown.example/novel.json');
  author.novels.push(author.novels[0]);
  const c = codes(rules.checkAuthorLinks(author, new Map()).problems);
  assert.ok(c.includes('E_SERIES_NOVEL_NOT_LISTED'));
  assert.ok(c.includes('E_DUP_NOVEL'));
});

test('library: the same novel followed twice (also through an old address)', () => {
  const lib = clone(readJson('library-export.json'));
  assert.deepEqual(rules.checkLibrary(lib), []);
  lib.follows[1].previous = [lib.follows[0].novel];
  assert.ok(codes(rules.checkLibrary(lib)).includes('E_DUP_FOLLOW'));
});

// ---- whole-folder checks (what authors run before publishing)

function copyExamples() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openserial-'));
  fs.cpSync(EX, dir, { recursive: true });
  return dir;
}

test('validator: all examples pass and all three novels are verified', () => {
  const { results, verified } = validateFolder(EX, { now: '2026-11-29T00:00:00Z' });
  const errors = results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: ${p.message}`));
  assert.deepEqual(errors, []);
  assert.equal(verified.length, 3);
});

test('validator: missing chapter file, missing image, broken JSON', () => {
  const dir = copyExamples();
  try {
    fs.rmSync(path.join(dir, 'the-salt-lantern/chapters/002-the-second-path.md'));
    fs.rmSync(path.join(dir, 'the-salt-lantern/chapters/images/bell.svg'));
    fs.writeFileSync(path.join(dir, 'the-salt-lantern/glossary.json'), '{ "spec": "1.0", ');
    const { results } = validateFolder(dir);
    const all = results.flatMap((r) => r.problems.map((p) => p.code + ' ' + p.message));
    assert.ok(all.some((m) => m.startsWith('E_MISSING_FILE') && m.includes('002-the-second-path.md')), 'missing chapter');
    assert.ok(all.some((m) => m.startsWith('E_MISSING_FILE') && m.includes('bell.svg')), 'missing image');
    assert.ok(all.some((m) => m.startsWith('E_JSON')), 'broken JSON');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('validator: a private copy on another host is caught across files', () => {
  const dir = copyExamples();
  try {
    const f = path.join(dir, 'the-salt-lantern/private/novel.reader-copy.json');
    const p = JSON.parse(fs.readFileSync(f, 'utf8'));
    p.self = 'https://attacker.example/r/abc/novel.json';
    fs.writeFileSync(f, JSON.stringify(p));
    const all = validateFolder(dir).results.flatMap((r) => codes(r.problems));
    assert.ok(all.includes('E_PRIVATE_ORIGIN'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- implementer feedback (from building the reader and author apps)
test('rule E_TOTAL_CHAPTERS: optional chapter count must be right (notices not counted)', () => {
  assert.ok(!check((s) => (s.novel.total_chapters = 5)).includes('E_TOTAL_CHAPTERS'), '2 archived + 3 main chapters/extras = 5');
  assert.ok(check((s) => (s.novel.total_chapters = 6)).includes('E_TOTAL_CHAPTERS'));
});
