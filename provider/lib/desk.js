'use strict';
// The writing desk: everything an author's writing tool keeps (drafts included), saved to their
// account so it opens on any device. We never look inside. Scope openserial:desk.
//
//   GET    {desk}          which desks there are, and how much space is left
//   GET    {desk}/{name}   the list of files, with an ETag (304 if If-None-Match still matches)
//   PUT    {desk}/{name}   + If-Match: replaces the list only if nobody changed it since. 409 names the
//                          files to send first, 412 means another device saved: get it, merge, save again
//   PATCH  {desk}/{name}   + If-Match: the same, but only what changed: { files, remove }
//   DELETE {desk}/{name}
//
// The files themselves come and go through files.js. Lists and files are both encrypted at rest.
const { HttpError, readJson, parseTags, sendJson, send, API_CORS } = require('./http');
const { hmac } = require('./secure');
const { readList, readChange, writeList, sizeOf } = require('./files');
const accounts = require('./accounts');

const EMPTY = 'empty'; // the ETag of a desk that was never saved
const SCOPE = 'openserial:desk';
const MAX_DESKS = 20;
const conflict = (etag) => new HttpError(412, 'conflict', 'Another device saved since. Get the desk again, merge, and save the merged one.', { headers: { ETag: `"${etag}"` } });

function makeDesk(ctx) {
  const key = (user, name) => `desk:${user.id}:${name}`;
  const index = (user) => `desks:${user.id}`;
  const open = (user, name, stored) => (stored ? JSON.parse(ctx.box.open(stored.sealed, key(user, name))) : []);
  const etagOf = (user, name, entries) => hmac(ctx.secrets.cookie, `${key(user, name)}:${JSON.stringify(entries)}`).slice(0, 27);
  const headers = { ...API_CORS, 'Cache-Control': 'no-store', Vary: 'Authorization' };

  async function all(user) {
    const names = (await ctx.store.setMembers(index(user))).sort();
    const stored = await ctx.store.getMany(names.map((n) => key(user, n)));
    return names.map((name, i) => ({ name, stored: stored[i] })).filter((d) => d.stored);
  }

  async function list(req, res) {
    const { user } = await ctx.authenticate(req, SCOPE);
    const desks = (await all(user)).map(({ name, stored }) => ({ name, updated: stored.updated, size: stored.size }));
    sendJson(res, 200, { desks, limits: await ctx.files.limits(user) }, headers);
  }

  async function get(req, res, name) {
    const { user } = await ctx.authenticate(req, SCOPE);
    const { value: stored, version } = await ctx.store.getVersioned(key(user, name));
    const etag = version || EMPTY;
    const known = parseTags(req.headers['if-none-match']);
    if (known && (known.includes('*') || known.includes(etag))) return send(res, 304, undefined, { ...headers, ETag: `"${etag}"` });
    sendJson(res, 200, { spec: '1.0', kind: 'desk', name, ...(stored ? { updated: stored.updated } : {}), files: writeList(open(user, name, stored)) }, { ...headers, ETag: `"${etag}"` });
  }

  // PUT brings the whole list, PATCH only what's different from the one with that ETag.
  async function save(req, res, name) {
    const { user } = await ctx.authenticate(req, SCOPE);
    await accounts.limit(ctx, 'desk-write', user.id, ctx.cfg.limits.desk_writes_per_user);
    const ifMatch = parseTags(req.headers['if-match']);
    if (!ifMatch) throw new HttpError(428, 'precondition_required', 'Send If-Match with the ETag from your last GET, so work from other devices is never lost');
    const body = await readJson(req, ctx.cfg.space.list_bytes);
    const problems = body && body.kind === 'desk' && /^1\./.test(body.spec) ? [] : ['this must be a desk: { "spec": "1.0", "kind": "desk", "files": { … } }'];
    const invalid = (list_) => new HttpError(422, 'invalid_desk', 'The desk is not valid', { body: { problems: list_.slice(0, 50) } });
    if (problems.length) throw invalid(problems);
    const whole = req.method === 'PUT' && readList(body.files, problems);
    if (problems.length) throw invalid(problems);

    const { value: stored, version } = await ctx.store.getVersioned(key(user, name));
    const current = version || EMPTY;
    if (!ifMatch.includes('*') && !ifMatch.includes(current)) throw conflict(current);
    const before = open(user, name, stored);
    const entries = whole || readChange(before, body, problems).entries;
    if (problems.length) throw invalid(problems);
    const wrong = await ctx.files.hold(user, entries, before);
    if (wrong.length) throw invalid(wrong);

    const etag = etagOf(user, name, entries);
    if (etag !== current) {
      if (!version) {
        const names = await ctx.store.setMembers(index(user));
        if (names.length >= MAX_DESKS && !names.includes(name)) throw new HttpError(422, 'invalid_desk', `An account can have ${MAX_DESKS} desks`, { body: { problems: [`an account can have ${MAX_DESKS} desks`] } });
        await ctx.store.setAdd(index(user), name);
      }
      const saved = { updated: new Date(ctx.now()).toISOString(), size: sizeOf(entries), count: entries.length, sealed: ctx.box.seal(JSON.stringify(entries), key(user, name)) };
      if (!(await ctx.store.putIfVersion(key(user, name), version, saved, etag))) {
        throw conflict((await ctx.store.getVersioned(key(user, name))).version || EMPTY); // someone saved between our look and our save
      }
      if (!version) await ctx.store.setAdd(index(user), name); // again: a delete at the same moment may have dropped it
      await ctx.files.tidySometimes(user, 21600);
    }
    send(res, 204, undefined, { ...headers, ETag: `"${etag}"` });
  }

  async function remove(req, res, name) {
    const { user } = await ctx.authenticate(req, SCOPE);
    const stored = await ctx.store.get(key(user, name));
    if (stored) {
      await ctx.files.hold(user, open(user, name, stored)).catch(() => {}); // its files stay another day
      await ctx.store.delVersioned(key(user, name));
      await ctx.store.setRemove(index(user), name);
      if (await ctx.store.get(key(user, name))) await ctx.store.setAdd(index(user), name); // saved again meanwhile
    }
    send(res, 204, undefined, headers);
  }

  const one = /^\/api\/desk\/([a-z0-9-]{1,40})$/;
  return {
    routes: { 'GET /api/desk': (c, req, res) => list(req, res) },
    patterns: [
      ['GET', one, (req, res, m) => get(req, res, m[1])],
      ['PUT', one, (req, res, m) => save(req, res, m[1])],
      ['PATCH', one, (req, res, m) => save(req, res, m[1])],
      ['DELETE', one, (req, res, m) => remove(req, res, m[1])],
      ...ctx.files.patterns('/api/desk', SCOPE),
    ],
    // Every list, for tidying and for the author's own download.
    async named(user) { return (await all(user)).map(({ name, stored }) => ({ name, entries: open(user, name, stored) })); },
    async listsOf(user) { return (await this.named(user)).map((d) => d.entries); },
    async forgetUser(user) {
      for (const name of await ctx.store.setMembers(index(user))) await ctx.store.delVersioned(key(user, name));
      await ctx.store.del(index(user));
    },
  };
}

module.exports = { makeDesk, EMPTY };
