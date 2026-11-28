'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EX = path.join(ROOT, 'examples');
const SL = path.join(EX, 'the-salt-lantern');

const readJson = (p) => JSON.parse(fs.readFileSync(path.join(EX, p), 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const codes = (problems) => problems.map((p) => p.code);

// The Salt Lantern with its archive and chapter texts, ready for rules.checkNovel().
function saltLantern() {
  const novel = readJson('the-salt-lantern/novel.json');
  const archive = readJson('the-salt-lantern/archive-001.json');
  const archives = new Map([['https://saltlantern.example/archive-001.json', archive]]);
  const texts = new Map();
  for (const f of fs.readdirSync(path.join(SL, 'chapters')).filter((f) => f.endsWith('.md'))) {
    texts.set(`https://saltlantern.example/chapters/${f}`, fs.readFileSync(path.join(SL, 'chapters', f), 'utf8'));
  }
  return { novel, archive, archives, texts };
}

module.exports = { ROOT, EX, SL, readJson, clone, codes, saltLantern };
