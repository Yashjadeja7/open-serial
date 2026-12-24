'use strict';
// tools/check-address.js against a real web host (on this computer): a good site passes, and each thing
// that goes wrong at real hosts is found and explained.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile } = require('child_process');
const path = require('path');
const { checkAddress } = require('../tools/check-address');
const { hash, newKey, sign } = require('../tools/lib/integrity');
const { localSite } = require('./local-site');
const { ROOT } = require('./helpers');

const NOW = '2026-12-01T00:00:00Z';
const TEXT = { 1: 'One.\n\n![A bell](bell.svg)\n', 2: 'Two.\n' };
const key = newKey();

// A small sealed novel: page, novel file, one archive, two chapters, a picture, a profile. edit() may break it.
const build = (edit = () => {}, { sealed = true } = {}) => (origin) => {
  const entry = (n, folder) => ({ id: `c${n}`, number: n, title: `Chapter ${n}`, published: `2026-11-0${n}T18:00:00Z`, access: 'free', content: `${folder}${n}.md`, content_hash: hash(Buffer.from(TEXT[n])) });
  const archive = { spec: '1.0', kind: 'archive', novel: `${origin}/novel.json`, entries: [entry(1, 'text/')] };
  const parts = {
    origin, archive, text: { ...TEXT },
    novel: {
      spec: '1.0', kind: 'novel', self: `${origin}/novel.json`, page: `${origin}/`, title: 'Fox', rating: 'all', updated: '2026-11-02T18:00:00Z',
      authors: [{ name: 'Rhea', profile: `${origin}/author.json` }], signature: 'novel.json.sig', total_entries: 2, entries: [entry(2, 'text/')],
    },
    author: { spec: '1.0', kind: 'author', self: `${origin}/author.json`, name: 'Rhea', novels: [`${origin}/novel.json`], keys: [{ id: 'main', type: 'ed25519', public_key: key.publicKeyB64, created: '2026-11-01T00:00:00Z' }] },
  };
  edit(parts);
  const a = JSON.stringify(parts.archive);
  parts.novel.archives = [{ url: 'archive-001.json', from: 1, to: 1, count: 1, updated: '2026-11-02T18:00:00Z', hash: hash(Buffer.from(a)) }];
  if (!sealed) delete parts.novel.signature;
  const n = JSON.stringify(parts.novel);
  const files = {
    '/': '<!doctype html><html><head><link rel="alternate" type="application/vnd.openserial+json" href="novel.json"></head><body>Fox</body></html>',
    '/novel.json': n, '/archive-001.json': a, '/author.json': JSON.stringify(parts.author), '/text/1.md': parts.text[1], '/text/2.md': parts.text[2], '/text/bell.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
  };
  if (sealed) files['/novel.json.sig'] = JSON.stringify({ spec: '1.0', kind: 'signature', key: `${origin}/author.json#main`, algorithm: 'ed25519', signature: sign(Buffer.from(n), key.privateKey), signed: NOW });
  return files;
};
async function run(t, { edit, sealed, change, at = '/', after } = {}) {
  const site = await localSite(build(edit, { sealed }), change);
  t.after(site.close);
  if (after) after(site.files);
  return checkAddress(site.origin + at, { now: NOW });
}
const bad = (r) => r.checks.filter((c) => c.level !== 'ok').map((c) => c.code);

test('a good sealed site: no complaints, from the page, the novel file or a Follow link', async (t) => {
  for (const at of ['/', '/novel.json', '/#entry=c1&paragraph=1']) {
    const r = await run(t, { at });
    assert.deepEqual(bad(r), [], JSON.stringify(r.checks, null, 1));
    assert.deepEqual([r.ok, r.level, r.title], [true, 'Sealed', 'Fox']);
  }
});

test('two plain files on any web host: level "Files"', async (t) => {
  const r = await run(t, { sealed: false });
  assert.deepEqual([bad(r), r.ok, r.level], [[], true, 'Files']);
});

const header = (name, value) => (req, a) => { if (value === undefined) delete a.headers[name]; else a.headers[name] = value; };
const only = (path_, fn) => (req, a) => { if (new URL(req.url, 'http://x').pathname === path_) fn(req, a); };
const PROBLEMS = [
  ['E_NO_CORS', 'the host doesn\'t let web apps in', { change: header('Access-Control-Allow-Origin') }],
  ['E_NO_CORS', 'only the chapters are closed to web apps', { change: only('/text/2.md', header('Access-Control-Allow-Origin')) }],
  ['W_TYPE', 'chapters sent as downloads', { change: only('/text/2.md', header('Content-Type', 'application/octet-stream')) }],
  ['W_TYPE', 'an old character set', { change: only('/text/2.md', header('Content-Type', 'text/markdown; charset=iso-8859-1')) }],
  ['W_NO_ETAG', 'no ETag', { change: header('ETag') }],
  ['W_NO_ETAG', 'an ETag, but never "nothing changed"', { change: (req, a) => { if (a.status === 304) a.status = 200; } }],
  ['W_NO_CORS_304', '"nothing changed" forgets to let web apps in', { change: (req, a) => { if (a.status === 304) delete a.headers['Access-Control-Allow-Origin']; } }],
  ['W_NO_EXPOSE', 'web apps can\'t see Retry-After', { change: header('Access-Control-Expose-Headers') }],
  ['E_HASH_MISMATCH', 'a chapter edited after sealing', { after: (f) => (f['/text/2.md'] += 'PS\n') }],
  ['E_HASH_MISMATCH', 'an old archive', { after: (f) => (f['/archive-001.json'] += ' ') }],
  ['E_UNREACHABLE', 'a chapter that was never uploaded', { after: (f) => delete f['/text/2.md'] }],
  ['E_NOT_TEXT', 'a host that answers every missing file with a page', { change: only('/text/2.md', (req, a) => { a.body = '<!DOCTYPE html><title>Home</title>'; }), edit: (p) => delete p.novel.entries[0].content_hash }],
  ['E_SIGNATURE', 'the novel file changed after sealing', { after: (f) => (f['/novel.json'] = f['/novel.json'].replace('Fox', 'Box')) }],
  ['E_SIGNATURE', 'the seal was not uploaded', { after: (f) => delete f['/novel.json.sig'] }],
  ['E_SELF', 'the file says it lives somewhere else', { edit: (p) => (p.novel.self = 'https://old.example/novel.json') }],
  ['W_NOT_LISTED', 'the profile doesn\'t list the novel', { edit: (p) => (p.author.novels = []) }],
  ['E_MISSING_FILE', 'a picture that isn\'t there', { after: (f) => delete f['/text/bell.svg'] }],
  ['E_PAGE_NO_LINK', 'a page that doesn\'t say where the novel is', { after: (f) => (f['/'] = '<p>Read my novel!</p>') }],
  ['W_UNKNOWN_FIELD', 'a misspelt field', { edit: (p) => { p.novel.raiting = 'all'; delete p.novel.rating; } }],
  ['E_SCHEDULED_LEAK', 'the text of a chapter that isn\'t out yet', { edit: (p) => (p.novel.entries[0].published = '2027-01-02T18:00:00Z') }],
  ['E_HTTPS', 'a chapter on a plain http host', { edit: (p) => (p.novel.entries[0].content = 'http://elsewhere.example/2.md') }],
  ['E_JSON', 'a novel file that is cut short', { at: '/novel.json', after: (f) => (f['/novel.json'] = '{ "spec": ') }],
];
for (const [code, name, how] of PROBLEMS) {
  test(`found: ${name} (${code})`, async (t) => {
    const r = await run(t, how);
    const c = r.checks.find((x) => x.code === code);
    assert.ok(c, `expected ${code}, got ${JSON.stringify(bad(r))}`);
    assert.equal(r.ok, !r.checks.some((x) => x.level === 'error'));
    if (code[0] === 'E') assert.equal(r.ok, false);
  });
}

test('a profile can be checked too, and a reader\'s personal link is refused', async (t) => {
  const r = await run(t, { at: '/author.json' });
  assert.deepEqual([r.kind, bad(r)], ['author', []]);
  const p = await run(t, { at: '/novel.json', after: (f) => (f['/novel.json'] = JSON.stringify({ ...JSON.parse(f['/novel.json']), private: true, public: 'https://a.example/novel.json' })) });
  assert.deepEqual(bad(p).slice(-1), ['E_PRIVATE']);
});

test('nobody home: a plain answer, not a crash', async () => {
  const site = await localSite(() => ({}));
  await site.close();
  assert.deepEqual(bad(await checkAddress(`${site.origin}/novel.json`, { now: NOW })), ['E_UNREACHABLE']);
  assert.deepEqual(bad(await checkAddress('not an address')), ['E_ADDRESS']);
});

test('on the command line: words people understand, and an exit code for scripts', async (t) => {
  const site = await localSite(build());
  t.after(site.close);
  const cli = (link) => new Promise((done) => { execFile(process.execPath, [path.join(ROOT, 'tools/check-address.js'), link], (err, out) => done({ code: err ? err.code : 0, out })); });
  const good = await cli(`${site.origin}/`);
  assert.equal(good.code, 0, good.out);
  assert.match(good.out, /Reader apps can open this\. Level: Sealed/);
  site.files['/text/2.md'] += 'x';
  const broken = await cli(`${site.origin}/`);
  assert.equal(broken.code, 1);
  assert.match(broken.out, /isn't the text the novel file describes/);
});
