// End-to-end: one author, several novels (one in Arabic, right to left), a translation, and an unsigned author.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, reader, at } from '../lib/world.mjs';

const T0 = '2026-09-01T12:00:00.000Z';
const w = await makeWorld({ authorName: 'Mira Okon', authorHost: 'mira.example' });
test.after(() => w.close());

test('one author, three novels: the reader lists them all from the profile, each verified', async () => {
  const a = w.createNovel({ title: 'Salt and Iron', address: 'https://salt.example/' });
  const b = w.createNovel({ title: 'The Quiet Orchard', address: 'https://mira.example/orchard/', novel: { status: 'completed' } });
  const c = w.createNovel({ title: 'فانوس الملح', address: 'https://mira.example/ar/', language: 'ar', novel: { language: 'ar' } });
  for (const s of [a, b, c]) w.addEntry(s, { title: s === c ? 'الفصل الأول' : 'One', number: 1, published: at(T0, { days: -1 }), text: s === c ? 'نص *الفصل* الأول.\n' : 'Text.\n' });
  // The Arabic novel is an official translation of the first.
  w.update(a, (p) => { p.novel.translations = [{ language: 'ar', url: 'https://mira.example/ar/novel.json' }]; });
  w.update(c, (p) => { p.novel.original = { language: 'en', url: 'https://salt.example/novel.json' }; });
  const res = await w.publish(T0);
  assert.equal(res.written, true, JSON.stringify(res.problems.filter((p) => p.level === 'error')));
  const v = w.validate(T0);
  assert.deepEqual(v.errors, []);
  assert.equal(v.verified.length, 3);

  const opened = await w.open('https://mira.example/author.json');
  assert.equal(opened.error, undefined, JSON.stringify(opened));
  const prof = await reader.service.getProfile('https://mira.example/author.json');
  assert.equal(prof.profile.novels.length, 3);
  for (const n of prof.profile.novels) {
    const loaded = await w.load(n);
    assert.equal(loaded.error, undefined, n);
    assert.equal(reader.novel.isVerifiedBy(n, loaded.data.authors[0], prof.address, prof.profile), true, `${n} verified`);
    assert.equal(loaded.signature.state, 'verified', `${n} signature`);
  }
});

test('the Arabic novel is laid out right to left, and its text draws correctly', async () => {
  const loaded = await w.load('https://mira.example/ar/novel.json');
  assert.equal(reader.novel.textDirection(loaded.data), 'rtl');
  const t = await reader.service.loadChapterText(w.chapters(loaded)[0]);
  assert.match(w.renderText(t.text).html, /<em>الفصل<\/em>/);
});

test('the translation is official because both novels link to each other', async () => {
  const en = await w.load('https://salt.example/novel.json');
  const ar = await w.load('https://mira.example/ar/novel.json');
  assert.equal(reader.novel.translationIsOfficial('https://mira.example/ar/novel.json', ar.data, 'https://salt.example/novel.json', en.data), true);
});

test('an author without a seal still publishes; the reader shows the novel as unsigned, not broken', async () => {
  const u = await makeWorld({ authorName: 'No Seal', authorHost: 'noseal.example', sign: false });
  try {
    const s = u.createNovel({ title: 'Unsigned Story', address: 'https://unsigned.example/', copies: { allowed: false, bundle: false } });
    u.addEntry(s, { title: 'Start', number: 1, published: at(T0, { days: -1 }) });
    const res = await u.publish(T0);
    assert.equal(res.written, true, JSON.stringify(res.problems.filter((p) => p.level === 'error')));
    assert.deepEqual(u.validate(T0).errors, []);
    const loaded = await u.load('https://unsigned.example/novel.json');
    assert.equal(loaded.error, undefined);
    assert.equal(loaded.signature.state, 'unsigned');
  } finally {
    await u.close();
  }
});
