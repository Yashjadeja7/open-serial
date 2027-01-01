'use strict';
// Permanence: hashes and signatures let a copy from anywhere (mirror, torrent, USB stick) be checked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hash, newKey, exampleKey, sign, verify, verifySignatureFile, readSeed } = require('../tools/lib/integrity');
const { validate } = require('../tools/lib/schemas');
const { validateFolder } = require('../tools/validate');
const { seal } = require('../tools/seal');
const { EX, readJson, clone, codes } = require('./helpers');

function copyExamples() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openserial-'));
  fs.cpSync(EX, dir, { recursive: true });
  return dir;
}
const allCodes = (dir) => validateFolder(dir).results.flatMap((r) => codes(r.problems));
const withCopy = (fn) => { const dir = copyExamples(); try { fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

test('hash format matches the schema', () => {
  assert.match(hash(Buffer.from('hello')), /^sha256-[A-Za-z0-9+/]{43}=$/);
  assert.equal(hash(Buffer.from('hello')), 'sha256-LPJNul+wow4m6DsqxbninhsWHlwfp0JecwQzYpOLmCQ=');
});

test('sign and verify: right key passes, changed bytes or wrong key fail', () => {
  const k = newKey();
  const other = newKey();
  const sig = sign(Buffer.from('chapter text'), k.privateKey);
  assert.equal(verify(Buffer.from('chapter text'), sig, k.publicKeyB64), true);
  assert.equal(verify(Buffer.from('chapter text!'), sig, k.publicKeyB64), false);
  assert.equal(verify(Buffer.from('chapter text'), sig, other.publicKeyB64), false);
  assert.equal(verify(Buffer.from('x'), 'not-a-signature', k.publicKeyB64), false);
});

test('the example novel and the example comics are signed by their author', () => {
  const { signed, results } = validateFolder(EX);
  assert.deepEqual(signed.map((s) => s.novel).sort(), ['https://saltlantern.example/novel.json', 'https://tamsinvale.example/soot-borrows-an-umbrella/novel.json', 'https://tamsinvale.example/star-that-slipped/novel.json']);
  assert.ok(!results.some((r) => r.problems.some((p) => p.level === 'error')));
});

test('a mirror copy in a different place still verifies (same bytes, same signature)', () => {
  withCopy((dir) => {
    const bytes = fs.readFileSync(path.join(dir, 'the-salt-lantern/novel.json'));
    const sig = JSON.parse(fs.readFileSync(path.join(dir, 'the-salt-lantern/novel.json.sig'), 'utf8'));
    assert.equal(verifySignatureFile(bytes, sig, readJson('tamsin-vale/author.json')).ok, true);
  });
});

test('tampered novel file: signature fails', () => {
  withCopy((dir) => {
    const f = path.join(dir, 'the-salt-lantern/novel.json');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('The Salt Lantern', 'The Salt Lantern (pirated)'));
    assert.ok(allCodes(dir).includes('E_SIGNATURE'));
  });
});

test('tampered chapter: hash fails (even though novel.json is untouched)', () => {
  withCopy((dir) => {
    const f = path.join(dir, 'the-salt-lantern/chapters/003-what-ilse-kept.md');
    fs.appendFileSync(f, '\nBuy cheap coins at scam.example!\n');
    assert.ok(allCodes(dir).includes('E_HASH_MISMATCH'));
  });
});

test('tampered archive: hash fails', () => {
  withCopy((dir) => {
    const f = path.join(dir, 'the-salt-lantern/archive-001.json');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('Low Tide', 'Low Tied'));
    assert.ok(allCodes(dir).includes('E_HASH_MISMATCH'));
  });
});

test('revoked key: never trusted again', () => {
  const author = clone(readJson('tamsin-vale/author.json'));
  author.keys[0].revoked = '2026-12-01T00:00:00Z';
  const bytes = fs.readFileSync(path.join(EX, 'the-salt-lantern/novel.json'));
  const sig = readJson('the-salt-lantern/novel.json.sig');
  assert.equal(verifySignatureFile(bytes, sig, author).ok, false);
});

test('signature from someone who is not the novel\'s author is rejected', () => {
  const impostor = { self: 'https://impostor.example/author.json', keys: [] };
  const bytes = fs.readFileSync(path.join(EX, 'the-salt-lantern/novel.json'));
  const sig = readJson('the-salt-lantern/novel.json.sig');
  assert.equal(verifySignatureFile(bytes, sig, impostor).ok, false);
});

test('seal tool: an author with a new key seals their novels and they verify', () => {
  withCopy((dir) => {
    const key = newKey();
    const authorFile = path.join(dir, 'tamsin-vale/author.json');
    const author = JSON.parse(fs.readFileSync(authorFile, 'utf8'));
    author.keys = [{ id: 'k2026', type: 'ed25519', public_key: key.publicKeyB64, created: '2026-11-29T00:00:00Z' }];
    fs.writeFileSync(authorFile, JSON.stringify(author, null, 2));
    // Edit a chapter, then re-seal: hashes and signature are refreshed.
    fs.appendFileSync(path.join(dir, 'the-salt-lantern/chapters/003-what-ilse-kept.md'), '\nA new last line.\n');
    seal(path.join(dir, 'the-salt-lantern/novel.json'), { key, keyId: 'k2026' });
    seal(path.join(dir, 'tamsin-vale/star-that-slipped/novel.json'), { key, keyId: 'k2026' });
    seal(path.join(dir, 'tamsin-vale/soot-borrows-an-umbrella/novel.json'), { key, keyId: 'k2026' });
    const { results, signed } = validateFolder(dir);
    assert.deepEqual(results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => p.message)), []);
    assert.equal(signed.length, 3);
  });
});

test('the example key is public and clearly marked: it rebuilds the same key every time', () => {
  assert.equal(exampleKey().publicKeyB64, readJson('tamsin-vale/author.json').keys[0].public_key);
});

test('signature file schema', () => {
  const sig = readJson('the-salt-lantern/novel.json.sig');
  assert.deepEqual(validate(sig, 'signature'), []);
  assert.notDeepEqual(validate({ ...sig, signature: 'short' }, 'signature'), []);
  assert.notDeepEqual(validate({ ...sig, key: 'https://tamsinvale.example/author.json' }, 'signature'), []);
});

test('a future signature algorithm is "can\'t check", not "invalid"', () => {
  const sig = { ...readJson('the-salt-lantern/novel.json.sig'), algorithm: 'mldsa65', signature: 'future-format' };
  assert.deepEqual(validate(sig, 'signature'), []);
  const res = verifySignatureFile(Buffer.from('x'), sig, readJson('tamsin-vale/author.json'));
  assert.equal(res.ok, false);
  assert.equal(res.unknown, true);
});

// ---- key pinning (spec/6-permanence.md 4.2-4.3)
const novelBytes = () => fs.readFileSync(path.join(EX, 'the-salt-lantern/novel.json'));
const exampleSig = () => readJson('the-salt-lantern/novel.json.sig');

test('pinned key: the genuine signature passes when the app already knows the key', () => {
  const author = readJson('tamsin-vale/author.json');
  assert.equal(verifySignatureFile(novelBytes(), exampleSig(), author, { pinned: [author.keys[0].public_key] }).ok, true);
});

test('pinned key: someone who takes over the author\'s domain and publishes a new key is caught', () => {
  const thief = newKey();
  const author = clone(readJson('tamsin-vale/author.json'));
  const pinnedBefore = [author.keys[0].public_key];
  author.keys = [{ id: 'main', type: 'ed25519', public_key: thief.publicKeyB64, created: '2027-01-01T00:00:00Z' }];
  const forged = { ...exampleSig(), signature: sign(novelBytes(), thief.privateKey) };
  assert.equal(verifySignatureFile(novelBytes(), forged, author).ok, true, 'without pinning, the forgery looks fine');
  const res = verifySignatureFile(novelBytes(), forged, author, { pinned: pinnedBefore });
  assert.equal(res.ok, false);
  assert.equal(res.keyChanged, true);
});

test('pinned key: a mirror that swaps in its own profile and key is caught', () => {
  const mirrorKey = newKey();
  const mirrorProfile = { self: 'https://mirror.example/author.json', keys: [{ id: 'm', type: 'ed25519', public_key: mirrorKey.publicKeyB64, created: '2027-01-01T00:00:00Z' }] };
  const sig = { ...exampleSig(), key: 'https://mirror.example/author.json#m', signature: sign(novelBytes(), mirrorKey.privateKey) };
  const pinned = [readJson('tamsin-vale/author.json').keys[0].public_key];
  assert.equal(verifySignatureFile(novelBytes(), sig, mirrorProfile, { pinned }).ok, false);
});

test('seal tool: key rotation with --key-id signs as the new key', () => {
  withCopy((dir) => {
    const key = newKey();
    const authorFile = path.join(dir, 'tamsin-vale/author.json');
    const author = JSON.parse(fs.readFileSync(authorFile, 'utf8'));
    author.keys[0].revoked = '2026-12-01T00:00:00Z';
    author.keys.push({ id: 'k2027', type: 'ed25519', public_key: key.publicKeyB64, created: '2026-12-01T00:00:00Z' });
    fs.writeFileSync(authorFile, JSON.stringify(author, null, 2));
    const sig = seal(path.join(dir, 'the-salt-lantern/novel.json'), { key, keyId: 'k2027' });
    assert.ok(sig.key.endsWith('#k2027'));
    assert.equal(validateFolder(dir).signed.length, 1);
  });
});

test('seal tool: editing an archived chapter bumps the archive\'s updated time', () => {
  withCopy((dir) => {
    const novelFile = path.join(dir, 'the-salt-lantern/novel.json');
    const before = JSON.parse(fs.readFileSync(novelFile, 'utf8')).archives[0].updated;
    fs.appendFileSync(path.join(dir, 'the-salt-lantern/chapters/001-low-tide.md'), '\nOne more line.\n');
    seal(novelFile, { key: exampleKey() });
    const after = JSON.parse(fs.readFileSync(novelFile, 'utf8')).archives[0];
    assert.notEqual(after.updated, before);
    assert.deepEqual(validateFolder(dir).results.flatMap((r) => r.problems.filter((p) => p.level === 'error')), []);
  });
});

test('seed files from any editor work, including UTF-16 from Windows PowerShell', () => {
  const hex = 'ab'.repeat(32);
  const expected = Buffer.from(hex, 'hex');
  assert.deepEqual(readSeed(Buffer.from(hex + '\n')), expected);
  assert.deepEqual(readSeed(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(hex + '\r\n')])), expected);
  assert.deepEqual(readSeed(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(hex + '\r\n', 'utf16le')])), expected);
  assert.throws(() => readSeed(Buffer.from('not hex')));
});

test('a signed novel needs "updated" so apps can refuse older copies', () => {
  withCopy((dir) => {
    const f = path.join(dir, 'the-salt-lantern/novel.json');
    const n = JSON.parse(fs.readFileSync(f, 'utf8'));
    delete n.updated;
    fs.writeFileSync(f, JSON.stringify(n, null, 2) + '\n');
    assert.ok(allCodes(dir).includes('E_SIGNED_NO_UPDATED'));
  });
});
