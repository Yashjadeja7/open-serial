'use strict';
// Finds fields that look misspelt: "raiting" for "rating", "coverAlt" for "cover_alt".
//
// Unknown fields are allowed (that's how later versions and extensions work, README V2), so a misspelt
// one passes every schema and the author never learns why their rating doesn't show. We only speak up
// when an unknown name is very close to a known one in the same place. The known names come from the
// schemas themselves, so this never needs its own list. Names starting with x_ or x- are always silent.
const fs = require('fs');
const path = require('path');
const { KIND_TO_FILE, SCHEMA_DIR, isSerialKind } = require('./schemas');

const files = new Map();
function schemaFile(name) {
  if (!files.has(name)) files.set(name, JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, name), 'utf8')));
  return files.get(name);
}
function follow(ref, file) {
  const [target, pointer = ''] = ref.split('#');
  const name = target ? path.basename(target) : file;
  let node = schemaFile(name);
  for (const part of pointer.split('/').filter(Boolean)) node = node && node[part.replace(/~1/g, '/').replace(/~0/g, '~')];
  return { schema: node, file: name };
}

// Every schema that can describe the same value: the schema itself, what it refers to, and its branches.
function* views(schema, file, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 12) return;
  yield { schema, file };
  if (schema.$ref) { const r = follow(schema.$ref, file); yield* views(r.schema, r.file, depth + 1); }
  for (const k of ['allOf', 'anyOf', 'oneOf']) for (const s of schema[k] || []) yield* views(s, file, depth + 1);
  for (const k of ['then', 'else']) if (schema[k]) yield* views(schema[k], file, depth + 1);
}

// How many single-letter slips (add, drop, change, swap two neighbours) turn a into b.
function slips(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
const bare = (s) => s.toLowerCase().replace(/[-_ ]/g, '');

// The known name an unknown one was probably meant to be, or null.
function meant(name, known) {
  if (/^x[-_]/i.test(name) || name.length < 3) return null;
  let best = null;
  for (const k of known) {
    if (bare(k) === bare(name)) return k;
    const allowed = Math.min(name.length, k.length) >= 8 ? 2 : Math.min(name.length, k.length) >= 4 ? 1 : 0;
    const n = slips(name.toLowerCase(), k);
    if (n <= allowed && (!best || n < best.n)) best = { n, k };
  }
  return best && best.k;
}

// Returns [{ at, name, meant }] for one parsed file.
function unknownFields(data, kind = data && data.kind) {
  const file = isSerialKind(kind) ? 'novel.schema.json' : KIND_TO_FILE[kind];
  const out = [];
  if (!file) return out;
  const visit = (value, schemas, at) => {
    if (!value || typeof value !== 'object') return;
    const all = schemas.flatMap(({ schema, file: f }) => [...views(schema, f)]);
    if (Array.isArray(value)) {
      const items = all.filter((v) => v.schema.items && typeof v.schema.items === 'object').map((v) => ({ schema: v.schema.items, file: v.file }));
      if (items.length) value.forEach((x, i) => visit(x, items, `${at}[${i}]`));
      return;
    }
    const known = new Map();
    const maps = []; // objects keyed by anything (paths, paragraph numbers): only their values are checked
    for (const { schema, file: f } of all) {
      for (const [k, s] of Object.entries(schema.properties || {})) known.set(k, [...(known.get(k) || []), { schema: s, file: f }]);
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') maps.push({ schema: schema.additionalProperties, file: f });
    }
    for (const [k, v] of Object.entries(value)) {
      const where = at ? `${at}.${k}` : k;
      if (known.has(k)) visit(v, known.get(k), where);
      else if (maps.length) visit(v, maps, where);
      else if (known.size) {
        const m = meant(k, [...known.keys()].filter((x) => value[x] === undefined));
        if (m) out.push({ at: at || 'the top level', name: k, meant: m });
      }
    }
  };
  visit(data, [{ schema: schemaFile(file), file }], '');
  return out;
}

const fieldProblems = (data, kind) => unknownFields(data, kind).map((u) => ({ level: 'warning', code: 'W_UNKNOWN_FIELD', message: `"${u.name}" (at ${u.at}) isn't a field this version knows, so apps ignore it. Did you mean "${u.meant}"?` }));

module.exports = { unknownFields, fieldProblems };
