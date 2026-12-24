'use strict';
// The file people upload to their WordPress.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PLUGIN = path.resolve(__dirname, '../open-serial');
const hasUnzip = !spawnSync('unzip', ['-v']).error;

test('pack: every file of the plugin and the licence, and the same bytes every time', { skip: hasUnzip ? false : 'unzip is not installed' }, async () => {
  const { pack, version } = await import('../pack.mjs');
  assert.match(version(), /^\d+\.\d+\.\d+$/);
  const zip = pack();
  assert.ok(zip.equals(pack()));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-serial-zip-'));
  try {
    fs.writeFileSync(path.join(dir, 'a.zip'), zip);
    assert.equal(spawnSync('unzip', ['-tq', 'a.zip'], { cwd: dir }).status, 0);
    assert.equal(spawnSync('unzip', ['-q', 'a.zip'], { cwd: dir }).status, 0);
    const all = (d) => fs.readdirSync(d, { recursive: true }).filter((f) => fs.statSync(path.join(d, f)).isFile()).sort();
    assert.deepEqual(all(path.join(dir, 'open-serial')), [...all(PLUGIN), 'LICENSE'].sort());
    for (const f of all(PLUGIN)) assert.ok(fs.readFileSync(path.join(PLUGIN, f)).equals(fs.readFileSync(path.join(dir, 'open-serial', f))), f);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('pack: every folder of the plugin is closed to people who guess addresses', () => {
  for (const f of fs.readdirSync(PLUGIN, { recursive: true }).filter((n) => n.endsWith('.php'))) {
    assert.match(fs.readFileSync(path.join(PLUGIN, f), 'utf8'), /if \( ! defined\( '(?:ABSPATH|WP_UNINSTALL_PLUGIN)' \) \) \{\n\texit;/, f);
  }
});
