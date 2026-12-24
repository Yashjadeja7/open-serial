'use strict';
// Publishing at the reference account provider: an address, versions that go live by the clock, and
// serving other people's files next to our sign-in without either touching the other.
const test = require('node:test');
const assert = require('node:assert/strict');
const { startProvider, Browser, signInApp, api, clock, field, openTestPostgres, author, raw, fileList, sendFile, hashInAddress } = require('../provider/test-support');
const { validate } = require('../tools/lib/schemas');
const { typeOf } = require('../provider/lib/public');
const { nameProblem, liveIndex } = require('../provider/lib/publish');

const STORES = { files: async () => null, postgres: async () => openTestPostgres() };
const SITE = '/api/publish/site';
const HOUR = 3600000;

async function start(t, { kind = 'files', overrides, now } = {}) {
  const db = await STORES[kind]();
  const p = await startProvider({ overrides, now, ...(db ? { store: db.store } : {}) });
  t.after(async () => { await p.close(); if (db) await db.close(); });
  return p;
}
const POLICY = "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; media-src 'self'; font-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
// Every answer under /@, whatever it is.
function isStranger(res, what) {
  assert.equal(res.headers['content-security-policy'], POLICY, `${what}: policy`);
  assert.equal(res.headers['x-content-type-options'], 'nosniff', what);
  assert.equal(res.headers['cross-origin-resource-policy'], 'cross-origin', what);
  assert.equal(res.headers['referrer-policy'], 'no-referrer', what);
  assert.equal(res.headers['access-control-allow-origin'], '*', what);
  assert.equal(res.headers['set-cookie'], undefined, `${what}: no cookies`);
}

const NOVEL = {
  'author.json': '{"spec":"1.0","kind":"author"}', 'index.html': '<!doctype html><title>Rhea</title><a href="salt/">Salt</a>',
  'salt/novel.json': '{"title":"Salt","entries":[1]}', 'salt/novel.json.sig': '{"sig":1}', 'salt/index.html': '<!doctype html><title>Salt</title>', 'salt/one.md': '# One',
};

for (const kind of Object.keys(STORES)) {
  test(`${kind}: choose an address, publish, publish again, take it down`, async (t) => {
    const p = await start(t, { kind });
    const a = await author(p);
    const first = await a.state();
    assert.deepEqual(validate(first, 'publish-status'), []);
    assert.deepEqual(first, { name: null, address: null, suggested: 'rhea-castell', site: null, novels: [], stopped: null, limits: { file: 4000000, total: 200000000, used: 0, versions: 60 } });
    assert.equal((await a.call('PUT', SITE, a.versions({ files: NOVEL }), { 'if-match': '"empty"' })).json.error, 'no_name');
    assert.deepEqual((await a.call('GET', '/api/publish/name/rhea')).json, { free: true });
    assert.deepEqual((await a.call('PUT', '/api/publish/name', { name: 'rhea' })).json, { name: 'rhea', address: 'https://accounts.test/@rhea/' });
    assert.equal((await a.call('PUT', '/api/publish/name', { name: 'rhea-c' })).status, 200, 'free to change until something is published');
    assert.equal((await a.call('PUT', '/api/publish/name', { name: 'rhea' })).status, 200);

    assert.equal((await a.call('PUT', SITE, a.versions({ files: NOVEL }))).status, 428);
    const missing = await a.call('PUT', SITE, a.versions({ files: NOVEL }), { 'if-match': '"empty"' });
    assert.equal(missing.json.error, 'missing_files');
    assert.equal(missing.json.missing.length, 6);
    const done = await a.publish('"empty"', { files: NOVEL });
    assert.equal(done.status, 200);
    assert.deepEqual(done.json, { address: 'https://accounts.test/@rhea/', etag: done.json.etag, live: 0 });
    assert.equal(done.etag, `"${done.json.etag}"`);
    const state = await a.state();
    assert.equal(state.address, 'https://accounts.test/@rhea/');
    assert.equal(state.site.etag, done.json.etag);
    assert.deepEqual(state.site.versions, [{ from: null, files: 6, size: Object.values(NOVEL).join('').length }]);
    assert.equal((await a.call('PUT', '/api/publish/name', { name: 'other' })).json.error, 'name_fixed');
    for (const [at, text] of Object.entries(NOVEL)) assert.equal((await raw(p, `/@rhea/${at}`)).text, text);

    // Two devices publish from the same version: one wins.
    const next = { ...NOVEL, 'salt/two.md': '# Two' };
    const both = await Promise.all([a.publish(`"${done.json.etag}"`, { files: next }), a.publish(done.json.etag, { files: { ...next, 'salt/three.md': '# Two' } })]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 412]);
    const won = both.find((r) => r.status === 200);
    assert.equal(both.find((r) => r.status === 412).etag, won.etag);
    assert.equal((await raw(p, '/@rhea/salt/two.md')).text, '# Two');
    assert.equal((await a.publish(won.etag, { files: next })).status, 200);
    assert.equal((await raw(p, '/@rhea/salt/three.md')).status, 404);

    assert.equal((await a.call('DELETE', SITE)).status, 204);
    const gone = await raw(p, '/@rhea/salt/novel.json');
    assert.equal(gone.status, 410, 'taken down, as core 13.3 says it');
    isStranger(gone, 'taken down');
    const after = await a.state();
    assert.equal(after.site, null);
    assert.equal(after.name, 'rhea', 'the name stays theirs');
    assert.equal((await a.call('PUT', '/api/publish/name', { name: 'other' })).json.error, 'name_fixed');
    assert.equal((await a.publish('"empty"', { files: next })).status, 200);
    assert.equal((await raw(p, '/@rhea/')).status, 200);
  });

  test(`${kind}: chapters come out by the clock, and nothing says so before`, async (t) => {
    const now = clock();
    const p = await start(t, { kind, now });
    const a = await author(p, { address: 'rhea' });
    const at = (hours) => new Date(now() + hours * HOUR).toISOString();
    const next = { ...NOVEL, 'salt/novel.json': '{"title":"Salt","entries":[1,2]}', 'salt/two.md': '# Two', 'later/index.html': 'A new novel' };
    const last = { 'author.json': NOVEL['author.json'] };
    const before = await a.publish('"empty"', { files: NOVEL });
    const seen = async () => Promise.all(['/@rhea/salt/novel.json', '/@rhea/salt/two.md', '/@rhea/salt/never.md', '/@rhea/later/', '/@rhea/later', '/@rhea/never', '/@rhea/', '/robots.txt'].map(async (u) => { const r = await raw(p, u); delete r.headers.date; return { u, status: r.status, headers: r.headers, text: r.text }; }));
    const looks = await seen();
    const planned = await a.publish(before.etag, { files: NOVEL }, { from: at(0.5), files: next }, { from: at(2), files: last });
    assert.equal(planned.json.live, 0);
    const status = await a.state();
    assert.deepEqual(validate(status, 'publish-status'), []);
    assert.deepEqual(status.site.versions.map((v) => v.from), [null, at(0.5), at(2)]);
    assert.deepEqual(await seen(), looks, 'to everyone else, nothing changed at all');
    const byName = Object.fromEntries(looks.map((l) => [l.u, l]));
    assert.equal(byName['/@rhea/salt/two.md'].status, 404);
    assert.deepEqual(byName['/@rhea/salt/two.md'].text, byName['/@rhea/salt/never.md'].text);
    assert.equal(byName['/@rhea/later'].status, 404);

    now.advance(0.5 * HOUR - 1);
    assert.equal((await raw(p, '/@rhea/salt/two.md')).status, 404, 'a millisecond early');
    now.advance(1);
    assert.equal((await raw(p, '/@rhea/salt/two.md')).text, '# Two');
    assert.match((await raw(p, '/@rhea/salt/novel.json')).text, /\[1,2\]/);
    assert.equal((await a.state()).site.live, 1);
    now.advance(1.6 * HOUR);
    assert.equal((await raw(p, '/@rhea/salt/novel.json')).status, 404, 'the last version has only the profile');
    const user = await p.ctx.store.get('name:rhea');
    now.advance(30 * 24 * HOUR);
    await p.ctx.files.tidy({ id: user.user });
    assert.equal((await raw(p, '/@rhea/author.json')).status, 200);
    assert.ok(await p.ctx.files.read(user.user, hashInAddress('# Two')), 'files of every version are kept while the site mentions them');
  });
}

test('names: 3 to 30 plain characters, not kept back, one account each', async (t) => {
  for (const good of ['rhea', 'abc', 'a-1', 'x'.repeat(30), '123']) assert.equal(nameProblem(good), null, good);
  for (const bad of ['ab', 'x'.repeat(31), '-ab', 'ab-', 'Rhea', 'rh ea', 'rhéa', 'a.b', 'a/b', '', null, 5, 'admin', 'api', 'support', 'help', 'openserial', 'openserial-team', 'xn--abc']) assert.ok(nameProblem(bad), String(bad));
  const p = await start(t);
  const a = await author(p, { address: 'rhea' });
  const b = await author(p, { email: 'b@example.com', name: 'Rhea' });
  assert.equal((await b.state()).suggested, 'rhea-novels', 'a free one');
  assert.deepEqual((await b.call('GET', '/api/publish/name/rhea')).json, { free: false, why: 'Someone else has that name.' });
  assert.equal((await b.call('PUT', '/api/publish/name', { name: 'rhea' })).json.error, 'name_taken');
  assert.equal((await b.call('PUT', '/api/publish/name', { name: 'Admin' })).json.error, 'bad_name');
  assert.equal((await b.call('GET', '/api/publish/name/admin')).json.free, false);
  // The same name at the same moment: one gets it, and it's really theirs.
  const c = await author(p, { email: 'c@example.com', name: '王小明' });
  assert.match((await c.state()).suggested, /^author-[a-z0-9]{5}$/);
  const race = await Promise.all([b, c].map((x) => x.call('PUT', '/api/publish/name', { name: 'salt' })));
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  // An address given up before anything was published is free again.
  await a.call('PUT', '/api/publish/name', { name: 'rhea-castell' });
  assert.deepEqual((await b.call('GET', '/api/publish/name/rhea')).json, { free: true });
  // One author's list can't name another's files.
  await sendFile(p.base, a.token, 'secret draft');
  const theft = await b.call('PUT', '/api/publish/name', { name: 'thief' }) && await b.call('PUT', SITE, b.versions({ files: { 'a.md': 'secret draft' } }), { 'if-match': '"empty"' });
  assert.equal(theft.json.error, 'missing_files');
  // Publishing needs its permission.
  const reader = await signInApp(p.base, a.browser, { scope: 'openid openserial:desk' });
  for (const [method, at] of [['GET', '/api/publish'], ['PUT', '/api/publish/name'], ['PUT', SITE], ['DELETE', SITE], ['GET', '/api/publish/name/x']]) assert.equal((await api(p.base, method, at, { token: reader.access_token })).status, 403);
});

test('a site is checked before anything changes', async (t) => {
  const now = clock();
  const p = await start(t, { now });
  const a = await author(p, { address: 'rhea' });
  await sendFile(p.base, a.token, 'x');
  const files = fileList({ 'a.md': 'x' });
  const at = (minutes) => new Date(now() + minutes * 60000).toISOString();
  const put = (versions, extra = {}) => a.call('PUT', SITE, { spec: '1.0', kind: 'site', versions, ...extra }, { 'if-match': '"empty"' });
  const bad = {
    'nothing': [], 'no files': [{ files: {} }], 'a from on the first': [{ from: at(5), files }], 'no from on the second': [{ files }, { files }],
    'a past from': [{ files }, { from: at(-6), files }], 'out of order': [{ files }, { from: at(20), files }, { from: at(10), files }], 'twice the same': [{ files }, { from: at(20), files }, { from: at(20), files }],
    'not a time': [{ files }, { from: 'tomorrow', files }], 'a day only': [{ files }, { from: '2027-01-08', files }], 'too many': [{ files }, ...Array.from({ length: 60 }, (_, i) => ({ from: at(i + 1), files }))],
    'not a list': 'x', 'an empty version': [null], 'nothing said': [{ files }, { from: at(5) }], 'everything removed': [{ files }, { from: at(5), remove: ['a.md'] }],
    'removed and sent': [{ files }, { from: at(5), files, remove: ['a.md'] }], 'remove is no list': [{ files }, { from: at(5), remove: 'a.md' }],
  };
  for (const [what, versions] of Object.entries(bad)) {
    const res = await put(versions);
    assert.equal(res.status, 422, what);
    assert.equal(res.json.error, 'invalid_site');
    assert.ok(res.json.problems.length >= 1, what);
  }
  for (const name of ['run.js', 'run.mjs', 'app.wasm', 'x.htm', 'x.xhtml', 'x.php', 'x.svgz', 'README', 'x.', 'x.md.exe', '.htaccess', '.json', 'a/.git/config.json', '.well-known/x.json', '../x.md', '/x.md', 'x.pdf']) {
    assert.equal((await put([{ files: { [name]: files['a.md'] } }])).status, 422, name);
  }
  for (const name of 'json sig md html css txt xml svg png jpg jpeg webp gif avif zip torrent epub mp3 m4a ogg opus woff2'.split(' ')) assert.ok(typeOf(`a/b.${name}`), name);
  assert.ok(typeOf('COVER.JPG'));
  assert.equal((await a.state()).site, null);
  // The spec's own example is accepted, up to the files it asks for.
  const example = require('../examples/author-account/site.json');
  const asked = await a.call('PUT', SITE, { ...example, versions: [{ from: null, ...example.versions[0] }, { ...example.versions[1], from: at(60) }] }, { 'if-match': '"empty"' });
  assert.equal(asked.json.error, 'missing_files', asked.text);
  assert.equal((await put([{ files: { 'a.md': { ...files['a.md'], size: 9 } } }])).json.problems[0], '"a.md" has another size than the file that was sent');
  // A few minutes of clock difference are fine: that version is simply live.
  const late = await put([{ files }, { from: at(-4), files: fileList({ 'b.md': 'x' }) }]);
  assert.equal(late.status, 200);
  assert.equal(late.json.live, 1);
  assert.equal((await raw(p, '/@rhea/b.md')).status, 200);
  assert.equal(liveIndex([{ from: null }, { from: at(1) }, { from: at(2) }], now()), 0);
});

test('publishing is limited to so many times an hour; sending missing files first is not counted', async (t) => {
  const p = await start(t, { overrides: { limits: { site_writes_per_user: [2, 3600] } } });
  const a = await author(p, { address: 'rhea' });
  let { etag } = await a.publish('"empty"', { files: { 'a.md': '1' } });
  ({ etag } = await a.publish(etag, { files: { 'a.md': '2' } }));
  assert.equal((await a.publish(etag, { files: { 'a.md': '2' } })).status, 200, 'nothing changed: nothing counted');
  const slow = await a.publish(etag, { files: { 'a.md': '3' } });
  assert.equal(slow.status, 429);
  assert.ok(slow.headers.get('retry-after'));
  assert.equal((await raw(p, '/@rhea/a.md')).text, '2');
});

test('serving: types, tags, parts of files, folders, and every answer marked as a stranger\'s', async (t) => {
  const p = await start(t);
  const a = await author(p, { address: 'rhea' });
  const sound = 'abcdefghij'.repeat(10);
  await a.publish('"empty"', { files: { ...NOVEL, 'cover.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>', 'audio/one.mp3': sound, 'a b#c%20?.md': 'odd', 'site.css': 'p{}', 'copy.zip': 'PK', 'empty.txt': '' } });
  const get = async (at, opts) => { const r = await raw(p, at, opts); isStranger(r, `${(opts && opts.method) || 'GET'} ${at}`); return r; };
  const types = { 'salt/one.md': 'text/markdown; charset=utf-8', 'author.json': 'application/json; charset=utf-8', 'salt/novel.json.sig': 'application/json; charset=utf-8', 'cover.svg': 'image/svg+xml', 'audio/one.mp3': 'audio/mpeg', 'site.css': 'text/css; charset=utf-8', 'index.html': 'text/html; charset=utf-8' };
  for (const [at, type] of Object.entries(types)) assert.equal((await get(`/@rhea/${at}`)).headers['content-type'], type);
  const md = await get('/@rhea/salt/one.md');
  assert.equal(md.headers.etag, `"${hashInAddress('# One')}"`);
  assert.equal(md.headers['cache-control'], 'public, no-cache', 'asked about every time, so a new version shows at once');
  assert.equal(md.headers['last-modified'], undefined, 'nothing says when the author last published');
  assert.match(md.headers['access-control-expose-headers'], /ETag/);
  assert.equal((await get('/@rhea/cover.svg')).headers['cache-control'], 'public, max-age=60');
  for (const tag of [md.headers.etag, `W/${md.headers.etag}`, `"x", ${md.headers.etag}`, '*']) assert.equal((await get('/@rhea/salt/one.md', { headers: { 'if-none-match': tag } })).status, 304);
  const head = await get('/@rhea/audio/one.mp3', { method: 'HEAD' });
  assert.deepEqual([head.status, head.headers['content-length'], head.bytes.length], [200, '100', 0]);
  const part = await get('/@rhea/audio/one.mp3', { headers: { range: 'bytes=10-14' } });
  assert.deepEqual([part.status, part.text, part.headers['content-range']], [206, 'abcde', 'bytes 10-14/100']);
  assert.equal((await get('/@rhea/audio/one.mp3', { headers: { range: 'bytes=-3' } })).text, 'hij');
  assert.equal((await get('/@rhea/audio/one.mp3', { headers: { range: 'bytes=500-' } })).status, 416);
  assert.equal((await get('/@rhea/audio/one.mp3', { headers: { range: 'bytes=0-1', 'if-range': '"old"' } })).status, 200);
  assert.equal((await get('/@rhea/a%20b%23c%2520%3F.md')).text, 'odd');
  assert.equal((await get('/@rhea/empty.txt')).status, 200);

  assert.equal((await get('/@rhea')).headers.location, '/@rhea/');
  assert.equal((await get('/@rhea/salt?x=1')).headers.location, '/@rhea/salt/?x=1');
  assert.equal((await get('/@Rhea/salt/one.md')).headers.location, '/@rhea/salt/one.md');
  assert.equal((await get('/%40rhea/salt/one.md')).headers.location, '/@rhea/salt/one.md');
  assert.equal((await get('/@rhea/')).text, NOVEL['index.html']);
  assert.equal((await get('/@rhea/salt/')).text, NOVEL['salt/index.html']);
  for (const at of ['/@rhea/audio', '/@rhea/audio/', '/@rhea/nope.md', '/@rhea//author.json', '/@rhea/salt%2Fone.md', '/@rhea/salt%5Cone.md', '/@rhea/%00', '/@rhea/%zz', '/@rhea/%E0%A4%A', '/@rhea/__proto__', '/@rhea/constructor', '/@', '/@/', '/@nobody', '/@nobody/x.md', '/@rh/x', '/@..%2f..%2faccount/', '/@rhea/%2e%2e%2f%2e%2e%2faccount']) {
    const res = await get(at);
    assert.ok([301, 404].includes(res.status), `${at}: ${res.status}`);
    if (res.status === 301) assert.match(res.headers.location, /^\/@nobody\/$/);
  }
  // "..", plain or encoded, is resolved before anything looks at the path: this is our own page, with our own policy.
  for (const at of ['/@rhea/../signin', '/@rhea/%2e%2e/signin', '/@rhea/salt/..\\..\\..\\signin']) {
    const res = await raw(p, at);
    assert.match(res.headers['content-security-policy'], /^default-src 'none'; style-src 'self'/);
  }
  // Files under /@ never appear without the policy, however the address is written.
  for (const at of ['//x/@rhea/index.html', '/a/../@rhea/index.html', '/%40rhea/index.html', '/@rhea/./index.html']) {
    const res = await raw(p, at);
    if (/Rhea<\/title>/.test(res.text)) isStranger(res, at);
  }
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await get('/@rhea/author.json', { method })).status, 405);
  assert.equal((await get('/@rhea/author.json', { method: 'OPTIONS' })).status, 204);
  assert.match((await get('/@rhea/nope', { headers: { accept: 'text/html' } })).text, /<h1>Nothing here<\/h1>/);
  assert.deepEqual(JSON.parse((await get('/@rhea/nope')).text), { error: 'not_found', error_description: 'There is nothing at this address.' });
  // Signed in or not, the answer is the same, and no session is looked up.
  const asked = [];
  const getMany = p.ctx.store.getMany.bind(p.ctx.store);
  const single = p.ctx.store.get.bind(p.ctx.store);
  p.ctx.store.getMany = (keys) => { asked.push(...keys); return getMany(keys); };
  p.ctx.store.get = (key) => { asked.push(key); return single(key); };
  const signedIn = await get('/@rhea/', { headers: { cookie: a.browser.cookieHeader() } });
  assert.equal(signedIn.text, NOVEL['index.html']);
  assert.deepEqual(asked, ['site:rhea', 'stopped:rhea']);
  // Something breaking inside still answers as a stranger, and says nothing about why.
  p.ctx.store.getMany = async () => { throw new Error('the password is hunter2'); };
  const broken = await get('/@rhea/author.json');
  assert.equal(broken.status, 500);
  assert.doesNotMatch(broken.text, /hunter2/);
});

test('our own pages stay ours: search engines may read the novels, not the account pages', async (t) => {
  const p = await start(t);
  const robots = (await raw(p, '/robots.txt')).text;
  assert.match(robots, /^Allow: \/@$/m);
  assert.match(robots, /^Disallow: \/$/m);
  assert.match(robots, /https:\/\/accounts\.test\/report/, 'and it says where to report a story');
});

test('stopping an address: everything under it says why, the author is told, and it can start again', async (t) => {
  const crypto = require('crypto');
  const p = await start(t, { overrides: { admin: { token_sha256: crypto.createHash('sha256').update('mod-token').digest('hex') } } });
  const a = await author(p, { address: 'rhea' });
  const { etag } = await a.publish('"empty"', { files: NOVEL });
  const admin = (method, at, json) => api(p.base, method, at, { token: 'mod-token', json });
  assert.equal((await api(p.base, 'POST', '/admin/sites/rhea/stop', { token: a.token, json: { why: 'x' } })).status, 401);
  assert.equal((await admin('POST', '/admin/sites/rhea/stop', {})).status, 422);
  assert.equal((await admin('POST', '/admin/sites/nobody/stop', { why: 'x' })).status, 404);
  const why = 'Copied from another author <Ana>.';
  assert.deepEqual((await admin('POST', '/admin/sites/rhea/stop', { why })).json, { name: 'rhea', stopped: true });
  for (const at of ['/@rhea/', '/@rhea/author.json', '/@rhea/nope']) {
    const res = await raw(p, at);
    assert.equal(res.status, 451);
    assert.equal(JSON.parse(res.text).error_description, why);
    isStranger(res, at);
  }
  assert.match((await raw(p, '/@rhea/', { headers: { accept: 'text/html,*/*' } })).text, /Copied from another author &lt;Ana&gt;\./);
  assert.equal((await a.state()).stopped, why);
  assert.equal((await a.publish(etag, { files: { 'a.md': 'fixed' } })).status, 200, 'the author can put it right');
  assert.equal((await raw(p, '/@rhea/a.md')).status, 451, 'but only we start it again');
  await admin('POST', '/admin/sites/rhea/start');
  assert.equal((await raw(p, '/@rhea/a.md')).text, 'fixed');
  assert.equal((await a.state()).stopped, null);
});

test('deleting the account takes the novels offline, and nobody else ever gets that address', async (t) => {
  const p = await start(t);
  const a = await author(p, { address: 'rhea' });
  await a.publish('"empty"', { files: NOVEL }, { from: new Date(Date.now() + HOUR).toISOString(), files: { 'b.md': 'later' } });
  const account = await a.browser.get('/account');
  assert.match(account.text, /href="https:\/\/accounts\.test\/@rhea\/"/);
  assert.match(account.text, /can put novels online/);
  const page = await a.browser.get('/account/delete');
  assert.match(page.text, /@rhea\/<\/a> go offline/);
  const userId = (await p.ctx.store.get('name:rhea')).user;
  await a.browser.post('/account/delete', { csrf: field(page.text, 'csrf'), password: 'correct horse battery', confirm: '1' });
  assert.equal((await raw(p, '/@rhea/author.json')).status, 410);
  const left = [...p.ctx.store.items].filter(([k, v]) => v && (JSON.stringify(v).includes(userId) || k.includes(userId) || k.startsWith('sitelist:'))).map(([k]) => k).filter((k) => !/^(rl|tidied):/.test(k));
  assert.deepEqual(left, [], 'nothing about the author is left');
  const b = await author(p, { email: 'b@example.com' });
  assert.equal((await b.call('PUT', '/api/publish/name', { name: 'rhea' })).json.error, 'name_taken');
  // An address nothing was published at is simply free again.
  await b.call('PUT', '/api/publish/name', { name: 'salt' });
  const page2 = await b.browser.get('/account/delete');
  await b.browser.post('/account/delete', { csrf: field(page2.text, 'csrf'), password: 'correct horse battery', confirm: '1' });
  const c = await author(p, { email: 'c@example.com' });
  assert.equal((await c.call('PUT', '/api/publish/name', { name: 'salt' })).status, 200);
});
