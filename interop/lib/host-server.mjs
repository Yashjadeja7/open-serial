// A pretend web host for end-to-end tests.
//   /sites/<host>/<path>   files from the author app's export folder (one folder per web address)
//   /dev-sites             { hosts: [...] }, which the reader app reads to know the pretend hosts
//   /                      the reader app itself (when appDir is given), for browser tests
// Faults can be switched on per host: setStatus('vell.example', 503), redirect(from, to).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.sig': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.zip': 'application/zip',
  '.torrent': 'application/x-bittorrent',
};

export async function startHostServer({ exportDir, appDir = null, port = 0 }) {
  const status = new Map(); // host -> forced status code
  const redirects = new Map(); // "/sites/host/path" -> "/sites/host2/path2"
  const log = [];

  const hosts = () => (fs.existsSync(exportDir) ? fs.readdirSync(exportDir).filter((n) => fs.statSync(path.join(exportDir, n)).isDirectory()) : []);

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const p = decodeURIComponent(url.pathname);
    log.push(p);
    // Close each connection after replying: slow publishes between requests must not leave stale
    // keep-alive sockets that make the next download fail by accident.
    res.setHeader('Connection', 'close');
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag, Last-Modified, Retry-After' };
    if (p === '/dev-sites') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify({ hosts: hosts() }));
    }
    const m = /^\/sites\/([^/]+)(\/.*)?$/.exec(p);
    if (m) {
      const host = m[1];
      if (redirects.has(p)) {
        res.writeHead(301, { Location: redirects.get(p), ...cors });
        return res.end();
      }
      if (status.has(host)) {
        const code = status.get(host);
        res.writeHead(code, { ...cors, ...(code === 503 || code === 429 ? { 'Retry-After': '120' } : {}) });
        return res.end();
      }
      let rel = m[2] || '/';
      if (rel.endsWith('/')) rel += 'index.html';
      const file = path.join(exportDir, host, ...rel.split('/'));
      if (!file.startsWith(path.join(exportDir, host)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        res.writeHead(404, cors);
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', ...cors });
      return fs.createReadStream(file).pipe(res);
    }
    if (appDir) {
      let rel = p === '/' ? '/index.html' : p;
      const file = path.join(appDir, ...rel.split('/'));
      if (file.startsWith(appDir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        return fs.createReadStream(file).pipe(res);
      }
    }
    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    hosts,
    log,
    setStatus: (host, code) => (code ? status.set(host, code) : status.delete(host)),
    redirect: (fromAddress, toAddress) => {
      const a = new URL(fromAddress), b = new URL(toAddress);
      redirects.set(`/sites/${a.host}${a.pathname}`, `${base}/sites/${b.host}${b.pathname}`);
    },
    close: () => new Promise((r) => server.close(r)),
  };
}
