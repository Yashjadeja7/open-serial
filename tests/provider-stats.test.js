'use strict';
// Popularity totals at the reference account provider (community §4.2, readers 9.3a): totals only,
// each account counted once, a threshold of at least 10, opt-out, and checks the validator runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../tools/lib/schemas');
const rules = require('../tools/lib/rules');
const { startProvider, Browser, field, signUp, signInApp, api, clock } = require('../provider/test-support');

const NOVEL = 'https://tide.example/novel.json';
const MOVED = 'https://tide-new-home.example/novel.json';
const ID = 'urn:uuid:11111111-2222-4333-8444-555555555555';
const DAY = 86400000;

async function readers(p, n, { count = true, apps = 1 } = {}) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const b = new Browser(p.base);
    await signUp(b, { name: `Reader ${out.length}`, email: `r${Math.random().toString(36).slice(2)}@example.com`, count });
    const tokens = [];
    for (let a = 0; a < apps; a++) tokens.push((await signInApp(p.base, b, { scope: 'openid profile openserial:library openserial:reviews' })).access_token);
    out.push({ b, tokens });
  }
  return out;
}

const iso = (now) => new Date(now()).toISOString();
function library(now, follows) {
  return { spec: '1.0', kind: 'library', exported: iso(now), follows: follows.map((f) => ({ followed: iso(now), updated: iso(now), ...f })) };
}

async function sync(p, token, lib) {
  const cur = await api(p.base, 'GET', '/api/library', { token });
  const res = await api(p.base, 'PUT', '/api/library', { token, json: lib, headers: { 'if-match': cur.etag } });
  assert.equal(res.status, 204, JSON.stringify(res.json));
}

async function stats(p, query = `novel=${encodeURIComponent(NOVEL)}`) {
  const res = await api(p.base, 'GET', `/api/stats?${query}`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.deepEqual(validate(res.json), [], 'valid against the stats schema');
  assert.deepEqual(rules.checkStats(res.json), [], 'consistent (the validator\'s own checks)');
  return res.json;
}

test('followers: each account once, however many apps and devices it syncs from', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { tokens: { access_seconds: 40 * 86400 } } });
  t.after(() => p.close());
  const people = await readers(p, 12, { apps: 2 });
  for (const r of people) {
    await sync(p, r.tokens[0], library(now, [{ novel: NOVEL }]));
    await sync(p, r.tokens[1], library(now, [{ novel: NOVEL, title: 'Tide' }])); // the same reader's second app
  }
  const s = await stats(p);
  assert.equal(s.followers, 12, 'not 24');
  assert.equal(s.provider, p.cfg.issuer);
  assert.equal(s.threshold, 10);
  assert.deepEqual(s.new_followers, { '7d': 12, '30d': 12 });
  assert.equal(JSON.stringify(s).includes('Reader'), false, 'nothing about any single reader');
  // Unfollowing (readers 8.4) lowers the total; three gone leaves 9, below the threshold: left out.
  for (const r of people.slice(0, 3)) await sync(p, r.tokens[0], library(now, [{ novel: NOVEL, followed: '2026-11-01T00:00:00Z', unfollowed: iso(now) }]));
  const after = await stats(p);
  assert.equal(after.followers, undefined, 'fewer than 10: left out, never shown as 9');
  assert.equal(after.new_followers, undefined);
});

test('readers, chapters read and readers per chapter come from reading the provider saw', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { tokens: { access_seconds: 40 * 86400 } } });
  t.after(() => p.close());
  const people = await readers(p, 11);
  // Day 0: everyone follows; an imported history (read_through 40, followed long ago) adds no "chapters read".
  for (const r of people) await sync(p, r.tokens[0], library(now, [{ novel: NOVEL, followed: '2026-06-01T00:00:00Z', read_through: 40 }]));
  let s = await stats(p);
  assert.equal(s.chapters_read, undefined);
  assert.equal(s.readers, undefined);
  assert.equal(s.new_followers, undefined, 'the app says they followed in June: not new');
  // Day 1: each reads two more chapters and is now in chapter 43.
  now.advance(DAY);
  for (const r of people) await sync(p, r.tokens[0], library(now, [{ novel: NOVEL, followed: '2026-06-01T00:00:00Z', read_through: 42, progress: { entry: 'chapter-43', position: 0.2, updated: iso(now) } }]));
  s = await stats(p);
  assert.deepEqual(s.readers, { '7d': 11, '30d': 11 });
  assert.deepEqual(s.chapters_read, { '7d': 22, '30d': 22 });
  assert.deepEqual(s.by_entry, [{ entry: 'chapter-43', readers_30d: 11 }]);
  // Nobody claims 5,000 chapters in a day.
  await sync(p, people[0].tokens[0], library(now, [{ novel: NOVEL, followed: '2026-06-01T00:00:00Z', read_through: 5042 }]));
  s = await stats(p);
  assert.ok(s.chapters_read['7d'] <= 22 + 200, `capped: ${s.chapters_read['7d']}`);
  // Ten days later: nobody read this week, but they did this month.
  now.advance(10 * DAY);
  s = await stats(p);
  assert.equal(s.readers['7d'], undefined);
  assert.equal(s.readers['30d'], 11);
  assert.equal(s.chapters_read['7d'], undefined, 'only given with the matching reader count');
  // Forty days later: nothing recent at all.
  now.advance(30 * DAY);
  s = await stats(p);
  assert.equal(s.readers, undefined);
  assert.equal(s.by_entry, undefined);
  assert.equal(s.followers, 11);
});

test('readers who opt out, and brand-new accounts, are not counted', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { stats: { min_account_age_days: 7 }, tokens: { access_seconds: 40 * 86400 } } });
  t.after(() => p.close());
  const counted = await readers(p, 10);
  const notCounted = await readers(p, 3, { count: false });
  for (const r of [...counted, ...notCounted]) await sync(p, r.tokens[0], library(now, [{ novel: NOVEL }]));
  assert.equal((await stats(p)).followers, undefined, 'accounts younger than 7 days don\'t count yet');
  now.advance(8 * DAY);
  assert.equal((await stats(p)).followers, 10, 'the three who opted out at sign-up aren\'t counted');
  // One more opts out from the account page: their summary is deleted at once.
  const account = await counted[0].b.get('/account');
  await counted[0].b.post('/account/settings', { csrf: field(account.text, 'csrf'), sync_private: '1' });
  assert.equal((await stats(p)).followers, undefined);
  const sub = JSON.parse(Buffer.from(counted[0].tokens[0].split('.')[1], 'base64url').toString()).sub;
  assert.equal(await p.ctx.store.get(`reading:${sub}`), null, 'the opted-out reader\'s summary is gone');
  assert.ok(await p.ctx.store.get(`reading:${JSON.parse(Buffer.from(counted[1].tokens[0].split('.')[1], 'base64url').toString()).sub}`), 'others\' are kept');
});

test('a moved novel: each reader counts once, and nobody can borrow another novel\'s numbers', async (t) => {
  const now = clock();
  const p = await startProvider({ now, overrides: { tokens: { access_seconds: 40 * 86400 } } });
  t.after(() => p.close());
  const people = await readers(p, 10);
  // Half saw the move (one follow with `previous`), half still follow the old address, and one has
  // both as separate follows (an app that didn't merge them).
  for (const [i, r] of people.entries()) {
    const follows = i < 5 ? [{ novel: MOVED, previous: [NOVEL] }] : i === 9 ? [{ novel: NOVEL }, { novel: MOVED }] : [{ novel: NOVEL }];
    await sync(p, r.tokens[0], library(now, follows));
  }
  assert.equal((await stats(p, `novel=${encodeURIComponent(NOVEL)}`)).followers, 10, 'reader 9 follows both addresses and counts once');
  assert.equal((await stats(p, `novel=${encodeURIComponent(MOVED)}`)).followers, undefined, 'six know the new address: below the threshold');
  // Stars come only from reviews at the address asked about (community 3.2.8, 4.2.5).
  const review = await api(p.base, 'POST', '/api/reviews', { token: people[0].tokens[0], json: { novel: MOVED, novel_id: ID, rating: 4 } });
  assert.equal(review.status, 201);
  const atMoved = await stats(p, `novel=${encodeURIComponent(MOVED)}&novel_id=${encodeURIComponent(ID)}`);
  assert.equal(atMoved.novel_id, ID);
  assert.deepEqual(atMoved.ratings, { count: 1, average: 4, verified_count: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 } });
  const atOld = await stats(p, `novel=${encodeURIComponent(NOVEL)}&novel_id=${encodeURIComponent(ID)}`);
  assert.equal(atOld.followers, 10);
  assert.equal(atOld.ratings, undefined, 'a review at another address isn\'t counted here because it names the same id');
  // A spammer's review at another address, claiming the novel's id, changes nothing: not its stars,
  // and not the spam novel's numbers.
  const SPAM = 'https://spam.example/novel.json';
  const spammer = (await readers(p, 1))[0];
  await sync(p, spammer.tokens[0], library(now, [{ novel: SPAM, previous: [NOVEL] }]));
  assert.equal((await api(p.base, 'POST', '/api/reviews', { token: spammer.tokens[0], json: { novel: SPAM, novel_id: ID, rating: 1 } })).status, 201);
  assert.deepEqual((await stats(p, `novel=${encodeURIComponent(MOVED)}&novel_id=${encodeURIComponent(ID)}`)).ratings, atMoved.ratings, 'the spam review doesn\'t touch the real novel\'s stars');
  assert.deepEqual((await stats(p, `novel=${encodeURIComponent(MOVED)}`)).ratings, atMoved.ratings);
  assert.equal((await stats(p, `novel=${encodeURIComponent(NOVEL)}&novel_id=${encodeURIComponent(ID)}`)).ratings, undefined);
  // Listing by id still finds both (collectors check each review's `novel` themselves).
  const byId = await api(p.base, 'GET', `/api/reviews?novel_id=${encodeURIComponent(ID)}`);
  assert.deepEqual(byId.json.items.map((r) => r.novel).sort(), [MOVED, SPAM].sort());
  assert.equal((await stats(p, `novel=${encodeURIComponent(SPAM)}`)).followers, undefined, 'only the spammer counts for the spam address');
  assert.equal((await stats(p, `novel=${encodeURIComponent(NOVEL)}`)).followers, 11, 'claiming an old address adds just that one reader');
  // The id alone isn't enough to count reading.
  assert.equal((await api(p.base, 'GET', `/api/stats?novel_id=${encodeURIComponent(ID)}`)).status, 400);
  assert.equal((await api(p.base, 'GET', '/api/stats')).status, 400);
  assert.equal((await api(p.base, 'GET', `/api/stats?novel=${encodeURIComponent('http://plain.example/novel.json')}`)).status, 400);
});

test('a novel nobody here follows still answers, with no totals (so "none" and "a few" look the same)', async (t) => {
  const p = await startProvider();
  t.after(() => p.close());
  const s = await stats(p, `novel=${encodeURIComponent('https://quiet.example/novel.json')}`);
  assert.deepEqual(Object.keys(s).sort(), ['generated', 'kind', 'novel', 'provider', 'spec', 'threshold']);
});
