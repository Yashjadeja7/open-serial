// End-to-end: a long novel. The author app moves old chapters into archives; the reader app reads them all,
// checks their fingerprints, and only re-downloads what changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, reader, at } from '../lib/world.mjs';

const T0 = '2026-06-01T00:00:00.000Z';
const NOVEL = 'https://long.example/novel.json';
const w = await makeWorld({ authorName: 'Long Author', authorHost: 'longauthor.example' });
test.after(() => w.close());

let slug;
const addMany = (from, to) => {
  for (let i = from; i <= to; i++) w.addEntry(slug, { title: `Chapter ${i}`, number: i, published: at(T0, { hours: i }), text: `Chapter ${i} text.\n` });
};

test('260 chapters: archives appear, everything validates, the reader gets all 260 in order', async () => {
  slug = w.createNovel({ title: 'A Very Long Road', address: 'https://long.example/', copies: { allowed: false, bundle: false } });
  addMany(1, 260);
  const res = await w.publish(at(T0, { days: 20 }));
  assert.equal(res.written, true, JSON.stringify(res.problems.filter((p) => p.level === 'error')));
  assert.deepEqual(w.validate(at(T0, { days: 20 })).errors, []);
  const main = JSON.parse(w.exportFile(NOVEL));
  assert.ok(main.archives && main.archives.length >= 1, 'has archives');
  assert.ok(main.entries.length <= 200, `main file holds ${main.entries.length} entries`);
  assert.equal(main.total_entries, 260);
  const loaded = await w.load(NOVEL);
  assert.equal(loaded.error, undefined);
  assert.equal(loaded.archivesLoaded, true);
  const ch = w.chapters(loaded);
  assert.equal(ch.length, 260);
  assert.deepEqual(ch.slice(0, 3).map((e) => e.number), [1, 2, 3]);
  assert.equal((await reader.service.loadChapterText(ch[0])).text, 'Chapter 1 text.\n', 'oldest chapter readable from its archive');
  w.follow(NOVEL, main.title, at(T0, { days: 20 }));
  w.see(NOVEL, loaded.entries);
});

test('60 more chapters: old archive files never change; only the new ones are "new"', async () => {
  const before = w.exportSnapshot();
  addMany(261, 320);
  const res = await w.publish(at(T0, { days: 30 }));
  assert.equal(res.written, true);
  assert.deepEqual(w.validate(at(T0, { days: 30 })).errors, []);
  const after = w.exportSnapshot();
  const oldArchives = [...before.keys()].filter((f) => /archive/.test(f));
  assert.ok(oldArchives.length > 0);
  for (const f of oldArchives) assert.equal(after.get(f), before.get(f), `${f} changed`);
  const loaded = await w.load(NOVEL);
  assert.equal(w.chapters(loaded).length, 320);
  const fresh = w.newFor(NOVEL, loaded.entries);
  assert.equal(fresh.length, 60);
  assert.equal(fresh[0].number, 261);
});

test('a reader 300 chapters in keeps a tiny Library entry ("read through")', async () => {
  const loaded = await w.load(NOVEL);
  const ch = w.chapters(loaded);
  w.lib = reader.library.markRead(w.lib, NOVEL, ch[299].id, ch, { now: at(T0, { days: 31 }) });
  const f = reader.library.findFollow(w.lib, NOVEL);
  assert.ok(f.read_through >= 300 || (f.read || []).length <= 5, JSON.stringify(f).slice(0, 200));
  assert.ok(JSON.stringify(f).length < 1024, `follow is ${JSON.stringify(f).length} bytes`);
});
