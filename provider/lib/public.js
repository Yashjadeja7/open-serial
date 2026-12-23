'use strict';
// What readers see: the files an author put online, at /@<name>/….
//
// They're made by other people and share an address with our sign-in, so every answer here, errors
// included, carries a policy that makes browsers treat it as a stranger: no scripts, no forms, no
// access to anything of ours. We never read or set a cookie here, and only serve kinds of files that
// can't run. A file only a later version has gets the same "not found" as one that doesn't exist.
const CSP = "sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
  + "media-src 'self'; font-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";
const ALWAYS = {
  'Content-Security-Policy': CSP,
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Referrer-Policy': 'no-referrer',
  'Access-Control-Allow-Origin': '*', // core 13.1.1
  'Access-Control-Expose-Headers': 'ETag, Last-Modified, Retry-After',
};

// The only kinds of files that can be put online (the types are core 13.1.2's and host/lib/static.mjs's).
const TYPES = {
  html: 'text/html; charset=utf-8', json: 'application/json; charset=utf-8', sig: 'application/json; charset=utf-8',
  md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8', css: 'text/css; charset=utf-8', xml: 'application/xml; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', opus: 'audio/ogg', woff2: 'font/woff2',
  zip: 'application/zip', epub: 'application/epub+zip', torrent: 'application/x-bittorrent',
};
const extension = (path) => (/[^/]\.([A-Za-z0-9]+)$/.exec(path) || [])[1];
const typeOf = (path) => { const e = String(extension(path)).toLowerCase(); return Object.hasOwn(TYPES, e) ? TYPES[e] : null; };
// Asked about again every time (an unchanged file costs one small "not modified"), so a novel file and
// its signature always arrive as a pair. Pictures and sound may be reused for a minute.
const CHECK_EACH_TIME = new Set(['html', 'json', 'sig', 'md', 'txt', 'xml']);

const isPublicPath = (path) => /^\/(?:@|%40)/i.test(path);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Recently read files, so a busy novel isn't fetched from the database for every reader.
function makeMemory(maxBytes) {
  const kept = new Map();
  let used = 0;
  return {
    get(key) {
      const hit = kept.get(key);
      if (hit) { kept.delete(key); kept.set(key, hit); } // most recently used goes last
      return hit;
    },
    set(key, bytes) {
      if (bytes.length > maxBytes / 4 || kept.has(key)) return;
      kept.set(key, bytes);
      used += bytes.length;
      for (const [k, b] of kept) { if (used <= maxBytes) break; kept.delete(k); used -= b.length; }
    },
  };
}

function makePublic(ctx) {
  const memory = makeMemory(32 * 1024 * 1024);

  function answer(res, status, headers, body) {
    res.statusCode = status;
    for (const [k, v] of Object.entries({ ...ALWAYS, ...headers })) res.setHeader(k, v);
    res.end(body);
  }

  // Our own words under someone else's address: a small page for people, JSON for apps.
  function say(req, res, status, error, title, text, headers = {}) {
    const people = /text\/html/.test(String(req.headers.accept || ''));
    const body = people
      ? `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:1.125rem/1.5 system-ui,sans-serif;max-width:32rem;margin:18vh auto;padding:0 1.25rem}h1{font-size:1.75rem;line-height:1.2}</style>
<h1>${esc(title)}</h1><p>${esc(text)}</p></html>`
      : JSON.stringify({ error, error_description: text });
    answer(res, status, { 'Content-Type': people ? TYPES.html : TYPES.json, 'Cache-Control': 'no-store', Vary: 'Accept', ...headers }, req.method === 'HEAD' ? undefined : body);
  }
  const notFound = (req, res) => say(req, res, 404, 'not_found', 'Nothing here', 'There is nothing at this address.');

  async function serve(req, res, url) {
    try {
      await find(req, res, url);
    } catch (err) {
      ctx.log('error', err);
      if (res.headersSent) res.destroy();
      else say(req, res, 500, 'server_error', 'Something went wrong', 'Something went wrong on our side. Please try again.');
    }
  }

  async function find(req, res, { pathname, search }) {
    if (req.method === 'OPTIONS') return answer(res, 204, { 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Headers': 'If-None-Match, Range', 'Access-Control-Max-Age': '86400' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return say(req, res, 405, 'method_not_allowed', 'Not possible here', 'These files can only be read.', { Allow: 'GET, HEAD' });
    const [, typed, rest] = /^\/(?:@|%40)([^/]*)(.*)$/i.exec(pathname);
    const name = typed.toLowerCase();
    if (!/^[a-z0-9-]{3,30}$/.test(name)) return notFound(req, res);
    const home = `/@${name}`;
    const moved = (to) => answer(res, 301, { Location: to + search, 'Cache-Control': 'public, max-age=60' });
    if (!rest || !pathname.startsWith(`${home}/`)) return moved(home + (rest || '/'));

    const [site, stopped] = await ctx.store.getMany([`site:${name}`, `stopped:${name}`]);
    if (stopped) return say(req, res, 451, 'stopped', 'This has been stopped', stopped.why);
    if (!site) return notFound(req, res);
    if (site.gone) return say(req, res, 410, 'gone', 'Taken down', 'The author has taken this down.');

    let path;
    try { path = rest.slice(1).split('/').map(decodeURIComponent); } catch { return notFound(req, res); }
    if (path.some((part) => part.includes('/') || part.includes('\\') || part.includes('\0'))) return notFound(req, res);
    path = path.join('/');
    const files = await ctx.publish.liveFiles(name, site);
    const hit = files.get(path === '' || path.endsWith('/') ? `${path}index.html` : path);
    if (!hit) return files.has(`${path}/index.html`) ? moved(`${home}${rest}/`) : notFound(req, res);
    await sendFile(req, res, hit);
    ctx.analytics.served(req, res, { name, site, files, path: hit.path, from: new URLSearchParams(search).get('from') });
  }

  async function sendFile(req, res, { path, owner, name, size }) {
    const etag = `"${name}"`; // the file's own fingerprint: the same bytes, the same tag
    const headers = {
      ETag: etag, 'Accept-Ranges': 'bytes',
      'Cache-Control': CHECK_EACH_TIME.has(extension(path).toLowerCase()) ? 'public, no-cache' : 'public, max-age=60',
    };
    const known = req.headers['if-none-match'];
    if (known !== undefined && String(known).split(',').some((t) => t.trim() === '*' || t.trim().replace(/^W\//, '') === etag)) return answer(res, 304, headers);
    const range = partOf(req, size, etag);
    if (range === 'outside') return answer(res, 416, { ...headers, 'Content-Range': `bytes */${size}` });
    Object.assign(headers, { 'Content-Type': typeOf(path), 'Content-Length': range ? range.end - range.start + 1 : size });
    if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
    if (req.method === 'HEAD') return answer(res, range ? 206 : 200, headers);
    const key = `${owner}:${name}`;
    let bytes = memory.get(key);
    if (!bytes) {
      bytes = await ctx.files.read(owner, name);
      if (!bytes) throw new Error(`a published file is missing: ${name}`);
      memory.set(key, bytes);
    }
    answer(res, range ? 206 : 200, headers, range ? bytes.subarray(range.start, range.end + 1) : bytes);
  }

  return { serve };
}

// One part of a file ("bytes=0-499", "bytes=500-", "bytes=-500"), which audio players ask for.
// Anything fancier gets the whole file.
function partOf(req, size, etag) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
  if (!m || (!m[1] && !m[2]) || (req.headers['if-range'] && req.headers['if-range'] !== etag)) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start >= size || start > end ? 'outside' : { start, end };
}

module.exports = { makePublic, isPublicPath, typeOf, CSP };
