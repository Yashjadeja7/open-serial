'use strict';
// Every link between the documents of this repository leads somewhere, down to the heading.
// (The spec's own links are checked in spec.test.js.)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { ROOT } = require('./helpers');

const read = (f) => fs.readFileSync(f, 'utf8');
const anchors = (text) => new Set(text.replace(/```[\s\S]*?```/g, '').split('\n').filter((l) => /^#{1,6} /.test(l))
  .map((l) => l.replace(/^#+ /, '').trim().toLowerCase().replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '').replace(/\s/g, '-')));

test('every link in the guides and READMEs leads somewhere', () => {
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '*.md'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => f && fs.existsSync(path.join(ROOT, f)));
  const broken = [];
  for (const f of files) {
    const text = read(path.join(ROOT, f)).replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    for (const [, to] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (/^[a-z+]+:/i.test(to)) continue;
      const [file, hash] = to.split('#');
      const target = file ? path.join(ROOT, path.dirname(f), file) : path.join(ROOT, f);
      if (!fs.existsSync(target)) broken.push(`${f}: ${to}`);
      else if (hash && target.endsWith('.md') && !anchors(read(target)).has(hash)) broken.push(`${f}: ${to} (no such heading)`);
    }
  }
  assert.deepEqual(broken, []);
});
