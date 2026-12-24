'use strict';
// The spec's own paperwork: links that work, rule numbers that exist and are used once, every kind of
// file listed, every JSON sample readable.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { KINDS } = require('../tools/lib/schemas');
const { ROOT } = require('./helpers');

const SPEC = path.join(ROOT, 'spec');
const files = fs.readdirSync(SPEC).filter((f) => f.endsWith('.md'));
const read = (f) => fs.readFileSync(f, 'utf8');
const plain = (text) => text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
const PARTS = { core: '1-core.md', text: '2-text.md', readers: '3-readers.md', community: '4-community.md', monetization: '5-monetization.md', permanence: '6-permanence.md', identity: '7-identity-and-rights.md', discovery: '8-discovery.md', publishing: '9-publishing.md' };

// The address a heading gets on a rendered page.
const anchors = (text) => new Set(text.replace(/```[\s\S]*?```/g, '').split('\n').filter((l) => /^#{1,6} /.test(l))
  .map((l) => l.replace(/^#+ /, '').trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s/g, '-')));

test('every link inside the spec leads somewhere, down to the heading', () => {
  const broken = [];
  for (const f of files) {
    for (const [, to] of plain(read(path.join(SPEC, f))).matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z+]+:/i.test(to)) continue;
      const [file, hash] = to.split('#');
      const target = file ? path.join(SPEC, file) : path.join(SPEC, f);
      if (!fs.existsSync(target)) broken.push(`${f}: ${to}`);
      else if (hash && target.endsWith('.md') && !anchors(read(target)).has(hash)) broken.push(`${f}: ${to} (no such heading)`);
    }
  }
  assert.deepEqual(broken, []);
});

const numbers = (text) => [...text.matchAll(/^\s*- \*\*(\d+(?:\.\d+)+[a-z]?)\b/gm)].map((m) => m[1]);

test('no rule number is used twice in one part', () => {
  for (const f of Object.values(PARTS)) {
    const all = numbers(read(path.join(SPEC, f)));
    assert.deepEqual(all.filter((n, i) => all.indexOf(n) !== i), [], f);
  }
});

test('a rule another part points at by number exists there', () => {
  const missing = [];
  for (const f of files) {
    if (f === 'CHANGES.md') continue;
    for (const [, part, n] of read(path.join(SPEC, f)).matchAll(/\[(core|text|readers|community|monetization|permanence|identity|discovery|publishing) (\d+(?:\.\d+)+[a-z]?)/g)) {
      const text = read(path.join(SPEC, PARTS[part]));
      if (!numbers(text).includes(n) && !new RegExp(`^#+ ${n.replace(/\./g, '\\.')}\\b`, 'm').test(text)) missing.push(`${f}: ${part} ${n}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('the edge cases name rules that exist, and codes and tests that exist', () => {
  const wrong = [];
  const rows = read(path.join(__dirname, 'edge-cases.md')).split('\n').filter((l) => /^\| /.test(l));
  const code = ['tools/validate.js', 'tools/check-address.js', ...fs.readdirSync(path.join(ROOT, 'tools/lib')).map((f) => `tools/lib/${f}`)].map((f) => read(path.join(ROOT, f))).join('\n');
  for (const row of rows) {
    const [, , , rule = '', tested = ''] = row.split(' | ').length >= 4 ? ['', ...row.replace(/^\| | \|$/g, '').split(' | ')] : [];
    let part = null;
    for (const [, name, n] of rule.matchAll(/(core|text|readers|community|monetization|permanence|identity|discovery|publishing)?[ ,–]*§?(\d+(?:\.\d+)*[a-z]?)/g)) {
      part = name || part;
      if (!part || !n.includes('.')) continue;
      const text = read(path.join(SPEC, PARTS[part]));
      if (!numbers(text).includes(n) && !new RegExp(`^#+ ${n.replace(/\./g, '\\.')}\\b`, 'm').test(text)) wrong.push(`${part} ${n}: ${row.slice(0, 80)}`);
    }
    for (const [, c] of row.matchAll(/`([EW]_[A-Z0-9_]+)`/g)) if (!code.includes(`'${c}'`)) wrong.push(`${c}: ${row.slice(0, 80)}`);
    for (const [, v] of tested.matchAll(/`((?:comment|library|unlock)-[a-z]+|moves|links|signatures)`/g)) if (!fs.existsSync(path.join(ROOT, 'tests/vectors', `${v}.json`)) && !fs.existsSync(path.join(ROOT, 'tests', `${v}.test.js`))) wrong.push(`${v}: ${row.slice(0, 80)}`);
  }
  assert.deepEqual(wrong, []);
});

test('the README lists every kind of file there is', () => {
  const text = read(path.join(SPEC, 'README.md'));
  assert.deepEqual(KINDS.filter((k) => !text.includes(`\`${k}\``)), []);
});

test('whole JSON samples in the spec can be read (the ones with "…" are sketches)', () => {
  for (const f of files) {
    for (const [, body] of read(path.join(SPEC, f)).matchAll(/^```json\n([\s\S]*?)^```/gm)) {
      if (!body.startsWith('{') || /…|\/\/ |\{ \.\.\./.test(body)) continue;
      assert.doesNotThrow(() => JSON.parse(body), `${f}: ${body.slice(0, 80)}`);
    }
  }
});
