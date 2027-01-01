'use strict';
// Tracing marks (spec/5-monetization.md §9.2): give each reader a copy of a locked chapter with
// tiny typographic differences, so a leaked copy can be traced back to the personal link it came from.
//
//   mark(text, { secret, reader, chapter, pairs })                     -> this reader's copy
//   identify(leaked, { secret, original, chapter, candidates, pairs }) -> who it most likely came from
//
// The differences never change meaning:
//   - quotation marks around a passage: "straight" or “curly” (both marks of one passage always match)
//   - apostrophes inside words: don't / don’t
//   - "..." or "…"
//   - author-approved word pairs, such as ['toward', 'towards']
// Picture lines are untouched: they hold the address of a file. secret: the host's own secret (never published).
// reader: the personal link's secret part. chapter: the entry id (so each chapter's pattern differs).
const crypto = require('crypto');

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isPictureLine = (line) => /^ {0,3}!\[/.test(line);

// The canonical form: every choice spot written the same (straight, three dots, first word of each pair).
function canonical(text, pairs = []) {
  let s = text
    .replace(/[“”]/g, '"')
    .replace(/(?<=\p{L})’(?=\p{L})/gu, "'")
    .replace(/…/g, '...');
  for (const [a, b] of pairs) s = s.replace(new RegExp(`\\b${escRe(b)}\\b`, 'g'), a);
  return s;
}

// Choice spots in canonical text, in order: { pos, kind, token, end? }.
function sitesOf(canon, pairs) {
  const sites = [];
  let offset = 0;
  const small = new RegExp(`(?<=\\p{L})'(?=\\p{L})|\\.\\.\\.${pairs.length ? `|\\b(?:${pairs.map((p) => escRe(p[0])).join('|')})\\b` : ''}`, 'gu');
  for (const line of canon.split('\n')) {
    if (!isPictureLine(line)) {
      for (const m of line.matchAll(/"[^"\n]*"/g)) sites.push({ pos: offset + m.index, kind: 'quote', token: '"', end: offset + m.index + m[0].length - 1 });
      for (const m of line.matchAll(small)) sites.push({ pos: offset + m.index, kind: 'small', token: m[0] });
    }
    offset += line.length + 1;
  }
  return sites.sort((a, b) => a.pos - b.pos);
}

function bitStream(secret, reader, chapter) {
  const cache = [];
  return (i) => {
    const block = Math.floor(i / 256);
    if (!cache[block]) cache[block] = crypto.createHmac('sha256', String(secret)).update(`${reader}\n${chapter || ''}\n${block}`).digest();
    return (cache[block][Math.floor((i % 256) / 8)] >> (i % 8)) & 1;
  };
}

function mark(text, { secret, reader, chapter = '', pairs = [] }) {
  const canon = canonical(text, pairs);
  const bit = bitStream(secret, reader, chapter);
  const edits = []; // [pos, length, replacement]
  sitesOf(canon, pairs).forEach((s, i) => {
    const b = bit(i);
    if (s.kind === 'quote') {
      if (b) edits.push([s.pos, 1, '“'], [s.end, 1, '”']);
    } else if (b) {
      const pair = pairs.find((p) => p[0] === s.token);
      edits.push([s.pos, s.token.length, s.token === "'" ? '’' : s.token === '...' ? '…' : pair[1]]);
    }
  });
  let out = canon;
  for (const [pos, len, rep] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, pos) + rep + out.slice(pos + len);
  const lines = text.split('\n');
  return out.split('\n').map((line, i) => (isPictureLine(lines[i]) ? lines[i] : line)).join('\n');
}

const squash = (s) => s.replace(/\s+/g, ' ');
const BEFORE = 30;
const AFTER = 15;
const keyOf = (before, token, after) => `${squash(before).slice(-BEFORE)}\u0000${token}\u0000${squash(after).slice(0, AFTER)}`;

// Binomial tail: chance a random reader matches at least k of n spots.
function tail(n, k) {
  let p = 0;
  let c = 1;
  for (let i = 0; i <= n; i++) {
    if (i > 0) c = (c * (n - i + 1)) / i;
    if (i >= k) p += c;
  }
  return p / 2 ** n;
}

function identify(leaked, { secret, original, chapter = '', candidates, pairs = [] }) {
  // Each spot in the original, keyed by the canonical words around it (ambiguous keys are dropped).
  const canonOrig = canonical(original, pairs);
  const origSites = sitesOf(canonOrig, pairs);
  const byKey = new Map();
  origSites.forEach((s, i) => {
    const k = keyOf(canonOrig.slice(Math.max(0, s.pos - BEFORE * 2), s.pos), s.token, canonOrig.slice(s.pos + s.token.length, s.pos + s.token.length + AFTER * 2));
    byKey.set(k, byKey.has(k) ? null : i);
  });

  // Spots in the leaked text, in either form. A quote's choice is read from its opening mark.
  const anyForm = new RegExp(`[\\u201c"]|(?<=\\p{L})['\\u2019](?=\\p{L})|\\.\\.\\.|\\u2026${pairs.length ? `|\\b(?:${pairs.flat().map(escRe).join('|')})\\b` : ''}`, 'gu');
  const observations = new Map();
  for (const m of leaked.matchAll(anyForm)) {
    const raw = m[0];
    const token = canonical(raw, pairs);
    const pos = m.index;
    const k = keyOf(canonical(leaked.slice(Math.max(0, pos - BEFORE * 3), pos), pairs), token, canonical(leaked.slice(pos + raw.length, pos + raw.length + AFTER * 3), pairs));
    const index = byKey.get(k);
    if (index === undefined || index === null || observations.has(index)) continue;
    let b;
    if (origSites[index].kind === 'quote') b = raw === '“' ? 1 : raw === '"' ? 0 : null;
    else if (raw === '’' || raw === '…') b = 1;
    else if (raw === "'" || raw === '...') b = 0;
    else b = pairs.some((p) => p[1] === raw) ? 1 : pairs.some((p) => p[0] === raw) ? 0 : null;
    if (b !== null) observations.set(index, b);
  }

  const obs = [...observations];
  const n = obs.length;
  const ranking = candidates
    .map((reader) => {
      const bit = bitStream(secret, reader, chapter);
      const matches = obs.filter(([i, b]) => b === bit(i)).length;
      return { reader, matches, observed: n, score: n ? matches / n : 0, chance: tail(n, matches) };
    })
    .sort((a, b) => b.matches - a.matches || a.chance - b.chance);
  const [best, second] = ranking;
  // Confident only with enough spots, an almost perfect match, and a clear gap to the next reader.
  const confident = Boolean(best && n >= 12 && best.score >= 0.9 && best.chance * candidates.length < 1e-3 && (!second || second.score < best.score - 0.2));
  return { reader: confident ? best.reader : null, observed: n, spotsInOriginal: origSites.length, ranking };
}

module.exports = { mark, identify, canonical };
