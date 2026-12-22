// Serving an author's public files (core §13.1): the export folder the author app writes, one
// folder per web address.
//
// - content types from core 13.1.2 (chapters as text/markdown, JSON as application/json)
// - ETag (a fingerprint of the bytes, so re-exporting identical files changes nothing) and
//   Last-Modified, answering "has it changed?" with 304 (core 12.3.1a)
// - Access-Control-Allow-Origin: * and the expose header on every file (core 13.1.1)
// - HEAD and byte ranges (for audio)
// - never dotfiles (the author app's export marker, editor backups), never outside the folder,
//   not even through symbolic links
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CORS, etagMatches } from './http.mjs';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.sig': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.zip': 'application/zip',
  '.torrent': 'application/x-bittorrent',
  '.woff2': 'font/woff2',
};

const REVALIDATE = new Set(['.html', '.json', '.sig', '.md', '.txt', '.xml']);

// Turn a request path into a file inside `root`, or null. Rejects dotfiles, "..", backslashes,
// encoded slashes and NUL, then checks the real location (symbolic links can't lead outside).
export function resolveInside(root, urlPath) {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/')) return null;
  const segments = [];
  for (const raw of urlPath.split('/').slice(1)) {
    let seg;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (seg === '') continue;
    if (seg.startsWith('.') || seg.includes('/') || seg.includes('\\') || seg.includes('\0')) return null;
    segments.push(seg);
  }
  const file = path.join(root, ...segments);
  let real, realRoot;
  try {
    realRoot = fs.realpathSync(root);
    real = fs.realpathSync(file);
  } catch {
    return { file, missing: true, segments };
  }
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return null;
  return { file: real, segments };
}

// Fingerprints of file contents, remembered until the file changes.
const etags = new Map();
export function etagOf(file, st) {
  const key = `${st.ino}:${st.size}:${st.mtimeMs}`;
  const known = etags.get(file);
  if (known && known.key === key) return known.etag;
  let etag;
  if (st.size <= 16 * 1024 * 1024) etag = `"${crypto.createHash('sha256').update(fs.readFileSync(file)).digest('base64url').slice(0, 27)}"`;
  else etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
  if (etags.size > 20000) etags.clear();
  etags.set(file, { key, etag });
  return etag;
}

function notModified(req, etag, mtime) {
  if (req.headers['if-none-match'] !== undefined) return etagMatches(req.headers['if-none-match'], etag);
  const ims = Date.parse(req.headers['if-modified-since'] || '');
  return !Number.isNaN(ims) && Math.floor(mtime / 1000) * 1000 <= ims;
}

// Send one file. opts.headers are added (CORS by default); opts.cache overrides Cache-Control.
export function sendFile(req, res, file, { headers = CORS, cache, type } = {}) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  const ext = path.extname(file).toLowerCase();
  const etag = etagOf(file, st);
  const base = {
    ...headers,
    ETag: etag,
    'Last-Modified': new Date(st.mtimeMs).toUTCString(),
    'Cache-Control': cache || (REVALIDATE.has(ext) ? 'public, no-cache' : 'public, max-age=3600'),
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  };
  // A picture opened on its own must not be able to run scripts (an SVG can contain them).
  if (ext === '.svg') base['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  if (notModified(req, etag, st.mtimeMs)) {
    res.writeHead(304, base);
    res.end();
    return true;
  }
  const contentType = type || TYPES[ext] || 'application/octet-stream';
  const range = parseRange(req.headers.range, st.size, req.headers['if-range'], etag);
  if (range === 'unsatisfiable') {
    res.writeHead(416, { ...base, 'Content-Range': `bytes */${st.size}` });
    res.end();
    return true;
  }
  if (range) {
    res.writeHead(206, { ...base, 'Content-Type': contentType, 'Content-Length': range.end - range.start + 1, 'Content-Range': `bytes ${range.start}-${range.end}/${st.size}` });
    if (req.method === 'HEAD') res.end();
    else fs.createReadStream(file, { start: range.start, end: range.end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...base, 'Content-Type': contentType, 'Content-Length': st.size });
  if (req.method === 'HEAD') res.end();
  else fs.createReadStream(file).pipe(res);
  return true;
}

// One byte range ("bytes=0-499", "bytes=500-", "bytes=-500"); anything fancier gets the whole file.
function parseRange(header, size, ifRange, etag) {
  if (!header) return null;
  if (ifRange && ifRange !== etag) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header).trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start, end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (start >= size || start > end) return 'unsatisfiable';
  return { start, end };
}

// A site's public files, with its "gone" and "moved" rules (core §13.2–13.3).
// Returns true if it answered, false if nothing is there (the caller sends 404).
export function serveSite(req, res, site, urlPath, { basePath = '' } = {}) {
  for (const m of site.moved) {
    if (urlPath === m.from || (m.from.endsWith('/') && urlPath.startsWith(m.from))) {
      const target = m.from.endsWith('/') && m.to.endsWith('/') ? m.to + urlPath.slice(m.from.length) : m.to;
      res.writeHead(301, { ...CORS, Location: target, 'Cache-Control': 'public, max-age=3600', 'Content-Length': 0 });
      res.end();
      return true;
    }
  }
  for (const g of site.gone) {
    if (urlPath === g || (g.endsWith('/') && urlPath.startsWith(g))) {
      res.writeHead(410, { ...CORS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      res.end(req.method === 'HEAD' ? undefined : 'This has been taken down.\n');
      return true;
    }
  }
  const found = resolveInside(site.public, urlPath);
  if (!found || found.missing) return false;
  let st;
  try {
    st = fs.statSync(found.file);
  } catch {
    return false;
  }
  if (st.isDirectory()) {
    if (!urlPath.endsWith('/')) {
      res.writeHead(301, { ...CORS, Location: basePath + urlPath + '/', 'Content-Length': 0 });
      res.end();
      return true;
    }
    const index = resolveInside(site.public, urlPath + 'index.html');
    return Boolean(index && !index.missing) && sendFile(req, res, index.file);
  }
  return sendFile(req, res, found.file);
}
