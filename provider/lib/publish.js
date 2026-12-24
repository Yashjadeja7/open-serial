'use strict';
// Publishing: an author's novels online at {issuer}/@<name>/, one address per account. The author's
// tool makes and signs every file; we only keep and serve them (public.js). Scope openserial:publish.
//
//   GET    {publish}               the address, what's online, how much space is left
//   PUT    {publish}/name          { "name": "rhea" }: choose the address, until something is published there
//   GET    {publish}/name/{name}   is it free?
//   PUT    {publish}/site          + If-Match: what readers see now, and what they'll see from later dates
//   DELETE {publish}/site          takes everything down; the name stays theirs
//
// A site is a list of versions: every file for the first, and for each later one what's different from the one before
// it. The first is live at once, each later one from its `from`, all signed
// in advance on the author's device: chapters come out on time while the author sleeps, and the secret
// key never leaves them. No job runs: public.js picks the version by the clock at each request.
//
// Kept under: `address:<account>` (the name; fixed once used), `name:<name>` (who has it), `site:<name>`
// (the versions, and what author-analytics.js counts; changed only by compare-and-swap) and `sitelist:<id>` (what one version
// changes; never edited, only replaced, so a reader never meets half an update).
const { HttpError, readJson, parseTags, sendJson, send, API_CORS } = require('./http');
const { hmac, randomId, randomToken } = require('./secure');
const { readChange, applyChange, sizeOf } = require('./files');
const { typeOf } = require('./public');
const accounts = require('./accounts');

const EMPTY = 'empty';
const SCOPE = 'openserial:publish';
const CLOCK_DIFFERENCE = 5 * 60000;
const RESERVED = new Set(('admin administrator api support help openserial open-serial about account accounts sign-in signin sign-up signup login log-in logout '
  + 'report reports complaint complaints abuse legal copyright dmca privacy terms security contact staff team official moderator moderation mod root system '
  + 'service www mail email web site sites home index assets static public desk publish library reviews stats authorize token recovery reset '
  + 'forgot password null undefined test example everyone all me you author authors reader readers novel novels').split(' '));

function nameProblem(name) {
  if (typeof name !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{1,28})[a-z0-9]$/.test(name)) return 'Use 3 to 30 small letters, digits or dashes, starting and ending with a letter or digit.';
  if (RESERVED.has(name) || name.startsWith('openserial') || name.startsWith('xn--')) return 'That name is kept back. Please choose another.';
  return null;
}

// Which version readers see at this moment.
function liveIndex(versions, now) {
  let live = 0;
  for (let i = 1; i < versions.length && Date.parse(versions[i].from) <= now; i++) live = i;
  return live;
}

function makePublish(ctx) {
  const headers = { ...API_CORS, 'Cache-Control': 'no-store', Vary: 'Authorization' };
  const addressOf = (name) => (name ? `${ctx.cfg.issuer}/@${name}/` : null);
  const mine = (user) => ctx.store.getVersioned(`address:${user.id}`); // { name, fixed }
  const conflict = (etag) => new HttpError(412, 'conflict', 'What\'s online changed since. Get it again, then publish again.', { headers: { ETag: `"${etag}"` } });

  // ---------- one version's files: [[path, name, size], …] ----------

  const remembered = new Map(); // version id -> all its files; versions never change, so this can't go stale
  const byPath = new WeakMap(); // a list -> the same files by path
  let total = 0;
  function remember(id, entries) {
    remembered.set(id, entries);
    total += entries.length;
    for (const [old, e] of remembered) { if (total <= 100000 || old === id) break; remembered.delete(old); total -= e.length; }
  }
  // All files of each version from versions[0] on. onlyLast: just of the last one, starting from the newest we know.
  async function listsFor(name, versions, { onlyLast = false } = {}) {
    const lists = versions.map((v) => remembered.get(v.id));
    let next = onlyLast ? lists.findLastIndex(Boolean) + 1 : lists.findIndex((l) => !l);
    if (next === -1) next = versions.length;
    const sealed = await ctx.store.getMany(versions.slice(next).map((v) => `sitelist:${v.id}`));
    for (const [i, one] of sealed.entries()) {
      if (!one) return null; // replaced a moment ago by a newer publish: the caller looks again
      const { id } = versions[next + i];
      lists[next + i] = applyChange(next + i ? lists[next + i - 1] : [], JSON.parse(ctx.box.open(one, `site:${name}:${id}`)));
      remember(id, lists[next + i]);
    }
    return lists;
  }
  async function siteWithLists(name) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { value, version } = await ctx.store.getVersioned(`site:${name}`);
      const lists = value && !value.gone ? await listsFor(name, value.versions) : [];
      if (lists) return { value, version, lists };
    }
    throw new Error(`the file lists of @${name} can't be read`);
  }
  const dropLists = (versions) => (versions && versions.length ? ctx.store.batch(versions.map((v) => ['del', `sitelist:${v.id}`])) : null);

  // ---------- the address ----------

  async function free(user, name) {
    const why = nameProblem(name);
    if (why) return { free: false, why };
    const holder = await ctx.store.get(`name:${name}`);
    return !holder || holder.user === user.id ? { free: true } : { free: false, why: 'Someone else has that name.' };
  }

  async function suggest(user) {
    const base = user.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24).replace(/^-+|-+$/g, '');
    const own = `author-${user.id.slice(-5)}`; // for names we can't write in these letters
    const tries = nameProblem(base) ? [own] : [base, `${base}-novels`.slice(0, 30), `${base}-2`, `${base}-${user.id.slice(-4)}`];
    const taken = await ctx.store.getMany(tries.map((n) => `name:${n}`));
    return tries.find((n, i) => !taken[i] || taken[i].user === user.id) || own;
  }

  async function putName(req, res) {
    const { user } = await ctx.authenticate(req, SCOPE);
    await accounts.limit(ctx, 'name-write', user.id, ctx.cfg.limits.name_writes_per_user);
    const body = await readJson(req, 4096);
    const name = body && body.name;
    const why = nameProblem(name);
    if (why) throw new HttpError(400, 'bad_name', why);
    const { value, version } = await mine(user);
    if (value && value.name === name) return sendJson(res, 200, { name, address: addressOf(name) }, headers);
    if (value && value.fixed) throw new HttpError(409, 'name_fixed', `You have already published at ${addressOf(value.name)}, and readers follow that address, so it can't change.`);
    if (!(await ctx.store.add(`name:${name}`, { user: user.id }))) {
      const holder = await ctx.store.get(`name:${name}`);
      if (!holder || holder.user !== user.id) throw new HttpError(409, 'name_taken', 'Someone else has that name.');
    }
    if (!(await ctx.store.putIfVersion(`address:${user.id}`, version, { name }, randomToken(9)))) {
      const now = (await mine(user)).value; // another tab chose at the same moment, or just published
      if (!now || now.name !== name) await ctx.store.del(`name:${name}`);
      throw new HttpError(409, 'conflict', 'Your address was changed somewhere else at the same moment. Please look again.');
    }
    if (value) await ctx.store.del(`name:${value.name}`);
    sendJson(res, 200, { name, address: addressOf(name) }, headers);
  }

  // Once published, the name is never given up: readers and their apps keep following it.
  async function fixName(user) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { value, version } = await mine(user);
      if (!value) throw new HttpError(409, 'no_name', 'Choose your address first');
      if (value.fixed || (await ctx.store.putIfVersion(`address:${user.id}`, version, { ...value, fixed: true }, randomToken(9)))) return value.name;
    }
    throw new HttpError(409, 'conflict', 'Your address is being changed somewhere else. Please try again.');
  }

  // ---------- what's online ----------

  async function get(req, res) {
    const { user } = await ctx.authenticate(req, SCOPE);
    const name = ((await mine(user)).value || {}).name || null;
    const [site, stopped] = name ? await ctx.store.getMany([`site:${name}`, `stopped:${name}`]) : [];
    const files = await liveFiles(name, site);
    sendJson(res, 200, {
      name, address: addressOf(name), suggested: name || (await suggest(user)),
      site: site && !site.gone ? {
        etag: site.etag, updated: site.updated, live: liveIndex(site.versions, ctx.now()),
        versions: site.versions.map(({ from, count, size }) => ({ from, files: count, size })),
      } : null,
      novels: ctx.analytics.novelsIn(site, files),
      stopped: stopped ? stopped.why : null,
      limits: { ...(await ctx.files.limits(user)), versions: ctx.cfg.space.versions },
    }, headers);
  }

  const fileProblem = (path) => (path.split('/').some((p) => p.startsWith('.')) ? 'starts with a dot'
    : typeOf(path) ? null : 'is not a kind of file that can be put online');

  function readVersions(body, problems) {
    const versions = body && body.kind === 'site' && /^1\./.test(body.spec) && Array.isArray(body.versions) ? body.versions : [];
    if (!versions.length) { problems.push('this must be a site: { "spec": "1.0", "kind": "site", "versions": [ { "files": { … } } ] }'); return []; }
    if (versions.length > ctx.cfg.space.versions) { problems.push(`at most ${ctx.cfg.space.versions} versions`); return []; }
    let last = ctx.now() - CLOCK_DIFFERENCE;
    let before = [];
    return versions.map((v, i) => {
      const from = v && v.from !== undefined ? v.from : null;
      if (i === 0) {
        if (from !== null) problems.push('versions[0] is what readers see now, so it has no "from"');
      } else {
        const at = typeof from === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(from) ? Date.parse(from) : NaN;
        if (Number.isNaN(at)) problems.push(`versions[${i}] needs a "from" like 2027-01-08T18:00:00Z`);
        else if (at <= last) problems.push(`versions[${i}].from must be ${i === 1 ? 'in the future' : 'later than the one before it'}`);
        else last = at;
      }
      const { entries, change } = readChange(before, v || {}, problems, { where: `versions[${i}]`, check: fileProblem });
      if (!entries.length) problems.push(`versions[${i}] has no files`);
      else if (i && v.files === undefined && v.remove === undefined) problems.push(`versions[${i}] must say what changes: "files", "remove" or both`);
      before = entries;
      return { from, entries, change };
    });
  }

  async function put(req, res) {
    const { user } = await ctx.authenticate(req, SCOPE);
    const ifMatch = parseTags(req.headers['if-match']);
    if (!ifMatch) throw new HttpError(428, 'precondition_required', 'Send If-Match with the etag you last got ("empty" the first time)');
    const body = await readJson(req, ctx.cfg.space.list_bytes);
    const invalid = (problems) => new HttpError(422, 'invalid_site', 'This can\'t be put online', { body: { problems: problems.slice(0, 50) } });
    const problems = [];
    const next = readVersions(body, problems);
    if (problems.length) throw invalid(problems);
    let name = ((await mine(user)).value || {}).name;
    if (!name) throw new HttpError(409, 'no_name', 'Choose your address first');

    const now = await siteWithLists(name);
    const current = now.version || EMPTY;
    if (!ifMatch.includes('*') && !ifMatch.includes(current)) throw conflict(current);
    const wrong = await ctx.files.hold(user, next.flatMap((v) => v.change.files), now.lists.flat());
    if (wrong.length) throw invalid([...new Set(wrong)]);

    const etag = hmac(ctx.secrets.cookie, `site:${name}:${JSON.stringify(next.map((v) => [v.from, v.change]))}`).slice(0, 27);
    let versions = now.value && now.value.versions;
    if (etag !== current || !now.value.counting) {
      // Counted here, so sending missing files and trying again doesn't use up the limit.
      await accounts.limit(ctx, 'site-write', user.id, ctx.cfg.limits.site_writes_per_user);
      name = await fixName(user);
      versions = next.map(({ from, entries }) => ({ from, id: randomId('', 24), count: entries.length, size: sizeOf(entries) }));
      await ctx.store.batch(versions.map((v, i) => ['put', `sitelist:${v.id}`, ctx.box.seal(JSON.stringify(next[i].change), `site:${name}:${v.id}`)]));
      const counting = ctx.analytics.begin((now.value && now.value.counting) || null, next);
      const site = { user: user.id, etag, updated: new Date(ctx.now()).toISOString(), versions, counting };
      if (!(await ctx.store.putIfVersion(`site:${name}`, now.version, site, etag))) {
        await dropLists(versions);
        throw conflict((await ctx.store.getVersioned(`site:${name}`)).version || EMPTY);
      }
      await dropLists(now.value && now.value.versions);
      await ctx.files.tidySometimes(user, 21600);
    }
    sendJson(res, 200, { address: addressOf(name), etag, live: liveIndex(versions, ctx.now()) }, { ...headers, ETag: `"${etag}"` });
  }

  // What's left says "taken down" to readers' apps (core 13.3), and lets the author publish again.
  async function takeDown(user, name) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const { value, version, lists } = await siteWithLists(name);
      if (!value) return;
      const gone = value.gone || new Date(ctx.now()).toISOString();
      const { counting } = value;
      if (!value.gone) {
        await ctx.files.hold(user, lists.flat()).catch(() => {}); // the files stay another day
        if (!(await ctx.store.putIfVersion(`site:${name}`, version, { gone, counting }, EMPTY))) continue;
        await dropLists(value.versions);
      }
      if (counting) { // the numbers go too; where they are is forgotten last, so trying again finishes a job cut short
        await ctx.analytics.forget(counting);
        await ctx.store.putIfVersion(`site:${name}`, EMPTY, { gone }, EMPTY);
      }
      return;
    }
    throw new HttpError(409, 'conflict', 'Something is being published at this moment. Please try again.');
  }

  async function remove(req, res) {
    const { user } = await ctx.authenticate(req, SCOPE);
    const { value } = await mine(user);
    if (value) await takeDown(user, value.name);
    send(res, 204, undefined, headers);
  }

  // The files readers see at this moment, by path (public.js).
  async function liveFiles(name, site) {
    for (let attempt = 0; site && !site.gone && attempt < 5; attempt++) {
      const lists = await listsFor(name, site.versions.slice(0, liveIndex(site.versions, ctx.now()) + 1), { onlyLast: true });
      if (lists) {
        const list = lists.at(-1);
        if (!byPath.has(list)) byPath.set(list, new Map(list.map(([path, file, size]) => [path, { path, name: file, size, owner: site.user }])));
        return byPath.get(list);
      }
      site = await ctx.store.get(`site:${name}`); // replaced between our two looks
    }
    return new Map();
  }

  return {
    routes: {
      'GET /api/publish': (c, req, res) => get(req, res),
      'PUT /api/publish/name': (c, req, res) => putName(req, res),
      'PUT /api/publish/site': (c, req, res) => put(req, res),
      'DELETE /api/publish/site': (c, req, res) => remove(req, res),
    },
    patterns: [
      ['GET', /^\/api\/publish\/name\/([^/]{1,100})$/, async (req, res, m) => {
        const { user } = await ctx.authenticate(req, SCOPE);
        sendJson(res, 200, await free(user, m[1]), headers);
      }],
      ...ctx.files.patterns('/api/publish', SCOPE),
    ],
    liveFiles,
    // What this author has online now (site: null if nothing).
    async onlineFor(user) {
      const { value } = await mine(user);
      const site = value && (await ctx.store.get(`site:${value.name}`));
      return site && !site.gone ? { name: value.name, site, files: await liveFiles(value.name, site) } : { name: null, site: null, files: new Map() };
    },
    // For the account page: the address, if there's something at it.
    async addressFor(user) {
      const { value } = await mine(user);
      const site = value && (await ctx.store.get(`site:${value.name}`));
      return site && !site.gone ? addressOf(value.name) : null;
    },
    async versionsOf(user) {
      const { value } = await mine(user);
      if (!value) return [];
      const site = await siteWithLists(value.name);
      return site.lists.map((entries, i) => ({ from: site.value.versions[i].from, entries }));
    },
    async listsOf(user) { return (await this.versionsOf(user)).map((v) => v.entries); },
    async forgetUser(user) {
      const { value } = await mine(user);
      if (!value) return;
      await takeDown(user, value.name);
      // An address readers followed is never given to someone else.
      if (value.fixed) await ctx.store.put(`name:${value.name}`, { user: null });
      else await ctx.store.del(`name:${value.name}`);
      await ctx.store.delVersioned(`address:${user.id}`);
    },
  };
}

module.exports = { makePublish, liveIndex, nameProblem, SCOPE };
