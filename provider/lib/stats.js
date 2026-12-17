'use strict';
// Popularity totals (community §4.2, readers 9.3a): how many, never who.
//
//   GET {stats}?novel=<public address>[&novel_id=<permanent id>]   -> one stats file
//
// Where the numbers come from: every time a reader's Library is saved, we update a small private
// summary for that reader (one entry per novel: following or not, since when, chapters finished,
// which days they read, which chapters they were in). Totals count *accounts*, so:
//   - one reader on five devices and three apps is one Library, one account: counted once;
//   - a reader whose Library has the novel under its old and new addresses (it moved) still counts
//     once; each reader's own `previous` list only ever counts that one reader, so no one can borrow
//     another novel's numbers (and ids named in reviews are never used to join addresses);
//   - chapters read come from increases the provider saw itself, on its own clock, capped per day;
//     an imported or freshly synced Library adds no "chapters read" for its old history;
//   - accounts younger than `stats.min_account_age_days` aren't counted, and readers who opt out
//     aren't recorded at all.
// Any total describing fewer readers than the threshold (at least 10) is left out (4.2.2).
// Not given (the Library doesn't carry them): reading_minutes, caught_up, finished, lists.
const { HttpError, sendJson, clientIp } = require('./http');
const { sha256url } = require('./secure');
const accounts = require('./accounts');

const h = (s) => sha256url(String(s));
const DAY = 86400000;
const MAX_CHAPTERS_PER_DAY = 200; // nobody really finishes more than this in a day
const NEW_FOLLOW_GRACE = 2 * DAY; // a follow this recent counts its first chapters as new reading
const addresses = (f) => [f.novel, ...(Array.isArray(f.previous) ? f.previous : [])];
const finishedCount = (f) => (typeof f.read_through === 'number' ? f.read_through : 0) + (Array.isArray(f.read) ? f.read.length : 0);
const t = (s) => (s ? Date.parse(s) : NaN);
// Following, by the same rule as merging (readers 8.4).
const isFollowing = (f) => !(f.unfollowed && !(t(f.followed) >= t(f.unfollowed)));

function makeStats(ctx) {
  const today = () => Math.floor(ctx.now() / DAY);

  // Update this reader's private summary from their newly saved Library.
  async function recordLibrary(user, doc) {
    if (!user.settings.count_in_stats) return;
    const old = (await ctx.store.get(`reading:${user.id}`)) || { groups: [] };
    const day = today();
    const groups = [];
    const used = new Set();
    const oldByAddress = new Map();
    for (const g of old.groups) for (const x of g.a) if (!oldByAddress.has(x)) oldByAddress.set(x, g);
    for (const f of doc.follows) {
      const a = [...new Set(addresses(f))].slice(0, 20);
      const prev = a.map((x) => oldByAddress.get(x)).find((g) => g && !used.has(g));
      if (prev) used.add(prev);
      const following = isFollowing(f);
      const finished = finishedCount(f);
      const claimed = t(f.followed);
      const fresh = !prev && claimed > ctx.now() - NEW_FOLLOW_GRACE && claimed <= ctx.now() + DAY;
      let chapters = prev ? Math.max(0, finished - prev.finished) : fresh ? finished : 0;
      const progress = f.progress && typeof f.progress.updated === 'string' ? f.progress.updated : null;
      const moved = prev ? progress && progress !== prev.progress : fresh && progress;
      const days = new Map((prev ? prev.days : []).filter(([d]) => d > day - 30));
      const todayBefore = days.get(day);
      chapters = Math.min(chapters, MAX_CHAPTERS_PER_DAY - (todayBefore || 0));
      if (chapters > 0 || moved) days.set(day, (todayBefore || 0) + Math.max(0, chapters));
      const entries = new Map((prev ? prev.entries : []).filter(([, d]) => d > day - 30));
      if (moved && typeof f.progress.entry === 'string' && f.progress.entry.length <= 64) entries.set(f.progress.entry, day);
      groups.push({
        a, following, finished, progress,
        since: following ? (prev && prev.following ? prev.since : ctx.now()) : null,
        claimed: Number.isFinite(claimed) ? claimed : null,
        days: [...days].sort((x, y) => x[0] - y[0]),
        entries: [...entries].sort((x, y) => y[1] - x[1]).slice(0, 300),
      });
    }
    const record = { created: Date.parse(user.created), groups };
    await ctx.store.put(`reading:${user.id}`, record);
    const before = new Set(old.groups.flatMap((g) => g.a));
    const after = new Set(groups.flatMap((g) => g.a));
    const ops = [];
    for (const x of after) if (!before.has(x)) ops.push(['setAdd', `readers-of:${h(x)}`, user.id]);
    for (const x of before) if (!after.has(x)) ops.push(['setRemove', `readers-of:${h(x)}`, user.id]);
    if (ops.length) await ctx.store.batch(ops);
  }

  // Opting out or deleting the account: the summary and every index entry go.
  async function forget(userId) {
    const old = await ctx.store.get(`reading:${userId}`);
    if (old) await ctx.store.batch([...new Set(old.groups.flatMap((g) => g.a))].map((x) => ['setRemove', `readers-of:${h(x)}`, userId]));
    await ctx.store.del(`reading:${userId}`);
    await invalidate();
  }

  // Cached totals are dropped when reviews change; reading totals may be up to cache_seconds old.
  async function invalidate() { await ctx.store.incr('stats-generation', 365 * 86400); }

  async function totals(addrs, novelId) {
    const threshold = ctx.cfg.stats.threshold;
    const uids = [...new Set((await Promise.all(addrs.map((a) => ctx.store.setMembers(`readers-of:${h(a)}`)))).flat())];
    const records = await ctx.store.getMany(uids.map((u) => `reading:${u}`));
    const now = ctx.now();
    const day = today();
    const oldEnough = now - ctx.cfg.stats.min_account_age_days * DAY;
    let followers = 0;
    const newFollowers = { '7d': 0, '30d': 0 };
    const readers = { '7d': 0, '30d': 0 };
    const chapters = { '7d': 0, '30d': 0 };
    const byEntry = new Map();
    for (const r of records) {
      if (!r || !(r.created <= oldEnough)) continue;
      const mine = r.groups.filter((g) => g.a.some((x) => addrs.includes(x)));
      if (!mine.length) continue;
      // One account counts once, even if its Library has the novel under two unlinked addresses.
      const following = mine.filter((g) => g.following);
      if (following.length) {
        followers++;
        const since = Math.min(...following.map((g) => g.since));
        const claimed = Math.min(...following.map((g) => (g.claimed === null ? g.since : g.claimed)));
        const started = Math.min(since, claimed); // new only if both we and the app saw it start recently
        if (started > now - 7 * DAY) newFollowers['7d']++;
        if (started > now - 30 * DAY) newFollowers['30d']++;
      }
      const perDay = new Map();
      for (const g of mine) for (const [d, n] of g.days) perDay.set(d, Math.max(perDay.get(d) || 0, n));
      const recent = (w) => [...perDay].filter(([d]) => d > day - w);
      if (recent(7).length) { readers['7d']++; chapters['7d'] += recent(7).reduce((s, [, n]) => s + n, 0); }
      if (recent(30).length) { readers['30d']++; chapters['30d'] += recent(30).reduce((s, [, n]) => s + n, 0); }
      const entries = new Set();
      for (const g of mine) for (const [e, d] of g.entries) if (d > day - 30) entries.add(e);
      for (const e of entries) byEntry.set(e, (byEntry.get(e) || 0) + 1);
    }
    const out = {};
    if (followers >= threshold) out.followers = followers;
    const windowed = (o) => Object.fromEntries(Object.entries(o).filter(([, n]) => n >= threshold));
    const nf = windowed(newFollowers);
    if (Object.keys(nf).length) out.new_followers = nf;
    const rd = windowed(readers);
    if (Object.keys(rd).length) {
      out.readers = rd;
      // Chapters read only alongside the matching reader count (4.2.2).
      out.chapters_read = Object.fromEntries(Object.keys(rd).map((w) => [w, chapters[w]]));
    }
    const entries = [...byEntry].filter(([, n]) => n >= threshold).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (entries.length) out.by_entry = entries.map(([entry, n]) => ({ entry, readers_30d: n }));
    const ratings = await ctx.reviews.ratingsFor(addrs, novelId);
    if (ratings) out.ratings = ratings;
    return out;
  }

  async function get(req, res) {
    await accounts.limit(ctx, 'api-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.api_per_ip);
    const q = new URL(req.url, ctx.cfg.issuer).searchParams;
    const novel = q.get('novel');
    const novelId = q.get('novel_id');
    if (novelId !== null && !/^urn:uuid:/.test(novelId)) throw new HttpError(400, 'invalid_request', 'novel_id must start with urn:uuid:');
    // Reading is counted by address. A permanent id alone can't be tied to addresses safely (the
    // only claims linking them come from readers), so it must come with the novel's address.
    if (!novel) throw new HttpError(400, 'invalid_request', 'Say which novel with ?novel=<public address> (add &novel_id=<permanent id> to include reviews that name it)');
    let u;
    try { u = new URL(novel); } catch { u = null; }
    if (!u || novel.length > 2000 || !/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)([:/]|$))/.test(novel)) {
      throw new HttpError(400, 'invalid_request', 'novel must be the novel\'s public https address');
    }
    const generation = (await ctx.store.get('stats-generation')) || 0;
    const cacheKey = `stats-cache:${h(JSON.stringify([novel, novelId, generation]))}`;
    let body = await ctx.store.get(cacheKey);
    if (!body) {
      body = {
        spec: '1.0', kind: 'stats', novel, ...(novelId ? { novel_id: novelId } : {}), provider: ctx.cfg.issuer,
        generated: new Date(ctx.now()).toISOString(), threshold: ctx.cfg.stats.threshold, ...(await totals([novel], novelId)),
      };
      if (ctx.cfg.stats.cache_seconds > 0) await ctx.store.put(cacheKey, body, { ttl: ctx.cfg.stats.cache_seconds });
    }
    sendJson(res, 200, body, { 'Cache-Control': `public, max-age=${Math.min(ctx.cfg.stats.cache_seconds, 3600)}` });
  }

  return { routes: { 'GET /api/stats': (c, req, res) => get(req, res) }, recordLibrary, forget, invalidate, totals };
}

module.exports = { makeStats, isFollowing };
