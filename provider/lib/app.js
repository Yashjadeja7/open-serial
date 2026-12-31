'use strict';
// The whole provider as one request handler: handle(req, res) with Node's request and response.
// server.mjs runs it under http.createServer; the Vercel and Netlify entries call the same handler.
const { HttpError, sendJson, sendHtml, send, API_CORS } = require('./http');
const { makeSigner } = require('./tokens');
const { makeBox, sha256, safeEqual } = require('./secure');
const { makeClientInfo } = require('./client-info');
const { guardedGet } = require('./net-guard');
const { openStore } = require('./store');
const accounts = require('./accounts');
const oidc = require('./oidc');
const pages = require('./pages');
const { makeLibrary } = require('./library');
const { makeReviews } = require('./reviews');
const { makeStats } = require('./stats');
const { makeFiles } = require('./files');
const { makeDesk } = require('./desk');
const { makePublish } = require('./publish');
const { makeAnalytics } = require('./author-analytics');
const { makePublic, isPublicPath } = require('./public');
const { makeComplaints } = require('./complaints');
const { makeMail } = require('./mail');
const recovery = require('./recovery');

const API_PATH = /^\/(api\/|\.well-known\/|jwks\.json$|token$|userinfo$|revoke$)/;
const answersJson = (path) => API_PATH.test(path) || path.startsWith('/admin/') || path === '/healthz';

// cfg: from loadConfig(). Options for tests and special hosts:
//   store       an already-open store (otherwise opened from cfg.store)
//   fetchFile   how to fetch apps' client info (default: the guarded https fetch)
//   now         a clock (milliseconds), so tests can move time forward
//   mail        sends an email ({ to, subject, text }); by default through Resend if cfg.email is set
//   background  keeps a function host awake until this promise is done, after the answer has gone out
function createProvider(cfg, { store, fetchFile = guardedGet, now = Date.now, log = () => {}, mail = makeMail(cfg), background = () => {} } = {}) {
  const ctx = {
    cfg, now, log,
    store: store || openStore(cfg, { log }),
    signer: makeSigner(cfg.secrets.signing_keys),
    box: makeBox(cfg.secrets.encryption_keys),
    secrets: { cookie: Buffer.from(String(cfg.secrets.cookie_secret), 'base64') },
    clientInfo: makeClientInfo({ fetchFile, allowLocalhost: cfg.dev.allow_localhost }),
    mail, recovery,
    background: (promise) => background(promise.catch((err) => log('error', err))),
  };
  ctx.authenticate = (req, scope) => oidc.authenticate(ctx, req, scope);
  ctx.oidc = { revokeGrant: (grant) => oidc.revokeGrant(ctx, grant) };
  ctx.requireAdmin = async (req) => {
    const m = /^Bearer (\S+)$/.exec(String(req.headers.authorization || ''));
    const expected = cfg.admin.token_sha256;
    if (!expected || !m || !safeEqual(sha256(m[1]).toString('hex'), String(expected).toLowerCase())) throw new HttpError(401, 'invalid_token', 'Moderator token needed');
  };
  ctx.library = makeLibrary(ctx);
  ctx.reviews = makeReviews(ctx);
  ctx.stats = makeStats(ctx);
  ctx.files = makeFiles(ctx);
  ctx.desk = makeDesk(ctx);
  ctx.publish = makePublish(ctx);
  ctx.analytics = makeAnalytics(ctx);
  const online = makePublic(ctx);
  const complaints = makeComplaints(ctx);
  const parts = [ctx.library, ctx.reviews, ctx.stats, ctx.desk, ctx.publish, ctx.analytics, complaints, oidc, accounts, recovery];

  const routes = {
    'GET /': async (c, req, res) => sendHtml(res, 200, pages.home(cfg, { user: (await accounts.currentSession(ctx, req) || {}).user })),
    'GET /about': async (c, req, res) => sendHtml(res, 200, pages.about(cfg, { user: (await accounts.currentSession(ctx, req) || {}).user })),
    'GET /assets/style.css': (c, req, res) => send(res, 200, pages.CSS, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=86400' }),
    'GET /robots.txt': (c, req, res) => send(res, 200, `User-agent: *\nAllow: /@\nAllow: /about\nAllow: /report\nAllow: /$\nDisallow: /\n\n# Something wrong with a story? Tell us: ${cfg.issuer}/report\n`, { 'Content-Type': 'text/plain; charset=utf-8' }),
    'GET /healthz': (c, req, res) => sendJson(res, 200, { ok: true }),
    ...Object.assign({}, ...parts.map((p) => p.routes)),
  };
  const patterns = parts.flatMap((p) => p.patterns || []);

  function sendError(req, res, err, path) {
    if (res.headersSent) { res.destroy(); return; }
    const status = err instanceof HttpError ? err.status : 500;
    if (status === 500) log('error', err);
    const extra = (err && err.extra) || {};
    const headers = { ...(extra.headers || {}), ...(extra.retryAfter ? { 'Retry-After': String(extra.retryAfter) } : {}) };
    if (answersJson(path)) {
      const code = status === 500 ? 'server_error' : err.code;
      return sendJson(res, status, { error: code, error_description: status === 500 ? 'Something went wrong on our side' : err.message, ...(extra.body || {}) }, headers);
    }
    sendHtml(res, status, pages.message(cfg, status === 429 ? 'Please slow down' : status === 403 ? 'Not allowed' : 'Something went wrong', status === 500 ? 'Something went wrong on our side. Please try again.' : err.message), { headers });
  }

  async function handle(req, res) {
    let path = '/';
    try {
      const url = new URL(req.url || '/', 'http://provider.invalid');
      path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      if (cfg.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
      if (isPublicPath(url.pathname)) return await online.serve(req, res, url); // other people's files: nothing below applies
      if (/^\/api\/(?:desk|publish)(?:\/|$)/.test(path)) res.setHeader('Vary', 'Authorization'); // every answer, errors too (publishing 1.4)
      if (method === 'OPTIONS' && API_PATH.test(path)) { // CORS preflight: any web app may call the API with a token
        return send(res, 204, undefined, {
          ...API_CORS, 'Access-Control-Allow-Methods': 'GET, PUT, PATCH, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match', 'Access-Control-Max-Age': '600',
        });
      }
      const route = routes[`${method} ${path}`];
      if (route) return await route(ctx, req, res);
      for (const [m, re, fn] of patterns) {
        const hit = re.exec(path);
        if (hit && m === method) return await fn(req, res, hit);
      }
      const allowed = ['GET', 'POST', 'PUT', 'DELETE'].filter((m) => routes[`${m} ${path}`] || patterns.some(([pm, re]) => pm === m && re.test(path)));
      if (allowed.length) throw new HttpError(405, 'method_not_allowed', `Use ${allowed.join(' or ')}`, { headers: { Allow: allowed.join(', ') } });
      throw new HttpError(404, 'not_found', 'There is nothing at this address.');
    } catch (err) {
      sendError(req, res, err, path);
    }
  }

  return { handle, ctx, close: () => ctx.store.close() };
}

module.exports = { createProvider };
