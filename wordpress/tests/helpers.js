'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const hasPhp = !spawnSync('php', ['-r', 'exit((extension_loaded("mbstring") && PHP_VERSION_ID >= 70400) ? 0 : 1);']).error;

// Ask run.php several questions at once: starting PHP is the slow part.
function php(cases) {
  const r = spawnSync('php', ['-d', 'memory_limit=512M', path.join(__dirname, 'run.php')], { input: JSON.stringify(cases), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`PHP stopped: ${r.stderr || r.stdout}`);
  return JSON.parse(r.stdout);
}

module.exports = { hasPhp, php };
