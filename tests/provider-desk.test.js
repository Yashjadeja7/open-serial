'use strict';
// The writing desk at the reference account provider: files sent once by fingerprint, lists saved with
// If-Match, and a list never pointing at a file that isn't there.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { startProvider, Browser, signUp, signInApp, api, clock, field, openTestPostgres, fileList, sendFile, hashInAddress, hashInList, unzip } = require('../provider/test-support');

const { validate } = require('../tools/lib/schemas');

const STORES = { files: async () => null, postgres: async () => openTestPostgres() };
const DESK = '/api/desk/writing-desk';
const SCOPES = 'openid profile openserial:desk';

async function start(t, { kind = 'files', overrides, now } = {}) {
  const db = await STORES[kind]();
  const p = await startProvider({ overrides, now, ...(db ? { store: db.store } : {}) });
  t.after(async () => { await p.close(); if (db) await db.close(); });
  return p;
}
async function author(p, { email = 'rhea@example.com', scope = SCOPES } = {}) {
  const browser = new Browser(p.base);
  await signUp(browser, { name: 'Rhea Castell', email });
  const { access_token: token, scope: granted } = await signInApp(p.base, browser, { scope });
  const call = (method, at, json, headers = {}) => api(p.base, method, at, { token, json, headers });
  return {
    browser, token, granted, call,
    send: (bytes) => sendFile(p.base, token, bytes),
    save: (files, etag, at = DESK) => call('PUT', at, { spec: '1.0', kind: 'desk', files: fileList(files) }, etag ? { 'if-match': etag } : {}),
    user: async () => p.ctx.store.get(`user:${await p.ctx.store.get(`email:${require('crypto').createHash('sha256').update(email).digest('base64url')}`)}`),
  };
}

for (const kind of Object.keys(STORES)) {
  test(`${kind}: save a desk, open it on another device, and never lose the other device's work`, async (t) => {
    const p = await start(t, { kind });
    const a = await author(p);
    const empty = await a.call('GET', DESK);
    assert.equal(empty.status, 200);
    assert.equal(empty.etag, '"empty"');
    assert.deepEqual(empty.json, { spec: '1.0', kind: 'desk', name: 'writing-desk', files: {} });
    assert.equal(empty.headers.get('cache-control'), 'no-store');
    assert.equal(empty.headers.get('access-control-allow-origin'), '*');
    assert.match(empty.headers.get('access-control-expose-headers'), /ETag/);

    const files = { 'novels/salt/project.json': '{"title":"Salt"}', 'novels/salt/texts/one.md': 'It was dark.', 'novels/salt/texts/copy.md': 'It was dark.', 'novels/salt/файл 書.md': '' };
    assert.equal((await a.save(files)).status, 428, 'never blindly');
    const missing = await a.save(files, '"empty"');
    assert.equal(missing.status, 409);
    assert.equal(missing.json.error, 'missing_files');
    assert.deepEqual(missing.json.missing.sort(), [...new Set(Object.values(files).map(hashInList))].sort(), 'each file once, written as in the list');
    for (const text of Object.values(files)) assert.ok([201, 204].includes((await a.send(text)).status));
    assert.equal((await a.send('It was dark.')).status, 204, 'already there');
    const saved = await a.save(files, '"empty"');
    assert.equal(saved.status, 204);
    assert.match(saved.etag, /^"[\w-]{27}"$/);

    const opened = await a.call('GET', DESK);
    assert.deepEqual(opened.json.files, fileList(files));
    assert.deepEqual([validate(empty.json), validate(opened.json)], [[], []]);
    assert.equal(opened.etag, saved.etag);
    assert.ok(Date.parse(opened.json.updated));
    const bytes = await fetch(`${p.base}/api/desk/files/${hashInAddress('It was dark.')}`, { headers: { authorization: `Bearer ${a.token}` } });
    assert.equal(await bytes.text(), 'It was dark.');
    assert.equal((await a.call('GET', DESK, undefined, { 'if-none-match': saved.etag })).status, 304);
    assert.equal((await a.save(files, saved.etag)).etag, saved.etag, 'the same again changes nothing');

    // Only what changed (3.6): the rest stays, and the list is the same as if it had been sent whole.
    const change = (body, etag) => a.call('PATCH', DESK, { spec: '1.0', kind: 'desk', ...body }, etag ? { 'if-match': etag } : {});
    const changed = await change({ files: fileList({ 'novels/salt/texts/two.md': 'It was dark.' }), remove: ['novels/salt/texts/copy.md', 'never/there.md'] }, saved.etag);
    assert.equal(changed.status, 204);
    const { 'novels/salt/texts/copy.md': gone, ...rest } = files;
    assert.deepEqual((await a.call('GET', DESK)).json.files, fileList({ ...rest, 'novels/salt/texts/two.md': 'It was dark.' }));
    assert.equal((await change({ remove: ['novels/salt/project.json'] }, saved.etag)).status, 412, 'from an older version');
    assert.equal((await change({ remove: [] })).status, 428);
    assert.equal((await change({ remove: 'x' }, changed.etag)).status, 422);
    assert.equal((await change({ files: fileList({ 'x.md': 'never sent' }) }, changed.etag)).json.missing.length, 1);
    assert.equal((await a.save(files, changed.etag)).etag, saved.etag, 'back as it was');

    // Two devices save from the same version: one wins, the other is told to get it and merge.
    await a.send('laptop');
    await a.send('phone');
    const both = await Promise.all([a.save({ ...files, 'a.md': 'laptop' }, saved.etag), a.save({ ...files, 'a.md': 'phone' }, saved.etag)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [204, 412]);
    const [won, lost] = both[0].status === 204 ? both : [both[1], both[0]];
    assert.equal(lost.json.error, 'conflict');
    assert.equal(lost.etag, won.etag);

    const list = await a.call('GET', '/api/desk');
    assert.deepEqual(Object.keys(list.json.desks[0]), ['name', 'updated', 'size']);
    assert.equal(list.json.desks[0].name, 'writing-desk');
    assert.equal(list.json.limits.file, 4000000);
    assert.equal(list.json.limits.total, 200000000);
    assert.equal(list.json.limits.used, [...new Set(Object.values(files))].join('').length + 'laptopphone'.length);

    assert.equal((await a.call('DELETE', DESK)).status, 204);
    assert.equal((await a.call('GET', DESK)).etag, '"empty"');
    assert.deepEqual((await a.call('GET', '/api/desk')).json.desks, []);
    assert.equal((await a.save({ 'a.md': 'laptop' }, won.etag)).status, 412, 'a device that missed it is told');
  });

  test(`${kind}: files nothing mentions go after a day; files a list needs, or that just came, never do`, async (t) => {
    const now = clock();
    const p = await start(t, { kind, now });
    const a = await author(p);
    const user = await a.user();
    const tidy = () => p.ctx.files.tidy(user);
    const there = async (text) => (await a.call('GET', `/api/desk/files/${hashInAddress(text)}`)).status === 200;
    for (const text of ['kept', 'old', 'never listed']) await a.send(text);
    let { etag } = await a.save({ 'a.md': 'kept', 'b.md': 'old' }, '"empty"');
    const later = async (days) => { now.advance(days * 86400000); Object.assign(a, await signInAgain(p, a)); };
    await later(3);
    await tidy();
    assert.equal(await there('never listed'), false, 'nothing ever used it');
    assert.equal(await there('old'), true, 'on the list, however long ago it was sent');
    ({ etag } = await a.save({ 'a.md': 'kept' }, etag));
    await tidy();
    assert.equal(await there('old'), true, 'dropped a moment ago: another device may still need it to merge');
    // Back on a list being saved while the tidying runs, at the moment it would have gone.
    await later(1.5);
    const [saved] = await Promise.all([a.save({ 'a.md': 'kept', 'b.md': 'old' }, etag), tidy(), tidy()]);
    if (saved.status === 204) assert.equal(await there('old'), true, 'saved, so everything on it is there');
    else assert.deepEqual([saved.status, await there('old')], [409, false], 'or not saved, and asked for again');
    // Two desks share one pool.
    await a.send('shared');
    await a.save({ 'x.md': 'shared' }, '"empty"', '/api/desk/other');
    await a.call('DELETE', DESK);
    await later(2);
    await tidy();
    assert.equal(await there('shared'), true);
    assert.equal(await there('kept'), false);
  });

  test(`${kind}: a dropped file stays a full day, whenever it was last needed (publishing 2.5)`, async (t) => {
    const now = clock();
    const p = await start(t, { kind, now, overrides: { tokens: { access_seconds: 864000 } } });
    const a = await author(p);
    const hours = (n) => now.advance(n * 3600000);
    const there = async () => { await p.ctx.files.tidy(await a.user()); return (await a.call('GET', `/api/desk/files/${hashInAddress('dropped')}`)).status === 200; };
    for (const text of ['kept', 'dropped']) await a.send(text);
    const { etag } = await a.save({ 'a.md': 'kept', 'b.md': 'dropped' }, '"empty"');
    hours(5);
    assert.equal((await a.save({ 'a.md': 'kept' }, etag)).status, 204);
    hours(24);
    assert.equal(await there(), true);
    hours(8);
    assert.equal(await there(), false);
  });

  test(`${kind}: a list that can't be read stops the tidying instead of losing files`, async (t) => {
    const now = clock();
    const p = await start(t, { kind, now });
    const a = await author(p);
    await a.send('draft');
    await a.save({ 'a.md': 'draft' }, '"empty"');
    const user = await a.user();
    const desk = await p.ctx.store.getVersioned(`desk:${user.id}:writing-desk`);
    await p.ctx.store.putIfVersion(`desk:${user.id}:writing-desk`, desk.version, { ...desk.value, sealed: 'v1.k1.broken.x.y' }, desk.version);
    now.advance(3 * 86400000);
    await assert.rejects(p.ctx.files.tidy(user));
    assert.equal(await p.ctx.files.tidySometimes(user, 60), false, 'and never fails the save it follows');
    assert.ok(await p.ctx.files.read(user.id, hashInAddress('draft')));
  });
}

async function signInAgain(p, a) { // tokens last an hour; the clock has moved days
  const { access_token: token } = await signInApp(p.base, a.browser, { scope: a.granted });
  const call = (method, at, json, headers = {}) => api(p.base, method, at, { token, json, headers });
  return { token, call, send: (bytes) => sendFile(p.base, token, bytes), save: (files, etag, at = DESK) => call('PUT', at, { spec: '1.0', kind: 'desk', files: fileList(files) }, { 'if-match': etag }) };
}

test('files: the bytes must match the address, fit the limits, and stay with the account that sent them', async (t) => {
  const p = await start(t, { overrides: { space: { file_bytes: 1000, total_bytes: 2500 } } });
  const a = await author(p);
  const b = await author(p, { email: 'other@example.com' });
  const put = (who, bytes, at) => api(p.base, 'PUT', `/api/desk/files/${at}`, { token: who.token, body: bytes });
  assert.equal((await put(a, 'cut o', hashInAddress('cut off'))).json.error, 'hash_mismatch');
  assert.equal((await put(a, 'cut o', hashInAddress('cut off'))).status, 422);
  for (const bad of ['sha256-abc', hashInAddress('x').slice(0, -1), 'md5-abc', `${hashInAddress('x')}.md`, encodeURIComponent(hashInList('x'))]) assert.equal((await put(a, 'x', bad)).status, 400, bad);
  assert.equal((await put(a, 'x'.repeat(1001), hashInAddress('x'.repeat(1001)))).status, 413);
  assert.equal((await a.send('mine alone')).status, 201);
  // Another account can't tell that the file exists: not by asking, sending, or listing it.
  assert.equal((await b.call('GET', `/api/desk/files/${hashInAddress('mine alone')}`)).status, 404);
  assert.equal((await b.save({ 'a.md': 'mine alone' }, '"empty"')).status, 409);
  assert.equal((await b.send('mine alone')).status, 201, 'not "already there"');
  assert.equal((await fetch(`${p.base}/api/desk/files/${hashInAddress('mine alone')}`)).status, 401);
  // The account's space.
  assert.equal((await a.send('a'.repeat(1000))).status, 201);
  assert.equal((await a.send('b'.repeat(1000))).status, 201);
  const full = await a.send('c'.repeat(1000));
  assert.equal(full.status, 507);
  assert.equal(full.json.error, 'over_quota');
  assert.deepEqual(full.json.limits, { file: 1000, total: 2500, used: 2010 });
  assert.equal((await a.send('a'.repeat(1000))).status, 204, 'what is there can be sent again');
  assert.equal((await b.send('c'.repeat(1000))).status, 201, 'each account has its own space');
});

test('a full account gets the room of files nothing has used for a day', async (t) => {
  const now = clock();
  const p = await start(t, { now, overrides: { space: { file_bytes: 1000, total_bytes: 1500 } } });
  const a = await author(p);
  await a.send('a'.repeat(1000));
  now.advance(2 * 86400000);
  Object.assign(a, await signInAgain(p, a));
  assert.equal((await a.send('b'.repeat(1000))).status, 201);
});

test('drafts are encrypted where they are stored: the files, their names, and nothing opens elsewhere', async (t) => {
  const p = await start(t);
  const a = await author(p);
  const secret = 'The lighthouse keeper did it.';
  await a.send(secret);
  await a.save({ 'novels/salt-lantern/ending.md': secret }, '"empty"');
  const everything = fs.readdirSync(p.cfg.store.dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath || f.path, f.name), 'latin1')).join('\n');
  assert.ok(everything.length > 500);
  assert.doesNotMatch(everything, /lighthouse|salt-lantern|ending\.md/);
  const user = await a.user();
  const sealed = await p.ctx.store.getBlob(user.id, hashInAddress(secret));
  assert.equal(p.ctx.box.openBytes(sealed, `file:${user.id}:${hashInAddress(secret)}`).toString(), secret);
  assert.throws(() => p.ctx.box.openBytes(sealed, `file:u-someoneelse:${hashInAddress(secret)}`), 'bound to the account');
  sealed[sealed.length - 1] ^= 1;
  assert.throws(() => p.ctx.box.openBytes(sealed, `file:${user.id}:${hashInAddress(secret)}`), 'and to what was stored');
});

test('lists are checked: paths, hashes, sizes, how many', async (t) => {
  const p = await start(t);
  const a = await author(p);
  await a.send('x');
  const ok = fileList({ x: 'x' }).x;
  const put = (files, extra = {}) => a.call('PUT', DESK, { spec: '1.0', kind: 'desk', files, ...extra }, { 'if-match': '"empty"' });
  const bad = ['/abs.md', 'a//b.md', '../up.md', 'a/../b.md', 'a/./b.md', 'a/', '', 'back\\slash.md', 'nul\u0000.md', 'line\nbreak.md', 'x'.repeat(301), 'half\ud800.md'];
  for (const at of bad) {
    const res = await put({ [at]: ok });
    assert.equal(res.status, 422, JSON.stringify(at));
    assert.equal(res.json.error, 'invalid_desk');
    assert.equal(res.json.problems.length, 1);
  }
  for (const file of [null, 'x', {}, { hash: ok.hash }, { hash: hashInAddress('x'), size: 1 }, { hash: ok.hash, size: -1 }, { hash: ok.hash, size: 1.5 }, { hash: ok.hash, size: 2 }]) assert.equal((await put({ 'a.md': file })).status, 422, JSON.stringify(file));
  assert.equal((await put([])).status, 422);
  assert.equal((await put({ 'a.md': ok }, { kind: 'library' })).status, 422);
  assert.equal((await put({ 'a.md': ok }, { spec: '2.0' })).status, 422);
  assert.equal((await put(Object.fromEntries(Array.from({ length: 20001 }, (_, i) => [`f${i}`, ok])))).status, 422);
  // The spec's own example is accepted, up to the files it asks for.
  assert.equal((await a.call('PUT', DESK, require('../examples/author-account/desk.json'), { 'if-match': '"empty"' })).json.error, 'missing_files');
  // Odd names that are fine, one of which JavaScript treats specially.
  const odd = JSON.parse(`{ "__proto__": ${JSON.stringify(ok)}, "constructor": ${JSON.stringify(ok)}, ".hidden": ${JSON.stringify(ok)}, "a b#c?.md": ${JSON.stringify(ok)} }`);
  const res = await fetch(p.base + DESK, { method: 'PUT', headers: { authorization: `Bearer ${a.token}`, 'if-match': 'empty' }, body: `{ "spec": "1.0", "kind": "desk", "files": { "__proto__": ${JSON.stringify(ok)}, "constructor": ${JSON.stringify(ok)}, ".hidden": ${JSON.stringify(ok)}, "a b#c?.md": ${JSON.stringify(ok)} } }` });
  assert.equal(res.status, 204);
  assert.deepEqual(Object.keys((await a.call('GET', DESK)).json.files).sort(), Object.keys(odd).sort());
  assert.equal((await a.call('GET', '/api/desk/Not_A_Name')).status, 404);
  assert.equal((await a.call('GET', `/api/desk/${'a'.repeat(41)}`)).status, 404);
});

test('a desk needs its own permission, and the consent page says it in plain words', async (t) => {
  const p = await start(t);
  const a = await author(p, { scope: 'openid openserial:library' });
  for (const [method, at] of [['GET', '/api/desk'], ['GET', DESK], ['PUT', DESK], ['DELETE', DESK], ['GET', `/api/desk/files/${hashInAddress('x')}`], ['PUT', `/api/desk/files/${hashInAddress('x')}`]]) {
    assert.equal((await a.call(method, at)).status, 403, `${method} ${at}`);
    assert.equal((await api(p.base, method, at)).status, 401);
  }
  const { consent, access_token: token } = await signInApp(p.base, a.browser, { scope: 'openid openserial:desk openserial:publish' });
  assert.match(consent.text, /Save your writing desk, drafts included/);
  assert.match(consent.text, /Put your novels online at your address/);
  // The publish permission alone doesn't open drafts, and the desk permission alone doesn't publish.
  const { access_token: publisher } = await signInApp(p.base, a.browser, { scope: 'openid openserial:publish' });
  assert.equal((await api(p.base, 'GET', DESK, { token: publisher })).status, 403);
  assert.equal((await api(p.base, 'GET', DESK, { token })).status, 200);
  const preflight = await fetch(p.base + DESK, { method: 'OPTIONS', headers: { origin: 'https://desk.example', 'access-control-request-method': 'PUT' } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Authorization.*If-Match/);
  assert.match((await a.browser.get('/account')).text, /opens your writing desk/);
});

test('saving and sending are limited per account', async (t) => {
  const p = await start(t, { overrides: { limits: { desk_writes_per_user: [1, 3600], file_writes_per_user: [2, 3600] } } });
  const a = await author(p);
  await a.send('1');
  assert.equal((await a.save({ a: '1' }, '"empty"')).status, 204);
  const slow = await a.save({ a: '1' }, '*');
  assert.equal(slow.status, 429);
  assert.equal(slow.headers.get('retry-after'), '3600');
  await a.send('2');
  assert.equal((await a.send('3')).status, 429);
});

test('downloading and deleting the account include the desk', async (t) => {
  const p = await start(t);
  const a = await author(p);
  for (const text of ['one', 'two']) await a.send(text);
  await a.save({ 'novels/salt/one.md': 'one', 'novels/salt/book 書.md': 'two' }, '"empty"');
  const page = await a.browser.get('/account');
  assert.match(page.text, /1 KB of 200 MB used/);
  const csrf = field(page.text, 'csrf');
  const res = await fetch(`${p.base}/account/export/writing`, { method: 'POST', headers: { cookie: a.browser.cookieHeader(), 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf }) });
  assert.match(res.headers.get('content-disposition'), /attachment; filename="writing-.*\.zip"/);
  const zip = unzip(Buffer.from(await res.arrayBuffer()));
  assert.deepEqual([...zip].map(([n, b]) => [n, b.toString()]).sort(), [['writing-desk/novels/salt/book 書.md', 'two'], ['writing-desk/novels/salt/one.md', 'one']]);
  const user = await a.user();
  await a.browser.post('/account/delete', { csrf, password: 'correct horse battery', confirm: '1' });
  assert.equal((await a.call('GET', DESK)).status, 401);
  const left = [...p.ctx.store.items].filter(([k, v]) => v && k.includes(user.id)).map(([k]) => k).filter((k) => !/^(rl|tidied):/.test(k));
  assert.deepEqual(left, []);
  assert.equal(fs.readdirSync(path.join(p.cfg.store.dir, 'blobs'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).length, 0, 'the files themselves are gone');
});

