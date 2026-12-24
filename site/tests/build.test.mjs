// The website's builder: does it turn any spec into the right pages, and does it stop on a broken link?
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../build.mjs';
import { deadLinks } from '../lib/demo-pages.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const quiet = { log: () => {} };
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'site-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const read = (r, f) => fs.readFileSync(path.join(r.out, f), 'utf8');

if (!fs.existsSync(path.join(ROOT, 'site/demo'))) throw new Error('The demo novels aren’t kept in the repository. Make them first: node site/build-demo.mjs');

// The real spec and guides in a folder we may change. The rest is only read, so links are enough.
function copy(t) {
  const root = path.join(temp(t), 'repo');
  fs.mkdirSync(root);
  for (const d of ['spec', 'docs', 'site']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true, filter: (f) => !/site\/(dist|demo|books|tests)(\/|$)/.test(f) });
  for (const d of fs.readdirSync(ROOT)) if (!fs.existsSync(path.join(root, d)) && !d.startsWith('.git')) fs.symlinkSync(path.join(ROOT, d), path.join(root, d));
  fs.symlinkSync(path.join(ROOT, 'site/demo'), path.join(root, 'site/demo'));
  const edit = (file, change) => fs.writeFileSync(path.join(root, file), change(fs.readFileSync(path.join(root, file), 'utf8')));
  return { edit, root, build: () => build({ root, site: path.join(root, 'site'), out: path.join(root, 'out'), ...quiet }) };
}

test('the real website builds, and every link in it works', async (t) => {
  const r = await build({ out: path.join(temp(t), 'out'), ...quiet });
  assert.deepEqual(r.errors, []);
  for (const f of ['index.html', 'spec/index.html', 'spec/core/index.html', 'spec/changes/index.html', 'guides/copyright/index.html', 'check/index.html', 'mini-reader/index.html', 'smallest/novel.json', 'search.json', '.nojekyll']) assert.ok(fs.existsSync(path.join(r.out, f)), f);
});

test('the WordPress plugin can be downloaded where its guide says', async (t) => {
  const r = await build({ out: path.join(temp(t), 'out'), ...quiet });
  const at = /href="https:\/\/yashjadeja7\.github\.io\/open-serial\/([^"]+\.zip)"|href="(?:\.\.\/)+([^"]+\.zip)"/.exec(read(r, 'guides/wordpress/index.html'));
  assert.ok(at, 'the guide links to it');
  const zip = fs.readFileSync(path.join(r.out, at[1] || at[2]));
  assert.equal(zip.toString('latin1', 0, 4), 'PK\x03\x04');
  for (const f of ['open-serial/open-serial.php', 'open-serial/readme.txt', 'open-serial/LICENSE']) assert.ok(zip.includes(f), f);
});

test('every numbered rule can be linked to by its number', async (t) => {
  const r = await build({ out: path.join(temp(t), 'out'), ...quiet });
  const text = fs.readFileSync(path.join(ROOT, 'spec/1-core.md'), 'utf8').replace(/```[\s\S]*?```/g, '');
  const numbers = [...text.matchAll(/^\s*- \*\*(\d+(?:\.\d+)+[a-z]?)\b/gm)].map((m) => m[1]);
  assert.ok(numbers.length > 40);
  const html = read(r, 'spec/core/index.html');
  for (const n of numbers) assert.ok(html.includes(`id="${n}"`), `core ${n} has no id`);
});

test('pages load nothing from other websites', async (t) => {
  const r = await build({ out: path.join(temp(t), 'out'), ...quiet });
  const pages = fs.readdirSync(r.out, { recursive: true }).filter((f) => f.endsWith('.html') && !f.startsWith('demo'));
  for (const f of pages) for (const [tag] of read(r, f).replace(/<(pre|script)\b[\s\S]*?<\/\1>/g, '').matchAll(/<(?:link|script|img|iframe|source)\b[^>]*>/g)) {
    if (/rel="(canonical|alternate)"/.test(tag)) continue;
    assert.ok(!/(?:src|href)="(?:https?:)?\/\//.test(tag), `${f}: ${tag}`);
  }
});

test('a new part of the spec gets a page, a place in the menu and a way to be found', async (t) => {
  const c = copy(t);
  fs.writeFileSync(path.join(c.root, 'spec/10-test-part.md'), '# 10. Lanterns\n\nHow lanterns work.\n\n## 1. Oil\n\n- **1.1** A lantern MUST have oil.\n  *Why:* it is dark.\n');
  const r = await c.build();
  assert.deepEqual(r.errors, []);
  const page = read(r, 'spec/test-part/index.html');
  assert.match(page, /id="1\.1"/);
  assert.match(page, /class="kw must">MUST/);
  assert.match(page, /How lanterns work/);
  assert.match(read(r, 'spec/core/index.html'), /href="\.\.\/\.\.\/spec\/test-part\/"/);
  assert.match(read(r, 'search.json'), /A lantern MUST have oil/i);
});

test('a list that follows "MUST:" is part of the hard rule', async (t) => {
  const c = copy(t);
  fs.writeFileSync(path.join(c.root, 'spec/10-test-part.md'), '# 10. Lanterns\n\n## 1. Oil\n\nA lantern MUST:\n\n1. burn\n2. shine\n\nIt has colours:\n\n- red\n\n- **1.1** It MUST NOT smoke.\n  - nor smell\n- **1.2** It MAY swing.\n  - gently\n');
  const html = read(await c.build(), 'spec/test-part/index.html');
  assert.match(html, /<ol data-must data-whole>\s*<li>burn/);
  assert.match(html, /<ul data-must data-whole>\s*<li>nor smell/);
  assert.match(html, /<ul>\s*<li>(<p>)?gently/);
});

test('a list of things to do has boxes, ticked when done', async (t) => {
  const c = copy(t);
  c.edit('docs/faq.md', (s) => `${s}\n- [ ] Buy *milk*\n- [x] Bake bread\n- [Questions](faq.md) are no box\n`);
  const r = await c.build();
  const html = read(r, 'guides/faq/index.html');
  assert.ok(!read(r, 'search.json').includes('[x]'), 'search finds the words, not the box');
  assert.match(html, /<li class="todo">Buy <em>milk<\/em><\/li>\s*<li class="todo done"><span class="unseen">Done: <\/span>Bake bread<\/li>\s*<li><a/);
});

test('a broken link stops the build and says where it is', async (t) => {
  const c = copy(t);
  c.edit('docs/faq.md', (s) => `${s}\n[gone](../spec/1-core.md#99-nowhere) and [no file](nothing.md)\n`);
  const { errors } = await c.build();
  const line = fs.readFileSync(path.join(c.root, 'docs/faq.md'), 'utf8').split('\n').findIndex((l) => l.startsWith('[gone]')) + 1;
  assert.equal(errors.length, 2, errors.join('\n'));
  for (const e of errors) assert.ok(e.startsWith(`docs/faq.md:${line}: `), e);
});

test('a table row with too many cells is shown whole, with a note', async (t) => {
  const c = copy(t);
  c.edit('docs/faq.md', (s) => `${s}\n| A | B |\n|---|---|\n| one | two | three |\n`);
  const r = await c.build();
  assert.deepEqual(r.errors, []);
  assert.match(read(r, 'guides/faq/index.html'), /two · three/);
  assert.ok(r.warnings.some((w) => /docs\/faq\.md: line \d+: this table row has 3 cells/.test(w)));
});

test('the switches in site.json change the words about accounts, on every page', async (t) => {
  const c = copy(t);
  const off = await c.build();
  assert.match(read(off, 'index.html'), /you get a folder of files/);
  assert.doesNotMatch(read(off, 'index.html'), /your desk is saved/);
  c.edit('site/site.json', (s) => s.replace('"accounts": false', '"accounts": true').replace('"newDesk": false', '"newDesk": true'));
  const on = await c.build();
  assert.deepEqual(on.errors, []);
  assert.match(read(on, 'index.html'), /your desk is saved/);
  for (const f of fs.readdirSync(on.out, { recursive: true }).filter((x) => /^(guides|spec|index)/.test(x) && x.endsWith('.html'))) assert.doesNotMatch(read(on, f), /(accounts|newDesk):(on|off)|\{\{/, f);
});

test('the number of tests is only told when every test passed', async (t) => {
  const file = path.join(temp(t), 'tests.txt');
  const at = async (text) => { fs.writeFileSync(file, text); const r = await build({ out: path.join(temp(t), 'out'), tests: file, ...quiet }); return read(r, 'spec/index.html'); };
  assert.match(await at('ℹ tests 1203\nℹ pass 1203\nℹ fail 0\n'), /1,203/);
  assert.doesNotMatch(await at('# tests 1203\n# pass 1202\n# fail 1\n'), /1,20\d/);
});

test('a dead link on a demo page is found', (t) => {
  const d = temp(t);
  fs.writeFileSync(path.join(d, 'index.html'), '<a href="there.html">a</a> <a href="https://site.test/gone.html">b</a> <a href="https://else.test/">c</a>');
  fs.writeFileSync(path.join(d, 'there.html'), '<p>hello</p>');
  const found = deadLinks(d, 'https://site.test/');
  assert.equal(found.length, 1);
  assert.match(found[0], /gone\.html/);
});
