'use strict';
// Reading signals and author analytics (spec/4-community.md §6-7).
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../tools/lib/schemas');
const { checkAnalytics, periodOf } = require('../tools/lib/rules');
const { readJson, clone, codes } = require('./helpers');

const signals = () => clone(readJson('analytics/signals.json'));
const combined = () => clone(readJson('analytics/signals-combined.json'));
const month = () => clone(readJson('analytics/month.json'));
const all = () => clone(readJson('analytics/all.json'));

test('the examples are valid, and their numbers agree with each other', () => {
  for (const d of [signals(), combined(), month(), all()]) assert.deepEqual(validate(d), []);
  assert.deepEqual(checkAnalytics(month()), []);
  assert.deepEqual(checkAnalytics(all()), []);
});

test('the example signals use only what the example novel offers', () => {
  const novel = readJson('the-salt-lantern/novel.json');
  assert.equal(signals().novel, novel.self);
  for (const r of signals().reports) if (r.campaign) assert.ok(novel.campaigns.includes(r.campaign));
});

const SIGNALS = [
  ['a report of a type from a later version', (x) => x.reports.push({ type: 'listen', day: '2026-11-15', entry: 'low-tide' }), true],
  ['a reader id at the top', (x) => (x.reader = 'abc123'), false],
  ['a reader id in a report', (x) => (x.reports[0].reader_id = 'abc123'), false],
  ['a time instead of a day', (x) => (x.reports[0].day = '2026-11-15T14:03:22Z'), false],
  ['an exact number of minutes', (x) => (x.reports[0].minutes = 13), false],
  ['an exact place in the chapter', (x) => (x.reports[0].reached = 63), false],
  ['the highlighted words', (x) => x.reports.push({ type: 'highlight', day: '2026-11-15', entry: 'low-tide', paragraph: 20, revision: 1, text: 'You saw one light.' }), false],
  ['a highlight without the words', (x) => x.reports.push({ type: 'highlight', day: '2026-11-15', entry: 'low-tide', paragraph: 20, revision: 1 }), true],
  ['a campaign on a returning reader', (x) => (x.reports[5].reader = 'returning'), false],
  ['a campaign on the weekly report', (x) => (x.reports[2].campaign = 'ad-nov'), false],
  ['started without how far', (x) => delete x.reports[0].reached, false],
  ['started and finished, but reached 50', (x) => (x.reports[0].reached = 50), false],
  ['a count without readers', (x) => (x.reports[0].count = 12), false],
  ['a combined body for 3 readers', (x) => (x.readers = 3), false],
  ['21 reports from one reader', (x) => (x.reports = Array(21).fill(x.reports[1])), false],
  ['a batch that names a person', (x) => (x.batch = 'maya@example.com'), false],
];
for (const [name, change, valid] of SIGNALS) test(`signals ${valid ? 'accept' : 'refuse'}: ${name}`, () => { const x = signals(); change(x); assert.equal(validate(x).length === 0, valid); });

const ANALYTICS = [
  ['a field from a later version', (x) => (x.readers.listeners = 40), true],
  ['7 readers', (x) => (x.readers.active = 7), false],
  ['113 readers, not rounded', (x) => (x.readers.active = 113), false],
  ['a threshold of 5', (x) => (x.threshold = 5), false],
  ['3 sales from one link', (x) => (x.campaigns[0].sales = 3), false],
  ['a share of 104%', (x) => (x.chapters[0].finished = 104), false],
  ['net per link without its sales', (x) => delete x.campaigns[0].sales, false],
];
for (const [name, change, valid] of ANALYTICS) test(`analytics ${valid ? 'accept' : 'refuse'}: ${name}`, () => { const x = month(); change(x); assert.equal(validate(x).length === 0, valid, validate(x).join('; ')); });

test('a host that only counts opens and sales still makes a valid file', () => {
  const m = month();
  const small = { ...m, chapters: m.chapters.map(({ entry, opens }) => ({ entry, opens })), money: m.money, unlocks: m.unlocks.map(({ entry, opened_unlock, bought, bought_share }) => ({ entry, opened_unlock, bought, bought_share })) };
  for (const k of ['sharing', 'readers', 'releases', 'paragraphs']) delete small[k];
  small.campaigns = m.campaigns.map(({ campaign, visits }) => ({ campaign, visits }));
  assert.deepEqual(validate(small), []);
  assert.deepEqual(checkAnalytics(small), []);
});

test('a brand-new novel: everything too small to show', () => {
  const { spec, kind, novel, counted_by, period, generated, threshold, rounded_to } = month();
  const x = { spec, kind, novel, counted_by, period, generated, threshold, rounded_to, readers: { few: ['active', 'new'] } };
  assert.deepEqual([validate(x), checkAnalytics(x)], [[], []]);
});

const RULES = [
  ['E_ANALYTICS_PERIOD', 'November ends on the 30th', month, (x) => (x.period.to = '2026-11-29')],
  ['E_ANALYTICS_PERIOD', 'a week named like a month', month, (x) => (x.period.unit = 'week')],
  ['E_ANALYTICS_FINAL', 'final before late reports had their time', month, (x) => (x.generated = '2026-12-08T12:00:00Z')],
  ['E_ANALYTICS_FEW', 'under a threshold the host itself set higher', month, (x) => (x.threshold = 50)],
  ['E_ANALYTICS_FEW', 'a number that is given and also called too few', month, (x) => x.readers.few.push('active')],
  ['E_ANALYTICS_ROUNDING', 'not rounded to what the file says', month, (x) => (x.rounded_to = 10)],
  ['E_ANALYTICS_SHARE', 'finished doesn\'t follow from the counts', month, (x) => (x.chapters[0].finished = 90)],
  ['E_ANALYTICS_SHARE', 'came back doesn\'t follow from the week before', month, (x) => (x.readers.weeks[2].came_back = 60)],
  ['E_ANALYTICS_SHARE', 'kept worked out for one month', month, (x) => (x.chapters[1].kept = 70)],
  ['E_ANALYTICS_SHARE', 'kept doesn\'t follow from the first chapter', all, (x) => (x.chapters[1].kept = 99)],
  ['E_ANALYTICS_SHARE', 'went on doesn\'t follow from the next chapter', all, (x) => (x.chapters[0].went_on = 50)],
  ['E_ANALYTICS_SHARE', 'bought share doesn\'t follow from the unlock pages', month, (x) => (x.unlocks[0].bought_share = 67)],
  ['E_ANALYTICS_SHARE', 'fewer readers in three days than in one', month, (x) => (x.releases[1].within.P3D = 25)],
  ['E_ANALYTICS_MONEY', 'taken less fees isn\'t what\'s left', month, (x) => (x.money[0].net += 1)],
  ['E_ANALYTICS_MONEY', 'the parts don\'t add up to the total', month, (x) => (x.money[0].by[0].sales = 71)],
  ['E_ANALYTICS_MONEY', 'a currency twice', month, (x) => x.money.push(clone(x.money[0]))],
];
for (const [code, name, load, change] of RULES) test(`rule ${code}: ${name}`, () => { const x = load(); change(x); assert.ok(codes(checkAnalytics(x)).includes(code), JSON.stringify(checkAnalytics(x))); });

test('while a month runs: the whole month is named, and nothing is final yet', () => {
  const x = { ...month(), generated: '2026-11-20T09:00:00Z' };
  assert.ok(codes(checkAnalytics(x)).includes('E_ANALYTICS_FINAL'));
  x.period = { ...x.period, final: false };
  assert.deepEqual(checkAnalytics(x), []);
});

test('everything so far is never final, and ends on the last Sunday', () => {
  const x = all();
  assert.equal(x.period.final, false);
  assert.ok(codes(checkAnalytics({ ...x, generated: '2027-06-01T00:00:00Z', period: { ...x.period, final: true } })).includes('E_ANALYTICS_FINAL'));
  assert.ok(codes(checkAnalytics({ ...x, period: { ...x.period, to: '2026-11-27' } })).includes('E_ANALYTICS_PERIOD'));
  assert.ok(codes(checkAnalytics({ ...x, generated: '2026-11-29T12:00:00Z' })).includes('E_ANALYTICS_PERIOD'), 'Sunday isn\'t over yet');
});

test('sales that began at a chapter follow the small-number rule in the examples', () => {
  for (const u of [...month().unlocks, ...all().unlocks]) assert.ok(u.bought === undefined ? u.few.includes('bought') : u.bought >= 10 && u.bought % 5 === 0);
});

test('calendar weeks start on Monday, also around New Year', () => {
  assert.deepEqual(periodOf('week', '2026-W47'), { from: '2026-11-16', to: '2026-11-22' });
  assert.deepEqual(periodOf('week', '2026-W53'), { from: '2026-12-28', to: '2027-01-03' });
  assert.deepEqual(periodOf('week', '2027-W01'), { from: '2027-01-04', to: '2027-01-10' });
  assert.deepEqual(periodOf('month', '2028-02'), { from: '2028-02-01', to: '2028-02-29' });
});
