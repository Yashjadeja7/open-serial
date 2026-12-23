// A small Markdown reader for the pages of this site: the parts of Markdown the spec and the guides use,
// and nothing else. No packages. Anything it doesn't know (HTML included) is shown as plain text, never run.
//
// parse(text) -> blocks:
//   { type: 'heading', level, text, line }      { type: 'para', text, line }     { type: 'why', text, line }
//   { type: 'code', lang, info, text, line }    { type: 'quote', blocks, line }  { type: 'rule-off', line }
//   { type: 'list', ordered, start, loose, items: [ { blocks, line } ], line }
//   { type: 'table', head: [text], rows: [[text]], line }
// inline(text) -> nodes: text, code, strong, em, link { href, nodes }, image { src, alt }, break

const FENCE = /^( {0,3})(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])( +)(?=\S)/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const TABLE_RULE = /^ {0,3}\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const blank = (l) => /^\s*$/.test(l);
const indentOf = (l) => l.match(/^ */)[0].length;

// notes: gets a line for everything that looks like a slip in the Markdown but can still be shown.
export function parse(text, notes = []) {
  const lines = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
  return blocks(lines, 1, notes);
}

function blocks(lines, first, notes) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const at = first + i;
    if (blank(line)) { i++; continue; }

    const fence = FENCE.exec(line);
    if (fence) {
      const [, pad, marks, info] = fence;
      const body = [];
      let j = i + 1;
      const end = new RegExp(`^ {0,3}${marks[0]}{${marks.length},}\\s*$`);
      while (j < lines.length && !end.test(lines[j])) body.push(lines[j++].replace(new RegExp(`^ {0,${pad.length}}`), ''));
      if (j >= lines.length) throw new Error(`line ${at}: a code sample is opened and never closed`);
      out.push({ type: 'code', lang: (info.trim().split(/\s+/)[0] || '').toLowerCase(), info: info.trim(), text: body.join('\n'), line: at });
      i = j + 1;
      continue;
    }

    if (/^ {0,3}<!--/.test(line)) { // a note to editors, never shown
      let j = i;
      while (j < lines.length && !lines[j].includes('-->')) j++;
      const rest = (lines[j] || '').slice((lines[j] || '').indexOf('-->') + 3);
      if (j < lines.length && rest.trim()) { lines = [...lines.slice(0, j), rest, ...lines.slice(j + 1)]; i = j; } else i = j + 1;
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) { out.push({ type: 'heading', level: heading[1].length, text: heading[2], line: at }); i++; continue; }
    if (HR.test(line) && !ITEM.test(line)) { out.push({ type: 'rule-off', line: at }); i++; continue; }

    if (/^ {0,3}>/.test(line)) {
      const body = [];
      let j = i;
      while (j < lines.length && !blank(lines[j]) && (/^ {0,3}>/.test(lines[j]) || !startsBlock(lines[j]))) body.push(lines[j++].replace(/^ {0,3}> ?/, ''));
      out.push({ type: 'quote', blocks: blocks(body, at, notes), line: at });
      i = j;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1]) && lines[i + 1].includes('-') && lines[i + 1].includes('|')) {
      const head = cells(line);
      const rows = [];
      let j = i + 2;
      while (j < lines.length && !blank(lines[j]) && lines[j].includes('|')) {
        const row = cells(lines[j]);
        if (row.length > head.length) { // GitHub would drop what's too much. We show it, and say so
          notes.push(`line ${first + j}: this table row has ${row.length} cells, but the table has ${head.length} columns (a | inside a cell is written \\|)`);
          row.push(row.splice(head.length - 1).filter(Boolean).join(' · '));
        }
        while (row.length < head.length) row.push('');
        rows.push(row);
        j++;
      }
      out.push({ type: 'table', head, rows, line: at });
      i = j;
      continue;
    }

    if (ITEM.test(line)) {
      const { block, next } = list(lines, i, first, notes);
      out.push(block);
      i = next;
      continue;
    }

    // A paragraph: everything up to a blank line or the start of another block. A line that begins with
    // *Why:* starts its own paragraph, because that is how the spec writes its reasons.
    let body = [];
    let start = at;
    let j = i;
    const flush = () => {
      if (body.length) out.push({ type: /^\*Why:?\*/.test(body[0]) ? 'why' : 'para', text: body.join('\n'), line: start });
      body = [];
    };
    while (j < lines.length && !blank(lines[j]) && (j === i || !startsBlock(lines[j]))) {
      const l = lines[j].replace(/^ +/, '');
      if (/^\*Why:?\*/.test(l)) { flush(); start = first + j; }
      body.push(l);
      j++;
    }
    flush();
    i = j;
  }
  return out;
}

const startsBlock = (l) => FENCE.test(l) || HEADING.test(l) || /^ {0,3}>/.test(l) || HR.test(l) || (ITEM.test(l) && !/^ {0,3}(?!1[.)])\d+[.)]/.test(l));

function list(lines, i, first, notes) {
  const lead = ITEM.exec(lines[i]);
  const ordered = /\d/.test(lead[2]);
  const mark = lead[2].slice(-1);
  const block = { type: 'list', ordered, start: ordered ? parseInt(lead[2], 10) : 1, loose: false, items: [], line: first + i };
  let j = i;
  while (j < lines.length) {
    const m = ITEM.exec(lines[j]);
    if (!m || /\d/.test(m[2]) !== ordered || m[2].slice(-1) !== mark || HR.test(lines[j])) break;
    const width = m[1].length + m[2].length + Math.min(m[3].length, 4);
    const body = [lines[j].slice(width)];
    const from = j;
    j++;
    let gap = false;
    while (j < lines.length) {
      const l = lines[j];
      if (blank(l)) { gap = true; body.push(''); j++; continue; }
      if (indentOf(l) >= width) { if (gap) block.loose = true; gap = false; body.push(l.slice(width)); j++; continue; }
      if (!gap && !startsBlock(l) && !ITEM.test(l)) { body.push(l.trim()); j++; continue; } // a wrapped line
      break;
    }
    if (gap && j < lines.length && ITEM.test(lines[j]) && indentOf(lines[j]) < width) {
      const n = ITEM.exec(lines[j]);
      if (/\d/.test(n[2]) === ordered && n[2].slice(-1) === mark) block.loose = true;
    }
    block.items.push({ blocks: blocks(body, first + from, notes), line: first + from });
  }
  return { block, next: j };
}

// Splits a table row at | but not at \| (GitHub's rule, inside code too).
function cells(line) {
  const out = [];
  let cur = '';
  const s = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue; }
    if (s[i] === '|') { out.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  out.push(cur.trim());
  return out;
}

// ---------- inside a line ----------

const PUNCT = /[!-/:-@[-`{-~]/;

export function inline(src) {
  const out = [];
  let buf = '';
  const text = (v) => { buf += v; };
  const push = (n) => { if (buf) out.push({ type: 'text', value: buf }); buf = ''; out.push(n); };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const rest = src.slice(i);
    if (c === '\\' && src[i + 1] === '\n') { push({ type: 'break' }); i += 2; continue; }
    if (c === '\\' && i + 1 < src.length && PUNCT.test(src[i + 1])) { text(src[i + 1]); i += 2; continue; }
    if (c === '`') {
      const run = rest.match(/^`+/)[0];
      const end = codeEnd(src, i + run.length, run.length);
      if (end > 0) {
        let v = src.slice(i + run.length, end).replace(/\n/g, ' ');
        if (/^ .* $/.test(v) && v.trim()) v = v.slice(1, -1);
        push({ type: 'code', value: v });
        i = end + run.length;
        continue;
      }
      text(run); i += run.length; continue;
    }
    if (c === '!' && src[i + 1] === '[') {
      const l = linkAt(src, i + 1);
      if (l) { push({ type: 'image', src: l.href, alt: plain(inline(l.label)) }); i = l.end; continue; }
    }
    if (c === '[') {
      const l = linkAt(src, i);
      if (l) { push({ type: 'link', href: l.href, nodes: inline(l.label) }); i = l.end; continue; }
    }
    if (c === '<') {
      const auto = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/.exec(rest);
      if (auto) { push({ type: 'link', href: auto[1], nodes: [{ type: 'text', value: auto[1].replace(/^mailto:/, '') }] }); i += auto[0].length; continue; }
      const br = /^<br\s*\/?>/i.exec(rest);
      if (br) { push({ type: 'break' }); i += br[0].length; continue; }
      const comment = /^<!--[\s\S]*?-->/.exec(rest);
      if (comment) { i += comment[0].length; continue; }
    }
    if (c === 'h' && /^https?:\/\/[^\s<>]+/.test(rest) && !/\w/.test(src[i - 1] || '')) {
      let url = rest.match(/^https?:\/\/[^\s<>]+/)[0].replace(/[.,;:!?'"*]+$/, '');
      while (url.endsWith(')') && (url.match(/\)/g) || []).length > (url.match(/\(/g) || []).length) url = url.slice(0, -1);
      push({ type: 'link', href: url, nodes: [{ type: 'text', value: url }] });
      i += url.length;
      continue;
    }
    if (c === '*' || (c === '_' && !/\w/.test(src[i - 1] || ''))) {
      const run = rest.match(c === '*' ? /^\*+/ : /^_+/)[0].length;
      const opens = i + run < src.length && !/\s/.test(src[i + run]);
      let done = false;
      if (opens && run <= 3) {
        const end = styleEnd(src, i + run, c, run);
        if (end > 0) {
          const inside = inline(src.slice(i + run, end));
          push(run === 1 ? { type: 'em', nodes: inside } : run === 2 ? { type: 'strong', nodes: inside } : { type: 'strong', nodes: [{ type: 'em', nodes: inside }] });
          i = end + run;
          done = true;
        }
      }
      if (done) continue;
      text(src.slice(i, i + run)); i += run; continue;
    }
    text(c);
    i++;
  }
  if (buf) out.push({ type: 'text', value: buf });
  return out;
}

function codeEnd(s, from, len) {
  for (let i = from; i < s.length; i++) {
    if (s[i] !== '`') continue;
    let j = i;
    while (s[j] === '`') j++;
    if (j - i === len) return i;
    i = j;
  }
  return -1;
}

// Where a style that was opened with `len` marks closes: the next run of exactly that many, not after a space,
// looking past code and links.
function styleEnd(s, from, ch, len) {
  for (let i = from; i < s.length; i++) {
    if (s[i] === '\\') { i++; continue; }
    if (s[i] === '`') {
      const run = s.slice(i).match(/^`+/)[0].length;
      const end = codeEnd(s, i + run, run);
      i = end > 0 ? end + run - 1 : i + run - 1;
      continue;
    }
    if (s[i] === '[') { const l = linkAt(s, i); if (l) { i = l.end - 1; continue; } }
    if (s[i] !== ch) continue;
    let j = i;
    while (s[j] === ch) j++;
    const run = j - i;
    const closes = !/\s/.test(s[i - 1]) && !(ch === '_' && /\w/.test(s[j] || ''));
    if (closes && run === len) return i;
    if (closes && run === 3 && len < 3) return i + (3 - len);
    if (!closes && run < len + 2) { // an inner style opens here: skip to its end
      const end = styleEnd(s, j, ch, run);
      if (end > 0) { i = end + run - 1; continue; }
    }
    i = j - 1;
  }
  return -1;
}

function linkAt(s, i) {
  let depth = 0;
  let j = i;
  for (; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === '`') {
      const run = s.slice(j).match(/^`+/)[0].length;
      const end = codeEnd(s, j + run, run);
      if (end > 0) j = end + run - 1;
      continue;
    }
    if (s[j] === '[') depth++;
    if (s[j] === ']' && --depth === 0) break;
  }
  if (depth !== 0 || s[j + 1] !== '(') return null;
  let k = j + 2;
  let paren = 1;
  while (k < s.length && paren) {
    if (s[k] === '(') paren++;
    if (s[k] === ')') paren--;
    if (s[k] === '\n') return null;
    k++;
  }
  if (paren) return null;
  const href = s.slice(j + 2, k - 1).trim().replace(/\s+"[^"]*"$/, '').replace(/^<(.*)>$/, '$1');
  if (/\s/.test(href)) return null;
  return { label: s.slice(i + 1, j), href, end: k };
}

// The words without the formatting: for search, titles and anchors.
export function plain(nodes) {
  return nodes.map((n) => (n.type === 'text' || n.type === 'code' ? n.value : n.type === 'break' ? ' ' : n.type === 'image' ? n.alt : plain(n.nodes))).join('');
}
export const plainText = (src) => plain(inline(src)).replace(/\s+/g, ' ').trim();

// GitHub's rule for heading addresses, so links that work on GitHub work here too.
export const slugify = (text) => plainText(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
export function slugger() {
  const seen = new Map();
  return (text) => {
    const base = slugify(text);
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return n ? `${base}-${n}` : base;
  };
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
