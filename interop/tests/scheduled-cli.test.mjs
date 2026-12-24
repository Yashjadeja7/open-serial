// End-to-end: the author app's "publish what's due" command (run on a timer by authors with static hosts).
// A chapter scheduled for later appears for readers only after the command runs past its time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { makeWorld, reader, at, AUTHOR_APP } from '../lib/world.mjs';

const T0 = '2027-03-01T09:00:00.000Z';
const NOVEL = 'https://cli.example/novel.json';
const w = await makeWorld({ authorName: 'Timer Author', authorHost: 'timer.example' });
test.after(() => w.close());

const runCli = (now) => execFileSync(process.execPath, [path.join(AUTHOR_APP, 'bin', 'export.js'), '--workspace', w.store.dir, '--out', w.outDir, '--now', now], {
  env: { ...process.env, AUTHOR_KEYS: w.keysDir },
  encoding: 'utf8',
});

test('the publish-due command releases a scheduled chapter only after its time', async () => {
  const slug = w.createNovel({ title: 'On a Timer', address: 'https://cli.example/' });
  w.addEntry(slug, { title: 'Now', number: 1, published: at(T0, { hours: -1 }) });
  w.addEntry(slug, { title: 'Friday Evening', number: 2, published: at(T0, { days: 4 }), text: 'SECRET-FRIDAY\n' });

  const out1 = runCli(T0);
  assert.match(out1, /Next change due/, 'tells the author when to run it again');
  reader.net.setTestHosts(w.server.hosts(), w.server.base);
  let loaded = await w.load(NOVEL);
  assert.deepEqual(loaded.entries.map((e) => e.title), ['Now']);
  assert.deepEqual(w.validate(T0).errors, []);

  runCli(at(T0, { days: 4, minutes: 1 }));
  loaded = await w.load(NOVEL);
  assert.deepEqual(loaded.entries.map((e) => e.title), ['Now', 'Friday Evening']);
  assert.equal(loaded.signature.state, 'same', 'the seal remembered from the first visit');
  assert.deepEqual(w.validate(at(T0, { days: 4, minutes: 1 })).errors, []);
});
