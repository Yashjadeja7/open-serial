#!/usr/bin/env node
'use strict';
// The example novels on your own computer, for trying out an app:  npm run examples
// Serves examples/ the way a good web host does (core 13.1): web apps let in, right types, ETag.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..', 'examples');
const PORT = Number(process.env.PORT || 5544);
const TYPES = { '.json': 'application/json', '.sig': 'application/json', '.md': 'text/markdown; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.html': 'text/html; charset=utf-8' };

const server = http.createServer((req, res) => {
  const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'ETag', 'Cache-Control': 'no-cache' };
  if (req.method === 'OPTIONS') return res.writeHead(204, { ...headers, 'Access-Control-Allow-Headers': '*' }).end();
  const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404, headers).end('Not here');
  const bytes = fs.readFileSync(file);
  const etag = `"${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16)}"`;
  if (req.headers['if-none-match'] === etag) return res.writeHead(304, { ...headers, ETag: etag }).end();
  res.writeHead(200, { ...headers, ETag: etag, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(req.method === 'HEAD' ? undefined : bytes);
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log('Open one of these in your app (Ctrl+C to stop):\n');
    for (const n of ['smallest', 'the-salt-lantern']) console.log(`  http://localhost:${PORT}/${n}/novel.json`);
    console.log(`\nOr in the smallest reader:\n\n  node examples/smallest/reader.mjs http://localhost:${PORT}/the-salt-lantern/novel.json`);
  });
}
module.exports = { server };
