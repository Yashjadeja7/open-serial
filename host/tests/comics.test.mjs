// Locked chapters of a comic (a draft: spec/drafts.md D10): the picture list says what happens in the chapter, so it
// goes only to readers who may open it, like the text. And a chapter of many pictures opens without being refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as H from './helpers.mjs';
import { pack } from '../pack.mjs';

const { ORIGIN, Browser, buy, request } = H;
const COUNT = 60;
const png = (n) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100 + n, n)]);
const at = (url, rest) => url.replace(/novel\.json$/, rest);
const get = (h, url, opts) => request(h.url(url), opts);
const json = async (h, url) => (await H.getJson(h, url)).body;
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };

// c2 and c3 as the author app writes them into the private folder: a text of pictures, and the list beside it.
function comicSite() {
  const novel = { ...H.fixtureNovel(), layout: 'strip' };
  const lists = {};
  const texts = {};
  const pictures = {};
  for (const [id, count] of [['c2', COUNT], ['c3', 2]]) {
    const items = Array.from({ length: count }, (_, i) => ({ url: `images/${id}-towards-${i + 1}.png`, width: 800, height: 1200 + i, transcript: [{ who: 'Pim', text: `SECRET-${id}-${i + 1}` }] }));
    lists[id] = { spec: '1.0', kind: 'pictures', items };
    texts[id] = items.map((x) => `![Pim: ${x.transcript[0].text}…](${x.url})`).join('\n\n') + '\n';
    items.forEach((x, i) => { pictures[x.url] = png(i); });
  }
  const site = H.makeSite({ novel, picture: false, texts });
  for (const [id, list] of Object.entries(lists)) write(path.join(site.priv, 'texts', `${id}.pictures.json`), list);
  for (const [url, bytes] of Object.entries(pictures)) write(path.join(site.priv, url), bytes);
  const sizeOf = (id) => lists[id].items.reduce((n, x) => n + pictures[x.url].length, 0);
  return { site, novel, lists, texts, sizeOf };
}
// As the author app does after deleting a chapter: its text, list and pictures leave the private folder.
function removeChapter({ site, novel }, id) {
  novel.entries = novel.entries.filter((e) => e.id !== id);
  novel.updated = '2026-12-01T11:00:00Z';
  write(path.join(site.pub, 'novel.json'), novel);
  for (const dir of ['texts', 'images']) for (const f of fs.readdirSync(path.join(site.priv, dir))) if (f.startsWith(`${id}.`) || f.startsWith(`${id}-`)) fs.rmSync(path.join(site.priv, dir, f));
}

test('a buyer gets the picture list of the chapter they bought, and nobody else does', async () => {
  const c = comicSite();
  const h = await H.startHost({ site: c.site });
  try {
    const mara = await buy(h, new Browser(h), { entry: 'c2' });
    const copy = await json(h, mara.privateUrl);
    assert.deepEqual(copy.entries, [{ id: 'c2', access: 'locked', owned: true, content: 'c2.md', pictures: { url: 'c2.pictures.json', size: c.sizeOf('c2') } }]);
    assert.deepEqual(H.schemas.validate(copy), []);
    assert.deepEqual(H.rules.checkPrivateCopy(c.novel, new Set(c.novel.entries.map((e) => e.id)), copy, copy.entries), []);

    const list = await get(h, at(mara.privateUrl, 'c2.pictures.json'));
    assert.equal(list.status, 200);
    assert.deepEqual(list.json(), c.lists.c2);
    assert.deepEqual(H.schemas.validate(list.json(), 'pictures'), []);
    assert.equal(list.headers['cache-control'], 'private, no-cache');
    assert.equal(list.headers['access-control-allow-origin'], '*');
    assert.equal((await get(h, at(mara.privateUrl, 'c2.pictures.json'), { headers: { 'If-None-Match': list.headers.etag } })).status, 304);

    // Another chapter, another reader, a made-up link, the public site.
    assert.equal((await get(h, at(mara.privateUrl, 'c3.pictures.json'))).status, 404, 'not bought');
    assert.equal((await get(h, at(mara.privateUrl, 'c3.md'))).status, 404);
    assert.equal((await get(h, at(mara.privateUrl, 'images/c3-towards-1.png'))).status, 404);
    const other = await buy(h, new Browser(h), { entry: 'c3' });
    assert.equal((await get(h, at(other.privateUrl, 'c2.pictures.json'))).status, 404, 'someone else’s chapter');
    assert.equal((await get(h, `${ORIGIN}/r/${'x'.repeat(32)}/c2.pictures.json`)).status, 404);
    for (const p of ['c2.pictures.json', 'texts/c2.pictures.json', 'chapters/c2.pictures.json']) assert.equal((await get(h, `${ORIGIN}/${p}`)).status, 404, p);
    assert.ok(!JSON.stringify(await json(h, `${ORIGIN}/novel.json`)).includes('SECRET-'));

    // A link the author stopped.
    const link = await h.host.links.fromAddress(h.config.sites[0], mara.privateUrl);
    assert.equal((await get(h, `${ORIGIN}/admin/api/links/${link.id}/revoke`, { method: 'POST', headers: { Authorization: `Bearer ${H.ADMIN_TOKEN}` }, body: {} })).status, 200);
    assert.equal((await get(h, at(mara.privateUrl, 'c2.pictures.json'))).status, 410);
  } finally { await h.close(); }
});

test('the pictures in the list open from the same address, however many there are', async () => {
  const c = comicSite();
  const h = await H.startHost({ site: c.site });
  try {
    const { privateUrl } = await buy(h, new Browser(h), { entry: 'c2' });
    const text = await get(h, at(privateUrl, 'c2.md'));
    for (const x of c.lists.c2.items) assert.ok(text.text.includes(`](${x.url})`), `${x.url} is in the text as it is in the list`);
    // An app that saves a comic: more pictures in a minute than any reader opens chapters.
    const wrong = [];
    for (let round = 0; round < 11; round++) {
      const got = await Promise.all(c.lists.c2.items.map((x) => get(h, at(privateUrl, x.url))));
      wrong.push(...got.filter((r) => r.status !== 200));
    }
    assert.deepEqual(wrong.map((r) => r.status), []);
    assert.equal((await get(h, at(privateUrl, 'c2.md'))).status, 200, 'and the texts still open');
  } finally { await h.close(); }
});

test('a deleted chapter keeps its picture list for its owners; a refund takes it', async () => {
  const c = comicSite();
  const h = await H.startHost({ site: c.site });
  try {
    const owner = await buy(h, new Browser(h), { entry: 'c2' });
    const reader = await buy(h, new Browser(h), { offer: 'sub1' });
    assert.equal((await get(h, at(reader.privateUrl, 'c2.pictures.json'))).status, 200, 'a subscription opens it');
    removeChapter(c, 'c2');

    const [kept] = (await json(h, owner.privateUrl)).entries;
    assert.equal(kept.removed, true);
    assert.deepEqual(kept.pictures, { url: 'c2.pictures.json', size: c.sizeOf('c2') });
    assert.deepEqual(H.schemas.validate(await json(h, owner.privateUrl)), []);
    assert.deepEqual((await get(h, at(owner.privateUrl, 'c2.pictures.json'))).json(), c.lists.c2, 'what was said in it is still theirs');
    assert.equal((await get(h, at(reader.privateUrl, 'c2.pictures.json'))).status, 404, 'borrowed: gone with the chapter');

    const auth = { Authorization: `Bearer ${H.ADMIN_TOKEN}` };
    const sale = (await get(h, `${ORIGIN}/admin/api/sales?status=paid`, { headers: auth })).json().items.find((x) => x.what.entry === 'c2');
    assert.equal((await get(h, `${ORIGIN}/admin/api/sales/${sale.id}/refund`, { method: 'POST', headers: auth, body: { reason: 'asked' } })).status, 200);
    assert.equal((await get(h, at(owner.privateUrl, 'c2.pictures.json'))).status, 404);
  } finally { await h.close(); }
});

test('a list that is added, changed, broken or missing', async () => {
  const c = comicSite();
  const file = path.join(c.site.priv, 'texts', 'c2.pictures.json');
  fs.rmSync(file);
  const h = await H.startHost({ site: c.site });
  try {
    const { privateUrl } = await buy(h, new Browser(h), { entry: 'c2' });
    const entry = async () => (await json(h, privateUrl)).entries[0];
    assert.equal((await entry()).pictures, undefined, 'published before the desk made lists');
    assert.equal((await get(h, at(privateUrl, 'c2.pictures.json'))).status, 404);

    write(file, c.lists.c2);
    assert.equal((await entry()).pictures.size, c.sizeOf('c2'));
    const fewer = { ...c.lists.c2, items: c.lists.c2.items.slice(0, 5) };
    write(file, fewer);
    assert.deepEqual((await get(h, at(privateUrl, 'c2.pictures.json'))).json(), fewer);

    // A picture that isn't here yet: the list still helps, and no wrong size is given. Once it's here, it counts.
    const first = path.join(c.site.priv, 'images', 'c2-towards-1.png');
    fs.renameSync(first, `${first}.away`);
    write(file, { ...fewer, items: fewer.items.slice(0, 3) });
    assert.deepEqual((await entry()).pictures, { url: 'c2.pictures.json' });
    fs.renameSync(`${first}.away`, first);
    assert.ok((await entry()).pictures.size > 300);

    for (const bad of ['{ "kind": "pictures"', { kind: 'pictures', items: [] }, { kind: 'novel', items: [1] }]) {
      write(file, bad);
      assert.equal((await entry()).pictures, undefined);
      assert.equal((await get(h, at(privateUrl, 'c2.pictures.json'))).status, 404);
      assert.equal((await get(h, at(privateUrl, 'c2.md'))).status, 200, 'the chapter opens without it');
    }
  } finally { await h.close(); }
});

test('a packed host takes the lists along, in its private folder only', () => {
  const { site } = comicSite();
  const dest = pack({ target: 'vercel', site: site.pub, privateDir: site.priv, out: path.join(site.root, 'packed') });
  assert.ok(fs.existsSync(path.join(dest, 'private', 'texts', 'c2.pictures.json')));
  assert.ok(!fs.readdirSync(path.join(dest, 'site'), { recursive: true }).some((f) => String(f).includes('.pictures.json')));
});

test('the drawings of a deleted chapter stay with those who bought it', async () => {
  const c = comicSite();
  const h = await H.startHost({ site: c.site });
  try {
    const owner = await buy(h, new Browser(h), { entry: 'c2' });
    const other = await buy(h, new Browser(h), { entry: 'c3' });
    const reader = await buy(h, new Browser(h), { offer: 'sub1' });
    await h.host.pictures.idle();
    const first = c.lists.c2.items[0].url;
    const bytes = fs.readFileSync(path.join(c.site.priv, first));
    removeChapter(c, 'c2');
    assert.ok(!fs.existsSync(path.join(c.site.priv, first)));

    for (const x of c.lists.c2.items) assert.equal((await get(h, at(owner.privateUrl, x.url))).status, 200, x.url);
    const res = await fetch(h.url(at(owner.privateUrl, first)));
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    assert.equal(res.headers.get('content-type'), 'image/png');
    for (const who of [other, reader]) assert.equal((await get(h, at(who.privateUrl, first))).status, 404, 'not theirs');
    assert.equal((await get(h, at(owner.privateUrl, 'images/..%2f..%2flink.json'))).status, 404);
    assert.equal((await get(h, `${ORIGIN}/pictures/`)).status, 404, 'never on the public site');
  } finally { await h.close(); }
});

test('kept pictures follow the chapter while it changes, and a missing one is fetched later', async () => {
  const c = comicSite();
  const late = path.join(c.site.priv, c.lists.c3.items[1].url);
  fs.renameSync(late, `${late}.away`);
  const h = await H.startHost({ site: c.site });
  try {
    const { privateUrl } = await buy(h, new Browser(h), { entry: 'c3' });
    const kept = () => fs.readdirSync(path.join(h.config.data, 'pictures'), { recursive: true }).filter((f) => String(f).endsWith('.png')).length;
    await h.host.pictures.idle();
    assert.equal(kept(), 1, 'the other one wasn’t there yet');
    fs.renameSync(`${late}.away`, late);
    await json(h, privateUrl);
    await h.host.pictures.idle();
    assert.equal(kept(), 2);

    write(path.join(c.site.priv, 'texts', 'c3.md'), `![One](${c.lists.c3.items[0].url})\n`);
    write(path.join(c.site.priv, 'texts', 'c3.pictures.json'), { ...c.lists.c3, items: c.lists.c3.items.slice(0, 1) });
    await json(h, privateUrl);
    await h.host.pictures.idle();
    assert.equal(kept(), 1, 'the author took one out');
  } finally { await h.close(); }
});
