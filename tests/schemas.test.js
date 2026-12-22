'use strict';
// Every example file must pass its schema, and every broken variant below must fail.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../tools/lib/schemas');
const rules = require('../tools/lib/rules');
const { readJson, clone, codes } = require('./helpers');

const EXAMPLES = [
  'the-salt-lantern/novel.json',
  'the-salt-lantern/archive-001.json',
  'the-salt-lantern/glossary.json',
  'the-salt-lantern/comments-page.json',
  'the-salt-lantern/private/novel.reader-copy.json',
  'tamsin-vale/author.json',
  'tamsin-vale/glass-orchard/novel.json',
  'tamsin-vale/tide-choir/novel.json',
  'library-export.json',
  'reading-list.json',
  'account-provider/openserial.json',
  'account-provider/reviews.json',
  'reader-app/client.json',
];

test('every example file passes its schema', () => {
  for (const f of EXAMPLES) assert.deepEqual(validate(readJson(f)), [], f);
});

const novel = () => clone(readJson('the-salt-lantern/novel.json'));
const priv = () => clone(readJson('the-salt-lantern/private/novel.reader-copy.json'));
const entry = (n, id) => n.entries.find((e) => e.id === id);
const offer = (n, id) => n.offers.find((o) => o.id === id);

// [description, loader, change, should it be valid?]
const CASES = [
  // --- novel file basics
  ['novel without spec', novel, (n) => delete n.spec, false],
  ['old spec version 0.2', novel, (n) => (n.spec = '0.2'), false],
  ['a later 1.x version', novel, (n) => (n.spec = '1.7'), true],
  ['version 2.0 (breaking change)', novel, (n) => (n.spec = '2.0'), false],
  ['version with a leading zero', novel, (n) => (n.spec = '1.01'), false],
  ['self that is not a full address', novel, (n) => (n.self = 'novel.json'), false],
  ['self over plain http', novel, (n) => (n.self = 'http://saltlantern.example/novel.json'), false],
  ['self over http on localhost (testing)', novel, (n) => (n.self = 'http://localhost:8080/novel.json'), true],
  ['public file without title', novel, (n) => delete n.title, false],
  ['empty title', novel, (n) => (n.title = ''), false],
  ['title over 300 characters', novel, (n) => (n.title = 'x'.repeat(301)), false],
  ['31 tags', novel, (n) => (n.tags = Array.from({ length: 31 }, (_, i) => 't' + i)), false],
  ['right-to-left novel', novel, (n) => { n.language = 'ar'; n.direction = 'rtl'; }, true],
  ['comments object with nothing in it', novel, (n) => (n.comments = {}), false],
  ['plain-http social link', novel, (n) => (n.links = [{ title: 'Site', url: 'http://x.example/' }]), false],
  ['unknown fields (future versions)', novel, (n) => (n.future_field = { anything: 1 }), true],
  ['empty entries list (announced novel)', novel, (n) => { n.entries = []; delete n.archives; delete n.total_entries; delete n.offers; delete n.connect; }, true],
  ['public file with reader block', novel, (n) => (n.reader = { level: 1 }), false],
  ['kind "articles"', novel, (n) => (n.kind = 'articles'), true],
  ['kind "documents"', novel, (n) => (n.kind = 'documents'), true],
  ['permanent id that is not a UUID', novel, (n) => (n.id = 'salt-lantern'), false],
  ['extension named by a web address', novel, (n) => (n.extensions = { 'https://fanart.example/ext/v1': { gallery: 'x' } }), true],
  ['extension with a bare name', novel, (n) => (n.extensions = { fanart: {} }), false],
  ['link containing a backslash', novel, (n) => (n.cover = '/\\evil.example/x.png'), false],
  // --- open lists: new values from later 1.x versions must pass (spec V2-V3)
  ['unknown text direction (future value)', novel, (n) => (n.direction = 'ttb'), true],
  ['unknown related type (future value)', novel, (n) => (n.related[0].rel = 'adaptation'), true],
  ['unknown offer type (future value)', novel, (n) => n.offers.push({ id: 'raffle', type: 'raffle', title: 'Raffle' }), true],
  ['unknown rating (future value)', novel, (n) => (n.rating = 'kids'), true],
  ['value that is not a simple word', novel, (n) => (n.rating = 'R 18!'), false],
  // --- entries
  ['id with a space', novel, (n) => (n.entries[0].id = 'what ilse'), false],
  ['id over 64 characters', novel, (n) => (n.entries[0].id = 'a'.repeat(65)), false],
  ['negative chapter number', novel, (n) => (n.entries[0].number = -1), false],
  ['chapter without number', novel, (n) => delete n.entries[0].number, false],
  ['decimal number for a side story', novel, (n) => (entry(n, 'ilse-at-22').number = 3.25), true],
  ['notice with a number', novel, (n) => (entry(n, 'schedule').number = 5), false],
  ['locked notice', novel, (n) => { const e = entry(n, 'schedule'); e.access = 'locked'; delete e.content; }, false],
  ['date without time or timezone', novel, (n) => (n.entries[0].published = '2026-11-15'), false],
  ['date without timezone', novel, (n) => (n.entries[0].published = '2026-11-15T18:00:00'), false],
  ['free chapter without text link', novel, (n) => delete n.entries[0].content, false],
  ['locked chapter with text link in public file', novel, (n) => (entry(n, 'drowned-bell').content = 'private/004.md'), false],
  ['locked chapter without its own price (sold through offers)', novel, (n) => delete entry(n, 'drowned-bell').price, true],
  ['draft chapter in public file', novel, (n) => (n.entries[0].draft = true), false],
  ['revision number 0', novel, (n) => (n.entries[0].revision = { number: 0 }), false],
  ['revision chain with previous hash', novel, (n) => (n.entries[0].revision.previous_hash = n.entries[0].content_hash), true],
  ['bad hash format', novel, (n) => (n.entries[0].content_hash = 'md5-abc'), false],
  // --- prices and offers
  ['price as a plain number', novel, (n) => (entry(n, 'drowned-bell').price = 5), false],
  ['empty price list', novel, (n) => (entry(n, 'drowned-bell').price = []), false],
  ['decimal amount', novel, (n) => (entry(n, 'drowned-bell').price = [{ amount: 4.9, currency: 'INR' }]), false],
  ['zero amount', novel, (n) => (entry(n, 'drowned-bell').price = [{ amount: 0, currency: 'INR' }]), false],
  ['lowercase currency', novel, (n) => (entry(n, 'drowned-bell').price = [{ amount: 100, currency: 'inr' }]), false],
  ['regional euro prices', novel, (n) => (entry(n, 'drowned-bell').price = [{ amount: 30, currency: 'EUR', region: 'DE' }, { amount: 35, currency: 'EUR', region: 'FR' }]), true],
  ['subscription without period', novel, (n) => delete offer(n, 'privilege').period, false],
  ['bundle without entries or volume', novel, (n) => delete offer(n, 'part-one-bundle').volume, false],
  ['bundle with entry list', novel, (n) => { delete offer(n, 'part-one-bundle').volume; offer(n, 'part-one-bundle').entries = ['drowned-bell']; }, true],
  ['connect without token address', novel, (n) => delete n.connect.token, false],
  ['offer that unlocks audio too', novel, (n) => (offer(n, 'privilege').includes = ['text', 'audio']), true],
  ['giftable offer', novel, (n) => (offer(n, 'part-one-bundle').giftable = true), true],
  // --- extras
  ['chapter without voice notes', novel, (n) => delete n.entries[0].extras.voice_notes, true],
  ['mood for scene 0', novel, (n) => (n.entries[0].extras.moods = [{ scene: 0, mood: 'calm' }]), false],
  ['narration that is not audio', novel, (n) => (n.entries[0].extras.narration = { url: 'a.mp4', type: 'video/mp4' }), false],
  ['free narration without a link', novel, (n) => (n.entries[0].extras.narration = { type: 'audio/mpeg' }), false],
  ['paid narration without a link (public file)', novel, () => {}, true],
  ['note over 5000 characters', novel, (n) => (n.entries[0].extras.notes[0].text = 'x'.repeat(5001)), false],
  // --- permanence
  ['copies without the author allowing it', novel, (n) => (n.copies = { mirrors: [] }), false],
  ['peer-to-peer link that is a plain web address', novel, (n) => (n.copies.p2p = ['https://x.example/b.zip']), false],
  ['magnet and IPFS links', novel, (n) => (n.copies.p2p = ['magnet:?xt=urn:btih:abc', 'ipfs://bafyabc']), true],
  ['bundle with no hash needed', novel, (n) => (n.copies.bundles = [{ url: 'b.zip', updated: '2026-11-29T00:00:00Z' }]), true],
  // --- private copies (overlays)
  ['private copy without public address', priv, (n) => delete n.public, false],
  ['private copy without title (overlay)', priv, () => {}, true],
  ['private copy with draft for a beta reader', priv, (n) => n.entries.push({ id: 'draft-5', number: 5, title: 'Draft', published: '2026-12-01T00:00:00Z', access: 'locked', draft: true, content: 'd5.md' }), true],
  ['private copy keeping an owned entry the author removed', priv, (n) => n.entries.push({ id: 'cut-4b', number: 4.5, title: 'Cut scene', published: '2026-11-20T00:00:00Z', access: 'locked', removed: true, content: 'cut-4b.md' }), true],
  ['removed entry in a public file', novel, (n) => (entry(n, 'drowned-bell').removed = true), false],
  ['removed marked with something other than true', priv, (n) => (n.entries[0].removed = 'yes'), false],
];

for (const [name, load, change, valid] of CASES) {
  test(`schema ${valid ? 'accepts' : 'rejects'}: ${name}`, () => {
    const data = load();
    change(data);
    const errors = validate(data);
    assert.equal(errors.length === 0, valid, errors.join('; ') || 'expected errors but got none');
  });
}

test('unknown values pass the schema but the checker warns about them (likely typos)', () => {
  const n = novel();
  n.rating = 'teenager';
  n.offers[0].type = 'subscripton';
  assert.deepEqual(validate(n), []);
  const warned = rules.checkNovel(n).problems.filter((p) => p.code === 'W_UNKNOWN_VALUE');
  assert.equal(warned.length, 2);
});

test('schema rejects music without license', () => {
  const a = clone(readJson('the-salt-lantern/archive-001.json'));
  delete a.entries[1].extras.moods[2].music.license;
  assert.notDeepEqual(validate(a), []);
});

test('schema rejects locked text link in a public archive', () => {
  const a = clone(readJson('the-salt-lantern/archive-001.json'));
  Object.assign(a.entries[0], { access: 'locked', price: [{ amount: 100, currency: 'INR' }] });
  assert.notDeepEqual(validate(a), []);
});

test('schema rejects an archive listing without from/to', () => {
  const n = novel();
  delete n.archives[0].from;
  assert.notDeepEqual(validate(n), []);
});

const OTHER = [
  ['author without novels list', 'tamsin-vale/author.json', (a) => delete a.novels, false],
  ['author with http link', 'tamsin-vale/author.json', (a) => (a.links[0].url = 'http://x.example'), false],
  ['series with no novels', 'tamsin-vale/author.json', (a) => (a.series[0].novels = []), false],
  ['ed25519 key of the wrong length', 'tamsin-vale/author.json', (a) => (a.keys[0].public_key = 'abc'), false],
  ['key of a future type', 'tamsin-vale/author.json', (a) => a.keys.push({ id: 'pq', type: 'mldsa65', public_key: 'zzzz', created: '2030-01-01T00:00:00Z' }), true],
  ['library follow without updated time', 'library-export.json', (l) => delete l.follows[0].updated, false],
  ['library progress past the end', 'library-export.json', (l) => (l.follows[0].progress.position = 1.5), false],
  ['library read list with duplicates', 'library-export.json', (l) => (l.follows[1].read = ['the-glass-orchard', 'the-glass-orchard']), false],
  ['library with moved novel', 'library-export.json', (l) => (l.follows[0].previous = ['https://old.example/novel.json']), true],
  ['library private address over http', 'library-export.json', (l) => (l.follows[0].private = 'http://saltlantern.example/r/x/novel.json'), false],
  ['deleted comment that still has text', 'the-salt-lantern/comments-page.json', (c) => (c.items[3].text = 'oops'), false],
  ['comment without text', 'the-salt-lantern/comments-page.json', (c) => delete c.items[0].text, false],
  ['review with 6 stars', 'account-provider/reviews.json', (r) => (r.items[0].rating = 6), false],
  ['review with 0 stars', 'account-provider/reviews.json', (r) => (r.items[0].rating = 0), false],
  ['review with half star', 'account-provider/reviews.json', (r) => (r.items[0].rating = 4.5), false],
  ['provider sign-in over plain http', 'account-provider/openserial.json', (p) => (p.issuer = 'http://accounts.readers.example'), false],
  ['provider on this computer while testing (core 1.3)', 'account-provider/openserial.json', (p) => { for (const f of ['issuer', 'library', 'reviews', 'stats']) p[f] = p[f].replace('https://accounts.readers.example', 'http://localhost:7200'); }, true],
  ['provider library over plain http', 'account-provider/openserial.json', (p) => (p.library = 'http://accounts.readers.example/api/library'), false],
  ['client info on this computer while testing (core 1.3)', 'reader-app/client.json', (c) => (c.client_id = 'http://127.0.0.1:8080/openserial-client.json'), true],
  ['client info over plain http', 'reader-app/client.json', (c) => (c.client_id = 'http://reader.example/openserial-client.json'), false],
  ['glossary term of a future type', 'the-salt-lantern/glossary.json', (g) => (g.terms[0].type = 'creature'), true],
  ['client info without return addresses', 'reader-app/client.json', (c) => (c.return_to = []), false],
];

for (const [name, file, change, valid] of OTHER) {
  test(`schema ${valid ? 'accepts' : 'rejects'}: ${name}`, () => {
    const data = clone(readJson(file));
    change(data);
    assert.equal(validate(data).length === 0, valid, validate(data).join('; ') || 'expected errors but got none');
  });
}

test('schema rejects glossary image without alt text', () => {
  const g = clone(readJson('the-salt-lantern/glossary.json'));
  g.terms[0].image = 'maren.png';
  assert.notDeepEqual(validate(g), []);
  g.terms[0].image_alt = 'A girl in muddy boots holding a lantern.';
  assert.deepEqual(validate(g), []);
});

test('the checker flags paid audio with a public link', () => {
  const n = novel();
  entry(n, 'drowned-bell').extras.narration.url = 'audio/004.mp3';
  assert.deepEqual(validate(n), []);
  assert.ok(codes(rules.checkNovel(n).problems).includes('E_LOCKED_AUDIO_PUBLIC'));
});

// ---- implementer feedback fields
const FEEDBACK = [
  ['signature location hint', novel, (n) => (n.signature = 'novel.json.sig'), true],
  ['chapter count', novel, (n) => (n.total_chapters = 5), true],
  ['negative chapter count', novel, (n) => (n.total_chapters = -1), false],
  ['private copy: when this reader can next wait for free', priv, (n) => (n.reader.wait_until = '2026-12-01T10:00:00+05:30'), true],
];
for (const [name, load, change, valid] of FEEDBACK) {
  test(`schema ${valid ? 'accepts' : 'rejects'}: ${name}`, () => {
    const data = load();
    change(data);
    assert.equal(validate(data).length === 0, valid, validate(data).join('; ') || 'expected errors but got none');
  });
}

test('schema accepts a reading position that remembers the chapter number', () => {
  const l = clone(readJson('library-export.json'));
  l.follows[0].progress.number = 2;
  assert.deepEqual(validate(l), []);
});
