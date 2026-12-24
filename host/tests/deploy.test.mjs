// Host it anywhere: the folders `host/pack.mjs` makes, and the function entries run the way
// Vercel and Netlify call them (Vercel: Node's req/res after a rewrite; Netlify: a web Request),
// with a fake Redis REST store. Two copies of the function share nothing but the store, like two
// warm instances on a function host.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pack } from '../pack.mjs';
import { startFakeRedis } from './fake-redis.mjs';
import * as H from './helpers.mjs';

const HOST = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ROOT = path.dirname(HOST);

let fake;
let saved;
const ENV = {
  OPEN_SERIAL_ORIGIN: H.ORIGIN,
  OPEN_SERIAL_HOST_SECRET: 'a-host-secret-for-tests-only-0123456789',
  OPEN_SERIAL_ADMIN_TOKEN: H.ADMIN_TOKEN,
  OPEN_SERIAL_FEES: '{"platform":{"percent":5}}',
};
before(async () => {
  fake = await startFakeRedis();
  saved = { ...process.env };
});
after(async () => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  await fake.close();
});

function packed(target) {
  const site = H.makeSite();
  const out = path.join(site.root, `out-${target}`);
  pack({ target, site: site.pub, privateDir: site.priv, out });
  return { site, out };
}

const listFiles = (dir, base = dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? listFiles(path.join(dir, d.name), base) : [path.relative(base, path.join(dir, d.name))]));

test('pack: the host, the tools it needs, the site and the private folder; no dotfiles; no secrets', () => {
  const { out } = packed('vercel');
  const files = listFiles(out);
  for (const f of ['vercel.json', 'package.json', 'api/host.mjs', 'host/lib/host.mjs', 'host/lib/analytics.mjs', 'host/lib/author-analytics.mjs', 'host/lib/serverless.mjs', 'host/lib/payments/test-adapter.mjs', 'tools/lib/offers.js', 'tools/lib/tracing.js', 'tools/lib/serial-markdown.js', 'site/novel.json', 'site/chapters/c1.md', 'private/texts/c2.md', 'private/audio/c4.mp3']) {
    assert.ok(files.includes(f), `${f} missing`);
  }
  assert.ok(!files.some((f) => f.startsWith('site/.')), 'the export marker and other dotfiles stay out');
  assert.ok(!files.some((f) => f.startsWith('host/tests') || f.includes('fake-redis')));
  assert.ok(!files.some((f) => f.startsWith('public/')), 'nothing is published as a static file');
  const pkg = JSON.parse(fs.readFileSync(path.join(out, 'package.json'), 'utf8'));
  assert.equal(pkg.type, undefined, 'tools/lib stays CommonJS');
  const all = files.map((f) => fs.readFileSync(path.join(out, f))).join('\n');
  assert.ok(!all.includes(ENV.OPEN_SERIAL_HOST_SECRET));
  // Packing again replaces the folder; any other folder is refused.
  const again = H.makeSite();
  pack({ target: 'vercel', site: again.pub, privateDir: again.priv, out });
  assert.throws(() => pack({ target: 'vercel', site: again.pub, out: again.pub }), /outside|not empty/);
  assert.throws(() => pack({ target: 'vercel', site: again.pub, privateDir: path.join(again.pub, 'chapters') }), /inside/);
  assert.throws(() => pack({ target: 'cloudflare', site: again.pub }), /vercel, netlify, docker/);
});

test('vercel.json: every address goes to the one function, which carries the novel; nothing static', () => {
  const v = JSON.parse(fs.readFileSync(path.join(HOST, 'vercel', 'vercel.json'), 'utf8'));
  assert.deepEqual(v.rewrites, [{ source: '/(.*)', destination: '/api/host?__path=/$1' }]);
  assert.equal(v.outputDirectory, 'public');
  assert.equal(v.buildCommand, 'mkdir -p public');
  assert.match(v.functions['api/host.mjs'].includeFiles, /site/);
  assert.match(v.functions['api/host.mjs'].includeFiles, /private/);
  const toml = fs.readFileSync(path.join(HOST, 'netlify', 'netlify.toml'), 'utf8');
  assert.match(toml, /publish = "public"/);
  assert.match(toml, /included_files = \[.*"private\/\*\*"/);
});

// Vercel: the function as Vercel calls it, behind a local server that rewrites like vercel.json.
async function vercelLike(fn) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const rest = u.searchParams.toString();
    req.url = `/api/host?__path=${encodeURIComponent(u.pathname)}${rest ? `&${rest}` : ''}`;
    req.headers['x-forwarded-host'] = 'vell.example';
    req.headers['x-forwarded-proto'] = 'https';
    req.headers['x-forwarded-for'] = req.headers['x-test-ip'] || '203.0.113.9';
    fn(req, res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => (server.closeAllConnections?.(), server.close(r))) };
}

test('Vercel: the packed function serves the novel, keeps private text private, and a whole purchase works across two copies', async () => {
  const { out } = packed('vercel');
  Object.assign(process.env, ENV, { VERCEL: '1', KV_REST_API_URL: fake.url, KV_REST_API_TOKEN: fake.token });
  const entry = await import(pathToFileURL(path.join(out, 'api', 'host.mjs')).href);
  // Two more separate copies of the function (as two warm instances would be). On a real host the
  // reader app's client info is fetched from its website; here the test answers instead.
  const { nodeHandler } = await import(pathToFileURL(path.join(out, 'host', 'lib', 'serverless.mjs')).href);
  const options = { fetchClientText: async () => JSON.stringify(H.CLIENT_INFO) };
  const copies = [nodeHandler({ baseDir: out, options }), nodeHandler({ baseDir: out, options })];
  let turn = 0;
  let useEntry = true;
  let onEnd = null;
  // Just before the answer ends: afterwards, the next request may already have been counted.
  const atEndOf = (res, fn) => { const end = res.end; res.end = function (...a) { fn(); return end.apply(this, a); }; };
  const v = await vercelLike((req, res) => (onEnd && atEndOf(res, onEnd), useEntry ? entry.default(req, res) : copies[turn++ % 2](req, res)));
  try {
    const novel = await H.request(`${v.base}/novel.json`);
    assert.equal(novel.status, 200);
    assert.equal(novel.json().title, 'The Lamp at Vell');
    assert.equal(novel.headers['access-control-allow-origin'], '*');
    for (const p of ['/private/texts/c2.md', '/texts/c2.md', '/site/novel.json', '/api/host.mjs', '/host/lib/config.mjs', '/.open-serial-host-pack']) {
      assert.equal((await H.request(`${v.base}${p}`)).status, 404, p);
    }
    const health = await H.request(`${v.base}/healthz`);
    assert.deepEqual(health.json(), { ok: true, store: 'redis' });

    // The whole connect flow, alternating between the two copies: flows, codes, sessions and
    // rate limits must all be in the store.
    useEntry = false;
    const t = { base: v.base, origin: H.ORIGIN, url: (u) => (u.startsWith(H.ORIGIN) ? v.base + u.slice(H.ORIGIN.length) : u) };
    {
      const b = new H.Browser(t);
      const bought = await H.buy(t, b, { entry: 'c2', account: { email: 'vercel@example.com' } });
      assert.equal(bought.token.status, 200, bought.token.text);
      assert.match(bought.privateUrl, /^https:\/\/vell\.example\/r\//);
      const copy = await H.request(t.url(bought.privateUrl));
      const ids = copy.json().entries.map((e) => e.id);
      assert.ok(ids.includes('c2') && !ids.includes('c3'), ids.join());
      const text = await H.request(t.url(bought.privateUrl.replace('novel.json', 'c2.md')));
      assert.match(text.text, /burned for the 2th night/);
      assert.ok(Object.keys(Object.fromEntries(fake.data)).some((k) => k.startsWith('os:code:')), 'codes are in Redis');
      assert.ok(b.jar.has('__Host-os-b'), 'secure cookie names on https');
      assert.ok(turn > 6, 'both copies answered');
    }

    // Counting works across copies too, and is done before the answer ends (a function may be
    // stopped right after it).
    const month = new Date().toISOString().slice(0, 7);
    const opens = () => [...fake.data].filter(([k]) => k.startsWith(`os:an-${month}:`)).flatMap(([, r]) => [...r.v]).filter(([name]) => name.endsWith(':open:c1')).reduce((n, [, v]) => n + Number(v), 0);
    const atEnd = [];
    onEnd = () => atEnd.push(opens());
    // The visitor can have the whole text a moment before the function ends its answer: wait for the end.
    const open = async (headers = {}) => {
      const before = atEnd.length;
      const r = await H.request(`${v.base}/chapters/c1.md`, { headers });
      for (let i = 0; i < 1000 && atEnd.length === before; i++) await new Promise((next) => setTimeout(next, 5));
      return r;
    };
    const first = await open();
    await open({ 'If-None-Match': first.headers.etag });
    await open();
    onEnd = null;
    assert.deepEqual(atEnd, [1, 2, 3]);
    const mine = await H.request(`${v.base}/analytics/?period=${month}`, { headers: { Authorization: `Bearer ${H.ADMIN_TOKEN}` } });
    assert.equal(mine.status, 200, mine.text);
    assert.equal(mine.json().chapters[0].opens, 3);
    assert.equal(mine.json().unlocks[0].opened_unlock, 1);
    assert.ok(!mine.json().unlocks.some((u) => 'bought' in u), 'left out while the month runs');
    assert.equal((await H.request(`${v.base}/analytics/?period=${month}`)).status, 401);
  } finally {
    await v.close();
    for (const k of ['VERCEL', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) delete process.env[k];
  }
});

test('Netlify: the packed function answers web Requests', async () => {
  const { out } = packed('netlify');
  assert.ok(fs.existsSync(path.join(out, 'netlify.toml')));
  Object.assign(process.env, ENV, { UPSTASH_REDIS_REST_URL: fake.url, UPSTASH_REDIS_REST_TOKEN: fake.token });
  try {
    const entry = await import(pathToFileURL(path.join(out, 'netlify', 'functions', 'host.mjs')).href);
    assert.deepEqual(entry.config, { path: '/*', preferStatic: false });
    const r = await entry.default(new Request('https://vell.example/novel.json'), { ip: '203.0.113.5' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal((await r.json()).title, 'The Lamp at Vell');
    const etag = r.headers.get('etag');
    const again = await entry.default(new Request('https://vell.example/novel.json', { headers: { 'If-None-Match': etag } }), {});
    assert.equal(again.status, 304);
    const hidden = await entry.default(new Request('https://vell.example/private/texts/c2.md'), {});
    assert.equal(hidden.status, 404);
    const token = await entry.default(new Request('https://vell.example/unlock/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: 'x' }) }), {});
    assert.equal(token.status, 400);
    assert.equal((await token.json()).error, 'invalid_request', 'the request body reaches the handler');
    const head = await entry.default(new Request('https://vell.example/chapters/c1.md', { method: 'HEAD' }), {});
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  } finally {
    for (const k of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN']) delete process.env[k];
  }
});

test('function entries explain what is missing instead of failing silently', async () => {
  const { nodeHandler, webHandler } = await import(pathToFileURL(path.join(HOST, 'lib', 'serverless.mjs')).href);
  const site = H.makeSite();
  const noStore = webHandler({ env: { OPEN_SERIAL_ORIGIN: H.ORIGIN, OPEN_SERIAL_PUBLIC: site.pub }, baseDir: site.root });
  const r = await noStore(new Request('https://vell.example/novel.json'));
  assert.equal(r.status, 500);
  assert.match(await r.text(), /Redis REST store/);
  const noOrigin = webHandler({ env: { KV_REST_API_URL: fake.url, KV_REST_API_TOKEN: fake.token }, baseDir: site.root });
  assert.match(await (await noOrigin(new Request('https://vell.example/'))).text(), /OPEN_SERIAL_ORIGIN/);
  assert.equal(typeof nodeHandler(), 'function');
});

test('Docker: the repository Dockerfile copies only paths that exist; the packed one carries the novel', () => {
  const df = fs.readFileSync(path.join(HOST, 'Dockerfile'), 'utf8');
  for (const m of df.matchAll(/^COPY (\S+) /gm)) assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
  assert.match(df, /HEALTHCHECK .*\/healthz/);
  assert.match(df, /USER node/);
  const { out } = packed('docker');
  const pdf = fs.readFileSync(path.join(out, 'Dockerfile'), 'utf8');
  for (const m of pdf.matchAll(/^COPY (\S+) /gm)) assert.ok(fs.existsSync(path.join(out, m[1])), m[1]);
  assert.ok(fs.existsSync(path.join(out, 'host', 'server.mjs')));
});
