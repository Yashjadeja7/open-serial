'use strict';
// Library sync (readers §7). The provider keeps one Library per reader and never merges it:
//   GET {library}               -> the Library and its ETag (304 if If-None-Match still matches)
//   PUT {library} + If-Match    -> replaces it only if nobody changed it since; 204 with the new ETag
//   412                         -> another device changed it: GET, merge (readers §8), try again
//
// Private addresses (personal links to bought chapters) are bearer secrets (7.3): stored encrypted,
// returned only to apps granted openserial:library-private, and kept when an app without that
// scope saves (that app never saw them, so it can't be allowed to remove them).
const { HttpError, readJson, sendJson, send, API_CORS } = require('./http');
const { check } = require('./schema-check');
const { checkLibrary } = require('../../tools/lib/rules');
const { hmac, canonicalJson } = require('./secure');
const accounts = require('./accounts');

const EMPTY = 'empty'; // the ETag of a Library that was never saved
const key = (userId) => `lib:${userId}`;
const addresses = (f) => [f.novel, ...(Array.isArray(f.previous) ? f.previous : [])];

const emptyLibrary = (ctx) => ({ spec: '1.0', kind: 'library', exported: new Date(ctx.now()).toISOString(), follows: [] });

// ---------- stored form <-> what an app sees ----------

// The plain Library (private addresses readable) from the stored record.
function open(ctx, userId, stored) {
  const doc = structuredClone(stored.doc);
  for (const f of doc.follows) {
    if (f.private_sealed) {
      f.private = ctx.box.open(f.private_sealed, userId);
      delete f.private_sealed;
    }
  }
  return doc;
}

// What one app may see: without the private scope, no personal links and no hint of them.
function view(doc, withPrivate) {
  if (withPrivate) return doc;
  return { ...doc, follows: doc.follows.map(({ private: _p, private_updated: _u, ...rest }) => rest) };
}

function seal(ctx, userId, doc) {
  const stored = structuredClone(doc);
  for (const f of stored.follows) {
    if (typeof f.private === 'string') {
      f.private_sealed = ctx.box.seal(f.private, userId);
      delete f.private;
    }
  }
  return stored;
}

// A version tag that changes whenever the content does (keyed, so it says nothing about the content).
const etagOf = (ctx, userId, doc) => hmac(ctx.secrets.cookie, `library:${userId}:${canonicalJson(doc)}`).slice(0, 27);

// ---------- the private-address rules (7.3) ----------

// Given what an app sent and what's stored, the Library to store.
function combine(incoming, stored, { appSeesPrivate, syncPrivate }) {
  if (!syncPrivate) {
    // The reader turned off syncing personal links: none are stored, whatever the app sends.
    return { ...incoming, follows: incoming.follows.map(({ private: _p, private_updated: _u, ...rest }) => rest) };
  }
  if (appSeesPrivate) return incoming; // this app saw the links, so what it sends is the truth
  const withLinks = (stored ? stored.follows : []).filter((f) => typeof f.private === 'string');
  const byAddress = new Map();
  for (const f of withLinks) for (const a of addresses(f)) byAddress.set(a, f);
  const used = new Set();
  const follows = incoming.follows.map(({ private: _p, private_updated: _u, ...rest }) => {
    const match = addresses(rest).map((a) => byAddress.get(a)).find(Boolean);
    if (!match) return rest;
    used.add(match);
    return { ...rest, private: match.private, ...(match.private_updated ? { private_updated: match.private_updated } : {}) };
  });
  // A follow holding a personal link is never dropped by an app that couldn't see the link (readers 8.8).
  for (const f of withLinks) if (!used.has(f)) follows.push(f);
  return { ...incoming, follows };
}

// ---------- HTTP ----------

function parseIfMatch(value) {
  if (value === undefined) return null;
  const v = String(value).trim();
  if (v === '*') return ['*'];
  return v.split(',').map((s) => s.trim()).filter(Boolean).map((s) => (/^"[^"]*"$/.test(s) ? s.slice(1, -1) : `weak-or-bad:${s}`));
}

function makeLibrary(ctx) {
  async function load(userId) {
    const { value, version } = await ctx.store.getVersioned(key(userId));
    return { stored: value, version };
  }

  // Two apps with different scopes see different views of one Library: never cached anywhere,
  // whatever the answer, errors included (readers 7.4).
  const private_ = (res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Vary', 'Authorization'); };

  async function get(req, res) {
    private_(res);
    const auth = await ctx.authenticate(req, 'openserial:library');
    const { stored, version } = await load(auth.user.id);
    const etag = `"${version || EMPTY}"`;
    const headers = { ETag: etag, 'Cache-Control': 'no-store', Vary: 'Authorization' };
    const inm = parseIfMatch(req.headers['if-none-match']);
    if (inm && (inm.includes('*') || inm.includes(version || EMPTY))) return send(res, 304, undefined, { ...API_CORS, ...headers });
    const doc = stored ? open(ctx, auth.user.id, stored) : emptyLibrary(ctx);
    const withPrivate = auth.scopes.includes('openserial:library-private') && auth.user.settings.sync_private;
    sendJson(res, 200, view(doc, withPrivate), headers);
  }

  async function put(req, res) {
    private_(res);
    const auth = await ctx.authenticate(req, 'openserial:library');
    const user = auth.user;
    await accounts.limit(ctx, 'library-write', user.id, ctx.cfg.limits.library_writes_per_user);
    const ifMatch = parseIfMatch(req.headers['if-match']);
    const createOnly = String(req.headers['if-none-match'] || '').trim() === '*';
    if (!ifMatch && !createOnly) throw new HttpError(428, 'precondition_required', 'Send If-Match with the ETag from your last GET, so changes from other devices are never lost');
    const incoming = await readJson(req, ctx.cfg.library.max_bytes);
    let problems = check(incoming, 'library');
    if (!problems.length) problems = checkLibrary(incoming).map((p) => `${p.code} ${p.message}`); // the same novel followed twice
    if (problems.length) throw new HttpError(422, 'invalid_library', 'The Library is not valid', { body: { problems: problems.slice(0, 50) } });

    const { stored, version } = await load(user.id);
    const current = version || EMPTY;
    const matches = createOnly ? !version : ifMatch.includes('*') || ifMatch.includes(current);
    if (!matches) {
      throw new HttpError(412, 'conflict', 'Another device changed the Library. Get it again, merge, and send the merged Library.', { headers: { ETag: `"${current}"` } });
    }
    const before = stored ? open(ctx, user.id, stored) : null;
    const next = combine(incoming, before, {
      appSeesPrivate: auth.scopes.includes('openserial:library-private'),
      syncPrivate: user.settings.sync_private,
    });
    const etag = etagOf(ctx, user.id, next);
    if (etag !== current) {
      const ok = await ctx.store.putIfVersion(key(user.id), version, { doc: seal(ctx, user.id, next), saved: new Date(ctx.now()).toISOString() }, etag);
      if (!ok) { // someone else saved between our read and our write
        const now = await load(user.id);
        throw new HttpError(412, 'conflict', 'Another device changed the Library. Get it again, merge, and send the merged Library.', { headers: { ETag: `"${now.version || EMPTY}"` } });
      }
      await ctx.reviews.noteLibrary(user, next);
      await ctx.stats.recordLibrary(user, next);
    }
    send(res, 204, undefined, { ...API_CORS, ETag: `"${etag}"`, 'Cache-Control': 'no-store', Vary: 'Authorization' });
  }

  return {
    routes: { 'GET /api/library': (c, req, res) => get(req, res), 'PUT /api/library': (c, req, res) => put(req, res) },
    // The whole Library with personal links, for the reader's own export (readers 5.2, 9.5).
    async exportFor(user) {
      const { stored } = await load(user.id);
      return stored ? { ...open(ctx, user.id, stored), exported: new Date(ctx.now()).toISOString() } : emptyLibrary(ctx);
    },
    async plainFor(userId) {
      const { stored } = await load(userId);
      return stored ? open(ctx, userId, stored) : null;
    },
    // The reader turned off syncing personal links: delete the stored copies.
    async forgetPrivate(user) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const { stored, version } = await load(user.id);
        if (!stored) return;
        const doc = open(ctx, user.id, stored);
        const next = combine(doc, null, { syncPrivate: false });
        const etag = etagOf(ctx, user.id, next);
        if (etag === version) return;
        if (await ctx.store.putIfVersion(key(user.id), version, { doc: seal(ctx, user.id, next), saved: new Date(ctx.now()).toISOString() }, etag)) return;
      }
    },
    async forgetUser(user) { await ctx.store.delVersioned(key(user.id)); },
  };
}

module.exports = { makeLibrary, combine, view, parseIfMatch, EMPTY };
