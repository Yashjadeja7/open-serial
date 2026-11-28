#!/usr/bin/env node
'use strict';
// "Seal" a novel before publishing: fill in every content_hash and archive hash, then sign novel.json.
//
//   node tools/seal.js --new-key my-secret-seed.txt
//        Make a new secret key (keep the file secret and backed up; never put it in your novel folder).
//        Prints the public key to add to your author.json "keys".
//
//   node tools/seal.js path/to/novel.json --key my-secret-seed.txt [--key-id main] [--profile https://you.example/author.json]
//        Seal and sign. --key-id must match the key's "id" in author.json (default "main").
//        --profile defaults to the first author's profile in novel.json.
//
//   node tools/seal.js path/to/novel.json --example     (the public example key: for the examples only)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hash, sign, exampleKey, keyFromSeed, readSeed } = require('./lib/integrity');

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const isLocal = (link) => link && !/^[a-z][a-z0-9+.-]*:/i.test(link) && !link.startsWith('//');

// Fill content_hash for entries whose text file is local. Links are relative to the file that lists them.
function hashEntries(entries, fileDir) {
  let changed = false;
  for (const e of entries) {
    if (!isLocal(e.content)) continue;
    const p = path.join(fileDir, e.content);
    if (!fs.existsSync(p)) continue;
    const h = hash(fs.readFileSync(p));
    if (e.content_hash !== h) { e.content_hash = h; changed = true; }
  }
  return changed;
}

function seal(novelPath, { key, keyId = 'main', profile }) {
  const dir = path.dirname(novelPath);
  const novel = JSON.parse(fs.readFileSync(novelPath, 'utf8'));
  for (const a of novel.archives || []) {
    const p = path.join(dir, a.url);
    const arch = JSON.parse(fs.readFileSync(p, 'utf8'));
    const archBefore = fs.readFileSync(p);
    if (hashEntries(arch.entries, path.dirname(p))) a.updated = now(); // core 5.5: archive changed -> updated changes
    const bytes = Buffer.from(JSON.stringify(arch, null, 2) + '\n');
    if (!bytes.equals(archBefore)) fs.writeFileSync(p, bytes);
    a.hash = hash(bytes);
  }
  hashEntries(novel.entries, dir);
  if (!novel.updated) novel.updated = now();
  const bytes = Buffer.from(JSON.stringify(novel, null, 2) + '\n');
  fs.writeFileSync(novelPath, bytes);
  const signer = profile || (novel.authors && novel.authors[0] && novel.authors[0].profile);
  if (!signer) throw new Error('No author profile: pass --profile');
  const sig = { spec: '1.0', kind: 'signature', key: `${signer}#${keyId}`, algorithm: 'ed25519', signature: sign(bytes, key.privateKey), signed: now() };
  fs.writeFileSync(novelPath + '.sig', JSON.stringify(sig, null, 2) + '\n');
  return sig;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  if (args[0] === '--new-key') {
    const file = args[1];
    if (!file) { console.log('Usage: node tools/seal.js --new-key my-secret-seed.txt'); process.exit(1); }
    if (fs.existsSync(file)) { console.log(`${file} already exists; not overwriting it.`); process.exit(1); }
    const seed = crypto.randomBytes(32);
    fs.writeFileSync(file, seed.toString('hex') + '\n', { mode: 0o600 });
    console.log(`Secret key written to ${file}. Keep it secret and backed up.`);
    console.log(`Public key for author.json: ${keyFromSeed(seed).publicKeyB64}`);
    process.exit(0);
  }
  const file = args[0];
  let key;
  if (args.includes('--example')) key = exampleKey();
  else if (opt('--key')) {
    const seedPath = path.resolve(opt('--key'));
    if (seedPath.startsWith(path.resolve(path.dirname(file)) + path.sep)) {
      console.log('Refusing: the secret key file is inside the novel folder, so it could be published. Move it elsewhere.');
      process.exit(1);
    }
    key = keyFromSeed(readSeed(fs.readFileSync(seedPath)));
  } else {
    console.log('Usage: node tools/seal.js novel.json --key seed.txt [--key-id main] [--profile URL]   (or --new-key seed.txt)');
    process.exit(1);
  }
  const sig = seal(path.resolve(file), { key, keyId: opt('--key-id') || 'main', profile: opt('--profile') });
  console.log(`Sealed ${file}\nSigned as ${sig.key}\nPublic key (must be in author.json under that id): ${key.publicKeyB64}`);
}

module.exports = { seal };
