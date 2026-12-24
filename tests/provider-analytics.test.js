'use strict';
// Numbers for authors at the reference account provider (community §7): what counts and what doesn't,
// on every store; files that never change once final; only for the author; gone when the site is.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { startProvider, Browser, api, clock, field, openTestPostgres, startFakeRedis, author, raw, unzip, hashInAddress, testConfig, APP } = require('../provider/test-support');
const { RedisRestStore } = require('../provider/lib/store-redis');
const { secretsAsEnv } = require('../provider/lib/config');
const { nodeHandler, webHandler } = require('../provider/lib/serverless');
const { createProvider } = require('../provider/lib/app');
const { validate } = require('../tools/lib/schemas');
const { checkAnalytics } = require('../tools/lib/rules');

const ROOT = path.join(__dirname, '..');
const HOME = 'https://accounts.test/@rhea/';
const DAY = 86400000;
const LONG = { tokens: { access_seconds: 500 * 86400 }, sessions: { days: 500 } }; // so tests can move the clock without signing in again

// Each store, and a way to see everything in it.
const STORES = {
  files: async () => ({ dump: (p) => JSON.stringify([...p.ctx.store.items].filter(([k, v]) => v && !k.startsWith('rl:'))), close: () => {} }),
  postgres: async () => {
    const pg = await openTestPostgres();
    const rows = async (sql) => (await pg.db.query(sql)).rows;
    return { store: pg.store, dump: async () => JSON.stringify([await rows("SELECT key, value FROM osp_items WHERE key NOT LIKE 'rl:%'"), await rows('SELECT key, name, n::int FROM osp_counts')]), close: pg.close };
  },
  redis: async () => {
    const redis = await startFakeRedis();
    const show = (v) => (v instanceof Map || v instanceof Set ? [...v] : v);
    return { store: new RedisRestStore({ url: redis.url, token: redis.token }), dump: async () => JSON.stringify([...redis.data].filter(([k]) => !k.startsWith('osp:rl:')).map(([k, e]) => [k, show(e.v)])), close: redis.close };
  },
};

async function start(t, { kind = 'files', now } = {}) {
  const kept = await STORES[kind]();
  const p = await startProvider({ now, overrides: LONG, ...(kept.store ? { store: kept.store } : {}) });
  t.after(async () => { await p.close(); await kept.close(); });
  return Object.assign(p, {
    dump: () => kept.dump(p),
    // Opens an address, and waits until it has been counted (or not).
    async open(at, options) { const res = await raw(p, `/@rhea/${at}`, options); await p.idle(); return res; },
  });
}
const valid = (file) => { assert.deepEqual([...validate(file), ...checkAnalytics(file)], []); return file; };
const numbers = async (a, folder, period) => { const res = await a.call('GET', `/api/publish/analytics/${folder}?period=${period}`); assert.equal(res.status, 200, JSON.stringify(res.json)); return valid(res.json); };
const opensOf = (file) => Object.fromEntries(file.chapters.map((c) => [c.entry, c.opens ?? 'not said']));

const chapter = (id, number, extra = {}) => ({ id, number, title: id, published: '2026-11-01T10:00:00Z', content: `${id}.md`, ...extra });
const SALT = {
  spec: '1.0', kind: 'novel', id: 'urn:uuid:7f0e8a52-3c1d-4a63-9b1f-2d5c7e9a1b34', self: `${HOME}salt/novel.json`, page: `${HOME}salt/`, title: 'Salt', campaigns: ['newsletter', 'ad-dec'],
  archives: [{ url: 'old/archive.json' }],
  entries: [chapter('three', 3, { published: '2026-11-30T10:00:00Z' }), chapter('two', 2, { content: 'texts/two%20b.md' }), chapter('news', undefined, { type: 'notice' }), chapter('sold', 4, { access: 'locked' })],
};
const MOSS = { ...SALT, entries: [chapter('a', 1)], archives: [] };
const site = (novel = SALT) => ({
  'author.json': '{"spec":"1.0","kind":"author"}', 'index.html': '<title>Rhea</title>', 'salt/novel.json': JSON.stringify(novel), 'salt/index.html': '<title>Salt</title>',
  'salt/old/archive.json': JSON.stringify({ spec: '1.0', kind: 'archive', entries: [chapter('one', 1, { content: '../one.md' })] }),
  'salt/one.md': '# One', 'salt/one.html': '<h1>One</h1>', 'salt/news.html': '<h1>Hello</h1>', 'salt/texts/two b.md': '# Two', 'salt/three.md': '# Three', 'salt/news.md': 'Hello', 'salt/sold.md': 'Soon', 'salt/style.css': 'p{}',
});

test('the counting rules are the host\'s, word for word', () => {
  const theirs = fs.readFileSync(path.join(ROOT, 'host', 'lib', 'analytics.mjs'), 'utf8');
  const asCommonJs = theirs.replace(/export \{([^}]*)\};\s*$/, 'module.exports = {$1};\n');
  assert.notEqual(asCommonJs, theirs);
  assert.equal(fs.readFileSync(path.join(ROOT, 'provider', 'lib', 'analytics.js'), 'utf8'), asCommonJs, 'copy host/lib/analytics.mjs to provider/lib/analytics.js, and turn its last statement into module.exports = { … };');
});

for (const kind of Object.keys(STORES)) {
  test(`${kind}: visits, campaign links and chapter opens, and nothing about who`, async (t) => {
    const p = await start(t, { kind, now: clock() });
    const a = await author(p, { address: 'rhea' });
    assert.equal((await a.publish('"empty"', { files: site() })).status, 200);
    const status = await a.state();
    assert.deepEqual(validate(status, 'publish-status'), []);
    assert.deepEqual(status.novels, [{ folder: 'salt', analytics: { url: 'https://accounts.test/api/publish/analytics/salt', since: '2026-12-01' } }]);

    const reader = { 'user-agent': 'Mozilla/5.0 (iPhone) Kestrel', 'x-forwarded-for': '203.0.113.77', cookie: 'who=mira-77', referer: 'https://forum.test/thread-77', 'accept-language': 'cy' };
    const get = (at, headers = {}, method = 'GET') => p.open(at, { method, headers: { ...reader, ...headers } });
    // The page: three visits, one from the newsletter. A tag nobody listed is an ordinary visit.
    const page = await get('salt/?from=newsletter');
    assert.equal(page.status, 200);
    await get('salt/index.html?from=for-mira');
    assert.equal((await get('salt/', { 'if-none-match': page.headers.etag })).status, 304);
    assert.equal((await get('salt?from=ad-dec')).headers.location, '/@rhea/salt/?from=ad-dec', 'the tag survives the way to the page');
    // Chapters: a whole answer or "nothing changed".
    const one = await get('salt/one.md');
    assert.equal((await get('salt/one.md', { 'if-none-match': one.headers.etag })).status, 304);
    await get('salt/one.html'); // the same chapter as a web page
    await get('salt/texts/two%20b.md');
    await get('salt/three.md');
    await get('salt/sold.md');
    // None of these count.
    assert.equal((await get('salt/one.md', {}, 'HEAD')).status, 200);
    assert.equal((await get('salt/one.md', { range: 'bytes=0-2' })).status, 206);
    assert.equal((await get('salt/one.md', { range: 'bytes=0-2', 'if-none-match': one.headers.etag })).status, 304);
    for (const ua of ['Mozilla/5.0 (compatible; Googlebot/2.1)', 'WhatsApp/2.23.20.0 A', 'facebookexternalhit/1.1']) { await get('salt/', { 'user-agent': ua }); await get('salt/one.md', { 'user-agent': ua }); }
    for (const at of ['', 'index.html', 'author.json', 'salt/novel.json', 'salt/news.md', 'salt/news.html', 'salt/style.css', 'salt/nothing.md']) await get(at);

    const res = await a.call('GET', '/api/publish/analytics/salt?period=2026-12');
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(valid(res.json), {
      spec: '1.0', kind: 'analytics', novel: `${HOME}salt/novel.json`, novel_id: SALT.id, counted_by: 'https://accounts.test/',
      period: { unit: 'month', name: '2026-12', from: '2026-12-01', to: '2026-12-31', final: false }, generated: '2026-12-01T10:00:00Z', threshold: 10, rounded_to: 5,
      page_visits: 3,
      chapters: [{ entry: 'one', opens: 3 }, { entry: 'two', opens: 1 }, { entry: 'three', opens: 1 }, { entry: 'sold' }], // a locked one: nothing while the month runs
      campaigns: [{ campaign: 'newsletter', visits: 1 }, { campaign: 'ad-dec', visits: 0 }],
    });
    assert.deepEqual((await numbers(a, 'salt', '2026-W49')).chapters, res.json.chapters);

    // Whatever a reader sends, none of it is anywhere.
    const everything = await p.dump();
    assert.match(everything, /open:one/, 'this does show what is stored');
    for (const trace of ['203.0.113', 'Kestrel', 'mira', 'thread-77', 'who=']) assert.ok(!everything.includes(trace), trace);
    assert.deepEqual(p.errors, []);
  });

  test(`${kind}: a crowd at the same moment is counted exactly`, async (t) => {
    const p = await start(t, { kind, now: clock() });
    const a = await author(p, { address: 'rhea' });
    await a.publish('"empty"', { files: site() });
    await Promise.all(Array.from({ length: 150 }, (_, i) => raw(p, `/@rhea/salt/${['', 'one.md', 'texts/two%20b.md'][i % 3]}`)));
    await p.idle();
    const file = await numbers(a, 'salt', '2026-12');
    assert.equal(file.page_visits, 50);
    assert.deepEqual(opensOf(file), { one: 50, two: 50, three: 0, sold: 'not said' });
    assert.deepEqual(p.errors, []);
  });

  test(`${kind}: taking the site down takes the numbers too, and a later site starts from nothing`, async (t) => {
    const now = clock();
    const p = await start(t, { kind, now });
    const a = await author(p, { address: 'rhea' });
    await a.publish('"empty"', { files: site() });
    await p.open('salt/one.md');
    now.advance(45 * DAY); // December is final: folded, and its file made
    await p.open('salt/one.md');
    await numbers(a, 'salt', '2026-12');
    const full = await p.dump();
    assert.match(full, /an:[^"]*:2026-12:done/);
    assert.match(full, /an:[^"]*:file:2026-12/);
    const before = await p.ctx.store.get('site:rhea');
    const files = await p.ctx.publish.liveFiles('rhea', before);

    assert.equal((await a.call('DELETE', '/api/publish/site')).status, 204);
    // An opening that was still being counted when the site went.
    p.ctx.analytics.served({ method: 'GET', headers: {} }, { statusCode: 200 }, { name: 'rhea', site: before, files, path: 'salt/one.md', from: null });
    await p.idle();
    const TRACES = /"(?:osp:)?(?:an|counted):|open:one|counting/;
    assert.doesNotMatch(await p.dump(), TRACES);
    assert.equal((await a.call('GET', '/api/publish/analytics/salt?period=2026-12')).json.error, 'unknown_novel');
    assert.deepEqual((await a.state()).novels, []);

    assert.equal((await a.publish('"empty"', { files: site() })).status, 200);
    assert.equal((await a.state()).novels[0].analytics.since, '2027-01-15');
    assert.equal((await numbers(a, 'salt', '2027-01')).chapters[0].opens, 0);
    await p.open('salt/one.md');

    // Deleting the account: nothing left either.
    const csrf = field((await a.browser.get('/account/delete')).text, 'csrf');
    assert.equal((await a.browser.post('/account/delete', { csrf, password: 'correct horse battery', confirm: '1' })).status, 200);
    assert.doesNotMatch(await p.dump(), TRACES);
    assert.deepEqual(p.errors, []);
  });
}

test('a take-down that was cut short is finished by trying again', async (t) => {
  const p = await start(t, { now: clock() });
  const a = await author(p, { address: 'rhea' });
  await a.publish('"empty"', { files: site() });
  await p.open('salt/one.md');
  const { batch } = p.ctx.store;
  p.ctx.store.batch = (ops) => (ops.some(([, key]) => key.startsWith('an:')) ? Promise.reject(new Error('the store is away')) : batch.call(p.ctx.store, ops));
  assert.equal((await a.call('DELETE', '/api/publish/site')).status, 500);
  assert.equal((await p.open('salt/one.md')).status, 410, 'down already');
  p.ctx.store.batch = batch;
  assert.equal((await a.call('DELETE', '/api/publish/site')).status, 204);
  assert.doesNotMatch(await p.dump(), /"an:|open:one|counting/);
});

test('weeks and months end, become final, and never change after that', async (t) => {
  const now = clock(Date.parse('2026-11-25T10:00:00Z')); // a Wednesday
  const p = await start(t, { now });
  const a = await author(p, { address: 'rhea' });
  await a.publish('"empty"', { files: site() });
  const times = async (n, at) => { for (let i = 0; i < n; i++) await raw(p, `/@rhea/${at}`); await p.idle(); };
  await times(3, 'salt/one.md');
  await times(12, 'salt/sold.md');
  assert.equal((await a.call('GET', '/api/publish/analytics/salt?period=all')).json.error, 'not_yet', 'no week is over');
  assert.equal((await a.call('GET', '/api/publish/analytics/salt?period=2026-12')).status, 404);
  now.set(Date.parse('2026-12-01T09:00:00Z')); // the next week, and the next month
  await times(4, 'salt/one.md');
  await times(3, 'salt/sold.md');

  const november = await numbers(a, 'salt', '2026-11');
  assert.equal(november.period.final, false);
  assert.deepEqual(opensOf(november), { one: 3, two: 0, three: 0, sold: 10 }, 'a locked chapter: to the nearest 5');
  now.set(Date.parse('2026-12-07T09:00:00Z'));
  const week = await numbers(a, 'salt', '2026-W49');
  assert.equal(week.chapters.find((c) => c.entry === 'one').opens, 4);
  assert.deepEqual(week.chapters.find((c) => c.entry === 'sold'), { entry: 'sold', few: ['opens'] }, 'under 10: not said');
  assert.deepEqual(opensOf(await numbers(a, 'salt', 'all')), { one: 7, two: 0, three: 0, sold: 15 });

  // The first reader of a day on which something became final makes those files, as things are then.
  now.set(Date.parse('2026-12-09T00:00:00Z'));
  await times(1, 'salt/one.md');
  const stored = JSON.parse(await p.dump()).map(([k]) => k);
  assert.equal(stored.filter((k) => /^an:.*:file:/.test(k)).map((k) => k.split(':').pop()).sort().join(), '2026-11,2026-W48');
  assert.ok(stored.some((k) => /^an:.*:2026-11:done$/.test(k)) && !stored.some((k) => /^an:.*:2026-11:n$/.test(k)), 'the days are gone, the totals per week stay');
  const final = await numbers(a, 'salt', '2026-11');
  assert.deepEqual([final.period.final, final.generated, final.chapters], [true, '2026-12-09T00:00:00Z', november.chapters]);

  // Then chapters go, and the file stays as it was.
  now.advance(40 * DAY);
  const { etag } = (await a.state()).site;
  await a.publish(etag, { files: site({ ...SALT, entries: SALT.entries.filter((e) => e.id !== 'three'), archives: [] }) });
  assert.deepEqual(await numbers(a, 'salt', '2026-11'), final);
  assert.deepEqual(opensOf(await numbers(a, 'salt', '2026-W49')), { two: 0, sold: 'not said', one: 4 }, 'a chapter taken out keeps its count');
  assert.deepEqual(opensOf(await numbers(a, 'salt', 'all')), { two: 0, sold: 15, one: 8 });

  // Before the novel was here, nothing was counted, and the file says so by leaving it out.
  const early = await numbers(a, 'salt', '2026-10');
  assert.deepEqual([early.page_visits, early.chapters, early.campaigns, early.period.final], [undefined, undefined, undefined, true]);
  assert.deepEqual(p.errors, []);
});

test('only the author gets the numbers, and only for their own novels', async (t) => {
  const p = await start(t, { now: clock() });
  const a = await author(p, { address: 'rhea' });
  await a.publish('"empty"', { files: { ...site(), 'my%20 tale/part 2/novel.json': JSON.stringify({ ...SALT, page: undefined, archives: undefined }), 'my%20 tale/part 2/three.md': '3', 'broken/novel.json': '{' } });
  const NUMBERS = '/api/publish/analytics/salt?period=2026-12';
  const none = await api(p.base, 'GET', NUMBERS);
  assert.equal(none.status, 401);
  assert.match(none.headers.get('www-authenticate'), /^Bearer /);
  assert.equal((await api(p.base, 'GET', NUMBERS, { token: 'made-up' })).status, 401);
  const desk = await author(p, { name: 'Ira', email: 'ira@example.com', scope: 'openid openserial:desk' });
  assert.deepEqual([(await desk.call('GET', NUMBERS)).status, (await desk.call('GET', NUMBERS)).json.error], [403, 'insufficient_scope']);
  const other = await author(p, { name: 'Kai', email: 'kai@example.com', address: 'kai' });
  assert.equal((await other.call('GET', NUMBERS)).json.error, 'unknown_novel', 'an author sees no other author\'s novel');
  await other.publish('"empty"', { files: { 'salt/novel.json': JSON.stringify(SALT) } });
  await p.open('salt/three.md');
  assert.equal(opensOf((await a.call('GET', NUMBERS)).json).three, 1);
  assert.equal(opensOf((await other.call('GET', NUMBERS)).json).three, 0, 'the same folder name, their own numbers');

  for (const period of ['', '2026', '2026-13', '2026-W54', '2026-12-01', 'week']) {
    const res = await a.call('GET', `/api/publish/analytics/salt?period=${period}`);
    assert.deepEqual([res.status, res.json.error], [400, 'invalid_request'], period);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  assert.equal((await a.call('GET', '/api/publish/analytics/salt')).status, 400);
  assert.equal((await a.call('GET', '/api/publish/analytics/salt?period=2027-01')).json.error, 'not_yet');
  for (const folder of ['pepper', 'salt/old', 'broken', '%E0%A4', '__proto__', '']) assert.equal((await a.call('GET', `/api/publish/analytics/${folder}?period=2026-12`)).json.error, 'unknown_novel', folder);
  assert.equal((await a.call('POST', NUMBERS, {})).status, 405);
  // Every answer to an app is private to its sign-in, errors too (publishing 1.4).
  for (const at of [NUMBERS, '/api/publish', '/api/publish/analytics/pepper?period=2026-12', `/api/publish/files/${hashInAddress('# One')}`, `/api/publish/files/${hashInAddress('nobody sent this')}`, '/api/publish/nothing']) {
    const { headers } = await a.call('GET', at);
    assert.deepEqual([headers.get('cache-control'), headers.get('vary'), headers.get('access-control-allow-origin')], ['no-store', 'Authorization', '*'], at);
  }

  // A folder with odd characters: the address in the status works as it is.
  const { url } = (await a.state()).novels.find((n) => n.folder === 'my%20 tale/part 2').analytics;
  assert.equal(url, 'https://accounts.test/api/publish/analytics/my%2520%20tale/part%202');
  await p.open('my%2520%20tale/part%202/three.md');
  const odd = await a.call('GET', `${new URL(url).pathname}?period=2026-12`);
  assert.equal(valid(odd.json).novel, `${HOME}my%2520%20tale/part%202/novel.json`);
  assert.equal(opensOf(odd.json).three, 1);
  assert.deepEqual(p.errors, []);
});

test('a planned novel is counted from the day it comes out, and nothing says so earlier', async (t) => {
  const now = clock();
  const p = await start(t, { now });
  const a = await author(p, { address: 'rhea' });
  const files = site();
  const later = { ...files, 'moss/novel.json': JSON.stringify(MOSS), 'moss/a.md': '# A' };
  const { etag } = (await a.publish('"empty"', { files }, { from: '2026-12-10T18:00:00Z', files: later })).json;
  assert.deepEqual((await a.state()).novels.map((n) => n.folder), ['salt']);
  assert.equal((await a.call('GET', '/api/publish/analytics/moss?period=2026-12')).json.error, 'unknown_novel');
  assert.equal((await p.open('moss/a.md')).status, 404);
  await a.publish(etag, { files }, { from: '2026-12-08T18:00:00Z', files: later }); // two days earlier after all
  now.set(Date.parse('2026-12-08T18:00:00Z'));
  await p.open('moss/a.md');
  assert.deepEqual((await a.state()).novels.map((n) => [n.folder, n.analytics.since]), [['moss', '2026-12-08'], ['salt', '2026-12-01']]);
  assert.deepEqual(opensOf(await numbers(a, 'moss', '2026-W50')), { a: 1 });
  // Publishing again changes neither the days nor the numbers, also for a novel that is taken out and put back.
  const state = await a.state();
  const out = await a.publish(state.site.etag, { files });
  assert.deepEqual((await a.state()).novels.map((n) => n.folder), ['salt']);
  now.advance(DAY);
  await a.publish(out.json.etag, { files: later });
  assert.deepEqual((await a.state()).novels, state.novels);
  assert.deepEqual(opensOf(await numbers(a, 'moss', '2026-W50')), { a: 1 });
});

test('odd novel files are still served, and simply not counted', async (t) => {
  const p = await start(t, { now: clock() });
  const a = await author(p, { address: 'rhea' });
  const odd = [
    '', 'null', '[]', '{"kind":"novel"}', '{"kind":"novel","entries":{}}', JSON.stringify({ ...SALT, private: true }),
    JSON.stringify({
      kind: 'novel', id: 7, page: 'http://[', campaigns: 'x', archives: [null, { url: 5 }, { url: 'https://elsewhere.test/a.json' }, { url: 'novel.json' }],
      entries: [null, 1, 'x', { id: '..' }, { id: '__proto__', published: 'soon', content: '../../../../x.md' }, { id: 'ok', content: 'one.md', published: 1e300 }, { id: 'ok', content: '%E0%A4.md' }],
    }),
  ];
  let etag = '"empty"';
  for (const [i, text] of odd.entries()) {
    etag = (await a.publish(etag, { files: { 'x/novel.json': text, 'x/index.html': `<p>${i}`, 'x/one.md': `# ${i}` } })).etag;
    assert.equal((await p.open('x/')).status, 200);
    assert.equal((await p.open('x/one.md')).text, `# ${i}`);
  }
  const last = await numbers(a, 'x', '2026-12');
  assert.equal(last.page_visits, 1);
  assert.deepEqual(last.chapters, [{ entry: '__proto__', opens: 0 }, { entry: 'ok', opens: 1 }]);
  // A novel at the top of the address, without a folder of its own.
  await a.publish(etag, { files: { 'novel.json': JSON.stringify({ ...SALT, archives: [], page: `${HOME}read.html` }), 'read.html': 'hi', 'three.md': '3' } });
  assert.deepEqual((await a.state()).novels, [{ folder: '', analytics: { url: 'https://accounts.test/api/publish/analytics', since: '2026-12-01' } }]);
  await p.open('read.html');
  await p.open('three.md');
  const top = (await a.call('GET', '/api/publish/analytics?period=2026-12')).json;
  assert.deepEqual([valid(top).page_visits, opensOf(top).three, top.novel], [1, 1, `${HOME}novel.json`]);
  assert.deepEqual(p.errors, []);
});

test('counting never gets in the way of reading', async (t) => {
  const p = await start(t, { now: clock() });
  const a = await author(p, { address: 'rhea' });
  await a.publish('"empty"', { files: site() });
  const { count } = p.ctx.store;
  let fail = null;
  p.ctx.store.count = () => new Promise((resolve, reject) => { fail = () => reject(new Error('the store is away')); });
  assert.equal((await raw(p, '/@rhea/salt/one.md')).text, '# One', 'answered while the counting still waits');
  while (!fail) await new Promise((r) => { setTimeout(r, 5); });
  fail();
  await p.idle();
  assert.match(p.errors.splice(0).join(), /the store is away/);
  p.ctx.store.count = count;
  await p.open('salt/one.md');
  assert.equal((await numbers(a, 'salt', '2026-12')).chapters[0].opens, 1);
});

test('the author\'s download has a file for every week and month, also for a novel taken out', async (t) => {
  const now = clock(Date.parse('2026-11-25T10:00:00Z'));
  const p = await start(t, { now });
  const a = await author(p, { address: 'rhea' });
  const { etag } = await a.publish('"empty"', { files: { ...site(), 'moss/novel.json': JSON.stringify(MOSS), 'moss/a.md': '# A' } });
  await p.open('salt/one.md');
  await p.open('moss/a.md');
  await a.publish(etag, { files: site() });
  now.advance(15 * DAY); // 10 December
  const csrf = field((await a.browser.get('/account')).text, 'csrf');
  const res = await fetch(`${p.base}/account/export/writing`, { method: 'POST', headers: { cookie: a.browser.cookieHeader(), origin: 'https://accounts.test', 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf }) });
  assert.equal(res.status, 200);
  const zip = unzip(Buffer.from(await res.arrayBuffer()));
  const files = [...zip].filter(([name]) => name.startsWith('numbers/')).map(([name, bytes]) => [name, valid(JSON.parse(bytes))]);
  const periods = ['2026-11', '2026-12', '2026-W48', '2026-W49', '2026-W50', 'all'];
  assert.deepEqual(files.map(([name]) => name).sort(), ['moss', 'salt'].flatMap((n) => periods.map((x) => `numbers/${n}/${x}.json`)));
  const all = Object.fromEntries(files);
  assert.deepEqual(all['numbers/salt/2026-11.json'], await numbers(a, 'salt', '2026-11'), 'the same file as in the app');
  assert.deepEqual(all['numbers/moss/all.json'].chapters, [{ entry: 'a', opens: 1 }]);
  assert.ok(zip.has('online/salt/one.md'));
});

test('a site from before counting starts being counted when it\'s next published', async (t) => {
  const p = await start(t, { now: clock() });
  const a = await author(p, { address: 'rhea' });
  await a.publish('"empty"', { files: site() });
  const { value: { counting, ...old }, version } = await p.ctx.store.getVersioned('site:rhea');
  assert.ok(counting.id);
  await p.ctx.store.putIfVersion('site:rhea', version, old, version);
  assert.equal((await p.open('salt/one.md')).status, 200);
  assert.deepEqual((await a.state()).novels, [{ folder: 'salt' }], 'no address for numbers yet');
  assert.equal((await a.call('GET', '/api/publish/analytics/salt?period=2026-12')).status, 404);
  const again = await a.publish(`"${version}"`, { files: site() });
  assert.deepEqual([again.status, again.json.etag], [200, version], 'the same site, so the same tag');
  await p.open('salt/one.md');
  assert.equal((await numbers(a, 'salt', '2026-12')).chapters[0].opens, 1);
  assert.deepEqual(p.errors, []);
});

// ---------- function hosts ----------

const REQUEST_CONTEXT = Symbol.for('@vercel/request-context');

test('function hosts: the count is finished before the function may stop', async (t) => {
  const redis = await startFakeRedis();
  const cfg = testConfig(LONG);
  const env = Object.fromEntries(secretsAsEnv(cfg.secrets).split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  Object.assign(env, { OPENSERIAL_ISSUER: 'https://accounts.test', UPSTASH_REDIS_REST_URL: redis.url, UPSTASH_REDIS_REST_TOKEN: redis.token });
  // The author publishes through an ordinary server on the same store.
  const setup = createProvider(cfg, { store: new RedisRestStore({ url: redis.url, token: redis.token }), fetchFile: async () => ({ status: 200, body: JSON.stringify(APP) }) });
  const servers = [];
  const listen = async (handler) => { const s = http.createServer(handler); await new Promise((r) => { s.listen(0, '127.0.0.1', r); }); servers.push(s); return { base: `http://127.0.0.1:${s.address().port}` }; };
  t.after(async () => { delete globalThis[REQUEST_CONTEXT]; for (const s of servers) await new Promise((r) => { s.close(r); }); await redis.close(); });
  const a = await author(await listen(setup.handle), { address: 'rhea' });
  await a.publish('"empty"', { files: site() });
  const month = new Date().toISOString().slice(0, 7);
  const opened = async () => (await a.call('GET', `/api/publish/analytics/salt?period=${month}`)).json.chapters[0].opens;
  const PATH = '/api/provider?__path=/@rhea/salt/one.md';

  // Vercel: the work is handed over, and the reader doesn't wait for it.
  const handed = [];
  globalThis[REQUEST_CONTEXT] = { get: () => ({ waitUntil: (promise) => handed.push(promise) }) };
  const vercel = await listen(nodeHandler(env));
  assert.equal((await raw(vercel, PATH)).text, '# One');
  assert.ok(handed.length > 0);
  await Promise.all(handed);
  assert.equal(await opened(), 1);

  // Without that, the answer ends only once it's counted.
  delete globalThis[REQUEST_CONTEXT];
  for (let i = 2; i <= 4; i++) {
    const res = await raw(vercel, PATH);
    assert.deepEqual([res.status, res.text, res.headers['content-length']], [200, '# One', '5']);
    assert.equal(await opened(), i);
  }
  assert.equal((await raw(vercel, PATH, { method: 'HEAD' })).status, 200);

  // Netlify: with and without waitUntil.
  const netlify = webHandler(env);
  assert.equal(await (await netlify(new Request('https://accounts.test/@rhea/salt/one.md'))).text(), '# One');
  assert.equal(await opened(), 5);
  await netlify(new Request('https://accounts.test/@rhea/salt/one.md'), { waitUntil: (promise) => handed.push(promise) });
  await Promise.all(handed);
  assert.equal(await opened(), 6);
});

test('"How it works" says what authors see', async (t) => {
  const p = await start(t);
  assert.match((await new Browser(p.base).get('/about')).text, /how often each novel's page and chapters were opened/);
});
