'use strict';
// "Make it easy": the smallest valid novel really is small and valid, and the smallest reader really opens
// it, and the biggest example too.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { validateFolder } = require('../tools/validate');
const { EX, SL, ROOT } = require('./helpers');
const { localSite } = require('./local-site');

const read = (f) => fs.readFileSync(path.join(EX, 'smallest', f), 'utf8');

test('the smallest novel: two files, about ten lines, no errors and no warnings', () => {
  const json = read('novel.json');
  assert.ok(json.trim().split('\n').length <= 10, json);
  const { results } = validateFolder(path.join(EX, 'smallest'), { now: '2026-12-01T00:00:00Z' });
  assert.deepEqual(results, [{ file: 'novel.json', problems: [] }]);
});

test('the spec shows exactly this file first in part 1', () => {
  const part1 = fs.readFileSync(path.join(ROOT, 'spec', '1-core.md'), 'utf8');
  const shown = JSON.parse(/```json\n([\s\S]*?)```/.exec(part1)[1]);
  assert.deepEqual(shown, JSON.parse(read('novel.json')));
});

test('the smallest reader opens the smallest novel', async (t) => {
  const reader = await import('../examples/smallest/reader.mjs');
  const site = await localSite(() => ({ '/novel.json': read('novel.json'), '/1.md': read('1.md') }));
  t.after(site.close);
  const novel = await reader.open(`${site.origin}/novel.json`);
  assert.equal(novel.title, 'My Novel');
  assert.match(await reader.read(novel.chapters[0]), /^<p>The bus stopped/);
  await assert.rejects(reader.open(`${site.origin}/nothing.json`), /isn't answering/);
});

test('the smallest reader opens the biggest example from its web page: archives, order, a locked chapter', async (t) => {
  const reader = await import('../examples/smallest/reader.mjs');
  const files = { '/': '<html><head><link rel="alternate" type="application/vnd.openserial+json" href="novel.json"></head></html>' };
  for (const f of ['novel.json', 'archive-001.json']) files[`/${f}`] = fs.readFileSync(path.join(SL, f), 'utf8');
  for (const f of fs.readdirSync(path.join(SL, 'chapters')).filter((x) => x.endsWith('.md'))) files[`/chapters/${f}`] = fs.readFileSync(path.join(SL, 'chapters', f), 'utf8');
  const site = await localSite(() => files);
  t.after(site.close);
  const novel = await reader.open(`${site.origin}/#entry=second-path`);
  assert.deepEqual(novel.chapters.map((c) => [c.number, c.access]), [[1, 'free'], [2, 'free'], [3, 'free'], [3.5, 'free'], [4, 'locked']]);
  assert.match(await reader.read(novel.chapters[1]), /porridge/);
  assert.equal(await reader.read(novel.chapters[4]), null);
});

test('the smallest reader says plainly when a novel was taken down or needs a newer app', async (t) => {
  const reader = await import('../examples/smallest/reader.mjs');
  const site = await localSite(() => ({ '/gone.json': JSON.stringify({ ...JSON.parse(read('novel.json')), gone: true, entries: [] }), '/later.json': JSON.stringify({ spec: '2.0', kind: 'novel' }), '/page': '<p>Hello</p>' }));
  t.after(site.close);
  await assert.rejects(reader.open(`${site.origin}/gone.json`), /took this novel down/);
  await assert.rejects(reader.open(`${site.origin}/later.json`), /newer version/);
  await assert.rejects(reader.open(`${site.origin}/page`), /no novel at this link/);
});
