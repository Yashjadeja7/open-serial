// The reading app in docs/build-a-reader.md: is it whole, short, and does its text reader give the same safe
// HTML as the reference? (These tests have no browser: after changing the code, open /mini-reader/ yourself.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { asModule } from '../build.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const code = /^```html mini-reader\s*\n([\s\S]*?)^```/m.exec(fs.readFileSync(path.join(ROOT, 'docs/build-a-reader.md'), 'utf8'))[1];

test('the code in the guide is one page, and its program has no slips', async () => {
  assert.ok(code.split('\n').length < 100, `${code.split('\n').length} lines isn't one page any more`);
  const program = /<script type="module">\n([\s\S]*?)<\/script>/.exec(code)[1].replace(/^import .*$/m, '');
  const AsyncFunction = (async () => {}).constructor;
  assert.doesNotThrow(() => new AsyncFunction(program));
  assert.equal((code.match(/innerHTML/g) || []).length, 1, 'only the safe HTML of render() may go into the page');
});

test('the text reader for browsers is the reference one', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mini-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'serial-markdown.mjs');
  fs.writeFileSync(file, asModule(ROOT, 'test'));
  const mine = await import(pathToFileURL(file));
  const reference = createRequire(import.meta.url)(path.join(ROOT, 'tools/lib/serial-markdown.js'));
  const vectors = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/vectors/serial-markdown.json'), 'utf8'));
  assert.ok(vectors.text.length > 20);
  for (const c of vectors.text) assert.equal(mine.render(mine.parse(c.input)), reference.render(reference.parse(c.input)), c.name);
});
