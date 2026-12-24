'use strict';
// Every monetization route, and combinations of them (spec/5-monetization.md).
const test = require('node:test');
const assert = require('node:assert/strict');
const { unlockOptions, offerUnlocks, pickPrice, onSale, amountNow } = require('../tools/lib/offers');
const rules = require('../tools/lib/rules');
const { validate } = require('../tools/lib/schemas');
const { readJson, clone, codes } = require('./helpers');

const WALLET = 'https://wallet.example';
const locked = (extra = {}) => ({ id: 'c50', number: 50, title: 'Fifty', published: '2026-11-01T00:00:00Z', access: 'locked', ...extra });
const novelWith = (offers, entries) => ({
  spec: '1.0', kind: 'novel', self: 'https://n.example/novel.json', title: 'N',
  volumes: [{ id: 'v1', number: 1, title: 'One' }, { id: 'v2', number: 2, title: 'Two' }],
  connect: { page: 'https://n.example/connect', token: 'https://n.example/token' },
  offers,
  entries,
});
const routes = (novel, entry) => unlockOptions(novel, entry).map((o) => (o.offer ? `${o.route}:${o.offer.id}` : o.route));
const INR = (amount) => [{ amount, currency: 'INR' }];

test('the example chapter 4 can be unlocked seven ways', () => {
  const n = readJson('the-salt-lantern/novel.json');
  const e = n.entries.find((x) => x.id === 'drowned-bell');
  assert.deepEqual(routes(n, e), [
    'chapter', 'subscription:privilege', 'subscription:privilege-plus', 'pass:day-pass',
    'wait:wait-free', 'bundle:part-one-bundle', 'book:whole-book', 'free_on',
  ]);
});

test('buy one chapter with money or with coins', () => {
  const price = [{ amount: 1000, currency: 'INR' }, { amount: 25, currency: 'USD' }, { amount: 10, currency: 'coins', issuer: WALLET }];
  const n = novelWith([], [locked({ price })]);
  assert.deepEqual(validate(n), []);
  assert.deepEqual(routes(n, n.entries[0]), ['chapter']);
  assert.equal(pickPrice(price, { currency: 'USD' }).amount, 25);
  assert.equal(pickPrice(price, { currency: 'EUR', wallet: WALLET }).currency, 'coins');
  assert.equal(pickPrice(price, { currency: 'EUR' }).currency, 'INR');
});

test('subscription-only chapter (no single price) is valid and reachable', () => {
  const n = novelWith([{ id: 'sub', type: 'subscription', title: 'Sub', period: 'month', price: INR(9900) }], [locked()]);
  assert.deepEqual(validate(n), []);
  assert.deepEqual(routes(n, n.entries[0]), ['subscription:sub']);
  assert.ok(!codes(rules.checkNovel(n).problems).includes('E_LOCKED_UNREACHABLE'));
});

test('locked chapter with no price and no offer is caught', () => {
  const n = novelWith([{ id: 'tip', type: 'tip', title: 'Tip', price: INR(100) }], [locked()]);
  assert.deepEqual(validate(n), []);
  assert.ok(codes(rules.checkNovel(n).problems).includes('E_LOCKED_UNREACHABLE'));
});

test('a locked chapter can live on the author\'s own website: a page is enough (2.3)', () => {
  const n = novelWith([], [locked({ page: 'https://saltlantern.example/read/12' })]);
  delete n.connect;
  assert.deepEqual(validate(n), []);
  assert.deepEqual(codes(rules.checkNovel(n).problems).filter((c) => c.startsWith('E_')), []);
  assert.notDeepEqual(validate(novelWith([], [locked({ page: 'javascript:alert(1)' })])), []);
});

test('tiers: a tier-1 subscription does not unlock a tier-2 chapter; tier 2 unlocks both', () => {
  const offers = [
    { id: 'basic', type: 'subscription', tier: 1, title: 'Basic', period: 'month', price: INR(9900) },
    { id: 'plus', type: 'subscription', tier: 2, title: 'Plus', period: 'month', price: INR(19900) },
  ];
  const n = novelWith(offers, [locked({ id: 'near', tier: 1 }), locked({ id: 'far', number: 60, tier: 2 })]);
  assert.deepEqual(routes(n, n.entries[0]), ['subscription:basic', 'subscription:plus']);
  assert.deepEqual(routes(n, n.entries[1]), ['subscription:plus']);
});

test('a subscription without a tier covers every tier', () => {
  const n = novelWith([{ id: 'all', type: 'subscription', title: 'All', period: 'month', price: INR(1) }], [locked({ tier: 3 })]);
  assert.deepEqual(routes(n, n.entries[0]), ['subscription:all']);
});

test('bundles cover only their volume or their listed chapters', () => {
  const offers = [
    { id: 'v1', type: 'bundle', title: 'Vol 1', volume: 'v1', price: INR(3000) },
    { id: 'pick', type: 'bundle', title: 'Pick', entries: ['b'], price: INR(500) },
  ];
  const n = novelWith(offers, [locked({ id: 'a', volume: 'v1' }), locked({ id: 'b', number: 51, volume: 'v2' })]);
  assert.deepEqual(routes(n, n.entries[0]), ['bundle:v1']);
  assert.deepEqual(routes(n, n.entries[1]), ['bundle:pick']);
});

test('a volume bundle covers chapters added to the volume later; an entry list does not (2.1.3a)', () => {
  const byVolume = { id: 'v1', type: 'bundle', title: 'Vol 1', volume: 'v1', price: INR(3000) };
  const byList = { id: 'pick', type: 'bundle', title: 'Pick', entries: ['a'], price: INR(500) };
  const later = locked({ id: 'added-later', number: 60, volume: 'v1' });
  assert.equal(offerUnlocks(byVolume, later), true);
  assert.equal(offerUnlocks(byList, later), false);
});

test('whole-book offer covers future chapters too', () => {
  const n = novelWith([{ id: 'book', type: 'book', title: 'Book', price: INR(29900) }], []);
  assert.equal(offerUnlocks(n.offers[0], locked({ id: 'next-year', number: 999 })), true);
});

test('tips unlock nothing; free chapters need no unlocking', () => {
  const tip = { id: 'tip', type: 'tip', title: 'Tip', price: INR(100) };
  assert.equal(offerUnlocks(tip, locked()), false);
  assert.deepEqual(unlockOptions(novelWith([tip], []), { id: 'f', access: 'free' }), []);
});

test('day pass, wait-for-free and pay-what-you-want are valid offers', () => {
  const offers = [
    { id: 'day', type: 'pass', title: 'Day', duration: 'P1D', price: INR(1900) },
    { id: 'wait', type: 'wait', title: 'Wait', interval: 'PT23H' },
    { id: 'pwyw', type: 'book', title: 'Pay what you want', flexible: true, price: INR(100) },
  ];
  const n = novelWith(offers, [locked()]);
  assert.deepEqual(validate(n), []);
  assert.deepEqual(routes(n, n.entries[0]), ['pass:day', 'wait:wait', 'book:pwyw']);
});

test('sale prices: shown while running; must be lower than the usual price', () => {
  const p = { amount: 2400, currency: 'INR', was: 3000, until: '2026-12-31T00:00:00Z' };
  assert.equal(onSale(p, '2026-12-01T00:00:00Z'), true);
  assert.equal(onSale(p, '2027-01-01T00:00:00Z'), false);
  assert.equal(amountNow(p, '2026-12-01T00:00:00Z'), p.amount);
  assert.equal(amountNow(p, '2027-01-01T00:00:00Z'), p.was, 'after the sale the usual price is shown');
  const n = novelWith([], [locked({ price: [{ amount: 5000, currency: 'INR', was: 3000, until: '2026-12-31T00:00:00Z' }] })]);
  assert.ok(codes(rules.checkNovel(n).problems).includes('W_SALE_NOT_LOWER'));
});

const BAD = [
  ['coins without the wallet that issues them', (n) => (n.entries[0].price = [{ amount: 10, currency: 'coins' }])],
  ['wallet named on real money', (n) => (n.entries[0].price = [{ amount: 10, currency: 'INR', issuer: WALLET }])],
  ['sale price without an end date', (n) => (n.entries[0].price = [{ amount: 10, currency: 'INR', was: 20 }])],
  ['pass without duration', (n) => (n.offers = [{ id: 'p', type: 'pass', title: 'P', price: INR(1) }])],
  ['wait offer without interval', (n) => (n.offers = [{ id: 'w', type: 'wait', title: 'W' }])],
  ['wait offer with a price', (n) => (n.offers = [{ id: 'w', type: 'wait', title: 'W', interval: 'PT23H', price: INR(1) }])],
  ['duration in plain words', (n) => (n.offers = [{ id: 'p', type: 'pass', title: 'P', duration: '1 day', price: INR(1) }])],
  ['paid offer without a price', (n) => (n.offers = [{ id: 'b', type: 'book', title: 'B' }])],
  ['free chapter with a price', (n) => { n.entries[0].access = 'free'; n.entries[0].content = 'c.md'; n.entries[0].price = INR(1); }],
  ['tier 0', (n) => (n.entries[0].tier = 0)],
];
for (const [name, change] of BAD) {
  test(`schema rejects: ${name}`, () => {
    const n = novelWith([], [locked({ price: INR(1000) })]);
    change(n);
    assert.notDeepEqual(validate(n), []);
  });
}

test('the same wallet twice is a duplicate; two different wallets are fine', () => {
  const twice = novelWith([], [locked({ price: [{ amount: 1, currency: 'coins', issuer: WALLET }, { amount: 2, currency: 'coins', issuer: WALLET }] })]);
  assert.ok(codes(rules.checkNovel(twice).problems).includes('E_DUP_CURRENCY'));
  const two = novelWith([], [locked({ price: [{ amount: 1, currency: 'coins', issuer: WALLET }, { amount: 2, currency: 'coins', issuer: 'https://other-wallet.example' }] })]);
  assert.ok(!codes(rules.checkNovel(two).problems).includes('E_DUP_CURRENCY'));
});

test('offers and prices come only from the public copy; the private copy just adds access', () => {
  const pub = readJson('the-salt-lantern/novel.json');
  const priv = readJson('the-salt-lantern/private/novel.reader-copy.json');
  assert.equal(priv.offers, undefined);
  assert.equal(priv.connect, undefined);
  const unlocked = priv.entries.find((e) => e.id === 'drowned-bell');
  assert.ok(unlocked.content && unlocked.extras.narration.url, 'the reader gets the text and the paid narration');
  assert.equal(pub.entries.find((e) => e.id === 'drowned-bell').extras.narration.url, undefined, 'the public file has no narration link');
  assert.deepEqual([unlocked.price, unlocked.title, unlocked.owned], [undefined, undefined, true], 'price and title are the public copy\'s; only the host knows what was bought');
});

test('author-wide offers: a membership covers every verified novel of that author', () => {
  const member = { id: 'member', type: 'subscription', title: 'Member', period: 'month', price: INR(29900) };
  const n = novelWith([], [locked()]);
  assert.deepEqual(unlockOptions(n, n.entries[0], { authorOffers: [member] }).map((o) => `${o.route}:${o.offer.id}:${o.author}`), ['subscription:member:true']);
  assert.ok(!codes(rules.checkNovel(n, { authorOffers: [member] }).problems).includes('E_LOCKED_UNREACHABLE'));
});

test('regional prices: the reader\'s country is preferred', () => {
  const price = [{ amount: 30, currency: 'EUR', region: 'DE' }, { amount: 35, currency: 'EUR', region: 'FR' }, { amount: 32, currency: 'EUR' }];
  assert.equal(pickPrice(price, { currency: 'EUR', region: 'FR' }).amount, 35);
  assert.equal(pickPrice(price, { currency: 'EUR', region: 'IT' }).amount, 32);
  const n = novelWith([], [locked({ price })]);
  assert.ok(!codes(rules.checkNovel(n).problems).includes('E_DUP_CURRENCY'));
});

test('unknown offer types and periods unlock nothing (safe default)', () => {
  assert.equal(offerUnlocks({ id: 'x', type: 'raffle', title: 'X', price: INR(1) }, locked()), false);
  assert.equal(offerUnlocks({ id: 'y', type: 'subscription', period: 'decade', title: 'Y', price: INR(1) }, locked()), false);
});
