'use strict';
// Entry points for hosts that run the provider as functions instead of a long-lived server.
// Settings come from environment variables only; each function instance builds the provider once
// and keeps it while it stays warm. All shared state is in the store (Postgres or Redis, over HTTPS).
const { Readable } = require('stream');
const { loadConfig, missingVariables } = require('./config');
const { createProvider } = require('./app');

function lazyProvider(env = process.env, background) {
  let provider = null;
  let failure = null;
  return () => {
    if (provider) return provider;
    if (failure) throw failure;
    try {
      const missing = missingVariables(env);
      if (missing.length) throw new Error(`Missing:\n${missing.map(([name, how]) => `\n  ${name}\n    ${how}\n`).join('')}`);
      const cfg = loadConfig({ env });
      if (cfg.store.type === 'file' && !env.OPENSERIAL_ALLOW_FILE_STORE) throw new Error('Function hosts keep nothing between requests, so OPENSERIAL_STORE can\'t be "file" here. Remove it.');
      provider = createProvider(cfg, { background, log: (level, err) => console.error(`[${level}]`, err) }); // eslint-disable-line no-console
      return provider;
    } catch (err) {
      failure = err;
      throw err;
    }
  };
}

function setupError(res, err) {
  res.statusCode = 500;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(`This account service is not set up yet. ${err.message}\nAdd them as environment variables and deploy again. Every step is in provider/README.md, "Deploy your provider on Vercel".\n`);
}

// Vercel sends a rewritten request to /api/provider?__path=/original/path&…: put the original back,
// still written as it was sent (decoding it here would turn "%23" in a file's name into a "#").
function restorePath(req) {
  const m = /^([^?]*)\?(.*&)?__path=([^&]*)(.*)$/.exec(req.url || '');
  if (!m) return;
  const rest = `${m[2] || ''}${m[4].slice(1)}`.replace(/&$/, '');
  if (!m[1].startsWith('/api/provider')) { req.url = m[1] + (rest ? `?${rest}` : ''); return; } // this host kept the path itself
  let original = m[3];
  if (/^%2f/i.test(original)) original = decodeURIComponent(original); // some hosts encode it once more
  req.url = `/${original.replace(/^\/+/, '')}${rest ? `?${rest}` : ''}`;
}

// Work that goes on after an answer (counting an opened chapter, sending an email). A function may be
// stopped as soon as its answer has gone out, so this must be waited for, by the host or by us.
function unfinishedWork() {
  const work = new Set();
  return {
    add(promise) { work.add(promise); promise.finally(() => work.delete(promise)); },
    done: () => Promise.all(work),
  };
}

// Vercel keeps a function awake for work handed to it here (this is what its own package does).
const vercelContext = () => { const context = globalThis[Symbol.for('@vercel/request-context')]?.get?.(); return context?.waitUntil ? context : null; };

// (req, res) with Node's request and response: Vercel, or any Node host that wants a function.
function nodeHandler(env = process.env) {
  const work = unfinishedWork();
  const get = lazyProvider(env, (promise) => { const context = vercelContext(); if (context) context.waitUntil(promise); else work.add(promise); });
  return async (req, res) => {
    let provider;
    try { provider = get(); } catch (err) { return setupError(res, err); }
    restorePath(req);
    if (vercelContext()) return provider.handle(req, res);
    // Nobody to hand it to: the end of the answer waits for the work instead.
    const { end } = res;
    let last = null;
    res.end = (...args) => { last ||= args; return res; };
    try {
      await provider.handle(req, res);
      await work.done();
    } finally {
      res.end = end;
      if (last) res.end(...last);
    }
  };
}

// A response object that collects what the handler writes, for hosts that want a web Response.
class CollectedResponse {
  constructor() {
    this.statusCode = 200;
    this.headers = new Map();
    this.chunks = [];
    this.headersSent = false;
    this.finished = new Promise((resolve) => { this.finish = resolve; });
  }
  setHeader(name, value) { this.headers.set(name.toLowerCase(), value); }
  getHeader(name) { return this.headers.get(name.toLowerCase()); }
  removeHeader(name) { this.headers.delete(name.toLowerCase()); }
  writeHead(status, headers = {}) { this.statusCode = status; for (const [k, v] of Object.entries(headers)) this.setHeader(k, v); return this; }
  write(chunk) { this.headersSent = true; this.chunks.push(Buffer.from(chunk)); return true; }
  end(chunk) { if (chunk !== undefined && chunk !== null) this.write(chunk); this.headersSent = true; this.finish(); }
  destroy() { this.finish(); }
}

// (request) => Response with the web's Request/Response: Netlify Functions, and other hosts that
// speak the Fetch API in Node. `context.ip` (Netlify) is used for rate limits when present.
function webHandler(env = process.env) {
  const work = unfinishedWork();
  const get = lazyProvider(env, work.add);
  return async (request, context = {}) => {
    const url = new URL(request.url);
    const body = request.method === 'GET' || request.method === 'HEAD' ? [] : [Buffer.from(await request.arrayBuffer())];
    const req = Readable.from(body);
    req.method = request.method;
    req.url = url.pathname + url.search;
    req.headers = Object.fromEntries([...request.headers].map(([k, v]) => [k.toLowerCase(), v]));
    req.socket = { remoteAddress: context.ip || null };
    const res = new CollectedResponse();
    try {
      await get().handle(req, res);
    } catch (err) {
      setupError(res, err);
    }
    await res.finished;
    if (context.waitUntil) context.waitUntil(work.done()); else await work.done();
    const headers = new Headers();
    for (const [k, v] of res.headers) for (const one of Array.isArray(v) ? v : [v]) headers.append(k, String(one));
    const empty = [204, 304].includes(res.statusCode) || request.method === 'HEAD';
    return new Response(empty ? null : Buffer.concat(res.chunks), { status: res.statusCode, headers });
  };
}

module.exports = { nodeHandler, webHandler, lazyProvider, restorePath };
