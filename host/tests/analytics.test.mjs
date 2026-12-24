// Author analytics (community §7): the counting rules on their own, then the whole host, on both
// kinds of store: what counts and what doesn't, small numbers, weeks and months, files that never
// change once final, and nobody but the author reading them.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import * as A from '../lib/analytics.mjs';
import { RedisRestStore, FileStore } from '../lib/store.mjs';
import { RateLimiter } from '../lib/ratelimit.mjs';
import { startFakeRedis } from './fake-redis.mjs';
import * as H from './helpers.mjs';

const { ORIGIN, NOVEL, ADMIN_TOKEN, DAY, HOUR, Clock, Browser, request, tmp } = H;
const ROOT = path.resolve(import.meta.dirname, '..', '..');
const CORE = path.join(ROOT, 'host', 'lib', 'analytics.mjs');
const at = (s) => Date.parse(s);

// ---------- the schema ----------

// Every file the tests get is checked against the schema and the standard's own rules for it.
const haveSchema = H.schemas.KINDS.includes('analytics') && Boolean(H.rules.checkAnalytics);
function valid(file) {
  if (haveSchema) assert.deepEqual([...H.schemas.validate(file), ...H.rules.checkAnalytics(file)], []);
  return file;
}

// ---------- the counting on its own ----------

const base = { novel: NOVEL, countedBy: `${ORIGIN}/`, now: at('2027-01-20T00:00:00Z') };
const total = (events) => {
  const counters = {};
  for (const e of events) for (const name of A.countersFor(e)) counters[name] = (counters[name] || 0) + 1;
  return counters;
};

test('weeks are ISO weeks in UTC, also around New Year', () => {
  const cases = { '2026-11-16': '2026-W47', '2026-11-22': '2026-W47', '2026-11-23': '2026-W48', '2026-12-27': '2026-W52', '2026-12-28': '2026-W53', '2027-01-01': '2026-W53', '2027-01-03': '2026-W53', '2027-01-04': '2027-W01', '2025-12-28': '2025-W52', '2025-12-29': '2026-W01', '2024-12-30': '2025-W01', '2021-01-03': '2020-W53', '2028-02-29': '2028-W09' };
  for (const [day, week] of Object.entries(cases)) assert.equal(A.weekOf(day), week, day);
  // Every day of eight years is inside the week it is said to be in.
  const now = at('2040-01-01T00:00:00Z');
  for (let t = at('2024-01-01'); t < at('2032-01-01'); t += DAY) {
    const day = A.dayOf(t);
    const p = A.periodOf(A.weekOf(day), now);
    assert.ok(p && p.from <= day && day <= p.to && new Date(at(p.from)).getUTCDay() === 1 && at(p.to) - at(p.from) === 6 * DAY, day);
  }
  assert.equal(A.dayOf('2026-11-30T23:30:00-05:00'), '2026-12-01', 'days are UTC days');
});

test('periods: their first and last day, and when they are over and final', () => {
  const p = (name, now, since) => A.periodOf(name, at(now), since);
  assert.deepEqual(p('2026-11', '2026-12-08T23:59:59Z'), { unit: 'month', name: '2026-11', from: '2026-11-01', to: '2026-11-30', begun: true, running: false, final: false });
  assert.equal(p('2026-11', '2026-12-09T00:00:00Z').final, true, '8 days after it closed');
  assert.deepEqual(p('2026-W53', '2027-01-11T23:59:59Z'), { unit: 'week', name: '2026-W53', from: '2026-12-28', to: '2027-01-03', begun: true, running: false, final: false });
  assert.equal(p('2026-W53', '2027-01-12T00:00:00Z').final, true);
  assert.equal(p('2028-02', '2029-01-01T00:00:00Z').to, '2028-02-29');
  assert.deepEqual(p('2026-11', '2026-11-20T10:00:00Z'), { unit: 'month', name: '2026-11', from: '2026-11-01', to: '2026-11-30', begun: true, running: true, final: false });
  assert.equal(p('2026-11', '2026-11-30T23:59:59Z').running, true);
  assert.equal(p('2026-11', '2026-12-01T00:00:00Z').running, false);
  // Everything so far: up to the last week that is over.
  assert.deepEqual(p('all', '2026-11-23T00:00:00Z', '2026-11-03'), { unit: 'all', name: 'all', from: '2026-11-03', to: '2026-11-22', begun: true, running: false, final: false });
  assert.equal(p('all', '2026-11-22T23:59:59Z', '2026-11-03').to, '2026-11-15');
  assert.equal(p('2026-12', '2026-11-30T23:59:59Z').begun, false);
  assert.equal(p('2026-12', '2026-12-01T00:00:00Z').begun, true);
  assert.equal(p('all', '2026-12-06T23:59:59Z', '2026-12-02').begun, false, 'the first week isn\'t over');
  assert.equal(p('all', '2026-12-07T00:00:00Z', '2026-12-02').begun, true);
  for (const bad of ['', '2026', '2026-13', '2026-00', '2026-1', '2025-W53', '2026-W00', '2026-W54', '2026-w47', '2026-11-01', 'ALL', 'week', '2026-11 ', '1026-11']) assert.equal(p(bad, '2027-01-01T00:00:00Z'), null, JSON.stringify(bad));
  assert.deepEqual(A.monthsBetween('2026-11-30', '2027-02-01'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(A.finishedPeriods('2026-11-28', at('2026-12-16T00:00:00Z')), ['2026-11', '2026-W48', '2026-W49']);
});

test('robots are told apart from readers', () => {
  for (const ua of ['Mozilla/5.0 (compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'Googlebot-Image/1.0', 'ClaudeBot/1.0', 'CCBot/2.0', 'Mozilla/5.0 (Linux; Android 5.0) (compatible; Bytespider)', 'facebookexternalhit/1.1', 'Mozilla/5.0 (compatible; Yahoo! Slurp)', 'Scrapy/2.11', 'WhatsApp/2.23.20.0 A', 'meta-externalagent/1.1', 'my_crawler']) assert.ok(A.isRobot(ua), ua);
  for (const ua of ['', undefined, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1', 'Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36', 'Mozilla/5.0 (Linux; Android 10; CUBOT_NOTE_20)', 'SerialReader/1.4', 'node']) assert.ok(!A.isRobot(ua), ua);
});

test('campaign tags: only the ones the novel lists', () => {
  const list = ['rr-ad-nov', 'newsletter', 'Bad Tag', 7, 'newsletter', '-x'];
  assert.deepEqual(A.campaignsIn(list), ['rr-ad-nov', 'newsletter']);
  assert.equal(A.campaignOf('newsletter', list), 'newsletter');
  for (const [tag, l] of [['for-maya', list], ['Bad Tag', list], ['newsletter', undefined], [null, list], ['', list]]) assert.equal(A.campaignOf(tag, l), null);
  assert.equal(A.campaignsIn(Array.from({ length: 60 }, (_, i) => `t${i}`)).length, 50);
});

test('small numbers: under 10 is left out and named, the rest is rounded to 5; free chapters are exact (7.1.3-7.1.5)', () => {
  const chapters = [{ id: 'f', locked: false }, { id: 'l', locked: true }, { id: 'turned', locked: false }];
  const open = (totals, period = '2026-11') => A.report({ ...base, period: A.periodOf(period, base.now), totals, chapters }).chapters;
  for (const [n, shown] of [[0, null], [1, null], [9, null], [10, 10], [12, 10], [13, 15], [17, 15], [18, 20], [113, 115]]) {
    const [f, l] = open({ 'open:f': n, 'locked:l': n });
    assert.deepEqual(f, { entry: 'f', opens: n }, 'exact');
    assert.deepEqual(l, shown === null ? { entry: 'l', few: ['opens'] } : { entry: 'l', opens: shown }, String(n));
  }
  // Locked for part of the month: the exact number would show how often it was opened while locked.
  assert.deepEqual(open({ 'open:turned': 501, 'locked:turned': 2 })[2], { entry: 'turned', opens: 505 });
  // Chapters taken out since. A locked one isn't even listed when few opened it.
  assert.deepEqual(open({ 'open:old': 3, 'locked:gone': 4, 'locked:big': 14 }).slice(3), [{ entry: 'big', opens: 15 }, { entry: 'old', opens: 3 }]);
  // While the month runs, locked chapters wait: asking again and again would show each one arrive.
  assert.deepEqual(open({ 'open:f': 3, 'locked:l': 40 }, '2027-01').slice(0, 2), [{ entry: 'f', opens: 3 }, { entry: 'l' }]);
});

test('hours: weekdays from Monday, UTC, older free chapters only, and not under 200 opens', () => {
  const sunday9 = at('2026-11-15T09:59:00Z');
  const open = (released, locked = false) => A.countersFor({ type: 'open', at: sunday9, entry: 'c1', locked, released });
  assert.deepEqual(open('2026-11-01T18:00:00+05:30'), ['2026-11-15:open:c1', '2026-11-15:hour:6:9']);
  assert.deepEqual(open('2026-11-08T18:00:00+05:30'), ['2026-11-15:open:c1'], 'out for less than 7 days');
  assert.deepEqual(open('2026-11-01T18:00:00+05:30', true), ['2026-11-15:locked:c1']);
  assert.deepEqual(open(undefined), ['2026-11-15:open:c1']);
  const grid = (n) => A.report({ ...base, period: A.periodOf('2026-11', base.now), totals: { 'open:c1': n, 'hour:6:9': n - 1, 'hour:0:23': 1 }, chapters: [] }).opens_by_hour;
  assert.equal(grid(199), undefined);
  assert.equal(grid(200)[6][9], 199);
  assert.equal(grid(200)[0][23], 1);
  assert.equal(valid(A.report({ ...base, period: A.periodOf('2026-11', base.now), totals: { 'hour:1:1': 300 } })).opens_by_hour.flat().length, 7 * 24);
});

test('a month is folded into weeks; months and weeks add up across the year\'s end', () => {
  const dec = A.fold(total([...Array(3).fill({ type: 'open', at: at('2026-12-27T23:59:59Z'), entry: 'c1' }), ...Array(4).fill({ type: 'open', at: at('2026-12-31T23:59:59Z'), entry: 'c1' })]));
  const jan = A.fold(total([...Array(5).fill({ type: 'open', at: at('2027-01-01T00:00:00Z'), entry: 'c1' }), ...Array(6).fill({ type: 'open', at: at('2027-01-04T00:00:00Z'), entry: 'c1' })]));
  assert.deepEqual(dec, { '2026-W52': { 'open:c1': 3 }, '2026-W53': { 'open:c1': 4 } });
  assert.deepEqual(jan, { '2026-W53': { 'open:c1': 5 }, '2027-W01': { 'open:c1': 6 } });
  const sum = (name, months, now = base.now) => A.totalsFor(A.periodOf(name, now, '2026-12-01'), months)['open:c1'];
  assert.equal(sum('2026-12', [dec]), 7);
  assert.equal(sum('2027-01', [jan]), 11);
  assert.equal(sum('2026-W53', [dec, jan]), 9);
  assert.equal(sum('2027-W01', [jan]), 6);
  assert.equal(sum('all', [dec, jan], at('2027-01-08T00:00:00Z')), 12, 'without the week that is still running');
  assert.equal(sum('all', [dec, jan]), 18);
});

test('money: by the day paid and the day paid back, per currency, never added together', () => {
  const sales = [
    { at: '2026-11-02T10:00:00Z', currency: 'USD', gross: 300, net: 255, offer: 'club' },
    { at: '2026-11-30T23:59:59Z', refunded: '2026-12-02T00:00:00Z', currency: 'USD', gross: 50, net: 18, entry: 'c2' },
    { at: '2026-11-05T10:00:00Z', currency: 'USD', gross: 50, net: 18, entry: 'c2' },
    { at: '2026-11-05T10:00:00Z', currency: 'INR', gross: 9900, net: 9000, offer: 'club' },
    { at: '2026-12-01T00:00:00Z', currency: 'INR', gross: 9900, net: 9000, offer: 'club' },
  ];
  const money = (name) => valid(A.report({ ...base, period: A.periodOf(name, base.now), sales })).money;
  assert.deepEqual(money('2026-11'), [
    { currency: 'USD', sales: 3, gross: 400, fees: 109, net: 291, refunded: 0, by: [{ offer: 'club', sales: 1, gross: 300, net: 255 }, { entry: 'c2', sales: 2, gross: 100, net: 36 }] },
    { currency: 'INR', sales: 1, gross: 9900, fees: 900, net: 9000, refunded: 0, by: [{ offer: 'club', sales: 1, gross: 9900, net: 9000 }] },
  ]);
  assert.deepEqual(money('2026-12').find((m) => m.currency === 'USD'), { currency: 'USD', sales: 0, gross: 0, fees: 0, net: 0, refunded: 50, by: [] });
});

test('the core stands alone: no imports, and it works as CommonJS with its last statement changed', () => {
  const text = fs.readFileSync(CORE, 'utf8');
  assert.ok(!/^\s*import\b|\brequire\(|\bprocess\b|Date\.now/m.test(text.replace(/^\/\/.*$/gm, '')));
  const cjs = text.replace(/export \{([^}]*)\};\s*$/, 'module.exports = {$1};');
  assert.ok(!/^export\b/m.test(cjs));
  const module = { exports: {} };
  vm.runInThisContext(`(function (module) { 'use strict';${cjs}\n})`)(module);
  assert.deepEqual(Object.keys(module.exports).sort(), Object.keys(A).sort());
  assert.equal(module.exports.weekOf('2027-01-01'), '2026-W53');
});

// ---------- the whole host ----------

const KINDS = {
  async file(clock, site) {
    const config = H.makeConfig(site);
    return { store: await new FileStore(config.data, { now: clock.now }).open(), dump: (store) => [...store.shards.values()].flatMap((m) => [...m].map(([k, r]) => [k, r.v])), done: () => {} };
  },
  async redis(clock) {
    const fake = await startFakeRedis({ now: clock.now });
    return { store: await new RedisRestStore({ url: fake.url, token: fake.token, prefix: 't:' }).open(), dump: () => [...fake.data].map(([k, r]) => [k.slice(2), typeof r.v === 'string' ? JSON.parse(r.v) : Object.fromEntries(r.v)]), done: () => fake.close() };
  },
};

// The test novel with campaigns, a notice, an extra and an archive file.
function novelWithMore() {
  const n = H.fixtureNovel();
  n.campaigns = ['rr-ad', 'newsletter'];
  n.entries.push({ id: 'news', type: 'notice', title: 'A short break', published: '2026-11-20T10:00:00Z', access: 'free', content: 'chapters/news.md' });
  n.archives = [{ url: 'old/archive-001.json', from: 0, to: 0, count: 1, updated: '2026-10-01T00:00:00Z' }];
  return n;
}
const MORE = {
  'chapters/news.md': 'Back in a week.\n',
  'chapters/c1.html': '<h1>One</h1>',
  'about.md': 'Not a chapter.\n',
  'old/archive-001.json': { spec: '1.0', kind: 'archive', novel: NOVEL, entries: [{ id: 'c0', number: 0.5, type: 'extra', title: 'Before', published: '2026-10-01T10:00:00Z', access: 'free', content: 'texts/c0.md' }] },
  'old/texts/c0.md': 'Before the lamp.\n',
};

async function world(kind = 'file', { clock = new Clock(at('2026-12-02T12:00:00Z')), novel = novelWithMore(), extraPublic = MORE, config } = {}) {
  const site = H.makeSite({ novel, extraPublic });
  const k = await KINDS[kind](clock, site);
  const t = await H.startHost({ site, clock, store: k.store, config: config && config(site) });
  const get = (p, headers = {}, method = 'GET') => request(t.url(ORIGIN + p), { headers, method });
  const open = async (id, n = 1) => {
    for (let i = 0; i < n; i++) assert.ok([200, 304].includes((await get(id === 'c0' ? '/old/texts/c0.md' : `/chapters/${id}.md`)).status));
  };
  const ask = (period, { novel: which = '', headers = { Authorization: `Bearer ${ADMIN_TOKEN}` }, method } = {}) => get(`/analytics/${which}${period === undefined ? '' : `?period=${period}`}`, headers, method);
  const file = async (period, opts) => {
    const r = await ask(period, opts);
    assert.equal(r.status, 200, r.text);
    return valid(r.json());
  };
  const stop = async () => {
    await t.close();
    await k.done();
  };
  return { t, clock, site, get, open, ask, file, stop, store: k.store, dump: () => k.dump(k.store), restart: () => H.startHost({ site, clock, store: k.store }) };
}
const opensOf = (file) => Object.fromEntries(file.chapters.map((c) => [c.entry, c.opens ?? null]));
const setNovel = (w, change) => {
  const f = path.join(w.site.pub, 'novel.json');
  const n = JSON.parse(fs.readFileSync(f, 'utf8'));
  change(n);
  fs.writeFileSync(f, JSON.stringify(n, null, 3));
};

for (const kind of Object.keys(KINDS)) {
  describe(`on the ${kind} store`, () => {
    test('chapter opens: 200 and 304; not HEAD, parts, robots, notices or other files', async () => {
      const w = await world(kind);
      try {
        const first = await w.get('/chapters/c1.md');
        assert.equal((await w.get('/chapters/c1.md', { 'If-None-Match': first.headers.etag })).status, 304);
        assert.equal((await w.get('/chapters/%631.md')).status, 200, 'the same file by another spelling');
        assert.equal((await w.get('/chapters/c1.html')).status, 200, 'the same chapter as a web page');
        await w.open('c0', 2);
        // None of these count.
        assert.equal((await w.get('/chapters/c1.md', {}, 'HEAD')).status, 200);
        assert.equal((await w.get('/chapters/c1.md', { Range: 'bytes=0-9' })).status, 206);
        assert.equal((await w.get('/chapters/c1.md', { Range: 'bytes=0-9', 'If-None-Match': first.headers.etag })).status, 304);
        assert.equal((await w.get('/chapters/c1.md', { 'User-Agent': 'Mozilla/5.0 (compatible; GPTBot/1.2)' })).status, 200);
        for (const p of ['/chapters/news.md', '/about.md', '/novel.json', '/old/archive-001.json']) assert.equal((await w.get(p)).status, 200, p);
        assert.equal((await w.get('/chapters/c9.md')).status, 404);

        const f = await w.file('2026-W49');
        assert.deepEqual(f.period, { unit: 'week', name: '2026-W49', from: '2026-11-30', to: '2026-12-06', final: false }, 'the week so far');
        assert.deepEqual(f.chapters, [{ entry: 'c0', opens: 2 }, { entry: 'c1', opens: 4 }, { entry: 'c2' }, { entry: 'c3' }, { entry: 'c4' }, { entry: 'c5' }], 'in reading order, no notices; locked ones wait for the week to end');
        assert.equal(f.page_visits, 0);
        assert.deepEqual([f.spec, f.kind, f.novel, f.novel_id, f.counted_by, f.generated, f.threshold, f.rounded_to], ['1.0', 'analytics', NOVEL, 'urn:uuid:6b1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f41', `${ORIGIN}/`, '2026-12-02T12:00:00Z', 10, 5]);
        assert.deepEqual(Object.keys(f).filter((k) => ['readers', 'sharing', 'releases'].includes(k)), [], 'what this host doesn\'t count isn\'t there');
      } finally {
        await w.stop();
      }
    });

    test('visits to the novel\'s page, and by campaign link if the novel lists the tag', async () => {
      const w = await world(kind);
      try {
        for (const p of ['/', '/index.html', '/?from=newsletter', '/?from=newsletter', '/?from=for-maya', '/?from=%3Cb%3E', '/?from=']) assert.equal((await w.get(p)).status, 200, p);
        await w.get('/?from=rr-ad', { 'User-Agent': 'Twitterbot/1.0' });
        await w.get('/chapters/c1.md?from=rr-ad');
        const f = await w.file('2026-12');
        assert.equal(f.page_visits, 7);
        assert.deepEqual(f.campaigns, [{ campaign: 'newsletter', visits: 2 }, { campaign: 'rr-ad', visits: 0 }]);
        const stored = JSON.stringify(w.dump());
        assert.ok(stored.includes('from:newsletter') && !stored.includes('maya') && !stored.includes('<b>'), 'a tag that isn\'t listed is not kept');
      } finally {
        await w.stop();
      }
    });

    test('unlock pages, the chapter a sale began on, and locked opens by the small-number rule', async () => {
      const w = await world(kind);
      try {
        // A membership bought from chapter 3's unlock page, a chapter bought on its own, one that
        // only looked, and a preview robot.
        const fan = await H.buy(w.t, new Browser(w.t), { entry: 'c3', option: 'offer:sub1' });
        assert.equal(fan.token.status, 200, fan.token.text);
        const one = await H.buy(w.t, new Browser(w.t), { entry: 'c2' });
        await H.startFlow(w.t, new Browser(w.t), { action: 'unlock', entry: 'c3' });
        await H.startFlow(w.t, new Browser(w.t), { action: 'unlock', entry: 'c1' }, { client: false });
        await H.startFlow(w.t, new Browser(w.t), { action: 'unlock', offer: 'book' });
        await request(H.connectUrl(w.t, { action: 'unlock', novel: NOVEL, entry: 'c3' }), { headers: { 'User-Agent': 'Slackbot-LinkExpanding 1.0' } });
        const text = (url, id) => request(w.t.url(url.replace('novel.json', `${id}.md`)));
        for (let i = 0; i < 9; i++) assert.equal((await text(fan.privateUrl, 'c2')).status, 200);
        for (let i = 0; i < 12; i++) assert.equal((await text(fan.privateUrl, 'c3')).status, 200);

        let f = await w.file('2026-12');
        const looked = [['c2', 1], ['c3', 2], ['c4', 0], ['c5', 0]].map(([entry, opened_unlock]) => ({ entry, opened_unlock }));
        assert.deepEqual(f.unlocks, looked, 'nothing about who bought where while the month runs');
        assert.deepEqual(f.money, [{ currency: 'USD', sales: 2, gross: 350, fees: 89, net: 261, refunded: 0, by: [{ offer: 'sub1', sales: 1, gross: 300, net: 246 }, { entry: 'c2', sales: 1, gross: 50, net: 15 }] }]);
        assert.ok(!f.chapters.some((c) => c.entry !== 'c0' && c.entry !== 'c1' && ('opens' in c || 'few' in c)), 'nothing about locked chapters while the month runs');

        w.clock.advance(30 * DAY);
        f = await w.file('2026-12');
        assert.deepEqual(f.unlocks, looked.map((u) => ({ ...u, few: ['bought'] })), 'one sale and no sale look the same');
        const by = Object.fromEntries(f.chapters.map((c) => [c.entry, c]));
        assert.deepEqual(by.c2, { entry: 'c2', few: ['opens'] }, '9');
        assert.deepEqual(by.c3, { entry: 'c3', opens: 10 }, '12');
        assert.deepEqual(by.c4, { entry: 'c4', few: ['opens'] }, 'none looks the same as a few');

        // The public total (community 4.3) follows the same rule.
        const rep = await w.get(`/admin/api/reported?novel=${encodeURIComponent(NOVEL)}`, { Authorization: `Bearer ${ADMIN_TOKEN}` });
        assert.equal(rep.json().downloads, 20, '21 locked ones, rounded');

        // Nothing kept says who read or bought from where.
        const records = w.dump();
        assert.ok(records.filter(([k]) => k.startsWith('sale:')).every(([, s]) => s.status === 'paid' && !('began' in s)));
        const counted = JSON.stringify(records.filter(([k]) => k.startsWith('an')));
        assert.match(counted, /locked:c3/);
        const links = records.filter(([k]) => k.startsWith('link:')).map(([, l]) => l.id);
        assert.ok(links.length === 2 && one.privateUrl && !links.some((id) => counted.includes(id)) && !counted.includes('127.0.0.1'));
      } finally {
        await w.stop();
      }
    });

    test('final files never change; closed months are folded and their counters go', async () => {
      const w = await world(kind, { clock: new Clock(at('2026-11-29T12:00:00Z')) });
      try {
        await w.open('c1', 4); // Sunday, W48, November
        w.clock.advance(DAY); // Monday 30 November, W49
        await w.open('c1', 2);
        const sold = await H.buy(w.t, new Browser(w.t), { entry: 'c2' });
        assert.equal(sold.token.status, 200);
        w.clock.advance(DAY); // Tuesday 1 December, W49
        await w.open('c1', 7);
        assert.equal(opensOf(await w.file('2026-11')).c1, 6);
        assert.equal(opensOf(await w.file('2026-W48')).c1, 4);
        assert.equal(opensOf(await w.file('2026-W49')).c1, 9, 'one week in two months');
        assert.equal(opensOf(await w.file('all')).c1, 4, 'up to Sunday');

        w.clock.t = at('2026-12-08T23:59:59Z');
        assert.equal((await w.file('2026-11')).period.final, false);
        assert.ok(w.dump().some(([k]) => /^an-2026-11:.*:n$/.test(k)));
        w.clock.t = at('2026-12-09T00:00:00Z');
        const nov = await w.file('2026-11');
        assert.equal(nov.period.final, true);
        assert.equal(opensOf(nov).c1, 6);
        assert.equal(nov.money[0].refunded, 0);
        const keys = w.dump().map(([k]) => k.replace(/:[A-Za-z0-9_-]{16}/, ''));
        assert.ok(keys.includes('an-2026-11:done') && keys.includes('an-2026-11:file:2026-11') && !keys.includes('an-2026-11:n'), keys.join());

        // Everything that could change it: a refund, a renamed and a removed chapter, more reading.
        const auth = { Authorization: `Bearer ${ADMIN_TOKEN}` };
        const sale = (await w.get('/admin/api/sales', auth)).json().items[0];
        assert.equal((await request(w.t.url(`${ORIGIN}/admin/api/sales/${sale.id}/refund`), { method: 'POST', headers: auth, body: {} })).status, 200);
        setNovel(w, (n) => {
          n.entries = n.entries.filter((e) => e.id !== 'c3');
          n.campaigns = ['later'];
        });
        await w.open('c1', 3);
        w.clock.advance(40 * DAY);
        const again = await w.ask('2026-11');
        assert.deepEqual(again.json(), nov);
        assert.equal((await w.file('2026-12')).money[0].refunded, 50, 'the refund is in the month it happened');
        // W49 is put together from both months, now that both are folded.
        assert.equal(opensOf(await w.file('2026-W49')).c1, 9);
        assert.equal(opensOf(await w.file('2026-12')).c1, 10);
        assert.equal(opensOf(await w.file('all')).c1, 16);

        // Another copy of the host, or the same one started again.
        const other = await w.restart();
        try {
          assert.deepEqual((await request(other.url(`${ORIGIN}/analytics/?period=2026-11`), { headers: auth })).json(), nov);
        } finally {
          await other.close();
        }
      } finally {
        await w.stop();
      }
    });

    test('two copies folding a month at once agree, and nothing is lost', async () => {
      const w = await world(kind, { clock: new Clock(at('2026-11-20T12:00:00Z')) });
      try {
        await w.open('c1', 5);
        w.clock.t = at('2027-01-15T00:00:00Z');
        const answers = await Promise.all(Array.from({ length: 6 }, (_, i) => w.file(['2026-11', 'all', '2026-W47'][i % 3])));
        assert.deepEqual(answers.map((f) => opensOf(f).c1), [5, 5, 5, 5, 5, 5]);
        assert.deepEqual(answers[0], answers[3]);
      } finally {
        await w.stop();
      }
    });
  });
}

test('a key for a statistics tool reads the numbers, and nothing else (7.1.1a)', async () => {
  const key = 'numbers-only-token-0123456789abcdefghij';
  const w = await world('file', { config: (site) => H.makeConfig(site, { numbers_token_sha256: crypto.createHash('sha256').update(key).digest('base64url') }) });
  try {
    const headers = { Authorization: `Bearer ${key}` };
    assert.equal((await w.ask('2026-12', { headers })).status, 200);
    for (const p of ['overview', 'sales?status=paid', 'supporters', 'links', 'comments?filter=all']) assert.equal((await w.get(`/admin/api/${p}`, headers)).status, 401, p);
  } finally {
    await w.stop();
  }
});

test('only the author: no key, a wrong key, a reader\'s key, another site\'s key', async () => {
  const other = 'another-site-token-0123456789abcdefghij';
  const w = await world('file', {
    config: (site) => H.makeConfig(site, { admin_token_sha256: undefined, siteOverrides: { admin_token_sha256: crypto.createHash('sha256').update(ADMIN_TOKEN).digest('base64url') } }),
  });
  try {
    for (const headers of [{}, { Authorization: 'Bearer wrong' }, { Authorization: `Basic ${ADMIN_TOKEN}` }, { Authorization: `Bearer ${other}` }, { Cookie: `token=${ADMIN_TOKEN}` }]) {
      const r = await w.ask('2026-12', { headers });
      assert.equal(r.status, 401, JSON.stringify(headers));
      assert.equal(r.headers['access-control-allow-origin'], '*');
      assert.match(r.headers['www-authenticate'], /^Bearer/);
      assert.ok(!r.text.includes('chapters'));
    }
    assert.equal((await w.get(`/analytics/?period=2026-12&access_token=${ADMIN_TOKEN}&key=${ADMIN_TOKEN}`)).status, 401, 'never by an address that could be shared');
    // A reader signed in for comments.
    const b = new Browser(w.t);
    const { page, pkce, state } = await H.startFlow(w.t, b, { action: 'signin' });
    const signedIn = await H.register(b, page);
    const { code } = H.codeFrom(await b.submit(signedIn, '/unlock/allow'), state);
    const token = (await H.swapCode(w.t, { code, verifier: pkce.verifier })).json().access_token;
    assert.ok(token);
    assert.equal((await w.ask('2026-12', { headers: { Authorization: `Bearer ${token}` } })).status, 401);
    assert.equal((await w.ask('2026-12')).status, 200);
  } finally {
    await w.stop();
  }
  // Without an admin token there is nothing to ask for.
  const off = await world('file', { config: (site) => H.makeConfig(site, { admin_token_sha256: undefined }) });
  try {
    assert.equal((await off.ask('2026-12')).status, 404);
  } finally {
    await off.stop();
  }
});

test('the address: from a browser, by folder or id, told by the admin overview, with plain errors', async () => {
  const lamp = { ...H.fixtureNovel(), id: 'urn:uuid:11111111-2c1b-4d6e-9f3a-8b0c1d2e3f41', self: `${ORIGIN}/lamp/novel.json`, page: `${ORIGIN}/lamp/` };
  const w = await world('file', {
    extraPublic: { ...MORE, 'lamp/novel.json': lamp, 'lamp/chapters/c1.md': 'Lamp.\n', 'lamp/index.html': '<h1>Lamp</h1>' },
    config: (site) => H.makeConfig(site, { siteOverrides: { private: site.priv, novels: { '/lamp/novel.json': {} } } }),
  });
  try {
    await w.open('c1', 2);
    await w.get('/lamp/chapters/c1.md');
    await w.get('/lamp/');
    const pre = await w.ask('2026-12', { headers: { Origin: 'https://write.example', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization' }, method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.match(pre.headers['access-control-allow-headers'], /Authorization/);
    const ok = await w.ask('2026-12');
    assert.equal(ok.headers['access-control-allow-origin'], '*');
    assert.equal(ok.headers['cache-control'], 'no-store');

    assert.equal(opensOf(await w.file('2026-12', { novel: 'lamp' })).c1, 1, 'each novel has its own');
    assert.equal((await w.file('2026-12', { novel: 'lamp' })).page_visits, 1);
    assert.equal((await w.file('2026-12')).page_visits, 0);
    for (const id of ['11111111-2c1b-4d6e-9f3a-8b0c1d2e3f41', 'urn:uuid:11111111-2c1b-4d6e-9f3a-8b0c1d2e3f41', 'urn%3Auuid%3A11111111-2c1b-4d6e-9f3a-8b0c1d2e3f41', 'lamp/']) assert.equal((await w.file('2026-12', { novel: id })).novel, lamp.self, id);

    const auth = { Authorization: `Bearer ${ADMIN_TOKEN}` };
    const { novels } = (await w.get('/admin/api/overview', auth)).json();
    assert.deepEqual(novels.map((n) => n.analytics.url.replace(w.t.base, '')), ['/sites/vell.example/analytics/lamp', '/sites/vell.example/analytics/6b1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f41']);
    for (const n of novels) {
      assert.equal(n.analytics.since, '2026-12-02');
      assert.equal((await request(`${n.analytics.url}?period=2026-12`, { headers: auth })).json().novel, n.novel);
    }

    const error = async (period, opts) => {
      const r = await w.ask(period, opts);
      return [r.status, r.json().error];
    };
    assert.deepEqual(await error(undefined), [400, 'invalid_request']);
    for (const bad of ['2026-13', '2025-W53', '2026-11-01', 'yesterday']) assert.deepEqual(await error(bad), [400, 'invalid_request'], bad);
    assert.deepEqual(await error('2027-01'), [404, 'not_yet']);
    assert.deepEqual(await error('all'), [404, 'not_yet'], 'counting began this week');
    assert.deepEqual(await error('2026-12', { novel: 'nope' }), [404, 'unknown_novel']);
    assert.equal((await w.ask('2026-12', { method: 'POST' })).status, 405);
  } finally {
    await w.stop();
  }
});

test('an author\'s own folder called "analytics" keeps working', async () => {
  const n = { ...H.fixtureNovel(), id: undefined, self: `${ORIGIN}/analytics/novel.json`, page: `${ORIGIN}/analytics/` };
  const w = await world('file', { extraPublic: { 'analytics/novel.json': n, 'analytics/index.html': '<h1>Analytics, a love story</h1>', 'analytics/chapters/c1.md': 'One.\n' } });
  try {
    assert.match((await w.get('/analytics/')).text, /love story/);
    assert.equal((await w.get('/analytics/chapters/c1.md')).text, 'One.\n');
    assert.equal((await w.get('/analytics/chapters/c9.md')).status, 404);
    assert.equal(opensOf(await w.file('2026-12', { novel: 'analytics' })).c1, 1);
  } finally {
    await w.stop();
  }
});

test('before counting began: sales and comments, but no opens said to be zero; old daily totals still count', async () => {
  const clock = new Clock(at('2026-11-10T12:00:00Z'));
  const w = await world('file', { clock });
  try {
    // As an older version of this host left it: a sale, a comment, and daily totals.
    const nk = crypto.createHash('sha256').update(NOVEL).digest('base64url').slice(0, 16);
    await w.store.put(`cnt:${nk}:2026-10-05:views`, 40);
    await w.store.put(`cnt:${nk}:2026-10-05:downloads`, 90);
    const sale = { id: 'sl_old', site: ORIGIN, novel: NOVEL, action: 'unlock', what: { kind: 'entry', entry: 'c2' }, currency: 'USD', amount: 50, fee: 34, net: 16, status: 'paid', paid_at: '2026-10-07T10:00:00Z', created: '2026-10-07T10:00:00Z' };
    await w.store.put('sale:sl_old', sale);
    const comment = { site: ORIGIN, novel: NOVEL, entry: 'c1', reader: 'rd_x', text: 'Oh!', published: '2026-10-08T10:00:00Z', likes: [], reports: [] };
    await w.store.put('comment:c_1', { ...comment, id: 'c_1', paragraph: 2 });
    await w.store.put('comment:c_2', { ...comment, id: 'c_2', paragraph: 3, revision: 2 });
    await w.store.put('comment:c_3', { ...comment, id: 'c_3', paragraph: 3, revision: 2 });
    for (const [i, more] of [{ hidden: true }, { by_author: true }, { private: true }, { deleted: { by: 'reader' } }, { paragraph: undefined }].entries()) await w.store.put(`comment:c_no${i}`, { ...comment, id: `c_no${i}`, paragraph: 2, ...more });
    await w.open('c1', 3);
    await w.get('/');

    const oct = await w.file('2026-10');
    assert.deepEqual(Object.keys(oct).filter((k) => ['page_visits', 'chapters', 'unlocks', 'campaigns', 'opens_by_hour'].includes(k)), []);
    assert.equal(oct.money[0].sales, 1);
    assert.deepEqual(oct.paragraphs, [{ entry: 'c1', revision: 2, paragraph: 3, comments: 2 }, { entry: 'c1', revision: 1, paragraph: 2, comments: 1 }]);
    assert.equal(oct.period.final, true);
    const all = await w.file('all');
    assert.deepEqual([all.period.from, all.period.to, all.money[0].sales, all.chapters], ['2026-10-07', '2026-11-08', 1, undefined]);

    const rep = (await w.get(`/admin/api/reported?novel=${encodeURIComponent(NOVEL)}`, { Authorization: `Bearer ${ADMIN_TOKEN}` })).json();
    assert.deepEqual([rep.views, rep.downloads, rep.since], [41, 93, '2026-10-05T00:00:00Z']);
  } finally {
    await w.stop();
  }
});

test('files: one per month, small writes, and a day\'s tidying makes the finished ones by itself', async () => {
  const w = await world('file', { clock: new Clock(at('2026-11-20T12:00:00Z')) });
  const dir = w.store.dir;
  const names = () => fs.readdirSync(dir).filter((n) => n.startsWith('an')).sort();
  try {
    await w.open('c1', 30);
    assert.ok(!names().includes('an-2026-11.json'), 'counters are written a little later, all together');
    w.clock.t = at('2026-12-20T12:00:00Z');
    await w.open('c1', 1);
    await w.t.host.analytics.tidy();
    const kept = w.dump().map(([k]) => k.replace(/:[A-Za-z0-9_-]{16}/, '')).filter((k) => k.startsWith('an-')).sort();
    assert.deepEqual(kept, ['an-2026-11:done', 'an-2026-11:file:2026-11', 'an-2026-11:file:2026-W47', 'an-2026-11:file:2026-W48', 'an-2026-11:file:2026-W49', 'an-2026-12:n'].map((k) => k.replace('an-2026-11:file:2026-W49', 'an-2026-12:file:2026-W49')).sort());
    // The same day again: nothing to do. The next day: only what became final.
    let lists = 0;
    const list = w.store.list.bind(w.store);
    w.store.list = (p) => ((lists += 1), list(p));
    await w.t.host.analytics.tidy();
    assert.equal(lists, 0);
    w.store.list = list;
  } finally {
    await w.stop();
  }
  assert.deepEqual(names(), ['an-2026-11.json', 'an-2026-12.json', 'an.json'], 'written when the host stops');
  const back = await new FileStore(dir, { now: w.clock.now }).open();
  const nk = [...back.shards.get('an').keys()][0].slice(3);
  assert.equal((await back.get(`an-2026-11:${nk}:file:2026-W47`)).chapters.find((c) => c.entry === 'c1').opens, 30);
  assert.deepEqual(await back.counts(`an-2026-12:${nk}:n`), { '2026-12-20:open:c1': 1, '2026-12-20:hour:6:12': 1 });
});

test('counting never gets in the way of reading', async () => {
  const w = await world('file');
  const log = console.error;
  try {
    console.error = () => {};
    w.store.count = async () => {
      throw new Error('disk full');
    };
    assert.equal((await w.get('/chapters/c1.md')).status, 200);
    assert.equal((await w.get('/')).status, 200);
  } finally {
    console.error = log;
    await w.stop();
  }
});

test('rate limits: addresses are scrambled with a secret that is new every day', async () => {
  const clock = new Clock(at('2026-12-02T23:30:00Z'));
  const dir = tmp('os-rl-');
  const store = await new FileStore(dir, { now: clock.now }).open();
  const limiter = () => new RateLimiter({ store, now: clock.now, hostSecret: 'x'.repeat(32) });
  const tags = async () => (await store.list('rl:')).map((r) => r.key.split(':')[2]);
  const ip = '203.0.113.7';
  try {
    const one = limiter();
    await one.check('admin', ip, 3, HOUR);
    await limiter().check('admin', ip, 3, HOUR); // another copy of the host shares the count
    const [tag, ...more] = await tags();
    assert.equal(more.length, 0);
    for (const guess of [crypto.createHash('sha256').update(ip).digest('base64url'), crypto.createHmac('sha256', 'x'.repeat(32)).update(ip).digest('base64url')]) assert.notEqual(tag, guess.slice(0, 24), 'can\'t be worked out by trying every address');
    assert.ok(!JSON.stringify([...store.shards.values()].map((m) => [...m])).includes(ip));
    await one.check('admin', ip, 3, HOUR);
    await assert.rejects(one.check('admin', ip, 3, HOUR), (e) => e.status === 429 && e.retryAfter === 30 * 60);
    clock.advance(HOUR);
    await one.check('admin', ip, 3, HOUR);
    const next = (await tags()).filter((t) => t !== tag);
    assert.equal(next.length, 1, 'the next day the same address looks different');
    clock.advance(2 * DAY);
    await one.check('admin', ip, 3, HOUR);
    await store.sweep();
    assert.deepEqual((await store.list('rlday:')).length, 1, 'old secrets are forgotten');
  } finally {
    await store.close();
  }
});

test('the files fit the schema', { skip: haveSchema ? false : 'this copy of the standard has no schema for them yet' }, () => {
  valid(A.report({ ...base, novelId: 'urn:uuid:5a1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f40', period: A.periodOf('2026-W53', base.now), totals: { visit: 3 }, chapters: [{ id: 'c1', locked: true }], sales: [], comments: [] }));
  assert.throws(() => valid({ ...A.report({ ...base, period: A.periodOf('2026-W53', base.now) }), threshold: 5 }));
  assert.deepEqual(H.rules.checkAnalytics(A.report({ ...base, now: at('2027-01-12T00:00:00Z'), period: A.periodOf('2026-W53', at('2027-01-12T00:00:00Z')) })), [], 'final to the second');
});
