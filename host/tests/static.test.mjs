// Serving the author's public files (core §13): types, CORS, "has it changed?", HEAD, ranges,
// gone/moved, and nothing outside the export folder (dotfiles, "..", symbolic links, private texts).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startHost, makeSite, makeConfig, request, ORIGIN } from './helpers.mjs';

let t;
before(async () => {
  const site = makeSite({ extraPublic: { 'cover.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>', 'audio/n.mp3': Buffer.alloc(1000, 1), 'old/a.md': 'old' } });
  fs.symlinkSync(path.join(site.priv, 'texts'), path.join(site.pub, 'sneaky'));
  fs.symlinkSync(path.join(site.priv, 'texts', 'c2.md'), path.join(site.pub, 'sneaky.md'));
  const config = makeConfig(site, { siteOverrides: { gone: ['/taken-down.md'], moved: [{ from: '/old/', to: 'https://vell.example/new/' }] } });
  t = await startHost({ site, config });
});
after(() => t.close());

const get = (p, opts) => request(t.url(ORIGIN + p), opts);

test('content types and CORS on every file (13.1)', async () => {
  const cases = { '/novel.json': 'application/json; charset=utf-8', '/chapters/c1.md': 'text/markdown; charset=utf-8', '/': 'text/html; charset=utf-8', '/cover.svg': 'image/svg+xml', '/audio/n.mp3': 'audio/mpeg' };
  for (const [p, type] of Object.entries(cases)) {
    const r = await get(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['content-type'], type, p);
    assert.equal(r.headers['access-control-allow-origin'], '*', p);
    assert.match(r.headers['access-control-expose-headers'], /ETag/);
    assert.match(r.headers['access-control-expose-headers'], /Last-Modified/);
    assert.match(r.headers['access-control-expose-headers'], /Retry-After/);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
  }
  assert.match((await get('/cover.svg')).headers['content-security-policy'], /sandbox/, 'an SVG opened on its own runs no scripts');
  assert.equal((await get('/novel.json')).headers['cache-control'], 'public, no-cache');
});

test('ETag and Last-Modified answer "has it changed?" with 304', async () => {
  const first = await get('/novel.json');
  assert.ok(first.headers.etag);
  assert.ok(first.headers['last-modified']);
  const again = await get('/novel.json', { headers: { 'If-None-Match': first.headers.etag } });
  assert.equal(again.status, 304);
  assert.equal(again.text, '');
  assert.equal(again.headers['access-control-allow-origin'], '*');
  const weak = await get('/novel.json', { headers: { 'If-None-Match': `W/${first.headers.etag}` } });
  assert.equal(weak.status, 304);
  const other = await get('/novel.json', { headers: { 'If-None-Match': '"something-else"' } });
  assert.equal(other.status, 200);
  const since = await get('/novel.json', { headers: { 'If-Modified-Since': first.headers['last-modified'] } });
  assert.equal(since.status, 304);
});

test('HEAD, OPTIONS, other methods', async () => {
  const head = await get('/chapters/c1.md', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.text, '');
  assert.ok(Number(head.headers['content-length']) > 0);
  const options = await get('/novel.json', { method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.headers['access-control-allow-origin'], '*');
  const post = await get('/novel.json', { method: 'POST', body: '{}' });
  assert.equal(post.status, 405);
});

test('byte ranges (audio)', async () => {
  const r = await get('/audio/n.mp3', { headers: { Range: 'bytes=0-99' } });
  assert.equal(r.status, 206);
  assert.equal(r.buf.length, 100);
  assert.equal(r.headers['content-range'], 'bytes 0-99/1000');
  assert.equal((await get('/audio/n.mp3', { headers: { Range: 'bytes=5000-' } })).status, 416);
});

test('never dotfiles, never outside the folder, never private texts', async () => {
  const blocked = [
    '/.open-serial-author-export',
    '/%2eopen-serial-author-export',
    '/chapters/../../private/texts/c2.md',
    '/chapters/%2e%2e/%2e%2e/private/texts/c2.md',
    '/chapters%2fc1.md',
    '/chapters%5c..%5cnovel.json',
    '/sneaky/c2.md',
    '/sneaky.md',
    '/texts/c2.md',
    '/private/texts/c2.md',
    '/novel.json%00.md',
  ];
  for (const p of blocked) {
    const r = await request(`${t.base}/sites/vell.example${p}`);
    assert.equal(r.status, 404, p);
    assert.ok(!r.text.includes('burned for the 2th night'), p);
  }
});

test('folders: trailing slash and index.html; gone (410) and moved (301) (13.2-13.3)', async () => {
  const dir = await get('/chapters');
  assert.equal(dir.status, 301);
  assert.equal(dir.headers.location, '/sites/vell.example/chapters/');
  assert.equal((await get('/chapters/')).status, 404, 'a folder without index.html has nothing to show');
  const root = await get('/');
  assert.equal(root.status, 200);
  assert.equal((await get('/taken-down.md')).status, 410);
  const moved = await get('/old/a.md');
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.location, 'https://vell.example/new/a.md');
  assert.equal((await get('/missing.json')).status, 404);
});

test('several sites: chosen by Host; an unknown Host gets 404', async () => {
  const s1 = makeSite();
  const s2 = makeSite();
  fs.writeFileSync(path.join(s2.pub, 'novel.json'), JSON.stringify({ spec: '1.0', kind: 'novel', title: 'Other' }));
  const config = makeConfig(s1);
  const second = makeConfig(s2).sites[0];
  config.sites.push({ ...second, index: 1, origin: 'https://other.example', host: 'other.example' });
  const h = await startHost({ site: s1, config });
  try {
    const a = await request(`${h.base}/novel.json`, { headers: { Host: 'vell.example' } });
    assert.equal(a.json().title, 'The Lamp at Vell');
    const b = await request(`${h.base}/novel.json`, { headers: { Host: 'other.example' } });
    assert.equal(b.json().title, 'Other');
    const c = await request(`${h.base}/novel.json`, { headers: { Host: 'nobody.example' } });
    assert.equal(c.status, 404);
    const listed = await request(`${h.base}/dev-sites`);
    assert.deepEqual(listed.json().hosts, ['vell.example', 'other.example']);
  } finally {
    await h.close();
  }
});
