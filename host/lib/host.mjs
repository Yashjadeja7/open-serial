// The host: one request handler, handle(req, res), with Node's request and response objects.
// It does not start a server itself, so the same code runs as a long-running server
// (host/server.mjs), in Docker, and as a serverless function (host/vercel, host/netlify).
//
// What answers where, on each site (web address) in the configuration:
//   /unlock, /unlock/…            the connect flow (connect.mjs)
//   /r/<secret>/…                 personal links and private copies (links.mjs)
//   <novel folder>/api/comments   the comments API (comments.mjs)
//   /admin/api/…                  the author's API (admin.mjs)
//   /analytics/<novel>?period=…   the author's analytics file (author-analytics.mjs)
//   /healthz                      "I'm up" for load balancers and containers
//   anything else                 the author's public files (static.mjs)
import crypto from 'node:crypto';
import path from 'node:path';
import { CORS, HttpError, sendJson, sendJsonCached, sendError, parseCookies, clientIp } from './http.mjs';
import { serveSite, resolveInside, sendFile } from './static.mjs';
import { openStore } from './store.mjs';
import { KeptPictures } from './kept-pictures.mjs';
import { Catalog, isId } from './novels.mjs';
import { Accounts } from './accounts.mjs';
import { Links } from './links.mjs';
import { Sales } from './sales.mjs';
import { ClientDirectory } from './clients.mjs';
import { RateLimiter } from './ratelimit.mjs';
import { createAdapter } from './payments/index.mjs';
import { Connect } from './connect.mjs';
import { Comments } from './comments.mjs';
import { Admin } from './admin.mjs';
import { Analytics } from './author-analytics.mjs';
import { randomSecret } from './secure.mjs';

// The host's own secret (form protection, encrypted links, tracing marks): from the environment
// (recommended, so a copy of the data alone is less useful), or made once and kept in the store.
async function hostSecretFrom(store, env) {
  if (env.OPEN_SERIAL_HOST_SECRET) {
    if (env.OPEN_SERIAL_HOST_SECRET.length < 32) throw new Error('OPEN_SERIAL_HOST_SECRET must be at least 32 characters');
    return env.OPEN_SERIAL_HOST_SECRET;
  }
  await store.put('secret:host', randomSecret(32), { ifAbsent: true });
  return store.get('secret:host');
}

export async function createHost({ config, store = null, now = () => Date.now(), adapter = null, fetchClientText = null, env = process.env } = {}) {
  store = store || (await openStore(config, { env, now }));
  const hostSecret = await hostSecretFrom(store, env);
  const host = { config, store, now, hostSecret };
  host.accounts = new Accounts({ store, config, now });
  host.pictures = new KeptPictures(store.kind === 'file' && config.data ? path.join(config.data, 'pictures') : null);
  host.links = new Links({ store, now, hostSecret, pictures: host.pictures });
  host.catalogs = new Map(config.sites.map((s) => [s.origin, new Catalog(s)]));
  host.analytics = new Analytics(host);
  host.sales = new Sales({ store, links: host.links, accounts: host.accounts, now, hostSecret, config, catalogs: host.catalogs, analytics: host.analytics });
  host.clients = new ClientDirectory({ dev: config.dev, now, fetchText: fetchClientText });
  host.limiter = new RateLimiter({ store, now, hostSecret });
  host.adapter = adapter || createAdapter(config, { env });
  host.connect = new Connect(host);
  host.comments = new Comments(host);
  host.admin = new Admin(host);
  host.handle = (req, res) => handle(host, req, res);
  host.close = async () => {
    await host.pictures.idle();
    await store.close();
  };
  return host;
}

function pickSite(host, req) {
  const { config } = host;
  const raw = (config.trustProxy && req.headers['x-forwarded-host']) || req.headers.host || '';
  const name = String(raw).split(',')[0].trim().toLowerCase();
  const site = config.sites.find((s) => s.host === name);
  if (site) return site;
  // One site: every address leads to it (a preview address, a load balancer's health check…).
  return config.sites.length === 1 ? config.sites[0] : null;
}

function notFound(res) {
  res.writeHead(404, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
  res.end('Not found\n');
}

export async function handle(host, req, res) {
  try {
    const url = new URL(req.url, 'http://host.invalid');
    let pathname = url.pathname;
    // For load balancers and container health checks.
    if (pathname === '/healthz') return sendJson(res, 200, { ok: true, store: host.store.kind });
    let site = null;
    let basePath = '';
    const dev = host.config.dev;
    if (dev && dev.sitesPrefix) {
      // Test mode: http://127.0.0.1:7100/sites/<host>/… stands in for https://<host>/…, the way the
      // reader app's test setup addresses pretend hosts.
      if (pathname === '/dev-sites') return sendJson(res, 200, { hosts: host.config.sites.map((s) => s.host) });
      const m = /^\/sites\/([^/]+)(\/.*)?$/.exec(pathname);
      if (m) {
        site = host.config.sites.find((s) => s.host === m[1]) || null;
        if (!site) return notFound(res);
        basePath = `/sites/${m[1]}`;
        pathname = m[2] || '/';
      }
    }
    site = site || pickSite(host, req);
    if (!site) return notFound(res);
    const proto = host.config.trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : req.socket && req.socket.encrypted ? 'https' : 'http';
    const forwardedHost = host.config.trustProxy && req.headers['x-forwarded-host'] ? String(req.headers['x-forwarded-host']).split(',')[0].trim() : null;
    const requestOrigin = `${proto}://${forwardedHost || req.headers.host || 'localhost'}`;
    const ctx = {
      req,
      res,
      site,
      dev: Boolean(dev),
      catalog: host.catalogs.get(site.origin),
      method: req.method,
      path: pathname,
      query: url.searchParams,
      basePath,
      requestOrigin,
      local: (p) => basePath + p,
      absLocal: (p) => (basePath || dev ? requestOrigin + basePath + p : site.origin + p),
      ip: clientIp(req, host.config.trustProxy),
      cookies: parseCookies(req.headers.cookie),
    };

    if (pathname === '/unlock' || pathname.startsWith('/unlock/')) {
      const done = await host.connect.handle(ctx);
      if (done === false) return notFound(res);
      return;
    }
    if (pathname.startsWith('/r/')) return await personalLink(host, ctx);
    if (pathname.startsWith('/admin/api/')) return await host.admin.handle(ctx, pathname.slice('/admin/api/'.length));
    // An author's own folder of that name stays readable: only the address for the author has a period.
    const an = /^\/analytics(?:\/(.*))?$/.exec(pathname);
    if (an && (ctx.query.has('period') || (resolveInside(site.public, '/analytics') || { missing: true }).missing)) return await host.analytics.handle(ctx, an[1] || '');
    const cm = /^((?:\/[^/]+)*\/)api\/comments(\/.*)?$/.exec(pathname);
    if (cm) {
      const novel = ctx.catalog.novelAt(`${cm[1]}novel.json`);
      if (novel) return await host.comments.handle(ctx, novel, cm[2] || '');
    }
    return await publicFile(host, ctx);
  } catch (err) {
    if (err instanceof HttpError) return res.headersSent ? res.destroy() : sendError(res, err, CORS);
    console.error('[host] error:', err && err.stack ? err.stack : err);
    if (!res.headersSent) sendJson(res, 500, { error: 'server_error', error_description: 'Something went wrong on the host.' }, CORS);
    else res.destroy();
  }
}

function novelForPath(catalog, pathname) {
  const parts = pathname.split('/').slice(1, -1);
  for (let i = parts.length; i >= 0; i--) {
    const n = catalog.novelAt('/' + parts.slice(0, i).map((p) => p + '/').join('') + 'novel.json');
    if (n) return n;
  }
  return null;
}

async function publicFile(host, ctx) {
  const { req, res, site } = ctx;
  if (ctx.method === 'OPTIONS') {
    res.writeHead(204, { ...CORS, 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': 'If-None-Match, If-Modified-Since, Range', 'Access-Control-Max-Age': '600' });
    return res.end();
  }
  if (ctx.method !== 'GET' && ctx.method !== 'HEAD') {
    res.writeHead(405, { ...CORS, Allow: 'GET, HEAD, OPTIONS' });
    return res.end();
  }
  if (!serveSite(req, res, site, ctx.path, { basePath: ctx.basePath })) return notFound(res);
  if (/(?:\/|\.html|\.md)$/.test(ctx.path)) await host.analytics.served(ctx, novelForPath(ctx.catalog, ctx.path));
}

// Personal links: /r/<secret>/novel.json, /r/<secret>/<entry>.md, …/<entry>.pictures.json, …/audio/<file>, …/images/<file>.
async function personalLink(host, ctx) {
  const { res, site } = ctx;
  const parsed = Links.parsePath(ctx.path);
  if (ctx.method === 'OPTIONS') {
    res.writeHead(204, { ...CORS, 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': 'If-None-Match, If-Modified-Since, Range', 'Access-Control-Max-Age': '600' });
    return res.end();
  }
  if (ctx.method !== 'GET' && ctx.method !== 'HEAD') {
    res.writeHead(405, { ...CORS, Allow: 'GET, HEAD, OPTIONS' });
    return res.end();
  }
  if (!parsed) return notFound(res);
  // A comic's chapter is 20 to 100 pictures, so an app that saves a whole comic asks for thousands of them.
  if (parsed.rest.startsWith('images/')) await host.limiter.check('plinkpic', ctx.ip, 6000, 60 * 1000);
  else await host.limiter.check('plink', ctx.ip, 600, 60 * 1000);
  const link = await host.links.bySecret(site, parsed.secret);
  if (!link) return notFound(res);
  if (link.status === 'merged') {
    const live = await host.links.live(link);
    if (live && live.status === 'active') {
      res.writeHead(301, { ...CORS, Location: ctx.local(`/r/${host.links.secretOf(live)}/${parsed.rest}`), 'Cache-Control': 'no-cache', 'Content-Length': 0 });
      return res.end();
    }
  }
  if (link.status !== 'active') {
    // 9.1: apps say "Your access link stopped working" and offer Restore.
    return sendJson(res, 410, { error: 'link_stopped', error_description: 'This personal link no longer works. Use Restore in your app to get a new one.' }, CORS);
  }
  const novel = ctx.catalog.novelBySelf(link.novel);
  if (!novel) return notFound(res);
  const reader = link.account ? await host.accounts.get(link.account) : null;
  const { copy, access } = await host.links.privateCopy(site, novel, link, parsed.secret, reader, ctx.catalog);
  const priv = { ...CORS, 'Cache-Control': 'private, no-cache', 'Referrer-Policy': 'no-referrer' };

  if (parsed.rest === 'novel.json') {
    await host.links.noteFetch(link, ctx.ip, site.leakThreshold);
    return sendJsonCached(ctx.req, res, copy, priv);
  }
  const text = /^([A-Za-z0-9._-]{1,64})\.md$/.exec(parsed.rest);
  if (text) {
    const id = text[1];
    const a = access.get(id);
    if (!isId(id) || !a || !a.includes.has('text')) return notFound(res);
    const body = await host.links.chapterText(novel, link, id, ctx.catalog, a);
    if (body === null) return notFound(res);
    sendText(ctx, body, priv);
    return await host.analytics.opened(ctx, novel, a.removed ? a.entry : novel.byId.get(id), { locked: true });
  }
  const list = /^([A-Za-z0-9._-]{1,64})\.pictures\.json$/.exec(parsed.rest);
  if (list) {
    const a = access.get(list[1]);
    const body = a && a.includes.has('text') ? await host.links.listFor(novel, list[1], a, ctx.catalog) : null;
    return body ? sendJsonCached(ctx.req, res, body, priv) : notFound(res);
  }
  const audio = /^audio\/([A-Za-z0-9._-]{1,64})\.(mp3|m4a|ogg|opus)$/.exec(parsed.rest);
  if (audio) {
    const a = access.get(audio[1]);
    const file = a && a.includes.has('audio') && ctx.catalog.lockedAudio(novel, audio[1]);
    if (!file || file.name !== `${audio[1]}.${audio[2]}`) return notFound(res);
    return sendFile(ctx.req, res, file.file, { headers: priv, cache: 'private, max-age=0, must-revalidate' }) || notFound(res);
  }
  if (parsed.rest.startsWith('images/')) {
    // Only pictures used by a locked chapter this reader may open (text 5.6).
    const want = parsed.rest;
    let allowed = false;
    let kept = null; // the host's own copy, for a chapter the author deleted
    for (const [id, a] of access) {
      if (allowed) break;
      if (!a.includes.has('text')) continue;
      allowed = (a.removed ? Catalog.picturesIn(await host.links.textFor(novel, id, a, ctx.catalog)) : ctx.catalog.lockedPictures(novel, id)).has(want);
      if (allowed && a.removed) kept = host.links.keptPicture(novel, id, want);
    }
    const found = kept ? { file: kept } : allowed && novel.settings.pictures && resolveInside(novel.settings.pictures, '/' + want);
    if (!found || found.missing) return notFound(res);
    return sendFile(ctx.req, res, found.file, { headers: priv, cache: 'private, max-age=3600' }) || notFound(res);
  }
  return notFound(res);
}

function sendText(ctx, body, headers) {
  const bytes = Buffer.from(body, 'utf8');
  const etag = `"${crypto.createHash('sha256').update(bytes).digest('base64url').slice(0, 27)}"`;
  const inm = ctx.req.headers['if-none-match'];
  const base = { ...headers, ETag: etag, 'X-Content-Type-Options': 'nosniff' };
  if (inm && inm.split(',').some((t) => t.trim().replace(/^W\//, '') === etag)) {
    ctx.res.writeHead(304, base);
    return ctx.res.end();
  }
  ctx.res.writeHead(200, { ...base, 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Length': bytes.length });
  ctx.res.end(ctx.method === 'HEAD' ? undefined : bytes);
}
