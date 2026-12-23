'use strict';
// Fields added in 1.0-rc.3 (all optional): what the schemas accept, and the rules that span fields.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../tools/lib/schemas');
const { unknownFields, fieldProblems } = require('../tools/lib/fields');
const rules = require('../tools/lib/rules');
const { verifySignatureFile, exampleKey } = require('../tools/lib/integrity');
const { readJson, clone, codes, saltLantern } = require('./helpers');

const NOVEL = 'the-salt-lantern/novel.json';
const PRIVATE = 'the-salt-lantern/private/novel.reader-copy.json';
const COMMENTS = 'the-salt-lantern/comments-page.json';
const COUNTS = 'the-salt-lantern/comment-counts.json';
const AUTHOR = 'tamsin-vale/author.json';
const LIBRARY = 'library-export.json';
const PROVIDER = 'account-provider/openserial.json';
const kept = (n) => n.entries.find((e) => e.id === 'what-ilse-kept');

test('the example novel really shows the new fields', () => {
  const n = readJson(NOVEL);
  for (const f of ['ai', 'made', 'upcoming', 'schedule', 'signals', 'campaigns']) assert.ok(n[f], f);
  assert.ok(n.connect.manage && kept(n).proof);
  assert.ok(readJson(PRIVATE).reader.subscription.renews);
  assert.ok(readJson(COMMENTS).items.some((c) => c.quote));
  assert.ok(readJson(AUTHOR).keys.some((k) => k.use === 'recovery'));
  assert.ok(readJson(LIBRARY).catalogs.length);
});

// [what, file, change, should it be valid?]
const SCHEMA = [
  ['a novel without any of the new fields', NOVEL, (n) => { for (const f of ['ai', 'made', 'upcoming', 'schedule', 'signals', 'campaigns']) delete n[f]; delete n.connect.manage; delete kept(n).proof; }, true],
  ['ai: only some answers given', NOVEL, (n) => (n.ai = { training: false }), true],
  ['ai: a name from a later version', NOVEL, (n) => (n.ai.voices = false), true],
  ['ai: "no" instead of false', NOVEL, (n) => (n.ai.training = 'no'), false],
  ['made: a value from a later version', NOVEL, (n) => (n.made.text = 'mixed'), true],
  ['made: true instead of a word', NOVEL, (n) => (n.made.text = true), false],
  ['upcoming: only a date', NOVEL, (n) => (n.upcoming = [{ published: '2026-12-06T18:00:00Z' }]), true],
  ['upcoming: no date', NOVEL, (n) => delete n.upcoming[0].published, false],
  ['upcoming: with the text', NOVEL, (n) => (n.upcoming[0].content = 'chapters/005.md'), false],
  ['upcoming: with the text\'s fingerprint', NOVEL, (n) => (n.upcoming[0].content_hash = kept(n).content_hash), false],
  ['upcoming: with a summary', NOVEL, (n) => (n.upcoming[0].summary = 'Ilse dies.'), false],
  ['upcoming: 51 of them', NOVEL, (n) => (n.upcoming = Array.from({ length: 51 }, () => ({ published: '2026-12-06T18:00:00Z' }))), false],
  ['schedule: words only', NOVEL, (n) => (n.schedule = { text: 'When the tide is out' }), true],
  ['schedule: a break', NOVEL, (n) => (n.schedule.pause_until = '2027-01-10T00:00:00Z'), true],
  ['schedule: no words', NOVEL, (n) => delete n.schedule.text, false],
  ['schedule: a rule that isn\'t a calendar rule', NOVEL, (n) => (n.schedule.rule = 'every sunday'), false],
  ['schedule: a rule with a prefix', NOVEL, (n) => (n.schedule.rule = 'RRULE:FREQ=WEEKLY'), false],
  ['proof: a receipt of a later kind', NOVEL, (n) => (kept(n).proof[0].type = 'notary'), true],
  ['proof: without the file\'s fingerprint', NOVEL, (n) => delete kept(n).proof[0].of, false],
  ['proof: on the whole novel', NOVEL, (n) => (n.proof = kept(n).proof), true],
  ['signals: an address made for one reader', NOVEL, (n) => (n.signals.api += '?reader=42'), false],
  ['signals: an address with a # part', NOVEL, (n) => (n.signals.api += '#maya'), false],
  ['campaigns: a tag with capitals', NOVEL, (n) => n.campaigns.push('Maya'), false],
  ['campaigns: a tag over 32 characters', NOVEL, (n) => n.campaigns.push('a'.repeat(33)), false],
  ['campaigns: the same tag twice', NOVEL, (n) => n.campaigns.push('newsletter'), false],
  ['campaigns: more than 50', NOVEL, (n) => (n.campaigns = Array.from({ length: 51 }, (_, i) => `ad-${i}`)), false],
  ['connect.manage over plain http', NOVEL, (n) => (n.connect.manage = 'http://saltlantern.example/account'), false],
  ['renews: null means it won\'t', PRIVATE, (n) => (n.reader.subscription.renews = null), true],
  ['renews: left out', PRIVATE, (n) => delete n.reader.subscription.renews, true],
  ['renews: true isn\'t a date', PRIVATE, (n) => (n.reader.subscription.renews = true), false],
  ['a comment\'s quote over 200 characters', COMMENTS, (c) => (c.items[2].quote = 'x'.repeat(201)), false],
  ['comment counts for the whole novel', COUNTS, (c) => { delete c.entry; delete c.paragraphs; }, true],
  ['comment counts without a total', COUNTS, (c) => delete c.total, false],
  ['comment counts for paragraph 0', COUNTS, (c) => (c.paragraphs = { 0: 2 }), false],
  ['comment counts with a name in them', COUNTS, (c) => (c.paragraphs = { maya: 2 }), false],
  ['a key with a use from a later version', AUTHOR, (a) => (a.keys[1].use = 'encrypt'), true],
  ['a library without catalogs', LIBRARY, (l) => delete l.catalogs, true],
  ['a catalog with its pinned key', LIBRARY, (l) => (l.catalogs[0].key = 'icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8'), true],
  ['a library that doesn\'t say when it was made', LIBRARY, (l) => delete l.exported, false],
  ['a license of the author\'s own, without a link to its words', NOVEL, (n) => (n.license = { id: 'custom' }), false],
  ['a contact for copyright questions that is only a phone number', NOVEL, (n) => (n.rights_contact = 'tel:+15550100'), false],
  ['a catalog without its address', LIBRARY, (l) => delete l.catalogs[0].url, false],
  ['a provider that keeps no desks and publishes nothing', PROVIDER, (p) => { delete p.desk; delete p.publish; }, true],
  ['a provider\'s desk over plain http', PROVIDER, (p) => (p.desk = 'http://accounts.readers.example/api/desk'), false],
];
for (const [name, file, change, valid] of SCHEMA) {
  test(`schema ${valid ? 'accepts' : 'rejects'}: ${name}`, () => {
    const data = clone(readJson(file));
    change(data);
    assert.equal(validate(data).length === 0, valid, validate(data).join('; ') || 'expected errors but got none');
  });
}

const check = (change) => { const s = saltLantern(); change(s.novel); return codes(rules.checkNovel(s.novel, { archives: s.archives, texts: s.texts, now: '2026-11-29T00:00:00Z' }).problems); };
const RULES = [
  ['W_UPCOMING_OUT', 'a promised chapter that is already out', (n) => (n.upcoming[0].id = 'low-tide')],
  ['W_UPCOMING_OUT', 'a promise older than the file', (n) => (n.upcoming[0].published = '2026-11-20T18:00:00+05:30')],
  ['W_UPCOMING_ORDER', 'promises out of order', (n) => n.upcoming.reverse()],
  ['E_DUP_ID', 'the same id promised twice', (n) => (n.upcoming[1].id = n.upcoming[0].id)],
  ['W_UNKNOWN_VALUE', 'a typo in made', (n) => (n.made.text = 'humam')],
  ['W_UNKNOWN_VALUE', 'a typo in an upcoming chapter\'s access', (n) => (n.upcoming[0].access = 'lokced')],
  ['W_SCHEDULE_START', 'a rule without a first day', (n) => delete n.schedule.start],
  ['E_MANAGE_HOST', 'the "manage" page is on another site than the one that takes the money', (n) => (n.connect.manage = 'https://evil.example/account')],
  ['W_PROOF_OTHER_FILE', 'a dated receipt for some other text', (n) => (kept(n).proof[0].of = 'sha256-LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ=')],
  ['W_P2P_FIXED', 'a magnet link to a bundle that would have to contain itself', (n) => (n.copies.p2p = ['magnet:?xt=urn:btih:abc'])],
  ['W_P2P_FIXED', 'the same with an IPFS address', (n) => (n.copies.p2p = ['ipfs://bafyabc'])],
];
for (const [code, name, change] of RULES) test(`rule ${code}: ${name}`, () => { assert.ok(!check(() => {}).includes(code)); assert.ok(check(change).includes(code), JSON.stringify(check(change))); });

test('a receipt for the version before the last edit is fine', () => {
  const s = check((n) => { const e = kept(n); e.revision.previous_hash = 'sha256-LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ='; e.proof[0].of = e.revision.previous_hash; });
  assert.deepEqual(s, []);
});
test('a bundle address that can change is fine', () => assert.deepEqual(check((n) => (n.copies.p2p = ['ipns://k51abc'])), []));

test('glossary: a term from a chapter that isn\'t out yet is caught, by promise or by date', () => {
  const g = readJson('the-salt-lantern/glossary.json');
  const novel = readJson(NOVEL);
  const { ids } = rules.checkNovel(novel, { archives: saltLantern().archives });
  assert.deepEqual(rules.checkGlossary(g, ids, { novel, now: '2026-11-29T00:00:00Z' }), []);
  g.terms.push({ id: 'the-bell-ringer', name: 'The bell ringer', type: 'character', description: 'Maren\'s father, alive after all.', first_appears: 'under-the-marsh' });
  assert.deepEqual(codes(rules.checkGlossary(g, ids, { novel, now: '2026-11-29T00:00:00Z' })), ['W_GLOSSARY_EARLY']);
  assert.deepEqual(codes(rules.checkGlossary(g, ids)), ['E_GLOSSARY_ENTRY'], 'without the novel file it is simply unknown, as before');
  g.terms.pop();
  g.terms.find((t) => t.first_appears === 'what-ilse-kept').related = ['the-bell-ringer'];
  assert.deepEqual(codes(rules.checkGlossary(g, ids, { novel })), ['W_GLOSSARY_RELATED']);
});

test('a private copy can\'t bring its own signals address', () => {
  const pub = readJson(NOVEL);
  const priv = readJson(PRIVATE);
  priv.signals = { api: 'https://saltlantern.example/api/signals/reader-42' };
  const ids = rules.checkNovel(pub, { archives: saltLantern().archives }).ids;
  assert.deepEqual(codes(rules.checkPrivateCopy(pub, ids, priv, priv.entries)), ['W_PRIVATE_IGNORED_FIELD']);
});

test('a shared host: the author\'s folder is the border (core 13.1.6)', () => {
  assert.equal(rules.homeOf('https://host.example/@rhea/fox/novel.json'), 'https://host.example/@rhea/');
  assert.equal(rules.homeOf('https://host.example/%40Rhea/fox/novel.json'), 'https://host.example/@rhea/');
  assert.equal(rules.homeOf('https://rhea.example/fox/@x/novel.json'), 'https://rhea.example/');
  const pub = { ...readJson(NOVEL), self: 'https://host.example/@rhea/fox/novel.json' };
  const priv = { ...readJson(PRIVATE), public: pub.self, self: 'https://host.example/@mallory/r/x/novel.json' };
  const ids = new Set(['drowned-bell']);
  assert.ok(codes(rules.checkPrivateCopy(pub, ids, priv, priv.entries)).includes('E_PRIVATE_ORIGIN'), 'another author on the same host can\'t make a personal link for this novel');
  assert.ok(!codes(rules.checkPrivateCopy(pub, ids, { ...priv, self: 'https://host.example/@rhea/r/x/novel.json' }, priv.entries)).includes('E_PRIVATE_ORIGIN'));
  assert.ok(codes(rules.checkNovel({ ...pub, review_replies: 'https://host.example/@mallory/replies.json' }).problems).includes('E_REPLIES_ORIGIN'));
});

test('a recovery key never signs a novel, even with a fitting signature', () => {
  const v = require('./vectors/signatures.json').files.find((f) => f.name.includes('recovery key never signs'));
  assert.match(verifySignatureFile(Buffer.from(v.file), v.signature, v.profile).reason, /not a key for signing novels/);
  assert.equal(readJson(AUTHOR).keys[1].public_key, exampleKey('recovery').publicKeyB64);
});

test('the same catalog twice in a Library, and a provider\'s desk on another site, are caught', () => {
  const l = clone(readJson(LIBRARY));
  l.catalogs[1].url = l.catalogs[0].url;
  assert.deepEqual(codes(rules.checkLibrary(l)), ['E_DUP_CATALOG']);
  const p = { ...readJson(PROVIDER), publish: 'https://elsewhere.example/publish' };
  assert.deepEqual(codes(rules.checkProvider(p)), ['E_PROVIDER_ORIGIN']);
});

test('clubs and directories: where to report, who to write to, and when a story was first seen', () => {
  const club = readJson('directory/club.json');
  assert.deepEqual(validate(club), []);
  assert.ok(club.report && club.contact);
  assert.notDeepEqual(validate({ ...club, contact: 'http://clubs.example/help' }), []);
  assert.notDeepEqual(validate({ ...club, report: 'somewhere' }), []);
  const found = clone(readJson('directory/search-results.json'));
  assert.ok(found.items[0].first_seen);
  found.items[0].first_seen = '2 November';
  assert.notDeepEqual(validate(found), []);
});

// ---------- misspelt fields (W_UNKNOWN_FIELD) ----------

const typo = (file, change) => { const d = clone(readJson(file)); change(d); return unknownFields(d).map((u) => [u.name, u.meant]); };
test('misspelt fields: likely slips are named, with what was probably meant', () => {
  assert.deepEqual(typo(NOVEL, (n) => { n.raiting = n.rating; delete n.rating; }), [['raiting', 'rating']]);
  assert.deepEqual(typo(NOVEL, (n) => { n.sumary = n.summary; delete n.summary; }), [['sumary', 'summary']]);
  assert.deepEqual(typo(NOVEL, (n) => { n.coverAlt = n.cover_alt; delete n.cover_alt; }), [['coverAlt', 'cover_alt']]);
  assert.deepEqual(typo(NOVEL, (n) => { n.entries[0].word_cuont = 5; delete n.entries[0].word_count; }), [['word_cuont', 'word_count']]);
  assert.deepEqual(typo(NOVEL, (n) => { n.entries[0].extras.voicenotes = []; delete n.entries[0].extras.voice_notes; }), [['voicenotes', 'voice_notes']]);
  assert.deepEqual(typo(NOVEL, (n) => { n.ai = { trainning: false }; }), [['trainning', 'training']]);
  assert.deepEqual(typo(AUTHOR, (a) => { a.keys[0].publickey = 'x'; delete a.keys[0].public_key; }), [['publickey', 'public_key']]);
});
test('misspelt fields: names that are simply new, or somebody\'s own, stay silent', () => {
  for (const name of ['future_field', 'x_raiting', 'x-raiting', 'mood', 'publisher', 'isbn', 'series', 'id2']) assert.deepEqual(typo(NOVEL, (n) => (n[name] = 1)), [], name);
  assert.deepEqual(typo(NOVEL, (n) => { n.extensions = { 'https://fanart.example/v1': { raiting: 1 } }; }), [], 'inside an extension');
  assert.deepEqual(typo(COUNTS, (c) => { c.paragraphs = { 7: 1, 8: 2 }; }), [], 'objects keyed by number');
});
test('misspelt fields: a warning, never an error, and the message says what to do', () => {
  const [p] = fieldProblems({ ...readJson(NOVEL), rating: undefined, raiting: 'teen' });
  assert.deepEqual([p.level, p.code], ['warning', 'W_UNKNOWN_FIELD']);
  assert.match(p.message, /Did you mean "rating"/);
});
