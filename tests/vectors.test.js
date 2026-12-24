'use strict';
// The language-neutral test files in tests/vectors/ (apps in any language can reuse them), run against
// the reference code. Serial Markdown has its own file: serial-markdown.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeLibraries } = require('../tools/lib/library-merge');
const { unlockOptions } = require('../tools/lib/offers');
const { shareLink, parseShareLink, parseFollowLink, takeCampaign } = require('../tools/lib/share');
const { hash, verifySignatureFile, newKeysAccepted } = require('../tools/lib/integrity');
const { moveConfirmed, finalAddress } = require('../tools/lib/moves');
const { findParagraph } = require('../tools/lib/find-paragraph');
const { validate } = require('../tools/lib/schemas');
const load = (name) => require(`./vectors/${name}.json`);

const LIB = load('library-merge');
for (const c of LIB.cases) {
  test(`merge: ${c.name}`, () => {
    for (const side of [c.a, c.b]) assert.deepEqual(validate(side), []);
    const [ab, ba] = [mergeLibraries(c.a, c.b, { now: LIB.now }), mergeLibraries(c.b, c.a, { now: LIB.now })];
    for (const m of [ab, ba, mergeLibraries(ab, ab, { now: LIB.now })]) {
      assert.deepEqual(validate(m), []);
      for (const [k, v] of Object.entries(c.expect)) assert.deepEqual(m[k], v, k);
    }
  });
}

for (const c of load('unlock-ways').cases) {
  test(`unlock: ${c.name}`, () => {
    const ways = unlockOptions({ offers: c.offers }, c.entry, { authorOffers: c.author_offers });
    assert.deepEqual(ways.map((w) => (w.offer ? `${w.author ? 'author:' : ''}${w.offer.id}` : w.route)), c.ways);
  });
}

const LINKS = load('links');
for (const c of LINKS.share) test(`share: ${c.name}`, () => assert.equal(shareLink(c.novel, { entry: c.entry, paragraph: c.paragraph }), c.link));
for (const c of LINKS.open) {
  test(`open: ${c.name}`, () => {
    const at = c.link.startsWith('web+openserial:') ? parseFollowLink(c.link) : c.link;
    if (c.address === null) return assert.equal(at, null);
    const { address, entry, paragraph } = parseShareLink(at);
    assert.deepEqual({ address, entry, paragraph }, { address: c.address, entry: c.entry, paragraph: c.paragraph });
  });
}
for (const c of LINKS.campaign) test(`campaign: ${c.name}`, () => assert.deepEqual(takeCampaign(c.link), { link: c.saved, campaign: c.campaign }));

const SIG = load('signatures');
test('fingerprints of exact bytes', () => { for (const h of SIG.hashes) assert.equal(hash(Buffer.from(h.text, 'utf8')), h.hash, JSON.stringify(h.text)); });
for (const c of SIG.files) {
  test(`seal: ${c.name}`, () => {
    const r = verifySignatureFile(Buffer.from(c.file, 'utf8'), c.signature, c.profile, { pinned: c.pinned });
    assert.equal(r.ok ? 'ok' : r.unknown ? 'cannot-check' : r.keyChanged ? 'new-key' : 'refuse', c.expect, r.reason);
  });
}
for (const c of SIG.new_keys) {
  test(`new keys: ${c.name}`, () => {
    const r = newKeysAccepted(Buffer.from(c.profile, 'utf8'), c.signature, JSON.parse(c.profile), { pinned: c.pinned, recovery: c.recovery, newest: c.newest });
    assert.deepEqual(r.ok ? { ok: true, keys: r.keys, recovery: r.recovery } : { ok: false }, c.expect);
  });
}

const MOVES = load('moves');
for (const c of MOVES.cases) test(`move: ${c.name}`, () => assert.equal(moveConfirmed(c).confirmed, c.confirmed));
for (const c of MOVES.chains) test(`moves in a row: ${c.name}`, () => assert.equal(finalAddress(c.start, (a) => c.points_to[a] || null), c.final));

for (const c of load('comment-places').cases) test(`comment: ${c.name}`, () => assert.equal(findParagraph(c.paragraphs, c.comment), c.place));
