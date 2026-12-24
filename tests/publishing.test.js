'use strict';
// Publishing from a writing tool (spec/9-publishing.md): the files that go back and forth, and the locked seal.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { validate } = require('../tools/lib/schemas');
const { checkSite } = require('../tools/lib/rules');
const { hash, keyFromSeed, newKey, exampleKey } = require('../tools/lib/integrity');
const { EX, readJson, clone, codes } = require('./helpers');

const desk = () => clone(readJson('author-account/desk.json'));
const site = () => clone(readJson('author-account/site.json'));
const status = () => clone(readJson('author-account/publish-status.json'));
const lock = () => clone(readJson('author-account/locked-key.json'));
const bytes = (f) => fs.readFileSync(path.join(EX, f));

test('the examples are valid', () => {
  for (const d of [desk(), site(), lock()]) assert.deepEqual(validate(d), []);
  assert.deepEqual(validate(status(), 'publish-status'), []);
  assert.deepEqual(checkSite(site(), { now: '2026-11-29T00:00:00Z' }), []);
});

test('the example site is really the smallest novel, and the desk really holds the locked seal', () => {
  const [now] = site().versions;
  for (const f of ['novel.json', '1.md']) assert.deepEqual(now.files[`my-novel/${f}`], { hash: hash(bytes(`smallest/${f}`)), size: bytes(`smallest/${f}`).length }, `${f} changed: run the example again`);
  assert.equal(desk().files[`seals/${lock().public_key}.json`].hash, hash(bytes('author-account/locked-key.json')));
});

const PATHS = [['novels/x/project.json', true], ['a', true], ['.hidden', true], ['a/..b/c', true], ['नमक/एक.md', true], ['', false], ['/a', false], ['a/', false], ['a//b', false], ['..', false], ['a/../b', false], ['./a', false], ['a/.', false], ['a\\b', false], ['a\u0000b', false], ['x'.repeat(301), false]];
test('paths in a desk are plain paths', () => {
  for (const [p, ok] of PATHS) { const d = desk(); d.files = { [p]: { hash: hash(Buffer.from('x')), size: 1 } }; assert.equal(validate(d).length === 0, ok, JSON.stringify(p)); }
});

const file = { hash: hash(Buffer.from('x')), size: 1 };
const CASES = [
  ['a desk with nothing in it', desk, (d) => (d.files = {}), true],
  ['a desk file without a size', desk, (d) => delete d.files['profile.json'].size, false],
  ['a desk file with a fingerprint of another kind', desk, (d) => (d.files['profile.json'].hash = 'md5-abc'), false],
  ['a site with one version', site, (s) => s.versions.pop(), true],
  ['a site whose first version says from: null', site, (s) => (s.versions[0].from = null), true],
  ['a site with no versions', site, (s) => (s.versions = []), false],
  ['a site whose first version is for later', site, (s) => (s.versions[0].from = '2026-12-01T00:00:00Z'), false],
  ['a later version without a date', site, (s) => delete s.versions[1].from, false],
  ['a first version with no files', site, (s) => (s.versions[0].files = {}), false],
  ['a later version that only takes a file away', site, (s) => Object.assign(s.versions[1], { files: {}, remove: ['salt/old.md'] }), true],
  ['61 versions', site, (s) => { for (let i = 0; i < 59; i++) s.versions.push({ from: `2027-01-01T00:00:${String(i).padStart(2, '0')}Z`, files: { 'a.md': file } }); }, false],
  ['a locked seal of a later kind', lock, (k) => { k.kdf = { name: 'ARGON2ID', memory: 65536 }; k.cipher = 'XCHACHA20-POLY1305'; k.iv = 'x'; }, true],
  ['a locked seal with a weak lock', lock, (k) => (k.kdf.iterations = 1000), false],
  ['a locked seal without its salt', lock, (k) => delete k.kdf.salt, false],
  ['a locked seal that is cut short', lock, (k) => (k.data = k.data.slice(0, 40)), false],
];
for (const [name, load, change, valid] of CASES) test(`schema ${valid ? 'accepts' : 'rejects'}: ${name}`, () => { const d = load(); change(d); assert.equal(validate(d).length === 0, valid, validate(d).join('; ')); });

test('a status before a name is chosen, and one that was stopped', () => {
  const s = status();
  assert.deepEqual(validate({ ...s, name: null, address: null, site: null }, 'publish-status'), []);
  assert.deepEqual(validate({ ...s, stopped: 'A court told us to.' }, 'publish-status'), []);
  assert.deepEqual(validate({ ...s, novels: [{ folder: 'my-novel' }] }, 'publish-status'), [], 'a service that counts nothing');
  assert.notDeepEqual(validate({ ...s, novels: [{ folder: 'my-novel', analytics: { url: '/analytics', since: 'yesterday' } }] }, 'publish-status'), []);
  assert.notDeepEqual(validate({ ...s, address: 'https://accounts.readers.example/@a-writer' }, 'publish-status'), [], 'an address is a folder, so it ends in /');
});

const RULES = [
  ['E_SITE_ORDER', 'a later version that is already in the past', (s) => (s.versions[1].from = '2026-11-01T00:00:00Z')],
  ['E_SITE_ORDER', 'versions out of order', (s) => s.versions.push({ from: '2026-12-01T00:00:00Z', files: { 'a.md': file } })],
  ['E_SITE_FILE', 'a hidden file', (s) => (s.versions[0].files['.git/config'] = file)],
  ['E_SITE_FILE', 'a program', (s) => (s.versions[0].files['my-novel/app.js'] = file)],
  ['E_SITE_FILE', 'a file without a kind', (s) => (s.versions[0].files.seed = file)],
];
for (const [code, name, change] of RULES) test(`rule ${code}: ${name}`, () => { const s = site(); change(s); assert.ok(codes(checkSite(s, { now: '2026-11-29T00:00:00Z' })).includes(code)); });

// The recipe in publishing §8, written out with nothing but the standard library.
function open(box, phrase) {
  const words = phrase.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const key = crypto.pbkdf2Sync(words, Buffer.from(box.kdf.salt, 'base64url'), box.kdf.iterations, 32, 'sha256');
  const all = Buffer.from(box.data, 'base64url');
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64url'));
  d.setAAD(Buffer.from(box.public_key, 'utf8'));
  d.setAuthTag(all.subarray(-16));
  return Buffer.concat([d.update(all.subarray(0, -16)), d.final()]);
}
test('the locked seal opens with the phrase, however it is typed, and gives back the right key', () => {
  for (const phrase of ['seven salted lanterns on the marsh', '  Seven Salted  Lanterns on the MARSH ']) assert.equal(keyFromSeed(open(lock(), phrase)).publicKeyB64, exampleKey().publicKeyB64);
});
test('the locked seal stays shut for another phrase, and can\'t be passed off as another author\'s', () => {
  assert.throws(() => open(lock(), 'seven salted lanterns on the beach'));
  assert.throws(() => open({ ...lock(), public_key: newKey().publicKeyB64 }, 'seven salted lanterns on the marsh'));
});
