// What you buy, you keep (monetization §8): owned chapters the author deletes stay in their owners'
// private copies, marked "removed" (6.9), and chapters bought through a volume bundle stay owned when
// the author moves them to another volume, while the bundle still covers chapters added later (2.1.3a).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as H from './helpers.mjs';

const { ORIGIN, Browser, buy, request } = H;

const admin = (h, method, p, body) => request(h.url(`${ORIGIN}/admin/api/${p}`), { method, headers: { Authorization: `Bearer ${H.ADMIN_TOKEN}` }, body });
const privateCopy = async (h, url) => (await H.getJson(h, url)).body;
const chapter = (h, url, id) => request(h.url(url.replace(/novel\.json$/, `${id}.md`)));
const ids = (copy) => copy.entries.map((e) => e.id);

// Publish again, as the author app does: a new public novel, and a private folder holding only
// the locked chapters it still has.
function publish(site, novel) {
  novel.updated = new Date(Date.parse(novel.updated) + 60 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
  fs.writeFileSync(path.join(site.pub, 'novel.json'), JSON.stringify(novel, null, 2));
  const keep = new Set(novel.entries.filter((e) => e.access === 'locked').map((e) => `${e.id}.md`));
  const texts = path.join(site.priv, 'texts');
  for (const f of fs.readdirSync(texts)) if (!keep.has(f)) fs.rmSync(path.join(texts, f));
}

function checkCopy(copy, novel) {
  assert.deepEqual(H.schemas.validate(copy), [], 'the private copy matches the schema');
  const problems = H.rules.checkPrivateCopy(novel, new Set(novel.entries.map((e) => e.id)), copy, copy.entries).filter((p) => p.level === 'error');
  assert.deepEqual(problems, [], 'the validator accepts the private copy');
}

test('an owned chapter the author deletes stays in its owners’ private copies, marked removed (6.9)', async () => {
  const site = H.makeSite();
  const h = await H.startHost({ site });
  try {
    const single = await buy(h, new Browser(h), { entry: 'c2' });
    const bundle = await buy(h, new Browser(h), { offer: 'part-one' });
    const book = await buy(h, new Browser(h), { entry: 'c2', option: 'offer:book' });
    const sub = await buy(h, new Browser(h), { offer: 'sub1' });
    for (const x of [single, bundle, book, sub]) assert.ok(ids(await privateCopy(h, x.privateUrl)).includes('c2'));

    // The author renames chapter 3, then deletes chapters 2 and 3.
    const novel = H.fixtureNovel();
    novel.entries.find((e) => e.id === 'c3').title = 'The Bell, revised';
    publish(site, novel);
    // While a chapter is in the public copy, the private one adds only what that lacks (6.1).
    assert.deepEqual((await privateCopy(h, bundle.privateUrl)).entries.find((e) => e.id === 'c3'), { id: 'c3', access: 'locked', owned: true, content: 'c3.md' });
    assert.equal((await privateCopy(h, sub.privateUrl)).entries[0].owned, undefined, 'a subscription only borrows');
    novel.entries = novel.entries.filter((e) => e.id !== 'c2' && e.id !== 'c3');
    publish(site, novel);

    const pub = (await H.getJson(h, `${ORIGIN}/novel.json`)).body;
    assert.ok(!JSON.stringify(pub).includes('"removed"'), 'public files never say removed');

    const one = await privateCopy(h, single.privateUrl);
    assert.deepEqual(ids(one), ['c2']);
    const c2 = one.entries[0];
    assert.equal(c2.removed, true);
    assert.equal(c2.content, 'c2.md');
    assert.deepEqual([c2.number, c2.title, c2.published, c2.access], [2, 'Low Water', '2026-11-08T10:00:00Z', 'locked'], 'it keeps its fields as they were');
    checkCopy(one, pub);
    const text = await chapter(h, single.privateUrl, 'c2');
    assert.equal(text.status, 200);
    assert.ok(text.text.startsWith(H.CHAPTER_TEXT(2).slice(0, 40)), 'the host kept the text after the author app removed it');
    assert.equal((await request(h.url(single.privateUrl.replace('novel.json', 'images/bell.png')))).status, 200, 'its pictures still open while the host has them');

    const two = await privateCopy(h, bundle.privateUrl);
    assert.deepEqual(ids(two), ['c2', 'c3']);
    assert.ok(two.entries.every((e) => e.removed === true));
    assert.equal(two.entries[1].title, 'The Bell, revised', 'the fields the public copy last listed');
    checkCopy(two, pub);

    const whole = await privateCopy(h, book.privateUrl);
    assert.deepEqual(ids(whole), ['c4', 'c5', 'c2', 'c3'], 'removed entries come after the public ones, by number');
    checkCopy(whole, pub);

    const borrowed = await privateCopy(h, sub.privateUrl);
    assert.deepEqual(ids(borrowed), ['c5'], 'borrowed entries leave with the chapter');
    assert.equal((await chapter(h, sub.privateUrl, 'c2')).status, 404);

    // A refund takes a removed chapter away like any other.
    const sales = (await admin(h, 'GET', 'sales?status=paid')).json().items;
    const sale = sales.find((x) => x.what.entry === 'c2');
    assert.equal((await admin(h, 'POST', `sales/${sale.id}/refund`, { reason: 'asked' })).status, 200);
    const after = await privateCopy(h, single.privateUrl);
    assert.deepEqual([ids(after), after.reader.refunded], [[], ['c2']], 'and says so, or apps would keep it for a reader who owns it');
    assert.equal((await privateCopy(h, book.privateUrl)).reader.refunded, undefined);
    assert.equal((await chapter(h, single.privateUrl, 'c2')).status, 404);

    // A reader who buys the book now doesn't get the deleted chapters.
    const late = await buy(h, new Browser(h), { entry: 'c4', option: 'offer:book' });
    assert.deepEqual(ids(await privateCopy(h, late.privateUrl)), ['c4', 'c5']);
  } finally {
    await h.close();
  }
});

test('a volume bundle covers chapters added later, and keeps chapters the author moves to another volume (2.1.3a)', async () => {
  const site = H.makeSite({ texts: { c6: H.CHAPTER_TEXT(6) } });
  const h = await H.startHost({ site });
  try {
    const early = await buy(h, new Browser(h), { offer: 'part-one' });
    assert.deepEqual(ids(await privateCopy(h, early.privateUrl)), ['c2', 'c3']);

    const novel = H.fixtureNovel();
    novel.entries.push({ id: 'c6', number: 6, volume: 'v1', title: 'Ebb', published: '2026-12-01T10:00:00Z', access: 'locked', price: [{ amount: 50, currency: 'USD' }] });
    publish(site, novel);
    assert.deepEqual(ids(await privateCopy(h, early.privateUrl)), ['c2', 'c3', 'c6'], 'a chapter added to the volume later');

    const link = await h.host.links.fromAddress(h.config.sites[0], early.privateUrl);
    assert.deepEqual(link.grants[0].entries, ['c2', 'c3', 'c6'], 'the bundle remembers what it covered');

    for (const e of novel.entries) if (e.id === 'c3' || e.id === 'c6') e.volume = 'v2';
    publish(site, novel);
    const moved = await privateCopy(h, early.privateUrl);
    assert.deepEqual(ids(moved), ['c2', 'c3', 'c6'], 'moved chapters stay owned');
    assert.equal((await chapter(h, early.privateUrl, 'c6')).status, 200);

    const later = await buy(h, new Browser(h), { offer: 'part-one' });
    assert.deepEqual(ids(await privateCopy(h, later.privateUrl)), ['c2'], 'a new buyer gets what the volume holds now');
  } finally {
    await h.close();
  }
});

test('a chapter is kept when it is bought, even if its owner never opened it before the author deleted it', async () => {
  const site = H.makeSite();
  const h = await H.startHost({ site });
  try {
    const owner = await buy(h, new Browser(h), { entry: 'c4' });
    const novel = H.fixtureNovel();
    novel.entries = novel.entries.filter((e) => e.id !== 'c4');
    publish(site, novel);
    const copy = await privateCopy(h, owner.privateUrl);
    assert.deepEqual(ids(copy), ['c4']);
    assert.equal(copy.entries[0].removed, true);
    assert.equal(copy.entries[0].extras, undefined, 'the paid narration was not part of the purchase');
    const plain = (x) => x.replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
    assert.equal(plain((await chapter(h, owner.privateUrl, 'c4')).text), H.CHAPTER_TEXT(4), 'the kept text, with this reader’s tracing marks');
  } finally {
    await h.close();
  }
});
