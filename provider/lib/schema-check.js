'use strict';
// A small JSON Schema checker with no packages, so the provider can check what it receives and sends
// against the standard's own schema files (../../schema) at run time.
// It understands every keyword those files use; anything else stops it at start-up rather than being
// silently ignored. The tests compare it with the full validator (ajv) on many documents.
const path = require('path');

// Loaded with plain require() calls (not a folder listing) so deployment tools that trace files,
// like Vercel's, include them.
const SCHEMA_FILES = {
  'novel.schema.json': require('../../schema/novel.schema.json'),
  'library.schema.json': require('../../schema/library.schema.json'),
  'reviews.schema.json': require('../../schema/reviews.schema.json'),
  'stats.schema.json': require('../../schema/stats.schema.json'),
  'provider.schema.json': require('../../schema/provider.schema.json'),
  'client.schema.json': require('../../schema/client.schema.json'),
};
const ANNOTATIONS = new Set(['$schema', '$id', '$defs', 'title', 'description', 'default', 'examples', '$comment', 'deprecated', 'readOnly', 'writeOnly']);
const KEYWORDS = new Set([
  '$ref', 'type', 'const', 'enum', 'required', 'properties', 'additionalProperties', 'propertyNames', 'dependentRequired',
  'items', 'minItems', 'maxItems', 'uniqueItems', 'minLength', 'maxLength', 'pattern', 'minimum', 'maximum',
  'exclusiveMinimum', 'exclusiveMaximum', 'format', 'allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else',
]);

// ---------- formats (the same rules as the ajv-formats package's full mode) ----------

const DATE_TIME = /^(\d\d\d\d)-(\d\d)-(\d\d)t(\d\d):(\d\d):(\d\d)(?:\.\d+)?(z|([+-])(\d\d)(?::?(\d\d))?)$/i;
const DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
function isDateTime(s) {
  const m = DATE_TIME.exec(s);
  if (!m) return false;
  const [year, month, day, hr, min, sec] = m.slice(1, 7).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  if (month < 1 || month > 12 || day < 1 || day > (month === 2 && leap ? 29 : DAYS[month])) return false;
  const sign = m[8] === '-' ? -1 : 1;
  const tzH = Number(m[9] || 0);
  const tzM = Number(m[10] || 0);
  if (tzH > 23 || tzM > 59) return false;
  if (hr <= 23 && min <= 59 && sec < 60) return true;
  // A leap second is only valid at 23:59:60 UTC.
  const utcMin = min - tzM * sign;
  const utcHr = hr - tzH * sign - (utcMin < 0 ? 1 : 0);
  return (utcHr === 23 || utcHr === -1) && (utcMin === 59 || utcMin === -1) && sec < 61;
}

// URIs: the same regular expressions as the ajv-formats package (MIT License, Copyright (c) 2020
// Evgeny Poberezkin), so this checker and the spec's validator always agree.
const URI = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
const URI_REFERENCE = /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
const isUri = (s) => /\/|:/.test(s) && URI.test(s);
const isUriReference = (s) => URI_REFERENCE.test(s);
const FORMATS = { 'date-time': isDateTime, uri: isUri, 'uri-reference': isUriReference };

// ---------- the checker ----------

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const isType = (v, t) => (t === 'number' ? typeof v === 'number' && Number.isFinite(v) : t === 'integer' ? Number.isInteger(v) : typeOf(v) === t);
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeOf(a) !== typeOf(b) && !(typeof a === 'number' && typeof b === 'number')) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (a && typeof a === 'object') {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
  }
  return false;
}
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

class SchemaSet {
  constructor(files = SCHEMA_FILES) {
    this.files = new Map(Object.entries(files));
    this.regexps = new Map();
    for (const [f, s] of this.files) this.lint(s, f);
  }

  // Refuse keywords this checker doesn't know, so a future schema change can't be silently ignored.
  lint(schema, file, where = '') {
    if (typeof schema === 'boolean') return;
    for (const [k, v] of Object.entries(schema)) {
      if (k === '$defs' || k === 'properties') { for (const [n, s] of Object.entries(v)) this.lint(s, file, `${where}/${k}/${n}`); continue; }
      if (ANNOTATIONS.has(k)) continue;
      if (!KEYWORDS.has(k)) throw new Error(`schema-check: ${file}${where} uses "${k}", which this checker doesn't support`);
      if (k === 'format' && !FORMATS[v]) throw new Error(`schema-check: ${file}${where} uses format "${v}", which this checker doesn't support`);
      if (['items', 'additionalProperties', 'propertyNames', 'not', 'if', 'then', 'else'].includes(k) && typeof v === 'object') this.lint(v, file, `${where}/${k}`);
      if (['allOf', 'anyOf', 'oneOf'].includes(k)) v.forEach((s, i) => this.lint(s, file, `${where}/${k}/${i}`));
    }
  }

  resolve(ref, file) {
    const [target, pointer = ''] = ref.split('#');
    const f = target ? path.basename(target) : file;
    let node = this.files.get(f);
    if (!node) throw new Error(`schema-check: unknown schema file ${f}`);
    for (const part of pointer.split('/').filter(Boolean)) node = node[decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~')];
    if (node === undefined) throw new Error(`schema-check: can't resolve ${ref} from ${file}`);
    return { schema: node, file: f };
  }

  regexp(source) {
    if (!this.regexps.has(source)) this.regexps.set(source, new RegExp(source, 'u'));
    return this.regexps.get(source);
  }

  // Returns a list of "path message" strings; empty means valid.
  check(value, file, pointer = '') {
    const root = pointer ? this.resolve(`${file}#${pointer}`, file) : { schema: this.files.get(file), file };
    if (!root.schema) throw new Error(`schema-check: unknown schema ${file}`);
    const errors = [];
    this.visit(value, root.schema, root.file, '', errors);
    return errors;
  }

  visit(v, s, file, at, errors) {
    if (s === true) return;
    if (s === false) { errors.push(`${at || '/'} is not allowed`); return; }
    const fail = (msg) => errors.push(`${at || '/'} ${msg}`);
    if (s.$ref) {
      const r = this.resolve(s.$ref, file);
      this.visit(v, r.schema, r.file, at, errors);
    }
    if (s.type !== undefined) {
      const types = Array.isArray(s.type) ? s.type : [s.type];
      if (!types.some((t) => isType(v, t))) { fail(`must be ${types.join(' or ')}`); return; }
    }
    if (has(s, 'const') && !deepEqual(v, s.const)) fail(`must be ${JSON.stringify(s.const)}`);
    if (s.enum && !s.enum.some((e) => deepEqual(v, e))) fail(`must be one of ${JSON.stringify(s.enum)}`);

    if (typeof v === 'string') {
      if (s.minLength !== undefined || s.maxLength !== undefined) {
        const n = [...v].length;
        if (s.minLength !== undefined && n < s.minLength) fail(`must have at least ${s.minLength} characters`);
        if (s.maxLength !== undefined && n > s.maxLength) fail(`must have at most ${s.maxLength} characters`);
      }
      if (s.pattern !== undefined && !this.regexp(s.pattern).test(v)) fail(`must match pattern "${s.pattern}"`);
      if (s.format && !FORMATS[s.format](v)) fail(`must be a valid ${s.format}`);
    }
    if (typeof v === 'number') {
      if (s.minimum !== undefined && v < s.minimum) fail(`must be >= ${s.minimum}`);
      if (s.maximum !== undefined && v > s.maximum) fail(`must be <= ${s.maximum}`);
      if (s.exclusiveMinimum !== undefined && v <= s.exclusiveMinimum) fail(`must be > ${s.exclusiveMinimum}`);
      if (s.exclusiveMaximum !== undefined && v >= s.exclusiveMaximum) fail(`must be < ${s.exclusiveMaximum}`);
    }
    if (Array.isArray(v)) {
      if (s.minItems !== undefined && v.length < s.minItems) fail(`must have at least ${s.minItems} items`);
      if (s.maxItems !== undefined && v.length > s.maxItems) fail(`must have at most ${s.maxItems} items`);
      if (s.uniqueItems) {
        const seen = new Set();
        for (const item of v) {
          const key = typeof item === 'object' && item !== null ? null : `${typeOf(item)}:${item}`;
          if (key ? seen.has(key) : v.some((o) => o !== item && deepEqual(o, item))) { fail('must not have duplicate items'); break; }
          if (key) seen.add(key);
        }
      }
      if (s.items !== undefined) v.forEach((item, i) => this.visit(item, s.items, file, `${at}/${i}`, errors));
    }
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of s.required || []) if (!has(v, k)) fail(`must have required property '${k}'`);
      for (const [k, deps] of Object.entries(s.dependentRequired || {})) {
        if (has(v, k)) for (const d of deps) if (!has(v, d)) fail(`must have property '${d}' when '${k}' is present`);
      }
      for (const k of Object.keys(v)) {
        const where = `${at}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`;
        if (s.propertyNames !== undefined) {
          const sub = [];
          this.visit(k, s.propertyNames, file, where, sub);
          if (sub.length) fail(`property name '${k}' is invalid`);
        }
        if (s.properties && has(s.properties, k)) this.visit(v[k], s.properties[k], file, where, errors);
        else if (s.additionalProperties !== undefined) {
          if (s.additionalProperties === false) fail(`must NOT have additional property '${k}'`);
          else this.visit(v[k], s.additionalProperties, file, where, errors);
        }
      }
    }
    for (const sub of s.allOf || []) this.visit(v, sub, file, at, errors);
    if (s.anyOf && !s.anyOf.some((sub) => this.passes(v, sub, file))) fail('must match a schema in anyOf');
    if (s.oneOf && s.oneOf.filter((sub) => this.passes(v, sub, file)).length !== 1) fail('must match exactly one schema in oneOf');
    if (s.not !== undefined && this.passes(v, s.not, file)) fail('must NOT be valid');
    if (s.if !== undefined) {
      const branch = this.passes(v, s.if, file) ? s.then : s.else;
      if (branch !== undefined) this.visit(v, branch, file, at, errors);
    }
  }

  passes(v, s, file) {
    const sub = [];
    this.visit(v, s, file, '', sub);
    return sub.length === 0;
  }
}

let shared;
const schemas = () => (shared ||= new SchemaSet());
const FILE_FOR = {
  library: 'library.schema.json', reviews: 'reviews.schema.json', stats: 'stats.schema.json',
  'account-provider': 'provider.schema.json', client: 'client.schema.json',
};
// check(data, kind): the same file kinds as tools/lib/schemas.js, for what the provider uses.
function check(data, kind = data && data.kind) {
  const file = FILE_FOR[kind];
  if (!file) return [`Unknown kind "${kind}"`];
  return schemas().check(data, file);
}

module.exports = { check, SchemaSet, isDateTime, isUri };
