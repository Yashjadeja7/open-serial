// Small HTTP helpers shared by every part of the host.
import crypto from 'node:crypto';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'ETag, Last-Modified, Retry-After',
};

// For API addresses that apps call from web pages (token address, comments, admin).
export const CORS_API = {
  ...CORS,
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-None-Match',
  'Access-Control-Max-Age': '600',
};

export class HttpError extends Error {
  constructor(status, error, description, extra = {}) {
    super(description || error);
    this.status = status;
    this.error = error;
    this.description = description;
    this.extra = extra;
  }
}

export function sendJson(res, status, body, headers = {}) {
  const bytes = Buffer.from(JSON.stringify(body, null, 1) + '\n', 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': bytes.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(res.req && res.req.method === 'HEAD' ? undefined : bytes);
}

// JSON with an ETag, answering "has it changed?" requests with 304 (core 12.3.1a).
export function sendJsonCached(req, res, body, headers = {}) {
  const bytes = Buffer.from(JSON.stringify(body, null, 1) + '\n', 'utf8');
  const etag = `"${crypto.createHash('sha256').update(bytes).digest('base64url').slice(0, 27)}"`;
  const base = { ETag: etag, 'X-Content-Type-Options': 'nosniff', ...headers };
  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, base);
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.length, ...base });
  res.end(req.method === 'HEAD' ? undefined : bytes);
}

export function sendError(res, err, headers = {}) {
  const status = err.status || 500;
  const body = { error: err.error || 'server_error' };
  if (err.description) body.error_description = err.description;
  Object.assign(body, err.extra || {});
  const extra = { ...headers };
  if (status === 429 && err.retryAfter) extra['Retry-After'] = String(err.retryAfter);
  sendJson(res, status, body, extra);
}

export function redirect(res, status, location, headers = {}) {
  res.writeHead(status, { Location: location, 'Cache-Control': 'no-store', 'Content-Length': 0, ...headers });
  res.end();
}

// If-None-Match: a list of ETags, or "*". Weak comparison (W/ prefixes ignored), as RFC 9110 asks for GET.
export function etagMatches(header, etag) {
  if (!header) return false;
  if (header.trim() === '*') return true;
  const strip = (t) => t.trim().replace(/^W\//, '');
  return header.split(',').some((t) => strip(t) === strip(etag));
}

// Read a request body, refusing anything larger than `limit` bytes.
export function readBody(req, limit = 64 * 1024) {
  // Some function hosts hand over the body already read.
  if (Buffer.isBuffer(req.rawBody)) {
    if (req.rawBody.length > limit) return Promise.reject(new HttpError(413, 'too_large', 'The request is too large.'));
    return Promise.resolve(req.rawBody);
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'too_large', 'The request is too large.'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// A form (application/x-www-form-urlencoded) or JSON body, as a plain object of strings and values.
export async function readFields(req, limit) {
  const bytes = await readBody(req, limit);
  const type = String(req.headers['content-type'] || '').toLowerCase();
  const text = bytes.toString('utf8');
  if (type.startsWith('application/json')) {
    try {
      const v = JSON.parse(text || '{}');
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
      return v;
    } catch {
      throw new HttpError(400, 'invalid_request', 'The body is not a JSON object.');
    }
  }
  if (type.startsWith('application/x-www-form-urlencoded') || !type) {
    const out = {};
    for (const [k, v] of new URLSearchParams(text)) out[k] = v;
    return out;
  }
  throw new HttpError(415, 'unsupported_media_type', 'Send JSON or a form.');
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function cookie(name, value, { maxAge, secure, httpOnly = true, sameSite = 'Lax', path = '/' } = {}) {
  let c = `${name}=${encodeURIComponent(value)}; Path=${path}; SameSite=${sameSite}`;
  if (httpOnly) c += '; HttpOnly';
  if (secure) c += '; Secure';
  if (maxAge !== undefined) c += `; Max-Age=${Math.floor(maxAge)}`;
  return c;
}

export function addHeader(res, name, value) {
  const old = res.getHeader(name);
  res.setHeader(name, old ? [].concat(old, value) : value);
}

// The reader's address, for rate limits. Behind a reverse proxy, trust its X-Forwarded-For only
// when the host is configured to (otherwise anyone could pretend to be anyone).
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xff) return xff;
  }
  return req.socket.remoteAddress || 'unknown';
}

export const bearer = (req) => {
  const m = /^Bearer\s+([A-Za-z0-9\-._~+/]+=*)\s*$/i.exec(String(req.headers.authorization || ''));
  return m ? m[1] : null;
};
