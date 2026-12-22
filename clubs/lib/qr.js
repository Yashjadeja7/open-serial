'use strict';
// A QR code for a club's link, as an SVG picture (ISO/IEC 18004: byte mode, error correction M,
// versions 1 to 10, enough for any address up to 213 letters). No packages.

const ECC = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26]; // check bytes per block
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const TOTAL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346]; // bytes in the whole code
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function checkBytes(data, count) {
  let gen = [1];
  for (let i = 0; i < count; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]); });
    gen = next;
  }
  const rest = [...data, ...new Array(count).fill(0)];
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f); }); }
  return rest.slice(data.length);
}

// The bytes to draw: length, text, padding, check bytes, with the blocks interleaved.
function codewords(bytes, v) {
  const room = TOTAL[v - 1] - ECC[v - 1] * BLOCKS[v - 1];
  const bits = [];
  const put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >> i) & 1); };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);
  const n = BLOCKS[v - 1];
  const short = Math.floor(room / n);
  const blocks = [];
  for (let i = 0, at = 0; i < n; i++) { const len = short + (i >= n - (room % n) ? 1 : 0); blocks.push(data.slice(at, at + len)); at += len; }
  const checks = blocks.map((b) => checkBytes(b, ECC[v - 1]));
  const out = [];
  for (let i = 0; i <= short; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ECC[v - 1]; i++) for (const c of checks) out.push(c[i]);
  return out;
}

const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

// How hard a mask makes the code to read (lower is better).
function penalty(m) {
  const n = m.length;
  let score = 0;
  let dark = 0;
  for (const at of [(a, b) => m[a][b], (a, b) => m[b][a]]) {
    for (let a = 0; a < n; a++) {
      let row = '';
      for (let b = 0; b < n; b++) row += at(a, b) ? 1 : 0;
      for (const run of row.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
      for (let i = 0; i + 11 <= n; i++) { const s = row.slice(i, i + 11); if (s === '10111010000' || s === '00001011101') score += 40; }
    }
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) score += 3;
  }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

// Text -> rows of true (dark) and false.
function qr(text) {
  const bytes = Buffer.from(text, 'utf8');
  let v = 1;
  while (v <= 10 && bytes.length > TOTAL[v - 1] - ECC[v - 1] * BLOCKS[v - 1] - (v < 10 ? 2 : 3)) v++;
  if (v > 10) throw new Error('too long for a QR code');
  const n = 17 + v * 4;
  const grid = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (x, y, dark) => { if (x >= 0 && y >= 0 && x < n && y < n) { grid[y][x] = Boolean(dark); fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  }
  const align = ALIGN[v - 1];
  const last = align.length - 1;
  align.forEach((cx, i) => align.forEach((cy, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const format = (mask) => {
    let rem = mask; // level M is 00
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    const bits = ((mask << 10) | rem) ^ 0x5412;
    const bit = (i) => (bits >> i) & 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);
  if (v >= 7) {
    let rem = v;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
    const bits = (v << 12) | rem;
    for (let i = 0; i < 18; i++) { const a = n - 11 + (i % 3); const b = Math.floor(i / 3); set(a, b, (bits >> i) & 1); set(b, a, (bits >> i) & 1); }
  }
  const all = codewords(bytes, v);
  let i = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let up = 0; up < n; up++) for (let j = 0; j < 2; j++) {
      const x = right - j;
      const y = (right + 1) & 2 ? up : n - 1 - up;
      if (!fixed[y][x] && i < all.length * 8) { grid[y][x] = Boolean((all[i >> 3] >> (7 - (i & 7))) & 1); i++; }
    }
  }
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    format(mask);
    const m = grid.map((row, y) => row.map((d, x) => (fixed[y][x] ? d : d !== MASKS[mask](x, y))));
    const p = penalty(m);
    if (!best || p < best.p) best = { p, m };
  }
  return best.m;
}

// Black on white with the quiet border scanners need, whatever the page around it looks like.
function qrSvg(text) {
  const m = qr(text);
  const n = m.length;
  let d = '';
  m.forEach((row, y) => { for (let x = 0; x < n; x++) if (row[x]) { let w = 1; while (row[x + w]) w++; d += `M${x + 4} ${y + 4}h${w}v1h-${w}z`; x += w; } });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path d="${d}"/></svg>`;
}

module.exports = { qr, qrSvg };
