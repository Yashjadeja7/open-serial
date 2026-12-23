// Entry points for hosts that run the host as functions instead of one long-running server
// (Vercel, Netlify). Settings come from environment variables; each function copy builds the host
// once and keeps it while it stays warm. Everything shared (codes, sessions, rate limits, sales,
// links) is in the store, which must be Redis REST on these hosts: their disks are read-only and
// every copy has its own memory.
import fs from 'node:fs';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { configFromEnv } from './config.mjs';
import { createHost } from './host.mjs';

// The folder the site's files are in: OPEN_SERIAL_BASE, else the first candidate that has them.
export function pickBase(candidates, env = process.env) {
  if (env.OPEN_SERIAL_BASE) return path.resolve(env.OPEN_SERIAL_BASE);
  const want = env.OPEN_SERIAL_CONFIG_FILE || env.OPEN_SERIAL_PUBLIC || 'site';
  for (const c of candidates.filter(Boolean)) if (fs.existsSync(path.resolve(c, want))) return path.resolve(c);
  return process.cwd();
}

export function lazyHost({ env = process.env, baseDir = process.cwd(), options = {} } = {}) {
  let pending = null;
  return () => {
    if (!pending) {
      pending = (async () => {
        const config = configFromEnv(env, baseDir);
        // Vercel's edge network sets X-Forwarded-For/-Proto/-Host itself (readers can't fake them).
        if (env.VERCEL) config.trustProxy = true;
        const s = config.store || {};
        const redis = s.type === 'redis' || ((s.url || env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL) && (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || env[s.token_env || '']));
        if (!redis && !env.OPEN_SERIAL_ALLOW_FILE_STORE) {
          throw new Error('Function hosts keep nothing between requests: connect a Redis REST store (KV_REST_API_URL and KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN).');
        }
        return createHost({ config, env, ...options });
      })();
      // A failed start is tried again on the next request (a missing variable may have been added).
      pending.catch(() => {
        pending = null;
      });
    }
    return pending;
  };
}

function setupError(res, err) {
  console.error('[host] not set up:', err.message);
  res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(`The novel host is not set up yet: ${err.message}\nSee host/README.md, "Host it anywhere".\n`);
}

// Vercel sends a rewritten request as /api/host?__path=/original/path&…: put the original back.
export function restorePath(req, fnPath = '/api/host') {
  const u = new URL(req.url || '/', 'http://x');
  if ((u.pathname === fnPath || u.pathname === fnPath + '.mjs') && u.searchParams.has('__path')) {
    const original = u.searchParams.get('__path');
    u.searchParams.delete('__path');
    const rest = u.searchParams.toString();
    req.url = `${original.startsWith('/') ? original : `/${original}`}${rest ? `?${rest}` : ''}`;
  }
}

// (req, res) with Node's request and response: Vercel, or any Node host that wants a function.
export function nodeHandler(opts = {}) {
  const get = lazyHost(opts);
  return async (req, res) => {
    let host;
    try {
      host = await get();
    } catch (err) {
      return setupError(res, err);
    }
    restorePath(req);
    // A function may be stopped the moment its answer ends, so the end waits for the host's last
    // bit of work (counting an opened chapter). A longer file that is still being sent ends by itself.
    const end = res.end;
    let held = null;
    res.end = (...args) => {
      held = held || args;
      return res;
    };
    try {
      await host.handle(req, res);
    } finally {
      res.end = end;
      if (held) res.end(...held);
    }
  };
}

// A response that collects what the handler writes (it is a stream, so files can be piped into it).
export class CollectedResponse extends Writable {
  constructor() {
    super();
    this.statusCode = 200;
    this.headers = new Map();
    this.chunks = [];
    this.headersSent = false;
    this.done = new Promise((resolve) => {
      this.on('finish', resolve);
      this.on('close', resolve);
      this.on('error', resolve);
    });
  }
  setHeader(name, value) {
    this.headers.set(name.toLowerCase(), value);
  }
  getHeader(name) {
    return this.headers.get(name.toLowerCase());
  }
  removeHeader(name) {
    this.headers.delete(name.toLowerCase());
  }
  writeHead(status, headers = {}) {
    this.statusCode = status;
    for (const [k, v] of Object.entries(headers)) this.setHeader(k, v);
    this.headersSent = true;
    return this;
  }
  _write(chunk, encoding, callback) {
    this.headersSent = true;
    this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    callback();
  }
  body() {
    return Buffer.concat(this.chunks);
  }
}

// A Node-style request from a web Request (the body is read first: requests here are small).
export async function nodeRequestFrom(request, { ip } = {}) {
  const url = new URL(request.url);
  const body = request.method === 'GET' || request.method === 'HEAD' ? Buffer.alloc(0) : Buffer.from(await request.arrayBuffer());
  const req = Readable.from(body.length ? [body] : []);
  req.method = request.method;
  req.url = url.pathname + url.search;
  req.headers = {};
  for (const [k, v] of request.headers) req.headers[k.toLowerCase()] = v;
  if (!req.headers.host) req.headers.host = url.host;
  req.socket = { encrypted: url.protocol === 'https:', remoteAddress: ip || '' };
  return req;
}

export function webResponseFrom(res, method) {
  const headers = new Headers();
  for (const [k, v] of res.headers) {
    if (Array.isArray(v)) for (const one of v) headers.append(k, String(one));
    else if (v !== undefined) headers.set(k, String(v));
  }
  const noBody = method === 'HEAD' || res.statusCode === 204 || res.statusCode === 304;
  return new Response(noBody ? null : res.body(), { status: res.statusCode, headers });
}

// (request, context) => Response with the web's Request and Response: Netlify Functions and other
// hosts that speak the Fetch API in Node. context.ip (Netlify) is used for rate limits.
export function webHandler(opts = {}) {
  const get = lazyHost(opts);
  return async (request, context = {}) => {
    const req = await nodeRequestFrom(request, { ip: context.ip });
    const res = new CollectedResponse();
    let host;
    try {
      host = await get();
    } catch (err) {
      setupError(res, err);
      return webResponseFrom(res, req.method);
    }
    await host.handle(req, res);
    await res.done;
    return webResponseFrom(res, req.method);
  };
}
