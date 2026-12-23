'use strict';
// What tools/lib/integrity.js needs from Node's crypto, for the "Check my novel" page: SHA-256, and checking
// (never making) Ed25519 signatures. Public files and public keys only, so timing doesn't matter here.
// site/tests/check-page.test.mjs compares every answer with Node's own.
const big = (bytes) => { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); return n; };
const primes = (count) => { const out = []; for (let n = 2; out.length < count; n++) if (out.every((p) => n % p)) out.push(n); return out; };
// The constants of SHA-2: the first bits after the point of the square and cube roots of the first primes.
function root(value, k, bits) { // floor(value^(1/k) * 2^bits), without the whole part
  const v = value << BigInt(k * bits);
  let lo = 0n; let hi = 1n << BigInt(bits + 12);
  while (lo < hi) { const mid = (lo + hi + 1n) >> 1n; if (mid ** BigInt(k) <= v) lo = mid; else hi = mid - 1n; }
  return lo & ((1n << BigInt(bits)) - 1n);
}
const K256 = primes(64).map((p) => Number(root(BigInt(p), 3, 32)));
const H256 = primes(8).map((p) => Number(root(BigInt(p), 2, 32)));
const K512 = primes(80).map((p) => root(BigInt(p), 3, 64));
const H512 = primes(8).map((p) => root(BigInt(p), 2, 64));

function padded(bytes, block) {
  const size = Math.ceil((bytes.length + 1 + block / 8) / block) * block;
  const out = new Uint8Array(size);
  out.set(bytes); out[bytes.length] = 0x80;
  new DataView(out.buffer).setBigUint64(size - 8, BigInt(bytes.length) * 8n);
  return out;
}

function sha256(bytes) {
  const data = padded(bytes, 64); const view = new DataView(data.buffer);
  const h = Int32Array.from(H256); const w = new Int32Array(64);
  const r = (x, n) => (x >>> n) | (x << (32 - n));
  for (let at = 0; at < data.length; at += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getInt32(at + i * 4);
    for (let i = 16; i < 64; i++) w[i] = (w[i - 16] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 7] + (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) | 0;
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (x + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      x = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, x].forEach((v, i) => { h[i] = (h[i] + v) | 0; });
  }
  const out = new Uint8Array(32); const o = new DataView(out.buffer);
  h.forEach((v, i) => o.setInt32(i * 4, v));
  return out;
}

function sha512(bytes) {
  const data = padded(bytes, 128); const view = new DataView(data.buffer);
  const M = (1n << 64n) - 1n; const r = (x, n) => ((x >> n) | (x << (64n - n))) & M;
  const h = [...H512]; const w = [];
  for (let at = 0; at < data.length; at += 128) {
    for (let i = 0; i < 16; i++) w[i] = view.getBigUint64(at + i * 8);
    for (let i = 16; i < 80; i++) w[i] = (w[i - 16] + (r(w[i - 15], 1n) ^ r(w[i - 15], 8n) ^ (w[i - 15] >> 7n)) + w[i - 7] + (r(w[i - 2], 19n) ^ r(w[i - 2], 61n) ^ (w[i - 2] >> 6n))) & M;
    let [a, b, c, d, e, f, g, x] = h;
    for (let i = 0; i < 80; i++) {
      const t1 = (x + (r(e, 14n) ^ r(e, 18n) ^ r(e, 41n)) + ((e & f) ^ (~e & M & g)) + K512[i] + w[i]) & M;
      const t2 = ((r(a, 28n) ^ r(a, 34n) ^ r(a, 39n)) + ((a & b) ^ (a & c) ^ (b & c))) & M;
      x = g; g = f; f = e; e = (d + t1) & M; d = c; c = b; b = a; a = (t1 + t2) & M;
    }
    [a, b, c, d, e, f, g, x].forEach((v, i) => { h[i] = (h[i] + v) & M; });
  }
  const out = new Uint8Array(64); const o = new DataView(out.buffer);
  h.forEach((v, i) => o.setBigUint64(i * 8, v));
  return out;
}

// Ed25519 (RFC 8032 §5.1.7), with whole numbers.
const P = 2n ** 255n - 19n;
const L = 2n ** 252n + 27742317777372353535851937790883648493n;
const mod = (a, m = P) => ((a % m) + m) % m;
const pow = (b, e) => { let r = 1n; b = mod(b); while (e) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; };
const D = mod(-121665n * pow(121666n, P - 2n));
const little = (bytes) => big(Uint8Array.from(bytes).reverse());
function point(bytes) {
  const n = little(bytes); const sign = n >> 255n; const y = n & ((1n << 255n) - 1n);
  if (y >= P) return null;
  const u = mod(y * y - 1n); const v = mod(D * y * y + 1n);
  let x = mod(u * pow(v, 3n) * pow(u * pow(v, 7n), (P - 5n) / 8n));
  const vxx = mod(v * x * x);
  if (vxx === mod(-u)) x = mod(x * pow(2n, (P - 1n) / 4n)); else if (vxx !== u) return null;
  if (x === 0n && sign) return null;
  if ((x & 1n) !== sign) x = P - x;
  return [x, y, 1n, mod(x * y)];
}
const add = ([x1, y1, z1, t1], [x2, y2, z2, t2]) => {
  const a = mod((y1 - x1) * (y2 - x2)); const b = mod((y1 + x1) * (y2 + x2)); const c = mod(2n * t1 * t2 * D); const d = mod(2n * z1 * z2);
  const e = b - a; const f = d - c; const g = d + c; const h = b + a;
  return [mod(e * f), mod(g * h), mod(f * g), mod(e * h)];
};
const times = (n, p) => { let r = [0n, 1n, 1n, 0n]; while (n) { if (n & 1n) r = add(r, p); p = add(p, p); n >>= 1n; } return r; };
const same = (p, q) => mod(p[0] * q[2] - q[0] * p[2]) === 0n && mod(p[1] * q[2] - q[1] * p[2]) === 0n;
const BY = mod(4n * pow(5n, P - 2n));
const B = point(Uint8Array.from({ length: 32 }, (_, i) => Number((BY >> BigInt(8 * i)) & 255n)));

function ed25519(message, signature, key) {
  if (signature.length !== 64 || key.length !== 32) return false;
  const R = point(signature.subarray(0, 32)); const A = point(key); const s = little(signature.subarray(32));
  if (!R || !A || s >= L) return false;
  const all = new Uint8Array(64 + message.length);
  all.set(signature.subarray(0, 32)); all.set(key, 32); all.set(message, 64);
  return same(times(s, B), add(R, times(mod(little(sha512(all)), L), A)));
}

const no = () => { throw new Error('This page only checks. It never makes keys or seals.'); };
module.exports = {
  createHash: () => { let data; const h = { update(b) { data = typeof b === 'string' ? new TextEncoder().encode(b) : b; return h; }, digest(as) { const out = Buffer.from(sha256(data)); return as ? out.toString(as) : out; } }; return h; },
  createPublicKey: ({ key }) => Uint8Array.from(key).subarray(-32),
  verify: (_, bytes, key, signature) => ed25519(Uint8Array.from(bytes), Uint8Array.from(signature), key),
  createPrivateKey: no, randomBytes: no, sign: no,
  ed25519, sha256, sha512,
};
