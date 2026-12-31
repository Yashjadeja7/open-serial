'use strict';
// Loads every JSON Schema in /schema and returns a validator per file kind.
const fs = require('fs');
const path = require('path');
const Ajv = require('ajv/dist/2020');
const addFormats = require('ajv-formats');

const SCHEMA_DIR = path.join(__dirname, '..', '..', 'schema');
const KIND_TO_FILE = {
  novel: 'novel.schema.json',
  archive: 'archive.schema.json',
  glossary: 'glossary.schema.json',
  author: 'author.schema.json',
  library: 'library.schema.json',
  'account-provider': 'provider.schema.json',
  comments: 'comments.schema.json',
  reviews: 'reviews.schema.json',
  signature: 'signature.schema.json',
  list: 'list.schema.json',
  stats: 'stats.schema.json',
  directory: 'directory.schema.json',
  'search-results': 'search-results.schema.json',
  catalog: 'catalog.schema.json',
  'review-replies': 'review-replies.schema.json',
  client: 'client.schema.json',
  'comment-counts': 'comment-counts.schema.json',
  signals: 'signals.schema.json',
  analytics: 'analytics.schema.json',
  desk: 'desk.schema.json',
  site: 'site.schema.json',
  'publish-status': 'publish-status.schema.json', // an answer without its own "kind": name it when validating
  'locked-key': 'locked-key.schema.json',
  pictures: 'pictures.schema.json', // a draft (drafts D10)
};

let cache;
function validators() {
  if (cache) return cache;
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  for (const file of fs.readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.json'))) {
    ajv.addSchema(JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8')), file);
  }
  cache = {};
  for (const [kind, file] of Object.entries(KIND_TO_FILE)) cache[kind] = ajv.getSchema(file);
  return cache;
}

// These kinds all share the novel file structure; only app wording differs.
const SERIAL_KINDS = ['novel', 'book', 'articles', 'documents'];
const isSerialKind = (kind) => SERIAL_KINDS.includes(kind);

// "/entries/6" says little to a person. The entry's own id says where to look.
function placeOf(data, pointer) {
  const m = /^\/entries\/(\d+)(\/.*)?$/.exec(pointer);
  const e = m && data.entries && data.entries[Number(m[1])];
  if (e && typeof e.id === 'string') return `Entry "${e.id}"${m[2] ? ' ' + m[2].slice(1).replace(/\//g, '.') : ''}`;
  return pointer ? pointer.slice(1).replace(/\//g, '.') : 'The file';
}

// The mistakes people make most, in plain words. Everything else keeps the schema's own message.
function plainWords(data) {
  const out = [];
  const isPrivate = data.private === true;
  for (const [i, e] of (Array.isArray(data.entries) ? data.entries : []).entries()) {
    if (!e || typeof e !== 'object') continue;
    const where = typeof e.id === 'string' ? `Entry "${e.id}"` : `Entry number ${i + 1} in the list`;
    if (e.id === undefined) out.push(`${where} has no "id": a short name that never changes, like "one"`);
    if (isPrivate) continue;
    for (const [k, what] of [['title', 'its name'], ['published', 'when it came out, like 2026-11-01T18:00:00Z'], ['access', '"free" or "locked"']]) if (e[k] === undefined) out.push(`${where} has no "${k}": ${what}`);
    if (typeof e.published === 'string' && !/T.*(Z|[+-]\d\d:\d\d)$/.test(e.published)) out.push(`${where}: "published" needs a time and a time zone, like 2026-11-01T18:00:00Z (found "${e.published}")`);
    if (e.type !== 'notice' && e.number === undefined) out.push(`${where} has no "number": its place in the story, like 1`);
    if (e.access === 'free' && e.content === undefined) out.push(`${where} is free but has no "content": the link to its text`);
    if (e.access === 'locked' && e.content !== undefined) out.push(`${where} is locked, so this public file must not link to its text: remove "content"`);
    if (e.access === 'locked' && e.pictures !== undefined) out.push(`${where} is locked, so this public file must not link to its picture list, which tells the story: remove "pictures"`);
  }
  return out;
}

// Returns [] if valid, or a list of readable error strings.
function validate(data, kind = data && data.kind) {
  const v = validators()[isSerialKind(kind) ? 'novel' : kind];
  if (!v) return [`Unknown kind "${kind}"`];
  if (v(data)) return [];
  const raw = v.errors.map((e) => `${placeOf(data, e.instancePath)} ${e.message}${e.params && e.params.allowedValues ? ' ' + JSON.stringify(e.params.allowedValues) : ''}`);
  const plain = isSerialKind(kind) || kind === 'archive' ? plainWords(data) : [];
  if (!plain.length) return raw;
  // The plain sentences already cover what the schema says about the same entries, only better.
  return [...plain, ...raw.filter((m) => !/^Entry "|^entries\.\d+|must match "(then|else|if)" schema/.test(m) || /must (match (pattern|format)|be |NOT have (more|fewer))/.test(m))];
}

module.exports = { validate, isSerialKind, SERIAL_KINDS, KINDS: Object.keys(KIND_TO_FILE), KIND_TO_FILE, SCHEMA_DIR };
