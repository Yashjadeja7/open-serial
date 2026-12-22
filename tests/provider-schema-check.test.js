'use strict';
// The provider checks documents with its own small schema checker (no packages at run time).
// It must agree with the spec's full validator (ajv) on everything the provider receives or sends.
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate } = require('../tools/lib/schemas');
const { check } = require('../provider/lib/schema-check');
const { readJson, clone } = require('./helpers');

const EXAMPLES = {
  library: readJson('library-export.json'),
  reviews: readJson('account-provider/reviews.json'),
  stats: readJson('account-provider/stats.json'),
  'account-provider': readJson('account-provider/openserial.json'),
  client: readJson('reader-app/client.json'),
};

test('every example the provider deals with is valid for both checkers', () => {
  for (const [kind, doc] of Object.entries(EXAMPLES)) {
    assert.deepEqual(check(doc, kind), [], kind);
    assert.deepEqual(validate(doc, kind), [], kind);
  }
});

// Small random changes: replace a value, delete a field, add an odd one. Both checkers must give
// the same yes/no answer every time.
const ODD = [null, true, false, 0, -1, 1.5, 7, 6, '', 'x', 'http://evil.example/', 'https://ok.example/a b', 'https://ok.example/é', 'https://ok.example/%zz',
  'javascript:alert(1)', 'urn:uuid:5a1e7a4e', '2026-02-30T10:00:00Z', '2026-12-01T10:00:00', '2026-12-01T25:00:00Z', '2026-12-01T10:00:00+05:30', '2024-02-29T23:59:60Z',
  'https://saltlantern.example/novel.json', 'http://localhost:8080/x', 'http://127.0.0.1/x', [], {}, ['a', 'a'], 'a'.repeat(201), 'ab', 'bookmark', 'highlight', 'note'];

function paths(value, at = []) {
  const out = [at];
  if (Array.isArray(value)) value.forEach((v, i) => out.push(...paths(v, [...at, i])));
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) out.push(...paths(v, [...at, k]));
  return out;
}

function mutate(doc, rand) {
  const d = clone(doc);
  const all = paths(d).filter((p) => p.length);
  const p = all[Math.floor(rand() * all.length)];
  const parent = p.slice(0, -1).reduce((o, k) => o[k], d);
  const last = p[p.length - 1];
  const r = rand();
  if (r < 0.2 && !Array.isArray(parent)) delete parent[last];
  else if (r < 0.3 && !Array.isArray(parent)) parent[`extra_${Math.floor(rand() * 3)}`] = ODD[Math.floor(rand() * ODD.length)];
  else parent[last] = ODD[Math.floor(rand() * ODD.length)];
  return d;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

test('the provider\'s checker agrees with ajv on 3,000 changed documents', () => {
  const rand = seeded(20261217);
  let invalid = 0;
  for (let i = 0; i < 3000; i++) {
    const kind = Object.keys(EXAMPLES)[i % 5];
    let doc = EXAMPLES[kind];
    for (let n = 1 + Math.floor(rand() * 3); n > 0; n--) doc = mutate(doc, rand);
    const ours = check(doc, kind).length === 0;
    const theirs = validate(doc, kind).length === 0;
    if (!ours) invalid++;
    assert.equal(ours, theirs, `${kind} #${i}: provider says ${ours ? 'valid' : 'invalid'} (${check(doc, kind).join('; ')}), ajv says ${theirs ? 'valid' : 'invalid'} (${validate(doc, kind).join('; ')})\n${JSON.stringify(doc).slice(0, 600)}`);
  }
  assert.ok(invalid > 1000, 'the changes really do produce invalid documents');
});

test('the checker refuses schema keywords it does not understand, instead of ignoring them', () => {
  const { SchemaSet } = require('../provider/lib/schema-check');
  assert.throws(() => new SchemaSet({ 'x.schema.json': { type: 'object', patternProperties: { '^a': { type: 'string' } } } }), /patternProperties/);
  assert.throws(() => new SchemaSet({ 'x.schema.json': { type: 'string', format: 'email' } }), /format "email"/);
});
