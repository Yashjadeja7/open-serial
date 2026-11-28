'use strict';
// Popularity metrics (spec/4-community.md §4): provider totals, author-reported numbers, privacy and consistency.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../tools/lib/schemas');
const rules = require('../tools/lib/rules');
const { readJson, clone, codes } = require('./helpers');

const stats = () => clone(readJson('account-provider/stats.json'));

test('the example stats, provider and author-reported numbers are valid and consistent', () => {
  assert.deepEqual(validate(stats()), []);
  assert.deepEqual(rules.checkStats(stats()), []);
  assert.deepEqual(validate(readJson('account-provider/openserial.json')), []);
  assert.deepEqual(rules.checkProvider(readJson('account-provider/openserial.json')), []);
  assert.ok(readJson('the-salt-lantern/novel.json').reported, 'example novel reports its own numbers');
});

const SCHEMA = [
  ['fewer than 10 followers (could identify a reader)', (s) => (s.followers = 4), false],
  ['a chapter with fewer than 10 readers', (s) => (s.by_entry[4].readers_30d = 3), false],
  ['threshold below 10', (s) => (s.threshold = 5), false],
  ['an unknown time window', (s) => (s.readers['1d'] = 50), false],
  ['a 6-star bucket', (s) => (s.ratings.histogram['6'] = 1), false],
  ['an average rating of 5.5', (s) => (s.ratings.average = 5.5), false],
  ['totals left out because they are too small', (s) => { delete s.followers; delete s.caught_up; delete s.by_entry; }, true],
  ['no novel address', (s) => delete s.novel, false],
  ['provider over plain http', (s) => (s.provider = 'http://accounts.readers.example'), false],
];
for (const [name, change, valid] of SCHEMA) {
  test(`stats schema ${valid ? 'accepts' : 'rejects'}: ${name}`, () => {
    const s = stats();
    change(s);
    assert.equal(validate(s).length === 0, valid, validate(s).join('; ') || 'expected errors but got none');
  });
}

const RULES = [
  ['E_STATS_UNPROTECTED', 'minutes shown without the matching reader count', (s) => delete s.readers['7d']],
  ['E_STATS_WINDOW', 'more readers in 7 days than in 30', (s) => (s.readers['7d'] = 5000)],
  ['W_STATS_CAUGHT_UP', 'more caught up than followers', (s) => (s.caught_up = 5000)],
  ['E_STATS_HISTOGRAM', 'star breakdown not adding up', (s) => (s.ratings.histogram['5'] = 7)],
  ['E_STATS_AVERAGE', 'average not matching the breakdown', (s) => (s.ratings.average = 2)],
  ['E_STATS_VERIFIED', 'more verified reviews than reviews', (s) => (s.ratings.verified_count = 9)],
];
for (const [code, name, change] of RULES) {
  test(`stats rule ${code}: ${name}`, () => {
    const s = stats();
    change(s);
    assert.ok(codes(rules.checkStats(s)).includes(code), JSON.stringify(rules.checkStats(s)));
  });
}

test('provider rule E_PROVIDER_ORIGIN: stats (or library, reviews) on another site', () => {
  const p = clone(readJson('account-provider/openserial.json'));
  p.stats = 'https://tracker.example/stats';
  assert.ok(codes(rules.checkProvider(p)).includes('E_PROVIDER_ORIGIN'));
});

test('author-reported numbers: valid, need an updated date, never negative', () => {
  const n = clone(readJson('the-salt-lantern/novel.json'));
  assert.deepEqual(validate(n), []);
  delete n.reported.updated;
  assert.notDeepEqual(validate(n), []);
  n.reported.updated = '2026-11-23T10:00:00+05:30';
  n.reported.views = -1;
  assert.notDeepEqual(validate(n), []);
});
