'use strict';
// Discovery (spec/8-discovery.md): search summaries, filters, sorting, paging, and the directory files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { summarize, Index } = require('../tools/lib/directory');
const { validate } = require('../tools/lib/schemas');
const { readJson, ROOT } = require('./helpers');

// Index the spec's examples plus the website's live demo novels (published by the author app).
function buildIndex() {
  const idx = new Index();
  idx.add(summarize(readJson('the-salt-lantern/novel.json'), { archives: [readJson('the-salt-lantern/archive-001.json')], stats: readJson('account-provider/stats.json'), signed: true }));
  idx.add(summarize(readJson('tamsin-vale/glass-orchard/novel.json')));
  idx.add(summarize(readJson('tamsin-vale/tide-choir/novel.json')));
  const demo = path.join(ROOT, 'site', 'demo');
  if (fs.existsSync(demo)) {
    for (const d of fs.readdirSync(demo)) {
      const f = path.join(demo, d, 'novel.json');
      if (fs.existsSync(f)) idx.add(summarize(JSON.parse(fs.readFileSync(f, 'utf8')), { signed: true }));
    }
  }
  return idx;
}
const idx = buildIndex();
const titles = (res) => res.items.map((i) => i.title);

test('directory info and search results examples are valid', () => {
  assert.deepEqual(validate(readJson('directory/openserial-directory.json')), []);
  assert.deepEqual(validate(readJson('directory/search-results.json')), []);
  assert.deepEqual(validate(readJson('directory/club.json')), []);
});

test('every search returns a valid search-results document', () => {
  for (const q of ['', 'lantern', 'fox', 'austen', 'zzzz']) assert.deepEqual(validate(idx.search({ q, max_rating: 'adult' })), [], q);
});

test('a summary is built from the novel file: chapters, words, dates, early access', () => {
  const s = summarize(readJson('the-salt-lantern/novel.json'), { archives: [readJson('the-salt-lantern/archive-001.json')] });
  assert.equal(s.chapters, 5, 'chapters and extras, not the notice');
  assert.ok(s.words > 1500);
  assert.equal(s.has_early_access, true);
  assert.equal(s.free_chapters, 4);
  assert.ok(Date.parse(s.updated) > Date.parse(s.started));
});

test('search by title word, by author, by tag, by a word in the summary', () => {
  assert.equal(titles(idx.search({ q: 'lantern' }))[0], 'The Salt Lantern');
  assert.equal(titles(idx.search({ q: 'Tamsin Vale' }))[0], 'The Salt Lantern');
  assert.ok(titles(idx.search({ q: 'ghosts' })).includes('The Salt Lantern'), 'tag match');
  assert.ok(titles(idx.search({ q: 'bridges' })).length >= 1, 'summary match');
});

test('search ignores case and accents, and matches the start of a word', () => {
  assert.equal(titles(idx.search({ q: 'LANTERN' }))[0], 'The Salt Lantern');
  assert.equal(titles(idx.search({ q: 'lant' }))[0], 'The Salt Lantern');
  const i = new Index().add({ novel: 'https://c.example/novel.json', title: 'Café des Rêves', rating: 'all' });
  assert.equal(titles(i.search({ q: 'cafe reves' }))[0], 'Café des Rêves');
});

test('search works in scripts without spaces, and in Hindi and Arabic', () => {
  const i = new Index()
    .add({ novel: 'https://ja.example/novel.json', title: '塩のランタン', language: 'ja', rating: 'all' })
    .add({ novel: 'https://hi.example/novel.json', title: 'नमक की लालटेन', language: 'hi', rating: 'all' })
    .add({ novel: 'https://ar.example/novel.json', title: 'فانوس الملح', language: 'ar', rating: 'all' });
  assert.equal(titles(i.search({ q: 'ランタン' }))[0], '塩のランタン');
  assert.equal(titles(i.search({ q: 'लालटेन' }))[0], 'नमक की लालटेन');
  assert.equal(titles(i.search({ q: 'الملح' }))[0], 'فانوس الملح');
});

test('every word must match: no irrelevant results', () => {
  assert.deepEqual(titles(idx.search({ q: 'lantern zzzzunknown' })), []);
});

test('filters: language, status, tags, minimum chapters, free to start, recently updated', () => {
  assert.ok(idx.search({ language: 'en', max_rating: 'adult' }).items.every((i) => (i.language || 'en').startsWith('en')));
  assert.ok(idx.search({ status: 'completed', max_rating: 'adult' }).items.every((i) => i.status === 'completed'));
  assert.ok(idx.search({ tags: ['fantasy'] }).items.every((i) => i.tags.includes('fantasy')));
  assert.ok(idx.search({ min_chapters: 3, max_rating: 'adult' }).items.every((i) => i.chapters >= 3));
  assert.ok(idx.search({ free_to_start: true, max_rating: 'adult' }).items.every((i) => i.free_chapters > 0));
  assert.ok(idx.search({ updated_after: '2026-11-20T00:00:00Z', max_rating: 'adult' }).items.every((i) => Date.parse(i.updated) >= Date.parse('2026-11-20T00:00:00Z')));
});

test('age ratings: teen and below by default; unrated counts as adult and is hidden unless asked for', () => {
  const i = new Index()
    .add({ novel: 'https://a.example/novel.json', title: 'Kids', rating: 'all' })
    .add({ novel: 'https://b.example/novel.json', title: 'Grown', rating: 'adult' })
    .add({ novel: 'https://c.example/novel.json', title: 'Unrated' });
  assert.deepEqual(titles(i.search({})).sort(), ['Kids']);
  assert.deepEqual(titles(i.search({ max_rating: 'adult' })).sort(), ['Grown', 'Kids', 'Unrated']);
});

test('content warnings can be filtered out', () => {
  const res = idx.search({ without_warnings: ['death'], max_rating: 'adult' });
  assert.ok(!titles(res).includes('The Salt Lantern'));
});

test('sorting: popular, newest, recently updated, most chapters', () => {
  assert.equal(titles(idx.search({ sort: 'popular', max_rating: 'adult' }))[0], 'The Salt Lantern', 'the only one with follower totals');
  const upd = idx.search({ sort: 'updated', max_rating: 'adult' }).items.map((i) => Date.parse(i.updated || 0));
  assert.deepEqual(upd, [...upd].sort((a, b) => b - a));
  const ch = idx.search({ sort: 'chapters', max_rating: 'adult' }).items.map((i) => i.chapters);
  assert.deepEqual(ch, [...ch].sort((a, b) => b - a));
});

test('ratings only rank novels with enough reviews (5+), so one 5-star review cannot top the chart', () => {
  const i = new Index()
    .add({ novel: 'https://one.example/novel.json', title: 'One Review', rating: 'all', stars: 5, ratings: 1 })
    .add({ novel: 'https://many.example/novel.json', title: 'Many Reviews', rating: 'all', stars: 4.4, ratings: 120 });
  assert.equal(titles(i.search({ sort: 'rating' }))[0], 'Many Reviews');
});

test('paging: next cursor walks through every result exactly once', () => {
  const seen = [];
  let after;
  do {
    const res = idx.search({ limit: 3, after, max_rating: 'adult' });
    seen.push(...titles(res));
    after = res.next;
  } while (after);
  assert.equal(seen.length, idx.items.length);
  assert.equal(new Set(seen).size, seen.length);
});

test('the same novel added twice is listed once: a newer summary counts, an id claimed from another address doesn’t (8-discovery 10.3.1)', () => {
  const i = new Index().add({ novel: 'https://old.example/novel.json', id: 'urn:uuid:1', title: 'Old Title', rating: 'all' }).add({ novel: 'https://new.example/novel.json', id: 'urn:uuid:1', title: 'New Title', rating: 'all' });
  assert.deepEqual(titles(i.search({})), ['Old Title']);
  i.add({ novel: 'https://old.example/novel.json', id: 'urn:uuid:1', title: 'Old Title, revised', rating: 'all' });
  assert.deepEqual(titles(i.search({})), ['Old Title, revised']);
});

// ---- catalogs (like app-store repositories), standard lists, author replies, chapter reviews
const { toCatalog, catalogLink, parseCatalogLink, listParams } = require('../tools/lib/directory');
const { verifySignatureFile } = require('../tools/lib/integrity');
const rules = require('../tools/lib/rules');
const demoFile = (f) => path.join(ROOT, 'site', 'demo', f);

test('the website\'s demo catalog is valid, signed, and searchable on the device (offline)', () => {
  const bytes = fs.readFileSync(demoFile('catalog.json'));
  const catalog = JSON.parse(bytes);
  assert.deepEqual(validate(catalog), []);
  const sig = JSON.parse(fs.readFileSync(demoFile('catalog.json.sig'), 'utf8'));
  const maintainer = JSON.parse(fs.readFileSync(demoFile('catalog-maintainer.json'), 'utf8'));
  assert.equal(verifySignatureFile(bytes, sig, maintainer).ok, true);
  const offline = Index.fromCatalog(catalog);
  assert.ok(offline.search({ q: 'wonderland', max_rating: 'adult' }).items.length >= 1);
});

test('a tampered catalog fails its signature', () => {
  const bytes = Buffer.from(fs.readFileSync(demoFile('catalog.json'), 'utf8').replace('Frankenstein', 'Frankenstein (pirated)'));
  const sig = JSON.parse(fs.readFileSync(demoFile('catalog.json.sig'), 'utf8'));
  const maintainer = JSON.parse(fs.readFileSync(demoFile('catalog-maintainer.json'), 'utf8'));
  assert.equal(verifySignatureFile(bytes, sig, maintainer).ok, false);
});

test('catalog links carry the key fingerprint, like adding a repository', () => {
  const link = catalogLink('https://cat.example/catalog.json', 'abcDEF_123');
  assert.deepEqual(parseCatalogLink(link), { address: 'https://cat.example/catalog.json', key: 'abcDEF_123' });
  assert.equal(parseCatalogLink('https://cat.example/catalog.json').key, null);
});

test('a catalog can be made from any index and read back', () => {
  const cat = toCatalog(idx, { self: 'https://cat.example/catalog.json', name: 'Test', updated: '2026-11-29T00:00:00Z' });
  assert.deepEqual(validate(cat), []);
  assert.equal(Index.fromCatalog(cat).items.length, idx.items.length);
});

test('standard lists: new, updated, popular, rising, completed, free, and any genre', () => {
  for (const name of ['new', 'updated', 'popular', 'rising', 'completed', 'free', 'genre/fantasy']) {
    const p = listParams(name, { now: '2026-11-29T00:00:00Z' });
    assert.ok(p, name);
    assert.deepEqual(validate(idx.search({ ...p, max_rating: 'adult' })), [], name);
  }
  assert.ok(idx.search({ ...listParams('genre/fantasy'), max_rating: 'adult' }).items.every((i) => i.tags.includes('fantasy')));
  assert.ok(idx.search({ ...listParams('completed'), max_rating: 'adult' }).items.every((i) => i.status === 'completed'));
  assert.equal(listParams('genre/Not A Word!'), null);
  assert.equal(listParams('everything'), null);
});

test('author replies to reviews: valid, and only accepted from the novel\'s own host', () => {
  assert.deepEqual(validate(readJson('the-salt-lantern/review-replies.json')), []);
  const n = JSON.parse(JSON.stringify(readJson('the-salt-lantern/novel.json')));
  assert.ok(!rules.checkNovel(n).problems.some((p) => p.code === 'E_REPLIES_ORIGIN'));
  n.review_replies = 'https://someone-else.example/replies.json';
  assert.ok(rules.checkNovel(n).problems.some((p) => p.code === 'E_REPLIES_ORIGIN'));
});

test('a review can be about one chapter', () => {
  const r = readJson('account-provider/reviews.json');
  assert.deepEqual(validate(r), []);
  assert.ok(r.items.some((x) => x.entry === 'second-path'));
});

test('one list can’t replace another’s novel by claiming its id', () => {
  const real = { novel: 'https://a.example/novel.json', id: 'urn:uuid:1', title: 'Real', signed: true };
  const claim = { ...real, novel: 'https://b.example/novel.json', title: 'Claim' };
  const shown = (...items) => items.reduce((i, x) => i.add(x), new Index()).items.map((x) => x.title);
  assert.deepEqual(shown(real, claim), ['Real']);
  assert.deepEqual(shown({ ...claim, signed: false }, real), ['Real']);
  assert.deepEqual(shown(real, { ...real, title: 'Real, updated' }), ['Real, updated']);
});
