// Who may open what (monetization §2-§3, §5, §8): every offer type, tiers, timing, owned versus
// borrowed, refunds, free_on, supporter levels.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessibleEntries, waitNext, grantActive, supporterLevel } from '../lib/access.mjs';
import { Sales } from '../lib/sales.mjs';
import { fixtureNovel, T0, DAY, HOUR } from './helpers.mjs';

const data = fixtureNovel();
const novel = (settings = {}, d = data) => ({ data: d, entries: d.entries, byId: new Map(d.entries.map((e) => [e.id, e])), settings: { waitKeep: null, ...settings } });
const offer = (id) => structuredClone(data.offers.find((o) => o.id === id));
const iso = (ms) => new Date(ms).toISOString();
const open = (grants, now = T0, n = novel()) => accessibleEntries(n, grants, now);
const ids = (m) => [...m.keys()].sort();
let seq = 0;
const g = (fields) => ({ id: `gr_${++seq}`, status: 'active', created: iso(T0), ...fields });

test('a single entry bought on its own: owned, text only', () => {
  const m = open([g({ kind: 'entry', entry: 'c2', includes: ['text'] })]);
  assert.deepEqual(ids(m), ['c2']);
  assert.ok(m.get('c2').owned);
  assert.deepEqual([...m.get('c2').includes], ['text']);
});

test('free chapters are never in a private copy; free_on opens a locked entry for everyone', () => {
  assert.deepEqual(ids(open([g({ kind: 'entry', entry: 'c1' })])), []);
  assert.deepEqual(ids(open([], T0)), []);
  assert.deepEqual(ids(open([], Date.parse('2026-12-10T00:00:00Z'))), ['c5'], 'c5 turns free on 2026-12-10');
});

test('volume bundle: every entry of the volume, including ones added later; entry-list bundle: just those', () => {
  const bundle = g({ kind: 'offer', offer: offer('part-one') });
  assert.deepEqual(ids(open([bundle])), ['c2', 'c3']);
  assert.ok(open([bundle]).get('c2').owned);
  const later = structuredClone(data);
  later.entries.push({ id: 'c2b', number: 2.5, volume: 'v1', title: 'Later', published: '2026-12-01T00:00:00Z', access: 'locked', price: [{ amount: 50, currency: 'USD' }] });
  assert.deepEqual(ids(open([bundle], T0, novel({}, later))), ['c2', 'c2b', 'c3']);
  assert.deepEqual(ids(open([g({ kind: 'offer', offer: offer('pair') })])), ['c3', 'c4']);
});

test('whole book: every locked entry, including future ones, owned', () => {
  const book = g({ kind: 'offer', offer: offer('book') });
  const m = open([book]);
  assert.deepEqual(ids(m), ['c2', 'c3', 'c4', 'c5']);
  assert.ok([...m.values()].every((a) => a.owned));
});

test('subscription tiers: tier 1 opens tier-1 entries; tier 2 opens tier 2 and audio; borrowed; ends at "until"', () => {
  // (until 2026-12-06: before c5 turns free for everyone on 2026-12-10)
  const sub1 = g({ kind: 'offer', offer: offer('sub1'), from: iso(T0), until: iso(T0 + 5 * DAY) });
  const m1 = open([sub1]);
  assert.deepEqual(ids(m1), ['c2', 'c3', 'c5'], 'c4 needs tier 2; c5 has no tier (counts as tier 1)');
  assert.ok(!m1.get('c2').owned, 'subscriptions borrow');
  const sub2 = g({ kind: 'offer', offer: offer('sub2'), from: iso(T0), until: iso(T0 + 5 * DAY) });
  const m2 = open([sub2]);
  assert.deepEqual(ids(m2), ['c2', 'c3', 'c4', 'c5']);
  assert.deepEqual([...m2.get('c4').includes].sort(), ['audio', 'text']);
  assert.deepEqual(ids(open([sub2], T0 + 5 * DAY)), [], 'nothing once the subscription ended');
  assert.deepEqual(ids(open([sub2], T0 - 1)), [], 'nothing before it starts');
});

test('day pass: everything it covers for exactly its duration', () => {
  const pass = g({ kind: 'offer', offer: offer('day'), from: iso(T0), until: iso(T0 + DAY) });
  assert.deepEqual(ids(open([pass], T0 + DAY - 1)), ['c2', 'c3', 'c4', 'c5']);
  assert.deepEqual(ids(open([pass], T0 + DAY)), []);
});

test('owned and borrowed together: when the subscription ends, the owned entry stays', () => {
  const grants = [g({ kind: 'entry', entry: 'c3', includes: ['text'] }), g({ kind: 'offer', offer: offer('sub1'), from: iso(T0), until: iso(T0 + 5 * DAY) })];
  const during = open(grants, T0 + DAY);
  assert.ok(during.get('c3').owned);
  assert.ok(!during.get('c2').owned);
  assert.deepEqual(ids(open(grants, T0 + 6 * DAY)), ['c3']);
});

test('tips unlock nothing', () => {
  assert.deepEqual(ids(open([g({ kind: 'offer', offer: offer('tip') })])), []);
});

test('refunded and revoked grants count for nothing (§8)', () => {
  assert.deepEqual(ids(open([g({ kind: 'offer', offer: offer('book'), status: 'refunded' })])), []);
  assert.deepEqual(ids(open([g({ kind: 'entry', entry: 'c2', status: 'refunded' })])), []);
});

test('free after waiting: one entry per 23 hours, borrowed, gone when the author stops the offer', () => {
  const wait = offer('wait');
  const first = g({ kind: 'wait', entry: 'c2', offer: wait, from: iso(T0) });
  assert.equal(waitNext([], wait, T0), null, 'the first one is free now');
  assert.equal(waitNext([first], wait, T0 + HOUR), T0 + 23 * HOUR);
  assert.equal(waitNext([first], wait, T0 + 23 * HOUR - 1), T0 + 23 * HOUR);
  assert.equal(waitNext([first], wait, T0 + 23 * HOUR), null, 'ready again after exactly 23 hours');
  const m = open([first]);
  assert.deepEqual(ids(m), ['c2']);
  assert.ok(!m.get('c2').owned);
  const without = structuredClone(data);
  without.offers = without.offers.filter((o) => o.type !== 'wait');
  assert.deepEqual(ids(open([first], T0, novel({}, without))), [], 'borrowed entries go when the wait offer goes');
  assert.ok(grantActive(first, T0 + 6 * DAY, novel({ waitKeep: 'P7D' })));
  assert.ok(!grantActive(first, T0 + 7 * DAY, novel({ waitKeep: 'P7D' })), 'wait_keep limits how long a waited entry stays');
});

test('author-wide membership: covers every novel of the author', () => {
  const member = { id: 'club', type: 'subscription', title: 'Club', period: 'month', price: [{ amount: 500, currency: 'USD' }] };
  const m = open([g({ kind: 'offer', offer: member, author: 'https://ada.example/author.json', from: iso(T0), until: iso(T0 + 30 * DAY) })]);
  assert.deepEqual(ids(m), ['c2', 'c3', 'c4', 'c5']);
});

test('renewing a subscription or pass extends it instead of overlapping', () => {
  const sales = new Sales({ store: null, links: null, accounts: null, now: () => T0, hostSecret: 'x'.repeat(32), config: { fees: {} } });
  const site = { origin: 'https://vell.example' };
  const [a] = sales.makeGrants([], { site, novelSelf: data.self, what: { kind: 'offer', offer: offer('sub1') }, id: 'gr_a' });
  assert.equal(a.from, '2026-12-01T12:00:00Z');
  assert.equal(a.until, '2027-01-01T12:00:00Z', 'a calendar month');
  const [b] = sales.makeGrants([a], { site, novelSelf: data.self, what: { kind: 'offer', offer: offer('sub1') }, id: 'gr_b' });
  assert.equal(b.from, a.until);
  assert.equal(b.until, '2027-02-01T12:00:00Z');
  const [p] = sales.makeGrants([], { site, novelSelf: data.self, what: { kind: 'offer', offer: offer('day') }, id: 'gr_p' });
  assert.equal(Date.parse(p.until) - Date.parse(p.from), DAY);
  const [e] = sales.makeGrants([], { site, novelSelf: data.self, what: { kind: 'entry', entry: 'c2' }, id: 'gr_e' });
  assert.deepEqual(e.includes, ['text'], 'a single-entry price buys the text (narration comes with offers that include audio)');
});

test('supporter levels (§5) from the host\'s rules', () => {
  const levels = [
    { level: 1, label: 'Supporter', when: 'paid' },
    { level: 2, label: 'Subscriber', when: 'subscriber' },
    { level: 3, label: 'Keeper', when: 'tier:2' },
    { level: 4, label: 'Patron', when: 'sales:3' },
  ];
  assert.equal(supporterLevel(levels, { paid: [], grants: [], now: T0 }), null);
  const paid = [{ id: 'sl_1', at: '2026-11-02T00:00:00Z' }];
  assert.deepEqual(supporterLevel(levels, { paid, grants: [], now: T0 }), { level: 1, label: 'Supporter', since: '2026-11-02T00:00:00Z' });
  const sub1 = g({ kind: 'offer', offer: offer('sub1'), from: iso(T0), until: iso(T0 + DAY) });
  assert.equal(supporterLevel(levels, { paid, grants: [sub1], now: T0 }).level, 2);
  const sub2 = g({ kind: 'offer', offer: offer('sub2'), from: iso(T0), until: iso(T0 + DAY) });
  assert.equal(supporterLevel(levels, { paid, grants: [sub2], now: T0 }).level, 3);
  assert.equal(supporterLevel(levels, { paid, grants: [sub2], now: T0 + 2 * DAY }).level, 1, 'the subscriber level ends with the subscription');
  assert.equal(supporterLevel(levels, { paid: [...paid, { id: 'sl_2', at: iso(T0) }, { id: 'sl_3', at: iso(T0) }], grants: [], now: T0 }).level, 4);
});
