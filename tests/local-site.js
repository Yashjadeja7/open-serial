'use strict';
// A tiny web host on this computer, for tests that need a real address.
const http = require('http');

const TYPES = { json: 'application/json; charset=utf-8', sig: 'application/json; charset=utf-8', md: 'text/markdown; charset=utf-8', html: 'text/html; charset=utf-8', svg: 'image/svg+xml' };
const HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag, Last-Modified, Retry-After' };

// files: (origin) => { '/novel.json': text or bytes }. change(req, answer) may alter { status, headers, body } first.
async function localSite(files, change = () => {}) {
  let all = {};
  const server = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const body = all[path] ?? all[`${path}index.html`];
    const etag = body === undefined ? null : `"${Buffer.byteLength(body)}-${require('crypto').createHash('sha256').update(body).digest('hex').slice(0, 12)}"`;
    const answer = body === undefined ? { status: 404, headers: { ...HEADERS }, body: 'not found' }
      : { status: req.headers['if-none-match'] === etag ? 304 : 200, headers: { ...HEADERS, ETag: etag, 'Content-Type': TYPES[(all[path] === undefined ? 'html' : path.split('.').pop())] || 'application/octet-stream' }, body };
    change(req, answer);
    res.writeHead(answer.status, answer.headers);
    res.end(answer.status === 304 ? undefined : answer.body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://localhost:${server.address().port}`;
  all = files(origin);
  return { origin, files: all, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}

module.exports = { localSite };
