'use strict';
// An author's files: drafts, pictures and published novels. One pool per account, used by both the
// writing desk (desk.js) and publishing (publish.js). Each file is sent once and named by its
// fingerprint; lists of `path -> fingerprint` say what a desk or a published version is made of.
//
//   PUT {base}/files/{hash}   201 stored, 204 already there, 422 the bytes don't match, 507 no space left
//   GET {base}/files/{hash}   only what this account sent
//
// A file no list mentions is removed after a day. It must never be removed while a list being saved
// needs it, so saving first *holds* every file on the list (marks it as needed now), then checks that
// they're all there, then saves; removing skips anything held in the last day.
const { HttpError, readBody, send, API_CORS } = require('./http');
const { sha256url } = require('./secure');
const accounts = require('./accounts');

const DAY = 86400000;
const HOLD_AGAIN = DAY / 4; // files held this recently don't need marking again
const MAX_FILES = 20000;

// "sha256-<base64>" in lists, "sha256-<base64url, no padding>" in addresses and in the store.
function nameOf(hash) {
  const m = /^sha256-([A-Za-z0-9+/]{43}=)$/.exec(hash);
  const bytes = m && Buffer.from(m[1], 'base64');
  return bytes && bytes.toString('base64') === m[1] ? `sha256-${bytes.toString('base64url')}` : null;
}
const hashOf = (name) => `sha256-${Buffer.from(name.slice(7), 'base64url').toString('base64')}`;

function pathProblem(path) {
  if (!path || path.length > 300 || !path.isWellFormed()) return 'must be 1 to 300 characters long';
  if (/[\u0000-\u001f\u007f-\u009f\\]/.test(path)) return 'has characters that can\'t be in a file name';
  if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) return 'must be a plain path like my-novel/chapter-1.md';
  return null;
}

// Checks a file list and turns it into [[path, name, size], …], sorted, adding what's wrong to `problems`.
function readList(files, problems, { where = 'files', check = () => null } = {}) {
  if (!files || typeof files !== 'object' || Array.isArray(files)) { problems.push(`${where} must list files by path`); return []; }
  const entries = Object.entries(files);
  if (entries.length > MAX_FILES) { problems.push(`${where} lists more than ${MAX_FILES} files`); return []; }
  const out = [];
  for (const [path, file] of entries) {
    const name = file && typeof file.hash === 'string' ? nameOf(file.hash) : null;
    const wrong = pathProblem(path) || check(path)
      || (name ? null : 'needs a hash like sha256-… (base64)')
      || (Number.isSafeInteger(file.size) && file.size >= 0 ? null : 'needs a size in bytes');
    if (wrong) problems.push(`${where}: "${path.slice(0, 300)}" ${wrong}`);
    else out.push([path, name, file.size]);
  }
  return out.sort(([a], [b]) => (a < b ? -1 : 1));
}

// What a sender says is different from `base`: new or changed files, and paths that go. Returns { entries, change }:
// the whole list as it is then, and the difference itself without anything that changes nothing.
function readChange(base, { files = {}, remove = [] }, problems, { where = '', check } = {}) {
  const at = (field) => (where ? `${where}.${field}` : field);
  const all = new Map(base.map((e) => [e[0], e]));
  const changed = readList(files, problems, { where: at('files'), check }).filter(([path, name, size]) => { const old = all.get(path); return !old || old[1] !== name || old[2] !== size; });
  if (!Array.isArray(remove) || !remove.every((p) => typeof p === 'string')) { problems.push(`${at('remove')} must list paths`); remove = []; }
  const gone = [...new Set(remove)].filter((p) => all.has(p)).sort();
  for (const p of gone) if (Object.hasOwn(files || {}, p)) problems.push(`${at('remove')}: "${p.slice(0, 300)}" is also in files`);
  const change = { files: changed, remove: gone };
  const entries = applyChange(base, change);
  if (entries.length > MAX_FILES) problems.push(`${at('files')}: that would be more than ${MAX_FILES} files`);
  return { entries, change };
}
function applyChange(base, { files, remove }) {
  if (!files.length && !remove.length) return base;
  const all = new Map(base.map((e) => [e[0], e]));
  for (const p of remove) all.delete(p);
  for (const e of files) all.set(e[0], e);
  return [...all.values()].sort(([a], [b]) => (a < b ? -1 : 1));
}

// The same list as an app sends and gets it.
const writeList = (entries) => Object.fromEntries(entries.map(([path, name, size]) => [path, { hash: hashOf(name), size }]));
const sizeOf = (entries) => entries.reduce((n, [, , size]) => n + size, 0);

function makeFiles(ctx) {
  const { file_bytes: fileMax, total_bytes: total } = ctx.cfg.space;
  const context = (owner, name) => `file:${owner}:${name}`;

  const limits = async (user) => ({ file: fileMax, total, used: await ctx.store.blobSpace(user.id) });

  // Removes what no desk and no published version (past, present or future) has mentioned for a day.
  // If any list can't be read, nothing is removed.
  async function tidy(user) {
    const before = ctx.now() - DAY - HOLD_AGAIN; // a full day, whenever it was last marked; worked out before looking, so whatever is held from here on is safe
    const keep = new Set();
    for (const entries of [...await ctx.desk.listsOf(user), ...await ctx.publish.listsOf(user)]) for (const [, name] of entries) keep.add(name);
    await ctx.store.delBlobs(user.id, { before, keep: [...keep] });
  }
  // At most once per `seconds` for one account. A failure here never fails the save it follows.
  async function tidySometimes(user, seconds) {
    try {
      if (!(await ctx.store.add(`tidied:${seconds}:${user.id}`, 1, { ttl: seconds }))) return false;
      await tidy(user);
      return true;
    } catch (err) { ctx.log('error', err); return false; }
  }

  // Before saving `entries` in place of `before`: marks both as needed now (what's dropped stays
  // another day, for a device that still has to merge), and says what still has to be sent.
  async function hold(user, entries, before = []) {
    const now = ctx.now();
    const there = await ctx.store.holdBlobs(user.id, [...new Set([...entries, ...before].map(([, name]) => name))], { at: now, stale: now - HOLD_AGAIN });
    const missing = [...new Set(entries.filter(([, name]) => !there.has(name)).map(([, name]) => hashOf(name)))];
    if (missing.length) throw new HttpError(409, 'missing_files', 'Send these files first, then save again', { body: { missing } });
    return entries.filter(([, name, size]) => there.get(name) !== size).map(([path]) => `"${path}" has another size than the file that was sent`);
  }

  function checkName(name) {
    if (!/^sha256-[A-Za-z0-9_-]{43}$/.test(name) || nameOf(hashOf(name)) !== name) throw new HttpError(400, 'bad_hash', 'The address must end in sha256-…, the fingerprint of the file (base64url, no padding)');
  }

  async function put(req, res, name, scope) {
    const { user } = await ctx.authenticate(req, scope);
    checkName(name);
    await accounts.limit(ctx, 'file-write', user.id, ctx.cfg.limits.file_writes_per_user);
    const bytes = await readBody(req, fileMax);
    if (`sha256-${sha256url(bytes)}` !== name) throw new HttpError(422, 'hash_mismatch', 'The file isn\'t the one its address names. It may have been cut off on the way: send it again.');
    const store = () => ctx.store.putBlob(user.id, name, ctx.box.sealBytes(bytes, context(user.id, name)), { size: bytes.length, at: ctx.now(), max: total });
    let result = await store();
    if (result === 'full' && (await tidySometimes(user, 60))) result = await store();
    if (result === 'full') throw new HttpError(507, 'over_quota', `This account's space is full (${Math.round(total / 1e6)} MB). Files you took out make room again after a day or so.`, { body: { limits: await limits(user) } });
    send(res, result === 'new' ? 201 : 204, undefined, { ...API_CORS, 'Cache-Control': 'no-store' });
  }

  async function read(owner, name) {
    const sealed = await ctx.store.getBlob(owner, name);
    return sealed ? ctx.box.openBytes(sealed, context(owner, name)) : null;
  }

  async function get(req, res, name, scope) {
    const { user } = await ctx.authenticate(req, scope);
    checkName(name);
    const bytes = await read(user.id, name);
    if (!bytes) throw new HttpError(404, 'not_found', 'This account has no such file');
    send(res, 200, bytes, { ...API_CORS, 'Content-Type': 'application/octet-stream', 'Content-Length': bytes.length, 'Content-Disposition': 'attachment', 'Cache-Control': 'no-store' });
  }

  const patterns = (base, scope) => {
    const re = new RegExp(`^${base}/files/([^/]+)$`);
    return [['PUT', re, (req, res, m) => put(req, res, m[1], scope)], ['GET', re, (req, res, m) => get(req, res, m[1], scope)]];
  };

  return { patterns, limits, hold, tidy, tidySometimes, read, forgetUser: (user) => ctx.store.delBlobs(user.id) };
}

module.exports = { makeFiles, readList, readChange, applyChange, writeList, sizeOf, nameOf, hashOf, MAX_FILES };
