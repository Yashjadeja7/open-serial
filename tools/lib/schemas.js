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

// Returns [] if valid, or a list of readable error strings.
function validate(data, kind = data && data.kind) {
  const v = validators()[isSerialKind(kind) ? 'novel' : kind];
  if (!v) return [`Unknown kind "${kind}"`];
  if (v(data)) return [];
  return v.errors.map((e) => `${e.instancePath || '/'} ${e.message}${e.params && e.params.allowedValues ? ' ' + JSON.stringify(e.params.allowedValues) : ''}`);
}

module.exports = { validate, isSerialKind, SERIAL_KINDS, KINDS: Object.keys(KIND_TO_FILE), KIND_TO_FILE, SCHEMA_DIR };
