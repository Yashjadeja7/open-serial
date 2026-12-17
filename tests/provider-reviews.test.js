'use strict';
// Reviews at the reference account provider (community §3): the reader owns them, one per novel or
// chapter, edits and deletion by the reader only, verified readers, paging, moderation.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { validate } = require('../tools/lib/schemas');
const { startProvider, Browser, signUp, signInApp, api, clock } = require('../provider/test-support');

const NOVEL = 'https://saltlantern.example/novel.json';
const ID = 'urn:uuid:5a1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f40';
const SCOPE = 'openid profile openserial:library openserial:reviews';

async function reader(p, name) {
  const b = new Browser(p.base);
  await signUp(b, { name, email: `${name.toLowerCase().replace(/\W/g, '')}-${crypto.randomBytes(3).toString('hex')}@example.com` });
  const s = await signInApp(p.base, b, { scope: SCOPE });
  return { b, token: s.access_token, sub: JSON.parse(Buffer.from(s.id_token.split('.')[1], 'base64url').toString()).sub };
}
const local = (p, id) => id.replace(p.cfg.issuer, '');

test('write, read, edit and delete a review; every answer fits the schema', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const mira = await reader(p, 'Mira');
  const posted = await api(p.base, 'POST', '/api/reviews', { token: mira.token, json: { novel: NOVEL, novel_id: ID, rating: 5, title: 'Quietly terrifying', text: 'Every chapter ends on a *hook*.', spoiler: false, read_up_to: 'drowned-bell' } });
  assert.equal(posted.status, 201, JSON.stringify(posted.json));
  assert.equal(posted.headers.get('location'), posted.json.id);
  assert.match(posted.json.id, /^https:\/\/accounts\.test\/api\/reviews\/r-[a-z0-9]+$/, 'the permanent address is {reviews}/{id}');
  assert.deepEqual(posted.json.reviewer, { name: 'Mira', id: mira.sub });
  assert.equal(posted.json.reviewer.id.includes('@'), false, 'never an email');
  assert.deepEqual(validate({ spec: '1.0', kind: 'reviews', items: [posted.json] }), []);

  const list = await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}`);
  assert.equal(list.status, 200);
  assert.deepEqual(validate(list.json), []);
  assert.equal(list.json.items.length, 1);
  assert.equal(list.headers.get('access-control-allow-origin'), '*');
  const byId = await api(p.base, 'GET', `/api/reviews?novel_id=${encodeURIComponent(ID)}`);
  assert.deepEqual(byId.json.items.map((r) => r.id), [posted.json.id]);
  const one = await api(p.base, 'GET', local(p, posted.json.id));
  assert.deepEqual(validate(one.json), []);
  assert.equal(one.json.items[0].id, posted.json.id);

  const edited = await api(p.base, 'PUT', local(p, posted.json.id), { token: mira.token, json: { rating: 4, text: 'Still great, slower in the middle.' } });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.rating, 4);
  assert.equal(edited.json.title, undefined, 'editing replaces the review');
  assert.ok(edited.json.edited);
  assert.equal(edited.json.published, posted.json.published);
  assert.equal((await api(p.base, 'PUT', local(p, posted.json.id), { token: mira.token, json: { rating: 4, novel: 'https://other.example/novel.json' } })).status, 422);

  // Name changes show on existing reviews.
  const account = await mira.b.get('/account');
  await mira.b.post('/account/profile', { csrf: /name="csrf" value="([^"]+)"/.exec(account.text)[1], name: 'Mira K.', picture: 'https://pics.example/mira.png' });
  const renamed = (await api(p.base, 'GET', local(p, posted.json.id))).json.items[0].reviewer;
  assert.deepEqual(renamed, { name: 'Mira K.', id: mira.sub, avatar: 'https://pics.example/mira.png' });

  assert.equal((await api(p.base, 'DELETE', local(p, posted.json.id), { token: mira.token })).status, 204);
  assert.equal((await api(p.base, 'GET', local(p, posted.json.id))).status, 410, 'deleted reviews say "gone", so collectors drop them');
  assert.equal((await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}`)).json.items.length, 0);
  assert.equal((await api(p.base, 'POST', '/api/reviews', { token: mira.token, json: { novel: NOVEL, rating: 3 } })).status, 201, 'after deleting, the reader may review again');
});

test('one review per reader per novel, and one per chapter; chapter reviews stay out of the rating', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const mira = await reader(p, 'Mira');
  const post = (json) => api(p.base, 'POST', '/api/reviews', { token: mira.token, json });
  const first = await post({ novel: NOVEL, novel_id: ID, rating: 5 });
  assert.equal(first.status, 201);
  const dup = await post({ novel: NOVEL, rating: 2 });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.existing, first.json.id);
  assert.equal(dup.headers.get('location'), first.json.id);
  // Same novel at its new address, recognised by its permanent id.
  assert.equal((await post({ novel: 'https://new-home.example/novel.json', novel_id: ID, rating: 1 })).status, 409);
  const chapter = await post({ novel: NOVEL, novel_id: ID, entry: 'second-path', rating: 2, text: 'This chapter dragged.' });
  assert.equal(chapter.status, 201);
  assert.equal(chapter.json.entry, 'second-path');
  assert.equal((await post({ novel: NOVEL, entry: 'second-path', rating: 4 })).status, 409);
  assert.equal((await post({ novel: NOVEL, entry: 'low-tide', rating: 4 })).status, 201);
  const chapterList = await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}&entry=second-path`);
  assert.deepEqual(chapterList.json.items.map((r) => r.id), [chapter.json.id]);
  const all = await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}`);
  assert.equal(all.json.items.length, 3);
  const stats = await api(p.base, 'GET', `/api/stats?novel=${encodeURIComponent(NOVEL)}`);
  assert.deepEqual(stats.json.ratings, { count: 1, average: 5, verified_count: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 } }, 'chapter reviews don\'t count in the novel\'s stars');
});

test('only the reader who wrote a review can change or delete it; authors can only report it', async (t) => {
  const p = await startProvider({ overrides: { admin: { token_sha256: crypto.createHash('sha256').update('moderator-secret').digest('hex') } } });
  t.after(() => p.close());
  const mira = await reader(p, 'Mira');
  const author = await reader(p, 'The Author');
  const posted = await api(p.base, 'POST', '/api/reviews', { token: mira.token, json: { novel: NOVEL, rating: 1, text: 'Not for me.' } });
  assert.equal((await api(p.base, 'DELETE', local(p, posted.json.id), { token: author.token })).status, 403);
  assert.equal((await api(p.base, 'PUT', local(p, posted.json.id), { token: author.token, json: { rating: 5 } })).status, 403);
  assert.equal((await api(p.base, 'DELETE', local(p, posted.json.id))).status, 401);
  // Without the reviews permission, an app can't post.
  const b = new Browser(p.base);
  await signUp(b, { email: 'nope@example.com' });
  const libOnly = await signInApp(p.base, b, { scope: 'openid openserial:library' });
  assert.equal((await api(p.base, 'POST', '/api/reviews', { token: libOnly.access_token, json: { novel: NOVEL, rating: 5 } })).status, 403);
  // Anyone may report abuse; the provider's moderators decide.
  assert.equal((await api(p.base, 'POST', `${local(p, posted.json.id)}/report`, { json: { reason: 'I think this is spam' } })).status, 202);
  assert.equal((await api(p.base, 'POST', `${local(p, posted.json.id)}/report`, { json: {} })).status, 422);
  assert.equal((await api(p.base, 'GET', '/admin/reports')).status, 401);
  assert.equal((await api(p.base, 'GET', '/admin/reports', { token: 'guess' })).status, 401);
  const reports = await api(p.base, 'GET', '/admin/reports', { token: 'moderator-secret' });
  assert.equal(reports.json.reports[0].review, posted.json.id);
  // A moderator decides it's a real opinion: nothing happens. If it were abuse, it could be hidden:
  assert.equal((await api(p.base, 'POST', `/admin${local(p, posted.json.id).replace('/api', '')}/hide`, { token: 'moderator-secret', json: { reason: 'harassment' } })).status, 200);
  assert.equal((await api(p.base, 'GET', local(p, posted.json.id))).status, 410);
  assert.equal((await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}`)).json.items.length, 0);
  assert.equal((await api(p.base, 'POST', `/admin${local(p, posted.json.id).replace('/api', '')}/restore`, { token: 'moderator-secret' })).status, 200);
  assert.equal((await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}`)).json.items.length, 1);
});

test('review fields are checked: stars 1-5, lengths, addresses, chapter ids', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const mira = await reader(p, 'Mira');
  const post = (json) => api(p.base, 'POST', '/api/reviews', { token: mira.token, json });
  for (const bad of [
    { novel: NOVEL, rating: 0 }, { novel: NOVEL, rating: 6 }, { novel: NOVEL, rating: 4.5 }, { novel: NOVEL, rating: '5' }, { novel: NOVEL },
    { novel: 'http://plain-http.example/novel.json', rating: 5 }, { novel: 'not an address', rating: 5 }, { rating: 5 },
    { novel: NOVEL, rating: 5, novel_id: 'not-a-urn' }, { novel: NOVEL, rating: 5, title: 'x'.repeat(201) }, { novel: NOVEL, rating: 5, text: 'x'.repeat(20001) },
    { novel: NOVEL, rating: 5, entry: '../../etc' }, { novel: NOVEL, rating: 5, spoiler: 'yes' }, { novel: NOVEL, rating: 5, text: 'bell\u0007' },
  ]) {
    const res = await post(bad);
    assert.ok(res.status === 422 || res.status === 400, `${JSON.stringify(bad).slice(0, 80)} -> ${res.status}`);
  }
  assert.equal((await post({ novel: 'http://localhost:8080/novel.json', rating: 5 })).status, 201, 'localhost is fine while testing, as the schema allows');
});

test('fake-review defences: new accounts wait, and each account has hourly and daily limits', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { reviews: { min_account_age_hours: 24, per_hour: 2, per_day: 3 } } });
  t.after(() => p.close());
  const mira = await reader(p, 'Mira');
  const post = (n) => api(p.base, 'POST', '/api/reviews', { token: mira.token, json: { novel: `https://n${n}.example/novel.json`, rating: 5 } });
  const early = await post(0);
  assert.equal(early.status, 403);
  assert.equal(early.json.error, 'account_too_new');
  assert.ok(Number(early.headers.get('retry-after')) > 0);
  now.advance(25 * 3600000);
  // The access token from yesterday has expired by now: sign in again (refresh would do the same).
  const s = await signInApp(p.base, mira.b, { scope: SCOPE });
  mira.token = s.access_token;
  assert.equal((await post(1)).status, 201);
  assert.equal((await post(2)).status, 201);
  assert.equal((await post(3)).status, 429, 'hourly limit');
});

test('verified_reader: the synced Library showed finished chapters well before the review', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { reviews: { verified_after_hours: 24 }, tokens: { access_seconds: 7 * 86400 } } });
  t.after(() => p.close());
  const mira = await reader(p, 'Mira');
  const lib = (readThrough) => ({ spec: '1.0', kind: 'library', exported: new Date(now()).toISOString(), follows: [{ novel: NOVEL, followed: '2026-11-01T00:00:00Z', updated: new Date(now()).toISOString(), read_through: readThrough }] });
  const etag = (await api(p.base, 'GET', '/api/library', { token: mira.token })).etag;
  // Following but nothing finished: not verified.
  const saved = await api(p.base, 'PUT', '/api/library', { token: mira.token, json: lib(0), headers: { 'if-match': etag } });
  now.advance(48 * 3600000);
  const early = await api(p.base, 'POST', '/api/reviews', { token: mira.token, json: { novel: NOVEL, rating: 5 } });
  assert.equal(early.json.verified_reader, false);
  // Finished three chapters; reviewing straight away isn't enough...
  await api(p.base, 'PUT', '/api/library', { token: mira.token, json: lib(3), headers: { 'if-match': saved.etag } });
  const soon = await api(p.base, 'PUT', local(p, early.json.id), { token: mira.token, json: { rating: 5 } });
  assert.equal(soon.json.verified_reader, false, 'the reading must be seen a day before');
  // ...but a day later, an edit re-checks and the review is verified.
  now.advance(25 * 3600000);
  const later = await api(p.base, 'PUT', local(p, early.json.id), { token: mira.token, json: { rating: 5, text: 'Read more now.' } });
  assert.equal(later.json.verified_reader, true);
  const about = await mira.b.get('/about');
  assert.match(about.text, /read it/, 'the provider says how it decides (3.2.4)');
});

test('paging returns every review exactly once, newest first', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { tokens: { access_seconds: 86400 } } });
  t.after(() => p.close());
  const ids = [];
  for (let i = 0; i < 23; i++) {
    const r = await reader(p, `Reader ${i}`);
    if (i % 4 !== 0) now.advance(60000); // some share a timestamp, to test tie-breaking
    const res = await api(p.base, 'POST', '/api/reviews', { token: r.token, json: { novel: NOVEL, rating: 1 + (i % 5) } });
    ids.push(res.json.id);
  }
  const seen = [];
  let next = null;
  let pages = 0;
  do {
    const res = await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}&limit=5${next ? `&after=${next}` : ''}`);
    assert.deepEqual(validate(res.json), []);
    assert.ok(res.json.items.length <= 5);
    seen.push(...res.json.items);
    next = res.json.next;
    pages++;
  } while (next);
  assert.equal(pages, 5);
  assert.deepEqual(seen.map((r) => r.id).sort(), [...ids].sort());
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i - 1].published >= seen[i].published);
  assert.equal((await api(p.base, 'GET', '/api/reviews')).status, 400, 'a novel must be named');
  assert.equal((await api(p.base, 'GET', `/api/reviews?novel=${encodeURIComponent(NOVEL)}&after=garbage`)).status, 400);
});
