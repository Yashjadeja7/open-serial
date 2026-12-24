// The connect flow (monetization §7) over real HTTP, the way a reader app and a browser use it:
// checks on the request, form protection, paying with the test card, PKCE and single-use codes,
// the token reply, joining purchases (7.4), restore, recovery codes (7.6), gifts (7.7), wait-for-free.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers.mjs';

const { ORIGIN, NOVEL, CLIENT_ID, RETURN_TO, Browser, startFlow, codeFrom, swapCode, buy, register, request } = H;

let t;
before(async () => {
  t = await H.startHost();
});
after(() => t.close());

const admin = (h, method, path, body) => request(h.url(`${ORIGIN}/admin/api/${path}`), { method, headers: { Authorization: `Bearer ${H.ADMIN_TOKEN}` }, body });
const privateCopy = async (h, url) => (await H.getJson(h, url)).body;
const chapter = (h, url, id) => request(h.url(url.replace(/novel\.json$/, `${id}.md`)));
const lockedIds = (copy) => copy.entries.map((e) => e.id).sort();
const linkIdOf = async (h, url) => (await h.host.links.fromAddress(h.config.sites[0], url)).id;

test('the request is checked before anything is shown (7.1)', async () => {
  const b = new Browser(t);
  const p = H.pkce();
  const ok = { action: 'unlock', novel: NOVEL, entry: 'c2', client_id: CLIENT_ID, return_to: RETURN_TO, state: 's1', code_challenge: p.challenge, code_challenge_method: 'S256' };
  const cases = [
    [{ ...ok, action: 'steal' }, 400, /Unknown action/],
    [{ ...ok, novel: 'https://elsewhere.example/novel.json' }, 404, /not on this site/],
    [{ ...ok, client_id: 'https://unknown.example/client.json' }, 400, /client/i],
    [{ ...ok, return_to: 'https://evil.example/steal' }, 400, /did not list this return address/],
    [{ ...ok, return_to: RETURN_TO + '/extra' }, 400, /did not list this return address/],
    [{ ...ok, state: '' }, 400, /state/],
    [{ ...ok, code_challenge_method: 'plain' }, 400, /PKCE/],
    [{ ...ok, code_challenge: 'short' }, 400, /PKCE/],
    [{ ...ok, entry: 'nope' }, 404, /not in this novel/],
    [{ ...ok, entry: undefined }, 400, /what to unlock/],
    [{ ...ok, action: 'gift', entry: undefined, offer: 'sub2' }, 400, /gift/],
    [{ action: 'signin', novel: NOVEL }, 400, /apps/],
  ];
  for (const [q, status, text] of cases) {
    const r = await b.go(H.connectUrl(t, q));
    assert.equal(r.status, status, JSON.stringify(q));
    assert.match(r.text, text);
    assert.ok(!r.redirectTo, 'never sent anywhere when something is wrong');
  }
});

test('connect pages: strict security headers, no outside scripts, test mode, prices with the fee (§11)', async () => {
  const b = new Browser(t);
  const { page } = await startFlow(t, b, { action: 'unlock', entry: 'c2' });
  assert.equal(page.status, 200);
  const csp = page.headers['content-security-policy'];
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'nonce-[A-Za-z0-9_-]+'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /form-action 'self' https:\/\/reader\.example/);
  assert.equal(page.headers['x-frame-options'], 'DENY');
  assert.equal(page.headers['cache-control'], 'no-store');
  assert.equal(page.headers['referrer-policy'], 'no-referrer');
  assert.ok(!/<script[^>]+src=/i.test(page.text), 'no outside scripts');
  assert.ok(!/https?:\/\/(?!reader\.example|vell\.example)[a-z0-9.-]+\//i.test(page.text.replace(/<svg[\s\S]*?<\/svg>/g, '')), 'no outside resources');
  assert.match(page.text, /Test mode: no real money/);
  assert.match(page.text, /Test Reader<\/strong> wants to unlock this/, 'who is asking (step 2)');
  assert.match(page.text, /sent back to <strong>reader\.example/, 'where the reader goes next (step 3)');
  assert.match(page.text, /\$0\.50/);
  assert.match(page.text, /goes to Ada Quill; the fee is/);
  assert.match(page.text, /<span class="was"[^>]*>\$5\.00<\/span>/, 'sale price shown with the usual price');
  assert.match(page.text, /marks that lead back to its purchase/, 'told before paying (9.2)');
  assert.match(page.text, /Sign in to use this/, 'wait-for-free needs an account');
  assert.ok(!page.text.includes('offer:tip'), 'a tip is not a way to unlock');
  assert.ok(!page.text.includes('offer:sub2') || /tier 2/.test(page.text));
});

test('anonymous purchase of one chapter: recovery code, code swap, private copy, locked text (§6, 7.2-7.3, 7.6)', async () => {
  const b = new Browser(t);
  const { page, pkce, state } = await startFlow(t, b, { action: 'unlock', entry: 'c2' });
  const pay = await b.submit(page, '/unlock/choose', {}, { match: { option: 'entry' } });
  assert.match(pay.text, /Pay \(test mode\)/);
  const paid = await H.payWithCard(b, pay);
  assert.match(paid.text, /Your recovery code/);
  const recovery = /<p class="code">([^<]+)<\/p>/.exec(paid.text)[1];
  assert.match(recovery, /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  const back = await b.submit(paid, '/unlock/continue');
  const { code, url } = codeFrom(back, state);
  assert.equal(url.origin + url.pathname, RETURN_TO);
  assert.ok(!url.searchParams.has('private'), 'the personal link never travels in the address (7.3)');
  const tok = await swapCode(t, { code, verifier: pkce.verifier });
  assert.equal(tok.status, 200);
  assert.equal(tok.headers['cache-control'], 'no-store');
  assert.equal(tok.headers['access-control-allow-origin'], '*');
  const { private: link } = tok.json();
  assert.match(link, /^https:\/\/vell\.example\/r\/[A-Za-z0-9_-]{32}\/novel\.json$/, 'same host, at least 128 bits of secret (6.3)');

  const copy = await privateCopy(t, link);
  assert.deepEqual(H.schemas.validate(copy), []);
  const pub = H.fixtureNovel();
  assert.deepEqual(H.rules.checkPrivateCopy(pub, new Set(pub.entries.map((e) => e.id)), copy, copy.entries), []);
  assert.equal(copy.self, link);
  assert.equal(copy.public, NOVEL);
  assert.equal(copy.private, true);
  assert.deepEqual(lockedIds(copy), ['c2']);
  assert.equal(copy.entries[0].content, 'c2.md');
  assert.equal(copy.entries[0].content_hash, undefined);
  assert.deepEqual(copy.reader, { level: 1, label: 'Supporter', since: '2026-12-01T12:00:00Z' });

  const text = await chapter(t, link, 'c2');
  assert.equal(text.status, 200);
  assert.equal(text.headers['content-type'], 'text/markdown; charset=utf-8');
  assert.match(text.headers['cache-control'], /private/);
  assert.match(text.text, /burned for the 2th night/);
  assert.equal((await request(t.url(link), { headers: { 'If-None-Match': (await request(t.url(link))).headers.etag } })).status, 304);
  assert.equal((await chapter(t, link, 'c3')).status, 404, 'not bought');
  assert.equal((await request(t.url(link.replace('novel.json', 'images/bell.png')))).status, 200, 'pictures used by an unlocked chapter');
  assert.equal((await request(t.url(link.replace('novel.json', 'images/secret.png')))).status, 404, 'other private pictures stay private');
  assert.equal((await request(t.url(link.replace(/r\/[^/]+/, 'r/' + 'x'.repeat(32))))).status, 404, 'a made-up link');

  // The sale: gross, fee and net recorded (§11), split per the novel (§12).
  const sales = (await admin(t, 'GET', 'sales')).json().items;
  const sale = sales.find((s) => s.link && s.what.entry === 'c2' && s.status === 'paid');
  assert.equal(sale.gross, 50);
  assert.equal(sale.fee + sale.net, sale.gross);
  assert.equal(sale.splits[0].amount, sale.net);
});

test('codes are single-use, expire after 10 minutes, and need the right verifier, app and return address (7.2)', async () => {
  const h = await H.startHost();
  try {
    const get = async () => {
      const b = new Browser(h);
      const { page, pkce, state } = await startFlow(h, b, { action: 'unlock', entry: 'c3' });
      const pay = await b.submit(page, '/unlock/choose', {}, { match: { option: 'entry' } });
      const done = await b.submit(await H.payWithCard(b, pay), '/unlock/continue');
      return { ...codeFrom(done, state), pkce };
    };
    const a = await get();
    assert.equal((await swapCode(h, { code: a.code, verifier: a.pkce.verifier })).status, 200);
    const again = await swapCode(h, { code: a.code, verifier: a.pkce.verifier });
    assert.equal(again.status, 400);
    assert.equal(again.json().error, 'invalid_grant');

    const b = await get();
    const wrong = await swapCode(h, { code: b.code, verifier: H.pkce().verifier });
    assert.equal(wrong.json().error, 'invalid_grant');
    assert.equal((await swapCode(h, { code: b.code, verifier: b.pkce.verifier })).status, 400, 'a failed try uses the code up');

    const c = await get();
    assert.equal((await swapCode(h, { code: c.code, verifier: c.pkce.verifier, extra: { client_id: 'https://other.example/client.json' } })).json().error, 'invalid_grant');
    const d = await get();
    assert.equal((await swapCode(h, { code: d.code, verifier: d.pkce.verifier, extra: { return_to: 'testreader://connected' } })).json().error, 'invalid_grant');

    const e = await get();
    h.clock.advance(10 * 60 * 1000 + 1);
    assert.equal((await swapCode(h, { code: e.code, verifier: e.pkce.verifier })).json().error, 'invalid_grant', 'expired');

    const f = await get();
    h.clock.advance(9 * 60 * 1000);
    const json = await swapCode(h, { code: f.code, verifier: f.pkce.verifier, asJson: true });
    assert.equal(json.status, 200, 'the token address takes JSON as well as a form (7.8)');
    assert.match(json.headers['content-type'], /^application\/json/);
    const g = await get();
    const form = await swapCode(h, { code: g.code, verifier: g.pkce.verifier });
    assert.equal(form.status, 200, 'a form, as apps SHOULD send it');
    assert.equal(form.headers['content-type'].split(';')[0], 'application/json', 'the answer to a form is JSON too');
    assert.equal((await swapCode(h, { code: 'made-up', verifier: f.pkce.verifier })).status, 400);
    const missing = await request(h.url(`${ORIGIN}/unlock/token`), { method: 'POST', body: { code: 'x' } });
    assert.equal(missing.json().error, 'invalid_request');
    const options = await request(h.url(`${ORIGIN}/unlock/token`), { method: 'OPTIONS' });
    assert.equal(options.status, 204);
    assert.equal(options.headers['access-control-allow-origin'], '*');
  } finally {
    await h.close();
  }
});

test('forms are protected: no token, another website, another browser', async () => {
  const b = new Browser(t);
  const { page } = await startFlow(t, b, { action: 'unlock', entry: 'c2' });
  const form = H.formsIn(page.text).find((f) => f.fields.option === 'entry');
  const url = new URL(form.action, page.url).href;
  const noToken = await b.go(url, { method: 'POST', form: { ...form.fields, csrf: 'x' } });
  assert.equal(noToken.status, 403);
  const otherSite = await b.go(url, { method: 'POST', form: form.fields, headers: { Origin: 'https://evil.example' } });
  assert.equal(otherSite.status, 403);
  const stranger = new Browser(t);
  await stranger.go(H.connectUrl(t, { action: 'restore', novel: NOVEL }));
  const otherBrowser = await stranger.go(url, { method: 'POST', form: form.fields });
  assert.equal(otherBrowser.status, 403);
  assert.ok(!otherBrowser.redirectTo);
});

test('a declined card can be tried again; cancelling goes back with error=cancelled', async () => {
  const b = new Browser(t);
  const { page, pkce, state } = await startFlow(t, b, { action: 'unlock', entry: 'c2' });
  const pay = await b.submit(page, '/unlock/choose', {}, { match: { option: 'entry' } });
  const declined = await H.payWithCard(b, pay, '4000 0000 0000 0002');
  assert.equal(declined.status, 402);
  assert.match(declined.text, /declined/i);
  const ok = await b.submit(await H.payWithCard(b, declined), '/unlock/continue');
  assert.equal((await swapCode(t, { code: codeFrom(ok, state).code, verifier: pkce.verifier })).status, 200);

  const b2 = new Browser(t);
  const s2 = await startFlow(t, b2, { action: 'unlock', entry: 'c2' });
  const cancelled = await b2.submit(s2.page, '/unlock/cancel');
  const back = codeFrom(cancelled, s2.state);
  assert.equal(back.error, 'cancelled');
  assert.equal(back.code, null);
});

test('every offer type through the flow: book, subscription tier, pass, bundle on sale, tip, other currency', async () => {
  const h = await H.startHost();
  try {
    const book = await buy(h, new Browser(h), { entry: 'c2', option: 'offer:book' });
    assert.deepEqual(lockedIds(await privateCopy(h, book.privateUrl)), ['c2', 'c3', 'c4', 'c5']);

    const sub = await buy(h, new Browser(h), { offer: 'sub1' });
    const subCopy = await privateCopy(h, sub.privateUrl);
    assert.deepEqual(lockedIds(subCopy), ['c2', 'c3', 'c5'], 'tier 1 does not open the tier-2 chapter');
    assert.deepEqual(subCopy.reader.subscription, { offer: 'sub1', until: '2027-01-01T12:00:00Z' });
    assert.equal(subCopy.reader.level, 2);
    assert.deepEqual(H.schemas.validate(subCopy), []);

    const keeper = await buy(h, new Browser(h), { offer: 'sub2' });
    const keeperCopy = await privateCopy(h, keeper.privateUrl);
    const c4 = keeperCopy.entries.find((e) => e.id === 'c4');
    assert.equal(c4.extras.narration.url, 'audio/c4.mp3', 'the narration comes with an offer that includes audio');
    const audio = await request(h.url(keeper.privateUrl.replace('novel.json', 'audio/c4.mp3')), { headers: { Range: 'bytes=0-9' } });
    assert.equal(audio.status, 206);
    const bookAudio = await request(h.url(book.privateUrl.replace('novel.json', 'audio/c4.mp3')));
    assert.equal(bookAudio.status, 404, 'the whole book is text only');

    const pass = await buy(h, new Browser(h), { offer: 'day' });
    assert.deepEqual(lockedIds(await privateCopy(h, pass.privateUrl)), ['c2', 'c3', 'c4', 'c5']);
    h.clock.advance(24 * 3600 * 1000);
    assert.deepEqual(lockedIds(await privateCopy(h, pass.privateUrl)), [], 'the day pass ended');
    assert.equal((await chapter(h, pass.privateUrl, 'c2')).status, 404);

    const bundle = await buy(h, new Browser(h), { offer: 'part-one' });
    assert.deepEqual(lockedIds(await privateCopy(h, bundle.privateUrl)), ['c2', 'c3']);

    const tooLittle = new Browser(h);
    const s = await startFlow(h, tooLittle, { action: 'unlock', offer: 'tip' });
    const refused = await tooLittle.submit(s.page, '/unlock/choose', { amount: '1.00' }, { match: { option: 'offer:tip' } });
    assert.equal(refused.status, 400);
    assert.match(refused.text, /at least \$2\.00/);
    const tip = await buy(h, new Browser(h), { offer: 'tip', amount: '5.00' });
    const tipCopy = await privateCopy(h, tip.privateUrl);
    assert.deepEqual(tipCopy.entries, [], 'a tip unlocks nothing');
    assert.equal(tipCopy.reader.level, 1, 'but makes you a supporter');

    const inr = new Browser(h);
    const fi = await startFlow(h, inr, { action: 'unlock', entry: 'c2' });
    const inrPage = await inr.go(new URL(/href="([^"]*currency=INR[^"]*)"/.exec(fi.page.text)[1].replace(/&amp;/g, '&'), fi.page.url).href);
    assert.match(inrPage.text, /₹15\.00/);
    const inrPay = await inr.submit(inrPage, '/unlock/choose', {}, { match: { option: 'entry' } });
    assert.match(inrPay.text, /₹15\.00/);

    const sales = (await admin(h, 'GET', 'sales?status=paid')).json().items;
    assert.equal(sales.find((x) => x.what.offer === 'part-one').gross, 400, 'the sale price is charged while the sale runs');
    assert.equal(sales.find((x) => x.what.offer === 'tip').gross, 500, 'a flexible price charges what the reader chose');
    for (const x of sales) assert.equal(x.fee + x.net, x.gross);
    const byOffer = (await admin(h, 'GET', 'sales/totals?by=offer')).json();
    assert.ok(byOffer.totals.some((g) => g.key === 'offer:book' && g.count === 1 && g.gross === 1500));
    assert.equal(byOffer.overall.find((o) => o.currency === 'USD').count, sales.length);
    const byDay = (await admin(h, 'GET', 'sales/totals?by=day')).json();
    assert.ok(byDay.totals.every((g) => /^\d{4}-\d\d-\d\d$/.test(g.key)));
  } finally {
    await h.close();
  }
});

test('signed-in readers: one personal link per novel, purchases added to it, no recovery code needed', async () => {
  const h = await H.startHost();
  try {
    const b = new Browser(h);
    const first = await buy(h, b, { entry: 'c2', account: { email: 'reader1@example.com' } });
    assert.equal(first.recovery, null, 'an account replaces the recovery code');
    const second = await buy(h, b, { entry: 'c3' });
    assert.equal(second.privateUrl, first.privateUrl);
    assert.deepEqual(lockedIds(await privateCopy(h, first.privateUrl)), ['c2', 'c3']);
    // The page says when a chapter is already yours.
    const again = await startFlow(h, b, { action: 'unlock', entry: 'c2' });
    assert.match(again.page.text, /You already have this chapter/);
    const cont = await b.submit(again.page, '/unlock/allow');
    const tok = await swapCode(h, { code: codeFrom(cont, again.state).code, verifier: again.pkce.verifier });
    assert.equal(tok.json().private, first.privateUrl);
    // Accounts: passwords must be long enough; an email is used once.
    const nb = new Browser(h);
    const s = await startFlow(h, nb, { action: 'unlock', entry: 'c2' });
    assert.equal((await register(nb, s.page, { email: 'x@example.com', password: 'short' })).status, 400);
    assert.equal((await register(nb, s.page, { email: 'reader1@example.com' })).status, 409);
    const wrong = await nb.submit(s.page, '/unlock/signin', { email: 'reader1@example.com', password: 'wrong password!' });
    assert.equal(wrong.status, 401);
    const right = await nb.submit(s.page, '/unlock/signin', { email: 'READER1@example.com', password: 'correct horse battery' });
    assert.match(right.text, /Signed in as/);
  } finally {
    await h.close();
  }
});

test('7.4: a second anonymous purchase joins the personal link the app already has', async () => {
  const h = await H.startHost();
  try {
    const a = await buy(h, new Browser(h), { entry: 'c2' });
    const b = await buy(h, new Browser(h), { entry: 'c3', extra: { private: a.privateUrl } });
    assert.equal(b.privateUrl, a.privateUrl, 'one link for both');
    assert.deepEqual(lockedIds(await privateCopy(h, a.privateUrl)), ['c2', 'c3']);
    // The other reader's link is ignored when it isn't for this novel or isn't real.
    const c = await buy(h, new Browser(h), { entry: 'c4', extra: { private: 'https://vell.example/r/not-a-real-link/novel.json' } });
    assert.notEqual(c.privateUrl, a.privateUrl);
    // Two different accounts are never mixed.
    const mine = await buy(h, new Browser(h), { entry: 'c2', account: { email: 'one@example.com' } });
    const theirs = await buy(h, new Browser(h), { entry: 'c3', account: { email: 'two@example.com' }, extra: { private: mine.privateUrl } });
    assert.notEqual(theirs.privateUrl, mine.privateUrl);
    assert.deepEqual(lockedIds(await privateCopy(h, mine.privateUrl)), ['c2']);
    // An anonymous link joins an account's link; the old address redirects to the account's.
    const anon = await buy(h, new Browser(h), { entry: 'c4' });
    const acct = await buy(h, new Browser(h), { entry: 'c2', account: { email: 'three@example.com' }, extra: { private: anon.privateUrl } });
    assert.deepEqual(lockedIds(await privateCopy(h, acct.privateUrl)), ['c2', 'c4']);
    const old = await request(h.url(anon.privateUrl));
    assert.equal(old.status, 301);
    assert.equal(new URL(old.headers.location, h.base).pathname, new URL(h.url(acct.privateUrl)).pathname);
  } finally {
    await h.close();
  }
});

test('restore: signed in, or with a recovery code; a revoked link is replaced (7.6, 9.1)', async () => {
  const h = await H.startHost();
  try {
    const b = new Browser(h);
    const bought = await buy(h, b, { entry: 'c2', account: { email: 'restore@example.com' } });
    // A new device: sign in, explicit OK.
    const nb = new Browser(h);
    const s = await startFlow(h, nb, { action: 'restore' });
    assert.match(s.page.text, /wants your access to/);
    const signedIn = await nb.submit(s.page, '/unlock/signin', { email: 'restore@example.com', password: 'correct horse battery' });
    const ok = await nb.submit(signedIn, '/unlock/allow');
    const tok = await swapCode(h, { code: codeFrom(ok, s.state).code, verifier: s.pkce.verifier });
    assert.equal(tok.json().private, bought.privateUrl);

    // Without an account: the recovery code, also after the author stopped a leaked link.
    const anon = await buy(h, new Browser(h), { entry: 'c3' });
    const linkId = await linkIdOf(h, anon.privateUrl);
    assert.ok((await admin(h, 'GET', 'links')).json().items.some((l) => l.id === linkId && l.grants === 1));
    const revoked = await admin(h, 'POST', `links/${linkId}/revoke`, { reason: 'shared on a forum' });
    assert.equal(revoked.json().status, 'revoked');
    const stopped = await request(h.url(anon.privateUrl));
    assert.equal(stopped.status, 410, '9.1: the app shows "Your access link stopped working"');
    assert.equal(stopped.json().error, 'link_stopped');
    assert.equal((await chapter(h, anon.privateUrl, 'c3')).status, 410);
    const rb = new Browser(h);
    const r = await startFlow(h, rb, { action: 'restore' });
    const badCode = await rb.submit(r.page, '/unlock/recover', { code: 'AAAA-BBBB-CCCC-DDDD' });
    assert.equal(badCode.status, 400);
    const good = await rb.submit(r.page, '/unlock/recover', { code: anon.recovery.toLowerCase() });
    const fresh = (await swapCode(h, { code: codeFrom(good, r.state).code, verifier: r.pkce.verifier })).json().private;
    assert.notEqual(fresh, anon.privateUrl, 'a new secret');
    assert.deepEqual(lockedIds(await privateCopy(h, fresh)), ['c3'], 'with everything bought');
    assert.equal((await request(h.url(anon.privateUrl))).status, 410, 'the leaked one stays stopped');

    // Not restorable when the author says so.
    const other = await buy(h, new Browser(h), { entry: 'c4' });
    const otherId = await linkIdOf(h, other.privateUrl);
    await admin(h, 'POST', `links/${otherId}/revoke`, { reason: 'chargeback fraud', restorable: false });
    const nb2 = new Browser(h);
    const r2 = await startFlow(h, nb2, { action: 'restore' });
    const refused = await nb2.submit(r2.page, '/unlock/recover', { code: other.recovery });
    assert.equal(refused.status, 403);
    assert.match(refused.text, /The author stopped this access/);
  } finally {
    await h.close();
  }
});

test('sign in from an app: an access token for this host only (7, community 2)', async () => {
  const b = new Browser(t);
  const s = await startFlow(t, b, { action: 'signin' });
  assert.match(s.page.text, /The sign-in only works on vell\.example/);
  const reg = await register(b, s.page, { email: 'signin@example.com', name: 'Signer' });
  const ok = await b.submit(reg, '/unlock/allow');
  const tok = await swapCode(t, { code: codeFrom(ok, s.state).code, verifier: s.pkce.verifier });
  const body = tok.json();
  assert.equal(body.token_type, 'Bearer');
  assert.match(body.access_token, /^[A-Za-z0-9_-]{32,}$/);
  assert.ok(body.expires_in > 0);
  assert.equal(body.private, undefined);
});

test('gifts: the buyer gets a single-use gift link; the first to open it gets the gift (7.7)', async () => {
  const h = await H.startHost();
  try {
    const b = new Browser(h);
    const s = await startFlow(h, b, { action: 'gift', offer: 'book' });
    assert.match(s.page.text, /as a gift/);
    const pay = await b.submit(s.page, '/unlock/choose', {}, { match: { option: 'offer:book' } });
    const done = await H.payWithCard(b, pay);
    const tok = await swapCode(h, { code: codeFrom(done, s.state).code, verifier: s.pkce.verifier });
    const { gift_link: giftLink } = tok.json();
    assert.match(giftLink, /^https:\/\/vell\.example\/unlock\?action=unlock&novel=.+&gift=[A-Za-z0-9_-]{32}$/);

    // The friend's app opens the gift link with its own connect parameters.
    const friend = new Browser(h);
    const g = new URL(giftLink);
    const fp = H.pkce();
    g.searchParams.set('client_id', CLIENT_ID);
    g.searchParams.set('return_to', RETURN_TO);
    g.searchParams.set('state', 'gift-state');
    g.searchParams.set('code_challenge', fp.challenge);
    g.searchParams.set('code_challenge_method', 'S256');
    const page = await friend.go(h.url(g.href));
    assert.match(page.text, /A gift for you: The whole story/);
    let accepted = await friend.submit(page, '/unlock/allow');
    if (/Your recovery code/.test(accepted.text)) accepted = await friend.submit(accepted, '/unlock/continue');
    const got = await swapCode(h, { code: codeFrom(accepted, 'gift-state').code, verifier: fp.verifier });
    assert.deepEqual(lockedIds(await privateCopy(h, got.json().private)), ['c2', 'c3', 'c4', 'c5']);

    const late = await new Browser(h).go(h.url(giftLink));
    assert.equal(late.status, 410, 'single use');
    assert.match(late.text, /already been used/);

    // Only giftable offers can be given.
    const ng = await startFlow(h, new Browser(h), { action: 'gift', offer: 'day' });
    assert.equal(ng.page.status, 400);
  } finally {
    await h.close();
  }
});

test('7.10: when the host can’t complete a request it says why, then goes back with error=failed; never to an unchecked address', async () => {
  const h = await H.startHost();
  try {
    const backToApp = (page) => H.formsIn(page.text).find((f) => f.action.endsWith('/unlock/cancel'));
    const failedBack = async (b, page, state) => {
      assert.equal(backToApp(page).fields.why, 'failed');
      assert.match(page.text, /Go back to Test Reader/);
      const back = codeFrom(await b.submit(page, '/unlock/cancel'), state);
      assert.equal(back.error, 'failed');
      assert.equal(back.code, null);
    };

    // A gift link already used.
    const giver = new Browser(h);
    const s = await startFlow(h, giver, { action: 'gift', offer: 'book' });
    const paid = await H.payWithCard(giver, await giver.submit(s.page, '/unlock/choose', {}, { match: { option: 'offer:book' } }));
    const giftLink = (await swapCode(h, { code: codeFrom(paid, s.state).code, verifier: s.pkce.verifier })).json().gift_link;
    const withApp = (state) => {
      const g = new URL(giftLink);
      const p = H.pkce();
      for (const [k, v] of Object.entries({ client_id: CLIENT_ID, return_to: RETURN_TO, state, code_challenge: p.challenge, code_challenge_method: 'S256' })) g.searchParams.set(k, v);
      return h.url(g.href);
    };
    const first = new Browser(h);
    const second = new Browser(h);
    const firstPage = await first.go(withApp('one'));
    const secondPage = await second.go(withApp('two'));
    let ok = await first.submit(firstPage, '/unlock/allow');
    if (/Your recovery code/.test(ok.text)) ok = await first.submit(ok, '/unlock/continue');
    assert.ok(codeFrom(ok, 'one').code);
    const lost = await second.submit(secondPage, '/unlock/allow');
    assert.equal(lost.status, 410, 'both opened it; the second to accept is too late');
    assert.match(lost.text, /already been used/);
    await failedBack(second, lost, 'two');
    const third = new Browser(h);
    const late = await third.go(withApp('three'));
    assert.equal(late.status, 410);
    await failedBack(third, late, 'three');

    // A chapter that isn't in the novel, and one nobody can buy.
    for (const [entry, status, text] of [['gone', 404, /not in this novel/], ['c1', 200, /Nothing can be bought here/]]) {
      const b = new Browser(h);
      const f = await startFlow(h, b, { action: 'unlock', entry });
      assert.equal(f.page.status, status);
      assert.match(f.page.text, text);
      await failedBack(b, f.page, f.state);
    }

    // Payments are down: the reader may try again here, or go back with error=failed.
    const start = h.host.adapter.createCheckout;
    h.host.adapter.createCheckout = async () => {
      throw new Error('service unavailable');
    };
    const b = new Browser(h);
    const f = await startFlow(h, b, { action: 'unlock', entry: 'c2' });
    const down = await b.submit(f.page, '/unlock/choose', {}, { match: { option: 'entry' } });
    assert.equal(down.status, 502);
    assert.match(down.text, /could not start the payment/);
    assert.ok(H.formsIn(down.text).some((x) => x.action.endsWith('/unlock/choose')), 'the ways to pay are still there');
    h.host.adapter.createCheckout = start;
    await failedBack(b, down, f.state);

    // An app whose client info doesn't list the return address is never sent anywhere.
    const p = H.pkce();
    const bad = await new Browser(h).go(H.connectUrl(h, { action: 'unlock', novel: H.NOVEL, entry: 'gone', client_id: CLIENT_ID, return_to: 'https://evil.example/catch', state: 'x', code_challenge: p.challenge, code_challenge_method: 'S256' }));
    assert.equal(bad.status, 400);
    assert.match(bad.text, /did not list this return address/, 'the app is checked before anything else');
    assert.equal(backToApp(bad), undefined);
    assert.ok(!bad.text.includes('evil.example'), 'no link or form leads there');
    const noApp = await startFlow(h, new Browser(h), { action: 'unlock', entry: 'gone' }, { client: false });
    assert.equal(noApp.page.status, 404);
    assert.equal(backToApp(noApp.page), undefined, 'without an app there is nowhere to go back to');
  } finally {
    await h.close();
  }
});

test('free after waiting: needs an account, one chapter per 23 hours (§2 wait)', async () => {
  const h = await H.startHost();
  try {
    const b = new Browser(h);
    let s = await startFlow(h, b, { action: 'unlock', entry: 'c2' });
    assert.match(s.page.text, /Chapters you open this way stay open while Ada Quill offers this\./, 'borrowed, said before choosing (2.1.7)');
    const reg = await register(b, s.page, { email: 'waiter@example.com' });
    assert.match(reg.text, /Unlock for free/);
    const done = await b.submit(reg, '/unlock/choose', {}, { match: { option: 'offer:wait' } });
    const url = (await swapCode(h, { code: codeFrom(done, s.state).code, verifier: s.pkce.verifier })).json().private;
    const copy = await privateCopy(h, url);
    assert.deepEqual(lockedIds(copy), ['c2']);
    assert.equal(copy.reader.wait_until, '2026-12-02T11:00:00Z', 'the private copy says when the next free one is ready');

    h.clock.advance(22 * 3600 * 1000);
    s = await startFlow(h, b, { action: 'unlock', entry: 'c3' });
    assert.match(s.page.text, /next free chapter is ready in 1 hour/);
    assert.ok(!/option" value="offer:wait"/.test(s.page.text));
    h.clock.advance(3600 * 1000);
    s = await startFlow(h, b, { action: 'unlock', entry: 'c3' });
    const second = await b.submit(s.page, '/unlock/choose', {}, { match: { option: 'offer:wait' } });
    assert.equal((await swapCode(h, { code: codeFrom(second, s.state).code, verifier: s.pkce.verifier })).json().private, url);
    assert.deepEqual(lockedIds(await privateCopy(h, url)), ['c2', 'c3']);
  } finally {
    await h.close();
  }
});

test('free after waiting with a time limit: shown before the reader picks a chapter, then applied (2.1.7, 7.11)', async () => {
  const site = H.makeSite();
  const novels = { '/novel.json': { locked: `${site.priv}/texts`, pictures: site.priv, audio: `${site.priv}/audio`, wait_keep: 'P7D' } };
  const h = await H.startHost({ site, config: H.makeConfig(site, { siteOverrides: { novels } }) });
  try {
    const b = new Browser(h);
    // The wait offer alone (7.11): the reader picks the chapter, after reading the time limit.
    const s = await startFlow(h, b, { action: 'unlock', offer: 'wait' });
    assert.match(s.page.text, /Each chapter you open this way stays open for 7 days, and only while Ada Quill offers this\./, 'shown before any chapter is picked');
    const reg = await register(b, s.page, { email: 'limited@example.com' });
    assert.match(reg.text, /stays open for 7 days[\s\S]*<select id="pick-offer:wait" name="entry"/);
    const choices = [...reg.text.matchAll(/<option value="([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(choices, ['c2', 'c3', 'c4', 'c5'], 'the locked chapters it opens');
    const wrong = await b.submit(reg, '/unlock/choose', { entry: 'c1' }, { match: { option: 'offer:wait' } });
    assert.equal(wrong.status, 400, 'only a chapter from the list');
    const done = await b.submit(reg, '/unlock/choose', { entry: 'c3' }, { match: { option: 'offer:wait' } });
    const url = (await swapCode(h, { code: codeFrom(done, s.state).code, verifier: s.pkce.verifier })).json().private;
    assert.deepEqual(lockedIds(await privateCopy(h, url)), ['c3']);
    h.clock.advance(7 * 24 * 3600 * 1000);
    assert.deepEqual(lockedIds(await privateCopy(h, url)), [], 'gone after the time shown');

    // The wait offer with the chapter goes straight to it (7.11).
    const direct = await startFlow(h, b, { action: 'unlock', offer: 'wait', entry: 'c2' });
    assert.match(direct.page.text, /stays open for 7 days/);
    const two = await b.submit(direct.page, '/unlock/choose', {}, { match: { option: 'offer:wait' } });
    assert.equal((await swapCode(h, { code: codeFrom(two, direct.state).code, verifier: direct.pkce.verifier })).json().private, url);
    assert.deepEqual(lockedIds(await privateCopy(h, url)), ['c2']);
  } finally {
    await h.close();
  }
  assert.throws(() => H.makeConfig(site, { siteOverrides: { novels: { '/novel.json': { wait_keep: 'a week' } } } }), /wait_keep/);
});

test('refunds take the purchase out of the private copy (§8)', async () => {
  const h = await H.startHost();
  try {
    const bought = await buy(h, new Browser(h), { entry: 'c2', option: 'offer:book' });
    assert.equal((await privateCopy(h, bought.privateUrl)).entries.length, 4);
    const sale = (await admin(h, 'GET', 'sales')).json().items[0];
    const r = await admin(h, 'POST', `sales/${sale.id}/refund`, { reason: 'asked for a refund' });
    assert.equal(r.status, 200);
    assert.equal(r.json().status, 'refunded');
    const after = await privateCopy(h, bought.privateUrl);
    assert.deepEqual([after.entries, after.reader.refunded], [[], ['c2', 'c3', 'c4', 'c5']]);
    assert.equal((await admin(h, 'POST', `sales/${sale.id}/refund`)).status, 409, 'once');
    const totals = (await admin(h, 'GET', 'sales/totals')).json();
    assert.equal(totals.overall[0].refunded, 1);
  } finally {
    await h.close();
  }
});

test('without an app (7.5): the page shows the personal link to copy', async () => {
  const b = new Browser(t);
  const { page } = await startFlow(t, b, { action: 'unlock', entry: 'c3' }, { client: false });
  const pay = await b.submit(page, '/unlock/choose', {}, { match: { option: 'entry' } });
  const paid = await b.submit(await H.payWithCard(b, pay), '/unlock/continue');
  assert.match(paid.text, /Your personal link/);
  const link = /readonly value="([^"]+)"/.exec(paid.text)[1];
  assert.match(link, /^https:\/\/vell\.example\/r\/[A-Za-z0-9_-]+\/novel\.json$/);
  assert.match(paid.headers['content-security-policy'], /script-src 'nonce-/);
  assert.deepEqual(lockedIds(await privateCopy(t, link)), ['c3']);
});

test('payment notifications (webhooks) are checked and complete the sale once', async () => {
  const site = H.makeSite();
  const config = H.makeConfig(site, { payments: { adapter: 'test', test: { webhook_secret: 'whsec-test-0123456789' } } });
  const h = await H.startHost({ site, config });
  try {
    const b = new Browser(h);
    const s = await startFlow(h, b, { action: 'unlock', entry: 'c2' });
    await b.submit(s.page, '/unlock/choose', {}, { match: { option: 'entry' } });
    const sale = (await admin(h, 'GET', 'sales')).json().items[0];
    const checkout = (await h.store.get(`sale:${sale.id}`)).checkout_id;
    const body = JSON.stringify({ type: 'paid', checkout_id: checkout, payment_id: 'test_pay_1' });
    const crypto = await import('node:crypto');
    const sig = crypto.createHmac('sha256', 'whsec-test-0123456789').update(body).digest('base64url');
    const bad = await request(h.url(`${ORIGIN}/unlock/webhook`), { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Test-Signature': 'nope' } });
    assert.equal(bad.status, 400);
    for (let i = 0; i < 2; i++) {
      const ok = await request(h.url(`${ORIGIN}/unlock/webhook`), { method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Test-Signature': sig } });
      assert.equal(ok.status, 200);
    }
    const after = (await admin(h, 'GET', 'sales')).json().items[0];
    assert.equal(after.status, 'paid');
    assert.ok(after.link);
    const link = await h.store.get(`link:${after.link}`);
    assert.equal(link.grants.length, 1, 'completed once, however often it is reported');
  } finally {
    await h.close();
  }
});
