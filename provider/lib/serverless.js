'use strict';
// Entry points for hosts that run the provider as functions instead of a long-lived server.
// Settings come from environment variables only; each function instance builds the provider once
// and keeps it while it stays warm. All shared state is in the store (Redis REST on these hosts).
const { Readable } = require('stream');
const { loadConfig } = require('./config');
const { createProvider } = require('./app');

function lazyProvider(env = process.env) {
  let provider = null;
  let failure = null;
  return () => {
    if (provider) return provider;
    if (failure) throw failure;
    try {
      const cfg = loadConfig({ env });
      if (cfg.store.type !== 'redis' && !env.OPENSERIAL_ALLOW_FILE_STORE) {
        throw new Error('Function hosts keep nothing between requests: connect a Redis REST store (KV_REST_API_URL and KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)');
      }
      provider = createProvider(cfg, { log: (level, err) => console.error(`[${level}]`, err) }); // eslint-disable-line no-console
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
  res.end(`The provider is not set up yet: ${err.message}\nSee provider/README.md, "Host it anywhere".\n`);
}

// Vercel sends a rewritten request to /api/provider?__path=/original/path&…: put the original back.
function restorePath(req) {
  const u = new URL(req.url || '/', 'http://x');
  if (u.pathname.startsWith('/api/provider') && u.searchParams.has('__path')) {
    const original = u.searchParams.get('__path');
    u.searchParams.delete('__path');
    const rest = u.searchParams.toString();
    req.url = `${original.startsWith('/') ? original : `/${original}`}${rest ? `?${rest}` : ''}`;
  }
}

// (req, res) with Node's request and response: Vercel, or any Node host that wants a function.
function nodeHandler(env = process.env) {
  const get = lazyProvider(env);
  return async (req, res) => {
    let provider;
    try { provider = get(); } catch (err) { return setupError(res, err); }
    restorePath(req);
    return provider.handle(req, res);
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
  const get = lazyProvider(env);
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
    const headers = new Headers();
    for (const [k, v] of res.headers) for (const one of Array.isArray(v) ? v : [v]) headers.append(k, String(one));
    const empty = [204, 304].includes(res.statusCode) || request.method === 'HEAD';
    return new Response(empty ? null : Buffer.concat(res.chunks), { status: res.statusCode, headers });
  };
}

module.exports = { nodeHandler, webHandler, lazyProvider, restorePath };
