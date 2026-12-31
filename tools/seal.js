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
//        --profile defaults to the first author's profile in novel.json. The novel must name a profile there,
//        and the profile must list the key, or no app can check the seal.
//
//   node tools/seal.js path/to/author.json --key my-secret-seed.txt [--key-id main]
//        Sign the author's page. Needed when you change keys: add the new key, set "revoked" on the old one,
//        and sign with the OLD key, so apps that know it accept the new one (spec/6-permanence.md 4.3).
//
//   node tools/seal.js path/to/novel.json --example     (the public example key: for the examples only)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hash, sign, verify, exampleKey, keyFromSeed, readSeed } = require('./lib/integrity');

const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
const isLocal = (link) => link && !/^[a-z][a-z0-9+.-]*:/i.test(link) && !link.startsWith('//');

// A chapter's picture list (drafts D10): fill in the fingerprint of every picture, then of the list itself.
function hashPictures(pictures, fileDir) {
  const listPath = path.join(fileDir, pictures.url);
  if (!isLocal(pictures.url) || !fs.existsSync(listPath)) return false;
  const before = fs.readFileSync(listPath);
  const list = JSON.parse(before);
  let size = 0;
  for (const item of list.items) {
    const p = path.join(path.dirname(listPath), item.url);
    if (!isLocal(item.url) || !fs.existsSync(p)) { size = NaN; continue; }
    const bytes = fs.readFileSync(p);
    item.hash = hash(bytes);
    size += bytes.length;
  }
  const bytes = Buffer.from(JSON.stringify(list, null, 2) + '\n');
  if (!bytes.equals(before)) fs.writeFileSync(listPath, bytes);
  const next = { ...pictures, hash: hash(bytes), ...(size ? { size } : {}) };
  if (JSON.stringify(next) === JSON.stringify(pictures)) return false;
  Object.assign(pictures, next);
  return true;
}

// Fill content_hash for entries whose text file is local. Links are relative to the file that lists them.
function hashEntries(entries, fileDir) {
  let changed = false;
  for (const e of entries) {
    if (e.pictures && hashPictures(e.pictures, fileDir)) changed = true;
    if (!isLocal(e.content)) continue;
    const p = path.join(fileDir, e.content);
    if (!fs.existsSync(p)) continue;
    const h = hash(fs.readFileSync(p));
    if (e.content_hash !== h) { e.content_hash = h; changed = true; }
  }
  return changed;
}

// Sealed bytes that change need a later "updated", or apps can't tell the new file from an old one (permanence 4.4).
function laterThan(data, before, key) {
  const old = (() => { try { return JSON.parse(fs.readFileSync(`${before.path}.sig`, 'utf8')); } catch { return null; } })();
  const same = old && verify(before.bytes, old.signature, key.publicKeyB64) && JSON.stringify(data) === JSON.stringify(JSON.parse(before.bytes));
  if (data.updated && (!old || same)) return;
  const t = Math.max(Date.now(), data.updated && Date.parse(data.updated) < Date.now() + 86400000 ? Date.parse(data.updated) + 1000 : 0);
  data.updated = new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');
}

function writeSealed(file, data, { key, signer, keyId }) {
  const bytes = Buffer.from(JSON.stringify(data, null, 2) + '\n');
  fs.writeFileSync(file, bytes);
  const sig = { spec: '1.0', kind: 'signature', key: `${signer}#${keyId}`, algorithm: 'ed25519', signature: sign(bytes, key.privateKey), signed: now() };
  fs.writeFileSync(file + '.sig', JSON.stringify(sig, null, 2) + '\n');
  return sig;
}

function seal(novelPath, { key, keyId = 'main', profile }) {
  const dir = path.dirname(novelPath);
  const before = { path: novelPath, bytes: fs.readFileSync(novelPath) };
  const novel = JSON.parse(before.bytes);
  if (novel.kind === 'author') {
    laterThan(novel, before, key);
    return writeSealed(novelPath, novel, { key, signer: novel.self, keyId });
  }
  const signer = profile || (novel.authors && novel.authors[0] && novel.authors[0].profile);
  if (!signer) throw new Error('This novel names no author profile, so nobody could check the seal. Put an author.json with your public key online, and name it in novel.json: "authors": [ { "name": "…", "profile": "https://you.example/author.json" } ]. (Or pass --profile.)');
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
  laterThan(novel, before, key);
  return writeSealed(novelPath, novel, { key, signer, keyId });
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
  let sig;
  try { sig = seal(path.resolve(file), { key, keyId: opt('--key-id') || 'main', profile: opt('--profile') }); } catch (e) { console.log(e.message); process.exit(1); }
  console.log(`Sealed ${file}\nSigned as ${sig.key}\nPublic key (must be in author.json under that id): ${key.publicKeyB64}`);
}

module.exports = { seal };
