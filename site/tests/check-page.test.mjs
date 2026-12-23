// "Check my novel" (/check/) runs the repository's own checker in a browser, with stand-ins for Ajv and for
// Node's crypto. Do the stand-ins give the same answers as the real ones?
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkBundle } from '../lib/check-bundle.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const real = require(path.join(ROOT, 'tools/lib/schemas.js'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
fs.writeFileSync(path.join(dir, 'checker.mjs'), checkBundle(ROOT));
const { checkAddress, inside } = await import(pathToFileURL(path.join(dir, 'checker.mjs')));

const examples = fs.readdirSync(path.join(ROOT, 'examples'), { recursive: true }).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', f), 'utf8'))]);
const kindOf = (f, d) => d.kind || (/publish-status/.test(f) ? 'publish-status' : null);

test('fingerprints and seals: the same answers as Node', () => {
  const mine = inside('crypto');
  for (const n of [0, 1, 55, 56, 63, 64, 65, 111, 112, 127, 128, 129, 5000]) {
    const bytes = crypto.createHash('shake256', { outputLength: n || 1 }).update(String(n)).digest().subarray(0, n);
    for (const name of ['sha256', 'sha512']) assert.equal(Buffer.from(mine[name](bytes)).toString('hex'), crypto.createHash(name).update(bytes).digest('hex'), `${name} of ${n} bytes`);
  }
  for (let i = 0; i < 12; i++) {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const key = new Uint8Array(publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
    const message = Buffer.from('chapter '.repeat(i * 9));
    const seal = new Uint8Array(crypto.sign(null, message, privateKey));
    assert.equal(mine.ed25519(message, seal, key), true);
    assert.equal(mine.ed25519(Buffer.from(`${message}!`), seal, key), false);
    for (const at of [0, 31, 32, 63]) { const other = Uint8Array.from(seal); other[at] ^= 1; assert.equal(mine.ed25519(message, other, key), false); }
  }
});

test('the schemas: every example, and thousands of damaged ones, get the same verdict as from Ajv', () => {
  const mine = inside('tools/lib/schemas.js');
  let bad = 0; let all = 0;
  const same = (data, kind, what) => {
    const a = real.validate(data, kind); const b = mine.validate(data, kind);
    assert.equal(b.length === 0, a.length === 0, `${what}\n  real: ${a.join('; ') || 'fine'}\n  page: ${b.join('; ') || 'fine'}`);
    all++; if (a.length) bad++;
  };
  const junk = [null, 5, -1, 1.5, '', 'x', 'http://x', 'https://x.example/a b', '2026-13-40', '2026-11-01T18:00:00Z', true, [], {}, ['a', 'a']];
  for (const [f, data] of examples) {
    const kind = kindOf(f, data);
    if (!kind) continue;
    same(data, kind, f);
    const spots = [];
    const walk = (v, at) => { if (v && typeof v === 'object') for (const k of Object.keys(v)) { spots.push([...at, k]); walk(v[k], [...at, k]); } };
    walk(data, []);
    for (const at of spots.slice(0, 150)) {
      const change = (how) => { const d = structuredClone(data); let o = d; for (const k of at.slice(0, -1)) o = o[k]; how(o, at.at(-1)); return d; };
      same(change((o, k) => { if (Array.isArray(o)) o.splice(k, 1); else delete o[k]; }), kind, `${f} without ${at.join('.')}`);
      const j = junk[(spots.indexOf(at) * 7 + f.length) % junk.length];
      if (at.at(-1) !== 'kind') same(change((o, k) => { o[k] = j; }), kind, `${f} with ${at.join('.')} = ${JSON.stringify(j)}`);
    }
  }
  assert.ok(all > 1000 && bad > 300, `${bad} of ${all} were damaged`);
});

test('a whole novel on a real server: the page and the command line say the same', async (t) => {
  const { checkAddress: command } = require(path.join(ROOT, 'tools/check-address.js'));
  const from = path.join(ROOT, 'examples/smallest');
  const server = http.createServer((req, res) => {
    const f = path.join(from, path.basename(req.url));
    if (!fs.existsSync(f)) { res.writeHead(404, { 'access-control-allow-origin': '*' }); return res.end(); }
    const text = fs.readFileSync(f, 'utf8').replaceAll('https://my-novel.example', `http://localhost:${server.address().port}`);
    res.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': f.endsWith('.md') ? 'text/markdown; charset=utf-8' : 'application/json' });
    return res.end(text);
  });
  await new Promise((done) => { server.listen(0, done); });
  t.after(() => { server.close(); server.closeAllConnections(); });
  for (const file of ['novel.json', 'missing.json', '1.md']) {
    const address = `http://localhost:${server.address().port}/${file}`;
    const a = await command(address); const b = await checkAddress(address);
    assert.deepEqual(b, a, file);
    assert.equal(a.ok, file === 'novel.json');
  }
});
