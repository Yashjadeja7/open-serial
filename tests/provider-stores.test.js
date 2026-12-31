'use strict';
// The provider's three stores (files on disk, Postgres, Redis REST) behave the same, and the same handler runs as a
// server, as a Vercel function and as a Netlify (web Request/Response) function.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { FileStore } = require('../provider/lib/store-file');
const { RedisRestStore } = require('../provider/lib/store-redis');
const { newSecrets, secretsAsEnv, loadConfig } = require('../provider/lib/config');
const { withBucket, Bucket, signed } = require('../provider/lib/store-bucket');
const { nodeHandler, webHandler, restorePath } = require('../provider/lib/serverless');
const { neonQuery } = require('../provider/lib/store-sql');
const { startFakeRedis, startFakeBucket, testConfig, openTestPostgres } = require('../provider/test-support');
const { check } = require('../provider/lib/schema-check');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'osp-store-'));

async function sameBehaviour(store) {
  assert.equal(await store.get('a'), null);
  await store.put('a', { x: 1 });
  assert.deepEqual(await store.get('a'), { x: 1 });
  assert.deepEqual(await store.getMany(['a', 'missing']), [{ x: 1 }, null]);
  assert.equal(await store.add('a', 2), false, 'add never overwrites');
  assert.equal(await store.add('b', 2), true);
  assert.equal(await store.take('b'), 2);
  assert.equal(await store.take('b'), null, 'take is single-use');
  await store.del('a');
  assert.equal(await store.get('a'), null);

  assert.equal(await store.incr('rl:x', 60), 1);
  assert.equal(await store.incr('rl:x', 60), 2);

  assert.deepEqual(await store.getVersioned('lib:u1'), { value: null, version: null });
  assert.equal(await store.putIfVersion('lib:u1', 'nope', { n: 1 }, 'v1'), false, 'nothing stored: only "absent" matches');
  assert.equal(await store.putIfVersion('lib:u1', null, { n: 1 }, 'v1'), true);
  assert.equal(await store.putIfVersion('lib:u1', null, { n: 2 }, 'v2'), false, 'now it exists');
  assert.equal(await store.putIfVersion('lib:u1', 'v0', { n: 2 }, 'v2'), false, 'wrong version');
  assert.equal(await store.putIfVersion('lib:u1', 'v1', { n: 2 }, 'v2'), true);
  assert.deepEqual(await store.getVersioned('lib:u1'), { value: { n: 2 }, version: 'v2' });
  // Two writers racing from the same version: exactly one wins.
  const race = await Promise.all([store.putIfVersion('lib:u1', 'v2', { n: 3 }, 'v3a'), store.putIfVersion('lib:u1', 'v2', { n: 3 }, 'v3b')]);
  assert.deepEqual(race.filter(Boolean).length, 1);
  await store.delVersioned('lib:u1');
  assert.deepEqual(await store.getVersioned('lib:u1'), { value: null, version: null });

  await store.setAdd('s', 'a', 'b');
  await store.setAdd('s', 'b', 'c');
  assert.deepEqual((await store.setMembers('s')).sort(), ['a', 'b', 'c']);
  await store.setRemove('s', 'a', 'c');
  assert.deepEqual(await store.setMembers('s'), ['b']);
  assert.deepEqual(await store.setMembers('none'), []);

  assert.deepEqual(await store.counts('an:1'), {});
  assert.equal(await store.count('an:1', { 'open:c1': 1, visit: 2 }), true, 'something new');
  assert.equal(await store.count('an:1', { visit: 1 }), false, 'nothing new');
  assert.equal(await store.count('an:1', { visit: 1, 'open:c2': 1 }), true, 'one of them new');
  const fresh = await Promise.all(Array.from({ length: 40 }, (_, i) => store.count('an:2', { visit: 1, [`open:c${i % 3}`]: 1 })));
  assert.deepEqual(await store.counts('an:2'), { visit: 40, 'open:c0': 14, 'open:c1': 13, 'open:c2': 13 }, 'none lost, however many at once');
  assert.ok(fresh.filter(Boolean).length <= 3, 'each counter is new only once');
  await store.batch([['del', 'an:2']]);
  assert.deepEqual([await store.counts('an:1'), await store.counts('an:2')], [{ 'open:c1': 1, visit: 4, 'open:c2': 1 }, {}]);
  await store.del('an:1');
  assert.deepEqual(await store.counts('an:1'), {});

  await store.put('short', 1, { ttl: 1 });
  assert.equal(await store.get('short'), 1);

  await store.batch([['setAdd', 'idx:1', 'u1'], ['setAdd', 'idx:2', 'u1'], ['setAdd', 'idx:1', 'u2'], ['put', 'p', { y: 2 }], ['setRemove', 'idx:2', 'u1']]);
  assert.deepEqual((await store.setMembers('idx:1')).sort(), ['u1', 'u2']);
  assert.deepEqual(await store.setMembers('idx:2'), []);
  assert.deepEqual(await store.get('p'), { y: 2 });
  await store.batch([['del', 'p'], ['del', 'idx:1']]);
  assert.equal(await store.get('p'), null);
  assert.deepEqual(await store.setMembers('idx:1'), []);
  await store.put('odd', { text: 'nul \u0000, quotes " \' and 書' });
  assert.deepEqual(await store.get('odd'), { text: 'nul \u0000, quotes " \' and 書' });
  await store.batch([['put', 'odd', 'nul \u0000'], ['put', 'odd2', 2], ['put', 'odd', 'again \u0000']]);
  assert.deepEqual(await store.getMany(['odd', 'odd2', 'odd']), ['again \u0000', 2, 'again \u0000']);
  await files(store);
}

// An account's files: counted, limited, held while a list needs them, and never another account's.
async function files(store) {
  const bytes = Buffer.from([0, 255, 10, 13, 128, 0]);
  const put = (name, extra = {}) => store.putBlob('u-a', name, bytes, { size: 40, at: 1000, max: 100, ...extra });
  assert.equal(await store.blobSpace('u-a'), 0);
  assert.equal(await store.getBlob('u-a', 'one'), null);
  assert.equal(await put('one'), 'new');
  assert.equal(await put('one'), 'kept');
  assert.equal(await store.blobSpace('u-a'), 40, 'the same file is counted once');
  assert.deepEqual(await store.getBlob('u-a', 'one'), bytes);
  assert.equal(await put('two'), 'new');
  assert.equal(await put('three'), 'full');
  assert.equal(await store.getBlob('u-a', 'three'), null, 'nothing of it was kept');
  assert.equal(await store.blobSpace('u-a'), 80);
  assert.equal(await put('one'), 'kept', 'a file that is there needs no room');
  assert.equal(await store.putBlob('u-b', 'three', bytes, { size: 40, at: 1000, max: 100 }), 'new', 'accounts have their own space');
  assert.equal(await store.getBlob('u-b', 'one'), null, 'and never see each other\'s files');

  assert.deepEqual(await store.holdBlobs('u-a', ['one', 'missing'], { at: 5000, stale: 2000 }), new Map([['one', 40]]));
  assert.deepEqual(await store.holdBlobs('u-a', [], { at: 5000, stale: 2000 }), new Map());
  await store.delBlobs('u-a', { before: 3000, keep: ['two'] });
  assert.ok(await store.getBlob('u-a', 'one'), 'held a moment ago');
  assert.ok(await store.getBlob('u-a', 'two'), 'on the list to keep');
  await store.delBlobs('u-a', { before: 3000, keep: [] });
  assert.equal(await store.getBlob('u-a', 'two'), null);
  assert.equal(await store.blobSpace('u-a'), 40);
  assert.equal(await put('three'), 'new', 'there is room again');
  await store.delBlobs('u-a');
  assert.equal(await store.getBlob('u-a', 'one'), null);
  assert.equal(await store.blobSpace('u-a'), 0);
  assert.ok(await store.getBlob('u-b', 'three'), 'the other account is untouched');

  // Many at once never go over the limit, and the same one twice counts once.
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => put(`p${i % 4}`, { max: 80 })));
  assert.equal(results.filter((r) => r === 'new').length, 2, String(results));
  assert.equal(await store.blobSpace('u-a'), 80);
  await store.delBlobs('u-a');
  await store.delBlobs('u-b');
}

test('file store: the shared behaviour, saved atomically and read back after a restart', async () => {
  const dir = tmp();
  const store = new FileStore(dir);
  await sameBehaviour(store);
  await store.put('user:1', { name: 'Mira' });
  await store.putIfVersion('lib:u9', null, { big: 'x'.repeat(1000) }, 'v1');
  await store.putBlob('u-c', 'cover', Buffer.from('a picture'), { size: 9, at: 1, max: 100 });
  await store.count('an:9', { visit: 3 });
  await store.count('an:9', { visit: 1 });
  await store.close(); // counters are saved a few seconds late, so closing saves them
  const shards = fs.readdirSync(path.join(dir, 'shards'));
  assert.ok(shards.length > 1 && shards.every((f) => /^[0-9a-f]{2}\.json$/.test(f)), 'small records spread over shard files');
  assert.equal([...fs.readdirSync(dir), ...shards].filter((f) => f.endsWith('.tmp')).length, 0, 'no temporary files left');
  assert.equal(fs.readdirSync(path.join(dir, 'lib')).length, 1, 'each Library in its own file');
  const again = new FileStore(dir);
  assert.deepEqual(await again.get('user:1'), { name: 'Mira' });
  assert.deepEqual(await again.getVersioned('lib:u9'), { value: { big: 'x'.repeat(1000) }, version: 'v1' });
  assert.equal(await again.get('rl:x'), null, 'rate-limit counters are memory only');
  assert.deepEqual(await again.getBlob('u-c', 'cover'), Buffer.from('a picture'));
  assert.equal(await again.blobSpace('u-c'), 9);
  assert.deepEqual(await again.counts('an:9'), { visit: 4 });
  await again.close();
});

test('file store: one process per folder', async () => {
  const dir = tmp();
  const a = new FileStore(dir);
  fs.writeFileSync(path.join(dir, '.lock'), String(process.ppid)); // pretend another live process holds it
  assert.throws(() => new FileStore(dir), /Another provider/);
  fs.writeFileSync(path.join(dir, '.lock'), String(process.pid));
  await a.close();
  const b = new FileStore(dir); // a lock left by a stopped process is taken over
  await b.close();
});

test('file store: many writes at once are saved together, and the last one wins', async () => {
  const dir = tmp();
  const store = new FileStore(dir);
  await Promise.all(Array.from({ length: 200 }, (_, i) => store.put(`k:${i % 10}`, i)));
  await store.close();
  const again = new FileStore(dir);
  assert.deepEqual(await again.getMany(Array.from({ length: 10 }, (_, i) => `k:${i}`)), Array.from({ length: 10 }, (_, i) => 190 + i));
  await again.close();
});

test('Redis REST store: the shared behaviour against a Redis REST server', async () => {
  const redis = await startFakeRedis();
  try {
    await sameBehaviour(new RedisRestStore({ url: redis.url, token: redis.token, prefix: 'osp:' }));
    assert.ok([...redis.data.keys()].every((k) => k.startsWith('osp:')), 'every key has the prefix');
    assert.ok(redis.log.includes('EVAL'), 'compare-and-swap ran as a script');
    assert.ok(redis.log.includes('PIPELINE'), 'batches went as one pipeline');
    await assert.rejects(new RedisRestStore({ url: redis.url, token: 'wrong' }).get('a'), /Redis REST GET failed/);
    assert.throws(() => new RedisRestStore({ url: 'http://kv.example', token: 't' }), /https/);
  } finally {
    await redis.close();
  }
});

test('Postgres store: the shared behaviour, with its tables made on first use', async () => {
  const pg = await openTestPostgres();
  try {
    await sameBehaviour(pg.store);
    await pg.store.put('gone', 1, { ttl: 0.001 });
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(await pg.store.get('gone'), null, 'expired');
    assert.equal(await pg.store.add('gone', 2), true, 'and free to use again');
  } finally {
    await pg.close();
  }
});

test('Postgres over HTTPS: one statement per request, and errors never show the address', async () => {
  const sent = [];
  const answer = { rows: [{ n: 1 }] };
  const query = neonQuery('postgres://me:s3cret@ep-cool-1.eu-central-1.aws.neon.tech/db', { fetch: async (url, init) => { sent.push({ url, ...init }); return Response.json(answer, { status: answer.message ? 400 : 200 }); } });
  assert.deepEqual(await query('SELECT 1 AS n', ['a']), [{ n: 1 }]);
  assert.equal(sent[0].url, 'https://api.eu-central-1.aws.neon.tech/sql');
  assert.deepEqual(JSON.parse(sent[0].body), { query: 'SELECT 1 AS n', params: ['a'] });
  Object.assign(answer, { message: 'relation "osp_items" does not exist', code: '42P01' });
  await assert.rejects(query('SELECT 1'), (err) => err.code === '42P01' && !/s3cret/.test(err.message));
});

test('settings from environment variables: keys printed by "server.mjs keys" work, and Redis is chosen when configured', () => {
  const env = Object.fromEntries(secretsAsEnv(newSecrets('EdDSA')).split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const cfg = loadConfig({ env: { ...env, OPENSERIAL_ISSUER: 'https://accounts.example.org', KV_REST_API_URL: 'https://kv.example', KV_REST_API_TOKEN: 't' } });
  assert.equal(cfg.issuer, 'https://accounts.example.org');
  assert.equal(cfg.store.type, 'redis');
  assert.equal(cfg.secrets.signing_keys[0].crv, 'Ed25519');
  assert.equal(cfg.secrets.encryption_keys[0].id, 'k1');
  // On Vercel, the project's own address and its Neon database are found by themselves.
  const vercel = loadConfig({ env: { ...env, VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'my-accounts.vercel.app', DATABASE_URL: 'postgres://u:p@ep-x.aws.neon.tech/db', OPENSERIAL_SPACE_MB: '50' } });
  assert.equal(vercel.issuer, 'https://my-accounts.vercel.app');
  assert.equal(vercel.store.type, 'postgres');
  assert.equal(vercel.space.total_bytes, 50000000);
  assert.throws(() => loadConfig({ env: { ...env, OPENSERIAL_ISSUER: 'http://accounts.example.org' } }), /https/);
  assert.throws(() => loadConfig({ env: { ...env, OPENSERIAL_ISSUER: 'https://a.example/accounts' } }), /no path/);
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osp-nokeys-'));
  assert.throws(() => loadConfig({ env: { OPENSERIAL_ISSUER: 'https://a.example', OPENSERIAL_DATA_DIR: emptyDir } }), /No signing key/);
  assert.throws(() => testConfig({ stats: { threshold: 5 } }), /at least 10/);
  assert.throws(() => testConfig({ tokens: { code_seconds: 3600 } }), /at most 600/);
  assert.throws(() => testConfig({ library: { max_bytes: 1024 } }), /5 MB/);
  const dev = loadConfig({ env: { ...env, OPENSERIAL_ISSUER: 'http://localhost:7200', OPENSERIAL_DEV_LOCALHOST: '1' } });
  assert.equal(dev.secure, false);
});

test('a server with no keys makes them once, next to its data, readable only by itself', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osp-keys-'));
  const env = { OPENSERIAL_ISSUER: 'https://accounts.example.org', OPENSERIAL_DATA_DIR: dir };
  const first = loadConfig({ env, generateSecrets: true });
  const file = path.join(dir, 'secrets.json');
  assert.equal(first.generated_secrets, file);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const again = loadConfig({ env, generateSecrets: true });
  assert.equal(again.generated_secrets, undefined, 'not made twice');
  assert.deepEqual(again.secrets, first.secrets);
  // With no address at all it's for testing on this computer, and only there.
  const local = loadConfig({ env: { OPENSERIAL_DATA_DIR: dir, PORT: '7311' }, generateSecrets: true });
  assert.equal(local.issuer, 'http://localhost:7311');
  assert.equal(local.dev.allow_localhost, true);
  assert.throws(() => loadConfig({ env: { OPENSERIAL_DATA_DIR: dir, HOST: '0.0.0.0' }, generateSecrets: true }), /"issuer"/);
  // A function host never writes keys: they must be given.
  assert.throws(() => loadConfig({ env: { ...env, OPENSERIAL_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'osp-keys-')) } }), /No signing key/);
});

function serverlessEnv(redis) {
  const env = Object.fromEntries(secretsAsEnv(newSecrets()).split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  return { ...env, OPENSERIAL_ISSUER: 'https://provider.example', UPSTASH_REDIS_REST_URL: redis.url, UPSTASH_REDIS_REST_TOKEN: redis.token, VERCEL: '1' };
}

test('the Vercel function answers through a Node server, with the original path restored from the rewrite', async () => {
  const redis = await startFakeRedis();
  const fn = nodeHandler(serverlessEnv(redis)); // what provider/vercel/api/provider.js exports
  const server = http.createServer((req, res) => fn(req, res));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // vercel.json rewrites /.well-known/openserial.json to /api/provider?__path=/.well-known/openserial.json
    const res = await fetch(`${base}/api/provider?__path=/.well-known/openserial.json`);
    const info = await res.json();
    assert.equal(res.status, 200);
    assert.deepEqual(check(info, 'account-provider'), []);
    assert.equal(info.library, 'https://provider.example/api/library');
    const lib = await fetch(`${base}/api/provider?__path=/api/library`);
    assert.equal(lib.status, 401, 'the API needs a token');
    const page = await fetch(`${base}/api/provider?__path=/signin&request=abc`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Sign in/);
    const reviews = await fetch(`${base}/api/provider?__path=/api/reviews&novel=${encodeURIComponent('https://tale.example/novel.json')}`);
    assert.equal(reviews.status, 200);
    assert.deepEqual(check(await reviews.json(), 'reviews'), []);
    assert.ok(redis.log.includes('EVAL') && redis.log.includes('SMEMBERS'), 'rate limits and indexes live in the Redis store, not in memory');
  } finally {
    await new Promise((r) => server.close(r));
    await redis.close();
  }
});

test('a function host that is not set up says exactly which variables are missing', async () => {
  const env = Object.fromEntries(secretsAsEnv(newSecrets()).split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const ask = async (e) => { const res = await webHandler(e)(new Request('https://provider.example/')); return { status: res.status, text: await res.text() }; };
  const all = await ask({ VERCEL: '1' });
  assert.equal(all.status, 500);
  for (const name of ['OPENSERIAL_ISSUER', 'DATABASE_URL', 'OPENSERIAL_SIGNING_KEY', 'OPENSERIAL_ENCRYPTION_KEY', 'OPENSERIAL_COOKIE_SECRET']) assert.match(all.text, new RegExp(name));
  const one = await ask({ ...env, VERCEL_PROJECT_PRODUCTION_URL: 'provider.example' });
  assert.match(one.text, /not set up yet[^]*DATABASE_URL/);
  assert.doesNotMatch(one.text, /OPENSERIAL_/, 'only what is missing');
  const { OPENSERIAL_COOKIE_SECRET, ...rest } = env;
  const cookie = await ask({ ...rest, OPENSERIAL_ISSUER: 'https://provider.example', DATABASE_URL: 'postgres://u:hidden@ep-x.aws.neon.tech/db' });
  assert.match(cookie.text, /OPENSERIAL_COOKIE_SECRET/);
  assert.doesNotMatch(cookie.text, /DATABASE_URL|hidden/);
});

test('the Netlify function (web Request -> Response) runs the same handler', async () => {
  const redis = await startFakeRedis();
  try {
    const fn = webHandler(serverlessEnv(redis)); // what provider/netlify/functions/provider.mjs exports
    const res = await fn(new Request('https://provider.example/.well-known/openid-configuration'), { ip: '203.0.113.9' });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).issuer, 'https://provider.example');
    const preflight = await fn(new Request('https://provider.example/api/library', { method: 'OPTIONS', headers: { origin: 'https://reader.example', 'access-control-request-method': 'PUT' } }));
    assert.equal(preflight.status, 204);
    assert.match(preflight.headers.get('access-control-allow-headers'), /If-Match/);
    const signup = await fn(new Request('https://provider.example/signup'));
    assert.equal(signup.status, 200);
    assert.ok(signup.headers.getSetCookie().some((c) => c.startsWith('__Host-osp_csrf=')), 'cookies come through');
    const bad = await fn(new Request('https://provider.example/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=password' }));
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, 'unsupported_grant_type');
  } finally {
    await redis.close();
  }
});

test('the Netlify and Vercel entry files load and export the handler', async () => {
  const vercel = require('../provider/vercel/api/provider.js');
  assert.equal(typeof vercel, 'function');
  const netlify = await import('../provider/netlify/functions/provider.mjs');
  assert.equal(typeof netlify.default, 'function');
  assert.equal(netlify.config.path, '/*');
  const vercelJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'provider', 'vercel', 'vercel.json'), 'utf8'));
  assert.equal(vercelJson.rewrites[0].destination, '/api/provider?__path=/$1');
  assert.ok(vercelJson.functions['api/provider.js'].maxDuration >= 30, 'time enough to download a whole desk');
  const req = { url: '/api/provider?__path=/authorize&client_id=x&state=1' };
  restorePath(req);
  assert.equal(req.url, '/authorize?client_id=x&state=1');
  const plain = { url: '/authorize?client_id=x' };
  restorePath(plain);
  assert.equal(plain.url, '/authorize?client_id=x', 'hosts that keep the original path are left alone');
  for (const url of ['/api/provider?__path=/@rhea/a%23b%20c.md', '/api/provider?__path=%2F%40rhea%2Fa%2523b%2520c.md', '/@rhea/a%23b%20c.md?__path=/@rhea/a%23b%20c.md']) {
    const odd = { url };
    restorePath(odd);
    assert.equal(odd.url.replace('%40', '@'), '/@rhea/a%23b%20c.md', 'file names keep their odd characters');
  }
});

// ---------- big files in file storage ----------

test('file storage: requests are signed as Amazon\'s own example says', () => {
  // The "GET Object" example of Signature Version 4 in the S3 documentation.
  const h = signed({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', keyId: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', at: new Date('2013-05-24T00:00:00Z'), headers: { range: 'bytes=0-9' } });
  assert.match(h.Authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.equal(h.host, undefined, 'the browser or Node sends that one itself');
});

test('file storage behind each store: the shared behaviour, and nothing left behind', async () => {
  const redis = await startFakeRedis();
  const bucket = await startFakeBucket();
  const pg = await openTestPostgres();
  const stores = { file: new FileStore(tmp()), redis: new RedisRestStore({ url: redis.url, token: redis.token }), postgres: pg.store };
  try {
    for (const [name, inner] of Object.entries(stores)) {
      await sameBehaviour(withBucket(inner, new Bucket(bucket.settings), { minBytes: 1 }));
      assert.ok(bucket.log.length > 10, name);
      assert.equal(bucket.objects.size, 0, `${name}: everything that was removed is gone there too`);
      bucket.log.length = 0;
    }
  } finally { await redis.close(); await bucket.close(); await stores.file.close(); await pg.close(); }
});

test('file storage: small files stay in the database, older big ones still open, and trouble never loses a file', async () => {
  const bucket = await startFakeBucket();
  const inner = new FileStore(tmp());
  const errors = [];
  const store = withBucket(inner, new Bucket({ ...bucket.settings, wait: 1 }), { log: (level, err) => errors.push(err.message) });
  const opts = { at: 1000, max: 1e6 };
  const put = (name, bytes) => store.putBlob('u', name, bytes, { ...opts, size: bytes.length });
  const big = Buffer.alloc(50000, 7);
  try {
    await inner.putBlob('u', 'before', big, { ...opts, size: big.length });
    assert.deepEqual(await store.getBlob('u', 'before'), big, 'saved before file storage was turned on');
    await put('text', Buffer.from('A chapter.'));
    assert.equal(bucket.objects.size, 0);
    assert.equal(await put('page', big), 'new');
    assert.equal(bucket.objects.size, 1);
    assert.ok(![...bucket.objects.keys()].some((k) => k.includes('page') || k.includes('/u')), 'its name there says nothing');
    assert.ok((await inner.getBlob('u', 'page')).length < 200);
    assert.equal(await store.blobSpace('u'), 100010, 'counted at its real size');
    const sent = bucket.log.length;
    assert.equal(await put('page', big), 'kept');
    assert.equal(bucket.log.length, sent, 'and not sent again');
    assert.equal(await store.putBlob('u', 'huge', big, { at: 1, size: 1e6, max: 1e6 }), 'full');
    assert.equal(bucket.log.length, sent);

    bucket.control.fail = [503, 429];
    assert.deepEqual(await store.getBlob('u', 'page'), big, 'busy twice, then fine');
    bucket.control.fail = [500, 500, 500];
    await assert.rejects(put('page-2', big), /file storage \(PUT\): status 500 SlowDown/);
    assert.equal((await store.holdBlobs('u', ['page-2'], { at: 1, stale: 0 })).size, 0, 'not there, so the desk sends it again');
    assert.equal(await put('page-2', big), 'new');

    bucket.control.fail = [403];
    await store.delBlobs('u', { before: 5000, keep: ['page-2', 'before'] });
    assert.deepEqual([await store.getBlob('u', 'page'), errors.length], [null, 1], 'a removal that fails is only noted');
    await store.delBlobs('u');
    assert.equal(bucket.objects.size, 1, 'the one that failed');
  } finally { await bucket.close(); await inner.close(); }
});

test('file storage: settings', () => {
  const secrets = Object.fromEntries(secretsAsEnv(newSecrets()).split('\n').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
  const env = { ...secrets, OPENSERIAL_ISSUER: 'https://accounts.example.org', OPENSERIAL_DATA_DIR: tmp() };
  assert.equal(loadConfig({ env }).bucket, null, 'off by default');
  const on = { ...env, OPENSERIAL_BUCKET_URL: 'https://abc.r2.cloudflarestorage.com/comics', OPENSERIAL_BUCKET_KEY_ID: 'a', OPENSERIAL_BUCKET_SECRET: 'b' };
  assert.deepEqual(loadConfig({ env: on }).bucket, { region: 'auto', url: on.OPENSERIAL_BUCKET_URL, key_id: 'a', secret: 'b' });
  assert.throws(() => loadConfig({ env: { ...on, OPENSERIAL_BUCKET_SECRET: '' } }), /needs OPENSERIAL_BUCKET_KEY_ID and OPENSERIAL_BUCKET_SECRET/);
  for (const url of ['http://abc.example/comics', 'https://abc.example/', 'comics', 'https://a:b@abc.example/comics']) assert.throws(() => loadConfig({ env: { ...on, OPENSERIAL_BUCKET_URL: url } }), /OPENSERIAL_BUCKET_URL/);
});
