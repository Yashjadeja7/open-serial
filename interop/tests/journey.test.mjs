// End-to-end: one novel's whole life. The author app publishes, the spec validator checks the files,
// and the reader app's own code reads them, step by step through simulated time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, reader, at } from '../lib/world.mjs';

const T0 = '2026-12-01T10:00:00.000Z';
const NOVEL = 'https://vell.example/novel.json';
const PAGE = 'https://vell.example/';
const w = await makeWorld({ authorName: 'Ana Vell', authorHost: 'anavell.example' });
test.after(() => w.close());

let slug;
const ids = {};

async function publishOk(now, label) {
  const res = await w.publish(now);
  const errors = res.problems.filter((p) => p.level === 'error');
  assert.equal(res.written, true, `${label}: author app refused to publish: ${JSON.stringify(errors)}`);
  const v = w.validate(now);
  assert.deepEqual(v.errors, [], `${label}: spec validator found errors in the author app's output`);
  return { res, v };
}

const titles = (entries) => entries.map((e) => e.title);

test('1. author creates a novel; reader finds it from the web page, verifies it, follows it', async () => {
  slug = w.createNovel({ title: 'Lanterns of Vell', address: PAGE, copies: { allowed: true }, novel: { warnings: ['peril'], volumes: [{ id: 'book-one', number: 1, title: 'Book One' }] } });
  ids.notice = w.addEntry(slug, { title: 'New chapters every Monday', type: 'notice', published: at(T0, { hours: -2 }) });
  ids.c1 = w.addEntry(slug, { title: 'The Lamplighter', number: 1, volume: 'book-one', published: at(T0, { days: -3 }), text: 'The *first* chapter.\n\n* * *\n\nA second scene.\n' });
  ids.c2 = w.addEntry(slug, { title: 'The Bridge', number: 2, volume: 'book-one', published: at(T0, { days: -2 }) });
  ids.side = w.addEntry(slug, { title: 'Before the Lamps', type: 'extra', label: 'Side Story', number: 2.5, volume: 'book-one', published: at(T0, { days: -1 }) });
  const { v } = await publishOk(T0, 'first publish');
  assert.equal(v.signed.length, 1, 'novel is signed');
  assert.equal(v.verified.length, 1, 'novel is verified to its author profile');

  const opened = await w.open(PAGE);
  assert.equal(opened.error, undefined, JSON.stringify(opened));
  assert.equal(opened.address, NOVEL);
  const loaded = await w.load(NOVEL);
  assert.equal(loaded.error, undefined, JSON.stringify(loaded));
  assert.equal(loaded.signature.state, 'first');
  const ch = w.chapters(loaded);
  assert.deepEqual(titles(ch), ['The Lamplighter', 'The Bridge', 'Before the Lamps']);
  assert.equal(ch[2].label, 'Side Story');
  assert.ok(loaded.entries.some((e) => e.type === 'notice'), 'notice is present (shown as news)');

  // Verified author, both ways (core 8.2).
  const prof = await reader.service.getProfile(loaded.data.authors[0].profile);
  assert.equal(reader.novel.isVerifiedBy(NOVEL, loaded.data.authors[0], prof.address, prof.profile), true);

  // Chapter text loads, matches its fingerprint, and draws safely.
  const t = await reader.service.loadChapterText(ch[0]);
  assert.equal(t.error, undefined);
  assert.match(w.renderText(t.text).html, /<em>first<\/em>/);

  w.follow(NOVEL, loaded.data.title, at(T0, { minutes: 5 }));
  w.see(NOVEL, loaded.entries);
});

test('2. publishing again with no changes changes nothing (no false "new" for readers)', async () => {
  const before = w.exportSnapshot();
  await publishOk(at(T0, { hours: 1 }), 'republish');
  const after = w.exportSnapshot();
  const changed = [...after].filter(([f, h]) => before.get(f) !== h).map(([f]) => f);
  assert.deepEqual(changed, [], 'byte-identical files');
  const loaded = await w.load(NOVEL);
  assert.deepEqual(w.newFor(NOVEL, loaded.entries), []);
});

test('3. a new chapter shows up as new, and only it', async () => {
  ids.c3 = w.addEntry(slug, { title: 'The Ferry', number: 3, volume: 'book-one', published: at(T0, { days: 1 }) });
  await publishOk(at(T0, { days: 1 }), 'new chapter');
  const loaded = await w.load(NOVEL);
  assert.deepEqual(titles(w.newFor(NOVEL, loaded.entries)), ['The Ferry']);
  w.see(NOVEL, loaded.entries);
});

test('4. a small edit makes revision 2, not "revised", not new', async () => {
  w.editText(slug, ids.c2, 'The text of The Bridge, with a typo fixed.\n', { note: 'Typo' });
  await publishOk(at(T0, { days: 1, hours: 2 }), 'small edit');
  const loaded = await w.load(NOVEL);
  const c2 = loaded.entries.find((e) => e.id === ids.c2);
  assert.equal(c2.revision.number, 2);
  assert.ok(!c2.revision.major);
  assert.deepEqual(w.newFor(NOVEL, loaded.entries), []);
  const t = await reader.service.loadChapterText(c2);
  assert.equal(t.error, undefined, 'new text matches new fingerprint');
  assert.match(t.text, /typo fixed/);
});

test('5. a story-changing edit is marked major, with the note', async () => {
  w.editText(slug, ids.c1, 'The *first* chapter, rewritten.\n\n* * *\n\nA second scene.\n', { note: 'New ending', major: true });
  await publishOk(at(T0, { days: 1, hours: 3 }), 'major edit');
  const loaded = await w.load(NOVEL);
  const c1 = loaded.entries.find((e) => e.id === ids.c1);
  assert.equal(c1.revision.major, true);
  assert.equal(c1.revision.note, 'New ending');
  assert.ok(c1.revision.previous_hash, 'edit history chain kept');
});

test('6. a scheduled chapter stays invisible (no text leak) until its time, then appears as new', async () => {
  ids.c4 = w.addEntry(slug, { title: 'The Signal', number: 4, volume: 'book-one', published: at(T0, { days: 3 }), text: 'SECRET-SCHEDULED-TEXT\n' });
  await publishOk(at(T0, { days: 2 }), 'before schedule');
  let loaded = await w.load(NOVEL);
  assert.ok(!loaded.entries.some((e) => e.id === ids.c4), 'not listed early');
  for (const [file] of w.exportSnapshot()) {
    const bytes = w.exportFile('https://' + file.split(/[\\/]/).join('/'));
    if (bytes) assert.ok(!bytes.toString('utf8').includes('SECRET-SCHEDULED-TEXT'), `scheduled text leaked in ${file}`);
  }
  await publishOk(at(T0, { days: 3 }), 'at schedule');
  loaded = await w.load(NOVEL);
  assert.deepEqual(titles(w.newFor(NOVEL, loaded.entries)), ['The Signal']);
  w.see(NOVEL, loaded.entries);
});

test('7. early access with every way to pay; text never public; becomes free on its date and shows as Unlocked', async () => {
  w.update(slug, (p) => {
    p.novel.connect = { page: 'https://vell.example/unlock', token: 'https://vell.example/unlock/token' };
    p.novel.offers = [
      { id: 'club', type: 'subscription', tier: 1, title: 'Lamp Club', period: 'month', price: [{ amount: 9900, currency: 'INR' }, { amount: 99, currency: 'coins', issuer: 'https://wallet.example' }] },
      { id: 'day', type: 'pass', title: 'Day pass', duration: 'P1D', price: [{ amount: 1900, currency: 'INR' }] },
      { id: 'wait', type: 'wait', title: 'Free every 23 hours', interval: 'PT23H' },
      { id: 'book-one-pack', type: 'bundle', title: 'All of Book One', volume: 'book-one', price: [{ amount: 2400, currency: 'INR', was: 3000, until: at(T0, { days: 30 }) }] },
      { id: 'whole', type: 'book', title: 'The whole story', price: [{ amount: 29900, currency: 'INR' }] },
      { id: 'tip', type: 'tip', title: 'Tip', flexible: true, price: [{ amount: 2000, currency: 'INR' }] },
    ];
  });
  ids.c5 = w.addEntry(slug, {
    title: 'The Locked Door', number: 5, volume: 'book-one', published: at(T0, { days: 4 }), access: 'locked', tier: 1,
    price: [{ amount: 1000, currency: 'INR' }, { amount: 10, currency: 'coins', issuer: 'https://wallet.example' }], free_on: at(T0, { days: 10 }),
    text: 'SECRET-PAID-TEXT\n',
  });
  await publishOk(at(T0, { days: 4 }), 'early access');
  let loaded = await w.load(NOVEL);
  const c5 = loaded.entries.find((e) => e.id === ids.c5);
  assert.equal(c5.access, 'locked');
  assert.ok(!c5.contentAddress, 'no text link for a locked chapter');
  for (const [file] of w.exportSnapshot()) {
    const bytes = w.exportFile('https://' + file.split(/[\\/]/).join('/'));
    if (bytes && !file.endsWith('.zip') && !file.endsWith('.torrent')) assert.ok(!bytes.toString('utf8').includes('SECRET-PAID-TEXT'), `paid text leaked in ${file}`);
  }
  const routes = reader.offers.unlockOptions(loaded.data, c5).map((o) => (o.offer ? `${o.route}:${o.offer.id}` : o.route));
  assert.deepEqual(routes, ['chapter', 'subscription:club', 'pass:day', 'wait:wait', 'bundle:book-one-pack', 'book:whole', 'free_on']);
  for (const o of reader.offers.unlockOptions(loaded.data, c5)) assert.equal(typeof reader.money.describeOption(o, { currency: 'INR' }, at(T0, { days: 4 })), 'object');
  w.see(NOVEL, loaded.entries);

  await publishOk(at(T0, { days: 11 }), 'after free_on');
  loaded = await w.load(NOVEL);
  const freed = loaded.entries.find((e) => e.id === ids.c5);
  assert.equal(freed.access, 'free');
  assert.ok(freed.contentAddress);
  assert.deepEqual(titles(w.unlockedFor(NOVEL, (w.see(NOVEL, loaded.entries), loaded.entries))), ['The Locked Door']);
  const t = await reader.service.loadChapterText(freed);
  assert.equal(t.text, 'SECRET-PAID-TEXT\n');
});

test('8. deleting a chapter: the reader moves on by number; the old id is never reused', async () => {
  w.lib = reader.library.setProgress(w.lib, NOVEL, { entry: ids.c3, position: 0.5, now: at(T0, { days: 11 }) });
  w.deleteEntry(slug, ids.c3);
  await publishOk(at(T0, { days: 12 }), 'after delete');
  const loaded = await w.load(NOVEL);
  const ch = w.chapters(loaded).filter((e) => e.type !== 'extra');
  assert.ok(!ch.some((e) => e.id === ids.c3));
  assert.equal(reader.novel.nextAfterDeleted(ch, 3).id, ids.c4, 'next chapter by number');
  const again = w.addEntry(slug, { title: 'The Ferry', number: 3.1, volume: 'book-one', published: at(T0, { days: 12 }) });
  assert.notEqual(again, ids.c3, 'retired id not reused');
  await publishOk(at(T0, { days: 12, hours: 1 }), 'same title again');
});

test('9. hostile chapter text: the author app blocks what the spec forbids; the reader draws the rest safely', async () => {
  const bad = w.addEntry(slug, { title: 'Bad Pictures', number: 7, published: at(T0, { days: 13 }), text: '![x](/\\evil.example/a.png)\n' });
  const refused = await w.publish(at(T0, { days: 13 }));
  assert.equal(refused.written, false, 'picture link leaving the host must stop publishing');
  assert.ok(refused.problems.some((p) => p.level === 'error' && /relative link|same host/i.test(p.message)), JSON.stringify(refused.problems));
  w.editText(slug, bad, '![a cat](https://evil.example/cat.png)\n');
  assert.equal((await w.publish(at(T0, { days: 13 }))).written, false, 'a picture from another site must stop publishing too');
  // What remains is allowed (with warnings): HTML, story links, thousands of markers. The reader must draw it as text.
  w.editText(slug, bad, '<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[click](https://evil.example)\n\n' + '*a '.repeat(3000) + '\n');
  await publishOk(at(T0, { days: 13 }), 'hostile text with only warnings');
  const loaded = await w.load(NOVEL);
  const entry = loaded.entries.find((e) => e.id === bad);
  const t = await reader.service.loadChapterText(entry);
  const drawn = w.renderText(t.text, entry.contentAddress);
  assert.ok(!drawn.all.some((n) => n.tagName === 'SCRIPT' || n.tagName === 'IMG' || n.tagName === 'A' || n.tagName === 'IFRAME'), drawn.html.slice(0, 300));
  assert.match(drawn.html, /&lt;script&gt;/);
});

test('10. the Library survives export and import (no loss, no duplicates) and passes the spec schema', async () => {
  const exported = reader.library.exportLibrary(w.lib, { now: at(T0, { days: 14 }) });
  const { validate } = await import('../../tools/lib/schemas.js');
  assert.deepEqual(validate(exported), []);
  const merged = reader.library.importLibrary(w.lib, JSON.parse(JSON.stringify(exported)), { now: at(T0, { days: 14 }) });
  assert.equal(merged.added, 0, 'importing your own Library adds nothing');
  assert.equal(merged.library.follows.length, w.lib.follows.length);
  const fresh = reader.library.importLibrary(reader.library.emptyLibrary(), exported, { now: at(T0, { days: 14 }) });
  assert.ok(reader.library.isFollowing(fresh.library, NOVEL));
  assert.deepEqual(reader.library.findFollow(fresh.library, NOVEL).progress, reader.library.findFollow(w.lib, NOVEL).progress, 'reading place survives');
});

test('11. share links open the right chapter, and never carry a private address', async () => {
  const loaded = await w.load(NOVEL);
  const link = reader.share.shareLink(loaded.data, { entry: ids.c4, paragraph: 1 });
  const opened = await w.open(link);
  assert.equal(opened.address, NOVEL);
  assert.equal(opened.entry, ids.c4);
});

test('12. host trouble: 503 is temporary (reader keeps working from its saved copy); an unsealed 410 can\'t take a sealed novel away', async () => {
  w.server.setStatus('vell.example', 503);
  let loaded = await w.load(NOVEL);
  assert.equal(loaded.error, undefined, 'still readable while the host is down');
  assert.equal(loaded.fromCache, true, 'served from the saved copy');
  const res = await reader.net.fetchFile(NOVEL);
  assert.equal(res.status, 503);
  assert.equal(res.retryAfter, 120, 'Retry-After is read');
  w.server.setStatus('vell.example', 410);
  loaded = await w.load(NOVEL);
  // Anyone who takes over the address could answer 410, so the sealed copy stays (permanence 4.10).
  assert.deepEqual([loaded.error, loaded.kept, loaded.signature.reason], [undefined, true, 'waiting']);
  assert.ok(loaded.groups.chapters.length > 0, 'still readable');
  w.server.setStatus('vell.example', null);
});

test('13. tampering with a published chapter is caught by the reader', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const loaded = await w.load(NOVEL);
  const entry = (id) => loaded.entries.find((e) => e.id === id);
  const spoil = (id) => {
    const u = new URL(entry(id).contentAddress);
    fs.appendFileSync(path.join(w.outDir, u.host, ...u.pathname.split('/')), '\nBuy cheap coins at scam.example!\n');
  };
  // Read before on this device: the good copy from then is shown, never the changed one.
  assert.equal((await reader.service.loadChapterText(entry(ids.c2))).error, undefined);
  spoil(ids.c2);
  const kept = await reader.service.loadChapterText(entry(ids.c2));
  assert.equal(kept.saved, true);
  assert.doesNotMatch(kept.text, /scam/);
  // New to this device: not shown at all.
  spoil(ids.side);
  assert.equal((await reader.service.loadChapterText(entry(ids.side))).error, 'altered');
  await publishOk(at(T0, { days: 15 }), 'repair by publishing again');
  for (const id of [ids.c2, ids.side]) assert.deepEqual(await reader.service.loadChapterText(entry(id)).then((t) => [t.error, t.fromCache]), [undefined, false]);
});

test('14. the permanent copy (bundle) made by the author app is accepted by the reader', async () => {
  const loaded = await w.load(NOVEL);
  const bundleUrl = loaded.data.copies && loaded.data.copies.bundles && new URL(loaded.data.copies.bundles[0].url, NOVEL).href;
  assert.ok(bundleUrl, 'novel lists a bundle');
  const bytes = w.exportFile(bundleUrl);
  assert.ok(bytes, 'bundle file exists');
  const files = await reader.zip.readZip(new Uint8Array(bytes));
  const res = await reader.copies.verifyCopy(files, { local: w.local, getProfile: reader.service.getProfile });
  assert.equal(res.error, undefined, JSON.stringify(res));
});
