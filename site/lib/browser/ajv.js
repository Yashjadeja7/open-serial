'use strict';
// A small JSON Schema checker with the same face as Ajv, for the "Check my novel" page (Ajv itself is ten
// times the size of everything else there). It knows exactly the words our schemas use, and refuses to start
// on one it doesn't: then this file needs the new word too. site/tests/check-page.test.mjs compares it with Ajv.
const SILENT = new Set(['$schema', '$id', '$defs', 'title', 'description', 'default', 'examples', '$comment', 'format']);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
const isObject = (v) => typeOf(v) === 'object';
const equal = (a, b) => a === b || (typeOf(a) === typeOf(b) && typeof a === 'object' && a !== null && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => equal(a[k], b[k])));
const letters = (s) => [...s].length;
const cut = (s) => s.replace(/~/g, '~0').replace(/\//g, '~1');

const formats = {
  uri: (s) => /^[a-z][a-z0-9+.-]*:[^\s<>"{}|\\^`]*$/i.test(s) && (!/^https?:/i.test(s) || URL.canParse(s)),
  'uri-reference': (s) => !/[\s<>"{}|\\^`]/.test(s),
  date: (s) => /^\d{4}-\d\d-\d\d$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s),
  'date-time': (s) => { const m = /^(\d{4}-\d\d-\d\d)[Tt ]([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?([Zz]|[+-]\d\d(:?\d\d)?)$/.exec(s); return Boolean(m) && formats.date(m[1]); },
};
const safely = (f) => { try { return Boolean(f()); } catch { return false; } };

class Ajv {
  constructor() { this.schemas = new Map(); }
  addSchema(schema, name) { this.schemas.set(name, schema); }
  getSchema(name) {
    const schema = this.schemas.get(name);
    if (!schema) return undefined;
    const check = (data) => { check.errors = this.check(data, schema, name, ''); if (!check.errors.length) check.errors = null; return !check.errors; };
    return check;
  }
  find(ref, file) {
    const [target, pointer = ''] = ref.split('#');
    const name = target ? target.split('/').pop() : file;
    let node = this.schemas.get(name);
    for (const part of pointer.split('/').filter(Boolean)) node = node?.[decodeURIComponent(part).replace(/~1/g, '/').replace(/~0/g, '~')];
    if (node === undefined) throw new Error(`No schema at ${ref}`);
    return [node, name];
  }
  check(v, s, file, at) {
    if (s === true) return [];
    if (s === false) return [{ instancePath: at, message: 'boolean schema is false' }];
    const out = [];
    const bad = (message, params) => out.push({ instancePath: at, message, params });
    const into = (value, schema, where) => out.push(...this.check(value, schema, file, where));
    const ok = (schema) => !this.check(v, schema, file, at).length;
    const type = typeOf(v);
    for (const [word, x] of Object.entries(s)) {
      if (SILENT.has(word)) { if (word === 'format' && type === 'string' && !safely(() => { if (!formats[x]) throw new Error(); return formats[x](v); })) bad(`must match format "${x}"`); continue; }
      switch (word) {
        case '$ref': { const [node, name] = this.find(x, file); out.push(...this.check(v, node, name, at)); break; }
        case 'type': { const want = [].concat(x); if (!want.some((t) => t === type || (t === 'integer' && Number.isInteger(v)))) bad(`must be ${want.join(',')}`); break; }
        case 'const': if (!equal(v, x)) bad('must be equal to constant'); break;
        case 'enum': if (!x.some((y) => equal(v, y))) bad('must be equal to one of the allowed values', { allowedValues: x }); break;
        case 'required': if (isObject(v)) for (const k of x) if (v[k] === undefined) bad(`must have required property '${k}'`); break;
        case 'dependentRequired': if (isObject(v)) for (const [k, need] of Object.entries(x)) if (v[k] !== undefined) for (const n of need) if (v[n] === undefined) bad(`must have property ${n} when property ${k} is present`); break;
        case 'properties': if (isObject(v)) for (const [k, sub] of Object.entries(x)) if (Object.hasOwn(v, k)) into(v[k], sub, `${at}/${cut(k)}`); break;
        case 'additionalProperties': if (isObject(v)) for (const k of Object.keys(v)) if (!Object.hasOwn(s.properties || {}, k)) { if (x === false) bad('must NOT have additional properties'); else into(v[k], x, `${at}/${cut(k)}`); } break;
        case 'propertyNames': if (isObject(v)) for (const k of Object.keys(v)) if (this.check(k, x, file, at).length) bad('property name must be valid'); break;
        case 'items': if (type === 'array') v.slice((s.prefixItems || []).length).forEach((y, i) => into(y, x, `${at}/${i + (s.prefixItems || []).length}`)); break;
        case 'prefixItems': if (type === 'array') x.forEach((sub, i) => { if (i < v.length) into(v[i], sub, `${at}/${i}`); }); break;
        case 'uniqueItems': if (x && type === 'array' && v.some((a, i) => v.slice(0, i).some((b) => equal(a, b)))) bad('must NOT have duplicate items'); break;
        case 'minItems': if (type === 'array' && v.length < x) bad(`must NOT have fewer than ${x} items`); break;
        case 'maxItems': if (type === 'array' && v.length > x) bad(`must NOT have more than ${x} items`); break;
        case 'minProperties': if (isObject(v) && Object.keys(v).length < x) bad(`must NOT have fewer than ${x} properties`); break;
        case 'maxProperties': if (isObject(v) && Object.keys(v).length > x) bad(`must NOT have more than ${x} properties`); break;
        case 'minLength': if (type === 'string' && letters(v) < x) bad(`must NOT have fewer than ${x} characters`); break;
        case 'maxLength': if (type === 'string' && letters(v) > x) bad(`must NOT have more than ${x} characters`); break;
        case 'pattern': if (type === 'string' && !new RegExp(x, 'u').test(v)) bad(`must match pattern "${x}"`); break;
        case 'minimum': if (type === 'number' && v < x) bad(`must be >= ${x}`); break;
        case 'maximum': if (type === 'number' && v > x) bad(`must be <= ${x}`); break;
        case 'multipleOf': if (type === 'number' && !Number.isInteger(v / x)) bad(`must be multiple of ${x}`); break;
        case 'allOf': for (const sub of x) into(v, sub, at); break;
        case 'anyOf': if (!x.some(ok)) { for (const sub of x) into(v, sub, at); bad('must match a schema in anyOf'); } break;
        case 'oneOf': if (x.filter(ok).length !== 1) { for (const sub of x) into(v, sub, at); bad('must match exactly one schema in oneOf'); } break;
        case 'not': if (ok(x)) bad('must NOT be valid'); break;
        case 'if': { const branch = ok(x) ? s.then : s.else; if (branch !== undefined) into(v, branch, at); break; }
        case 'then': case 'else': break;
        default: throw new Error(`site/lib/browser/ajv.js doesn't know the schema word "${word}" yet`);
      }
    }
    return out;
  }
}
module.exports = Ajv;
module.exports.formats = formats;
