'use strict';
// Small helpers for Node's request and response objects. Nothing here depends on how the server
// was started, so the same handler runs under http.createServer, Vercel, Netlify or Docker.

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

// Reads the request body, refusing anything larger than `max` bytes.
async function readBody(req, max) {
  const declared = Number(req.headers['content-length']);
  if (declared > max) throw new HttpError(413, 'too_large', `The body is larger than ${max} bytes`);
  // Some platforms read the body before calling us.
  if (req.readableEnded && req.rawBody !== undefined) return Buffer.from(req.rawBody);
  if (req.readableEnded && req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body) || typeof req.body === 'string') return Buffer.from(req.body);
    // …and some have already taken it apart (Vercel's helpers do, for JSON and forms).
    return Buffer.from(/json/i.test(String(req.headers['content-type'])) ? JSON.stringify(req.body) : new URLSearchParams(req.body).toString());
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, 'too_large', `The body is larger than ${max} bytes`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, max) {
  const buf = await readBody(req, max);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid_json', 'The body is not valid JSON');
  }
}

// Form posts (HTML forms and the OAuth token endpoint). JSON is accepted too.
async function readForm(req, max = 64 * 1024) {
  const buf = await readBody(req, max);
  const type = String(req.headers['content-type'] || '');
  if (/json/i.test(type)) {
    try {
      const o = JSON.parse(buf.toString('utf8'));
      return Object.fromEntries(Object.entries(o || {}).filter(([, v]) => typeof v === 'string'));
    } catch {
      throw new HttpError(400, 'invalid_request', 'The body is not valid JSON');
    }
  }
  const out = Object.create(null);
  for (const [k, v] of new URLSearchParams(buf.toString('utf8'))) if (!(k in out)) out[k] = v;
  return out;
}

function parseCookies(req) {
  const out = Object.create(null);
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      const k = part.slice(0, i).trim();
      if (!(k in out)) out[k] = part.slice(i + 1).trim();
    }
  }
  return out;
}

function addCookie(res, name, value, { maxAge, secure, sameSite = 'Lax' } = {}) {
  const parts = [`${name}=${value}`, 'Path=/', 'HttpOnly', `SameSite=${sameSite}`];
  if (secure) parts.push('Secure');
  if (maxAge !== undefined) parts.push(`Max-Age=${maxAge}`);
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : prev ? [prev] : []), parts.join('; ')]);
}

// If-Match and If-None-Match: the tags without their quotes, or null if the header isn't there. A
// `W/` in front is dropped: we never send weak tags, so it was added on the way (hosts that compress
// answers do that) and still names the same version.
function parseTags(value) {
  if (value === undefined) return null;
  return String(value).split(',').map((s) => s.trim().replace(/^W\//, '').replace(/^"([^"]*)"$/, '$1')).filter(Boolean);
}

// The visitor's address, for rate limits. Behind a proxy, only trust X-Forwarded-For when told to.
function clientIp(req, trustProxy) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (trustProxy === 'first' && (req.headers['x-real-ip'] || xff.length)) return String(req.headers['x-real-ip'] || xff[0]);
  if (trustProxy === true && xff.length) return xff[xff.length - 1];
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

const API_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'ETag, Location, Retry-After, WWW-Authenticate',
};

function send(res, status, body, headers = {}) {
  if (res.headersSent) return;
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) if (v !== undefined) res.setHeader(k, v);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // same-origin, not no-referrer: nothing is sent to other sites, and our own form posts still carry
  // our Origin (under no-referrer, browsers send `Origin: null` even for same-origin posts).
  res.setHeader('Referrer-Policy', 'same-origin');
  res.end(body === undefined || body === null ? undefined : body);
}

function sendJson(res, status, data, headers = {}) {
  send(res, status, JSON.stringify(data), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...API_CORS, ...headers });
}

// Pages: no scripts (but for one short one, named by its fingerprint: the Copy button), styles only
// from our own stylesheet, never inside a frame.
function sendHtml(res, status, html, { formAction = [], script = null, headers = {} } = {}) {
  const csp = [
    "default-src 'none'", ...(script ? [`script-src '${script}'`] : []), "style-src 'self'", "img-src 'self'",
    `form-action 'self'${formAction.map((s) => ` ${s}`).join('')}`, "frame-ancestors 'none'", "base-uri 'none'",
  ].join('; ');
  send(res, status, html, {
    'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': csp,
    'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', ...headers,
  });
}

function redirect(res, location, status = 303, headers = {}) {
  send(res, status, undefined, { Location: location, 'Cache-Control': 'no-store', ...headers });
}

module.exports = { HttpError, readBody, readJson, readForm, parseCookies, addCookie, clientIp, parseTags, send, sendJson, sendHtml, redirect, API_CORS };
