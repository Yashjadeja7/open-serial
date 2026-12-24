// The comments API (community §2) and the author's moderation and dashboard (admin API).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers.mjs';

const { ORIGIN, NOVEL, Browser, startFlow, codeFrom, swapCode, register, request } = H;
const API = `${ORIGIN}/api/comments`;

async function signIn(h, { email, name = 'Reader', password = 'correct horse battery', browser = new Browser(h) } = {}) {
  const s = await startFlow(h, browser, { action: 'signin' });
  let page = s.page;
  if (!/Signed in as/.test(page.text)) {
    page = await register(browser, s.page, { email, name, password });
    if (page.status === 409) page = await browser.submit(s.page, '/unlock/signin', { email, password });
  }
  const ok = await browser.submit(page, '/unlock/allow');
  return (await swapCode(h, { code: codeFrom(ok, s.state).code, verifier: s.pkce.verifier })).json().access_token;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });
const post = (h, token, body, path = '') => request(h.url(API + path), { method: 'POST', headers: token ? auth(token) : {}, body });
const list = async (h, query = '', headers = {}) => {
  const r = await request(h.url(API + query), { headers });
  if (r.status === 200) assert.deepEqual(H.schemas.validate(r.json(), 'comments'), [], r.text);
  return r;
};
const admin = (h, method, path, body, token = H.ADMIN_TOKEN) => request(h.url(`${ORIGIN}/admin/api/${path}`), { method, headers: token ? { Authorization: `Bearer ${token}` } : {}, body });

let t;
let mara;
let ben;
before(async () => {
  t = await H.startHost();
  t.config.sites[0].comments.perMinute = 1000;
  mara = await signIn(t, { email: 'mara@example.com', name: 'Mara' });
  ben = await signIn(t, { email: 'ben@example.com', name: 'Ben' });
});
after(() => t.close());

test('reading: an empty page, schema-valid; unknown entries and bad limits refused', async () => {
  const r = await list(t, '?entry=c3');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json(), { spec: '1.0', kind: 'comments', items: [] });
  assert.equal(r.headers['access-control-allow-origin'], '*');
  assert.equal((await list(t, '?entry=nope')).status, 404);
  assert.equal((await list(t, '?limit=0')).status, 400);
  const cached = await list(t, '?entry=c3', { 'If-None-Match': r.headers.etag });
  assert.equal(cached.status, 304);
});

test('posting needs this host\'s token', async () => {
  const none = await post(t, null, { text: 'hello' });
  assert.equal(none.status, 401);
  assert.match(none.headers['www-authenticate'], /Bearer/);
  assert.equal((await post(t, 'not-a-real-token-at-all-000000000000', { text: 'hello' })).status, 401);
});

test('a paragraph comment, a reply, a reply to the reply (flattened to two levels), spoilers', async () => {
  const c = await post(t, mara, { entry: 'c1', paragraph: 2, revision: 1, text: 'The **keeper** knows more than she says.' });
  assert.equal(c.status, 201);
  const item = c.json();
  assert.deepEqual(H.schemas.validate({ spec: '1.0', kind: 'comments', items: [item] }, 'comments'), []);
  assert.equal(item.entry, 'c1');
  assert.equal(item.paragraph, 2);
  assert.equal(item.revision, 1);
  assert.equal(item.author.name, 'Mara');
  assert.equal(item.likes, 0);
  const reply = (await post(t, ben, { entry: 'c1', parent: item.id, text: 'Agreed!', spoiler: true })).json();
  assert.equal(reply.parent, item.id);
  assert.equal(reply.spoiler, true);
  const deeper = (await post(t, mara, { entry: 'c1', parent: reply.id, text: 'Ha.' })).json();
  assert.equal(deeper.parent, item.id, 'a reply to a reply joins the first comment');
  const page = (await list(t, '?entry=c1')).json();
  assert.equal(page.items.find((x) => x.id === item.id).replies, 2);
  assert.equal((await list(t)).json().items.filter((x) => x.entry === 'c1').length, 0, 'comments on the whole novel are separate');
  const one = await request(t.url(`${API}/${item.id}`));
  assert.equal(one.json().items[0].id, item.id);
});

test('text rules and fields are checked', async () => {
  const bad = [
    [{ text: 'read it at https://pirate.example' }, 'invalid_text'],
    [{ text: 'x'.repeat(10001) }, 'invalid_text'],
    [{ text: '# Shouting' }, 'invalid_text'],
    [{ text: '' }, 'invalid_text'],
    [{ entry: 'nope', text: 'hi' }, 'unknown_entry'],
    [{ paragraph: 3, text: 'hi' }, 'invalid_request'],
    [{ entry: 'c1', paragraph: 0, text: 'hi' }, 'invalid_request'],
    [{ entry: 'c2', parent: 'c_doesnotexist', text: 'hi' }, 'unknown_parent'],
  ];
  for (const [body, code] of bad) {
    const r = await post(t, ben, body);
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(r.json().error, code);
  }
  assert.equal((await request(t.url(API), { method: 'POST', headers: { ...auth(ben), 'Content-Type': 'text/plain' }, body: 'hi' })).status, 415);
});

test('paging: limit and next, every comment exactly once, in order', async () => {
  const h = await H.startHost();
  try {
    const tok = await signIn(h, { email: 'pager@example.com' });
    const site = h.config.sites[0];
    site.comments.perMinute = 100;
    const ids = [];
    for (let i = 0; i < 7; i++) {
      ids.push((await post(h, tok, { entry: 'c2', text: `Comment ${i}` })).json().id);
      h.clock.advance(1000);
    }
    const seen = [];
    let q = '?entry=c2&limit=3';
    for (let i = 0; i < 5; i++) {
      const p = (await list(h, q)).json();
      seen.push(...p.items.map((x) => x.id));
      if (!p.next) break;
      assert.ok(p.items.length <= 3);
      q = `?entry=c2&limit=3&after=${p.next}`;
    }
    assert.deepEqual(seen, ids);
    assert.equal((await list(h, '?entry=c2&after=c_unknown')).status, 400);
  } finally {
    await h.close();
  }
});

test('delete your own: removed comments stay as "[removed]" only while replies hang on them', async () => {
  const lone = (await post(t, ben, { entry: 'c4', text: 'Lonely comment.' })).json();
  const parent = (await post(t, ben, { entry: 'c4', text: 'Start of a thread.' })).json();
  await post(t, mara, { entry: 'c4', parent: parent.id, text: 'A reply.' });
  assert.equal((await request(t.url(`${API}/${parent.id}`), { method: 'DELETE', headers: auth(mara) })).status, 403, 'not yours');
  for (const id of [lone.id, parent.id]) {
    const del = await request(t.url(`${API}/${id}`), { method: 'DELETE', headers: auth(ben) });
    assert.equal(del.status, 204);
  }
  const items = (await list(t, '?entry=c4')).json().items;
  assert.ok(!items.some((x) => x.id === lone.id));
  const tomb = items.find((x) => x.id === parent.id);
  assert.deepEqual(Object.keys(tomb).sort(), ['author', 'deleted', 'entry', 'id', 'published']);
  assert.equal(tomb.deleted, true);
  assert.equal(tomb.author.name, '[removed]');
  assert.equal((await request(t.url(`${API}/${lone.id}`), { method: 'DELETE', headers: auth(ben) })).status, 404);
});

test('likes and reports', async () => {
  const c = (await post(t, mara, { entry: 'c5', text: 'Like me.' })).json();
  const like = (tok, method) => request(t.url(`${API}/${c.id}/like`), { method, headers: auth(tok) });
  assert.deepEqual((await like(ben, 'POST')).json(), { id: c.id, likes: 1, liked: true });
  assert.deepEqual((await like(ben, 'POST')).json(), { id: c.id, likes: 1, liked: true }, 'liking twice counts once');
  assert.equal((await like(mara, 'POST')).json().likes, 2);
  assert.deepEqual((await like(ben, 'DELETE')).json(), { id: c.id, likes: 1, liked: false });
  assert.equal((await post(t, ben, {}, `/${c.id}/report`)).status, 400, 'a reason is needed');
  const rep = await post(t, ben, { reason: 'Spoils chapter 6' }, `/${c.id}/report`);
  assert.equal(rep.status, 202);
  assert.deepEqual(rep.json(), { reported: true });
  const reported = (await admin(t, 'GET', 'comments?filter=reported')).json().items;
  assert.ok(reported.some((x) => x.id === c.id && x.reports[0].reason === 'Spoils chapter 6'));
});

test('who wrote it: the author\'s mark, supporter levels (§5)', async () => {
  const h = await H.startHost();
  try {
    const buyer = new Browser(h);
    await H.buy(h, buyer, { entry: 'c2', account: { email: 'fan@example.com', name: 'Fan' } });
    const fanToken = await signIn(h, { email: 'fan@example.com', browser: buyer });
    const fan = (await post(h, fanToken, { entry: 'c2', text: 'Worth it.' })).json();
    assert.equal(fan.author.level, 1);
    assert.equal(fan.author.label, 'Supporter');
    const adaToken = await signIn(h, { email: 'ada@vell.example', name: 'Ada' });
    const ada = (await post(h, adaToken, { entry: 'c2', parent: fan.id, text: 'Thank you!' })).json();
    assert.equal(ada.author.is_author, true);
    const viaAdmin = await admin(h, 'POST', 'comments', { novel: NOVEL, entry: 'c2', text: 'Next chapter on Sunday.' });
    assert.equal(viaAdmin.status, 201);
    assert.deepEqual(viaAdmin.json().author, { name: 'Ada Quill', is_author: true });
  } finally {
    await h.close();
  }
});

test('rate limits answer 429 with Retry-After', async () => {
  const h = await H.startHost();
  try {
    const tok = await signIn(h, { email: 'fast@example.com' });
    for (let i = 0; i < 5; i++) assert.equal((await post(h, tok, { text: `Quick ${i}` })).status, 201);
    const sixth = await post(h, tok, { text: 'One more' });
    assert.equal(sixth.status, 429);
    assert.ok(Number(sixth.headers['retry-after']) > 0);
    h.clock.advance(61 * 1000);
    assert.equal((await post(h, tok, { text: 'After a minute' })).status, 201);
  } finally {
    await h.close();
  }
});

test('moderation: hide, pin, delete, block (2.5.3)', async () => {
  const h = await H.startHost();
  try {
    const a = await signIn(h, { email: 'a@example.com', name: 'A' });
    const b = await signIn(h, { email: 'b@example.com', name: 'B' });
    const first = (await post(h, a, { entry: 'c3', text: 'First.' })).json();
    h.clock.advance(1000);
    const rude = (await post(h, b, { entry: 'c3', text: 'Rude.' })).json();
    h.clock.advance(1000);
    const best = (await post(h, a, { entry: 'c3', text: 'Best comment.' })).json();
    assert.deepEqual((await admin(h, 'POST', `comments/${rude.id}/hide`)).json(), { id: rude.id, hidden: true, pinned: false, deleted: false });
    let items = (await list(h, '?entry=c3')).json().items;
    assert.ok(!items.some((x) => x.id === rude.id), 'hidden comments are gone for readers');
    await admin(h, 'POST', `comments/${best.id}/pin`);
    items = (await list(h, '?entry=c3')).json().items;
    assert.equal(items[0].id, best.id, 'pinned comments come first');
    assert.equal(items.filter((x) => x.id === best.id).length, 1);
    assert.ok((await admin(h, 'GET', 'comments?filter=hidden')).json().items.some((x) => x.id === rude.id));
    await admin(h, 'POST', `comments/${first.id}/delete`);
    items = (await list(h, '?entry=c3')).json().items;
    assert.ok(!items.some((x) => x.id === first.id));
    const reader = (await h.store.get(`comment:${rude.id}`)).reader;
    assert.equal((await admin(h, 'POST', `readers/${reader}/block`)).json().blocked, true);
    const blocked = await post(h, b, { entry: 'c3', text: 'Let me in.' });
    assert.equal(blocked.status, 403);
    await admin(h, 'POST', `readers/${reader}/unblock`);
    assert.equal((await post(h, b, { entry: 'c3', text: 'Sorry.' })).status, 201);
    const reply = (await post(h, a, { entry: 'c3', parent: best.id, text: 'Reply.' })).json();
    assert.equal((await admin(h, 'POST', `comments/${reply.id}/pin`)).status, 400, 'only top comments can be pinned');
  } finally {
    await h.close();
  }
});

test('admin API: needs the token; off without one', async () => {
  assert.equal((await admin(t, 'GET', 'overview', undefined, null)).status, 401);
  assert.equal((await admin(t, 'GET', 'overview', undefined, 'wrong-token-wrong-token-wrong-token')).status, 401);
  const ov = (await admin(t, 'GET', 'overview')).json();
  assert.equal(ov.novels[0].novel, NOVEL);
  assert.deepEqual(ov.novels[0].locked_without_text, []);
  assert.equal(ov.payments.adapter, 'test');
  const site = H.makeSite();
  const config = H.makeConfig(site);
  config.adminTokenHash = null;
  const h = await H.startHost({ site, config });
  try {
    assert.equal((await admin(h, 'GET', 'overview')).status, 404);
  } finally {
    await h.close();
  }
});

test('admin: supporters, links with leak warnings, tracing a leaked chapter, author-reported numbers (community 4.3)', async () => {
  // A chapter long enough to carry tracing marks (quotes, apostrophes, ellipses).
  const long = Array.from({ length: 12 }, (_, i) => `"Line ${i}," she said. It's the keeper's lamp... and it won't go out.`).join('\n\n');
  const site = H.makeSite({ texts: { c2: long } });
  const config = H.makeConfig(site, { trust_proxy: true, siteOverrides: { leak_threshold: 3 } });
  const h = await H.startHost({ site, config });
  try {
    await request(h.url(`${ORIGIN}/`));
    await request(h.url(`${ORIGIN}/chapters/c1.md`));
    const one = await H.buy(h, new Browser(h), { entry: 'c2', account: { email: 's1@example.com', name: 'S1' } });
    const two = await H.buy(h, new Browser(h), { offer: 'sub1' });
    const supporters = (await admin(h, 'GET', `supporters?novel=${encodeURIComponent(NOVEL)}`)).json().items;
    assert.equal(supporters.length, 2);
    assert.equal(supporters[0].level, 2, 'the subscriber first');
    assert.equal(supporters[1].reader.name, 'S1');

    // A link fetched from many places in a day gets a leak warning (9.1).
    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3', '198.51.100.4']) await request(h.url(two.privateUrl), { headers: { 'X-Forwarded-For': ip } });
    const links = (await admin(h, 'GET', 'links')).json().items;
    assert.ok(links.some((l) => l.suspected_leak), JSON.stringify(links));

    // Which link leaked this text? (monetization 9.2)
    const leaked = (await request(h.url(two.privateUrl.replace('novel.json', 'c2.md')))).text;
    const mine = (await request(h.url(one.privateUrl.replace('novel.json', 'c2.md')))).text;
    assert.notEqual(leaked, mine, 'each reader gets their own marks');
    const traced = (await admin(h, 'POST', 'trace', { novel: NOVEL, entry: 'c2', text: leaked })).json();
    const twoId = (await h.host.links.fromAddress(h.config.sites[0], two.privateUrl)).id;
    assert.equal(traced.link, twoId);

    const tok = await signIn(h, { email: 's1@example.com' });
    const c = (await post(h, tok, { entry: 'c1', text: 'Nice.' })).json();
    await request(h.url(`${API}/${c.id}/like`), { method: 'POST', headers: auth(tok) });
    const rep = (await admin(h, 'GET', `reported?novel=${encodeURIComponent(NOVEL)}`)).json();
    assert.equal(rep.views, 1);
    assert.equal(rep.downloads, 1, 'free chapters; opens of locked ones join in once there are ten');
    assert.equal(rep.supporters, 2);
    assert.equal(rep.unlocks, 2);
    assert.equal(rep.comments, 1);
    assert.equal(rep.likes, 1);
    assert.equal(rep.since, '2026-12-01T00:00:00Z');
    const withReported = { ...H.fixtureNovel(), reported: rep };
    assert.deepEqual(H.schemas.validate(withReported), [], 'ready to copy into the novel file');
  } finally {
    await h.close();
  }
});
