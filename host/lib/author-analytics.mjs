// Author analytics on this host (community §7): what is counted while serving, where it is kept, and
// the address the author gets their file from. The counting rules themselves are in analytics.mjs.
//
//   GET <host>/analytics/<novel folder or id>?period=2026-11 | 2026-W47 | all
//       with "Authorization: Bearer <admin token>": the author's file (schema/analytics.schema.json)
//
// Nothing about a reader is kept: no address, account, link or time, only "one more" on a counter.
//
// Records (<novel> is a short hash of the novel's address), one prefix per month, so an older month's
// file is never written again:
//   an:<novel>                       { novel, since }: when counting began
//   an-2026-11:<novel>:n             the month's counters while it runs, per day
//   an-2026-11:<novel>:done          the closed month, folded into totals per week; the counters go
//   an-2026-11:<novel>:file:<name>   the author's file of a month, or of a week that ended in it, once
//                                    final: from then on it is given out as it was made (7.1.6)
import { HttpError, sendJson, sendError, CORS_API } from './http.mjs';
import { novelKey } from './links.mjs';
import { plainPath } from './novels.mjs';
import { dayOf, isRobot, campaignOf, countersFor, fold, periodOf, monthsBetween, finishedPeriods, totalsFor, report, openTotal } from './analytics.mjs';

const keyOf = (self) => novelKey(plainPath(self));

// The novel's own web page: its "page" address, or index.html in its folder.
function isNovelPage(novel, path) {
  const dir = plainPath(novel.dir);
  return path === dir || path === `${dir}index.html` || (novel.data.page && plainPath(novel.data.page) === plainPath(new URL(novel.self).origin + path));
}

export class Analytics {
  constructor(host) {
    this.host = host;
    this.begun = new Map(); // novel key -> the first day counted, so the store is asked once
    this.tidied = null;
  }

  // ---------- counting ----------

  async count(novelSelf, event) {
    try {
      const at = this.host.now();
      const nk = keyOf(novelSelf);
      const names = countersFor({ ...event, at });
      await Promise.all([this.since(nk, novelSelf), this.host.store.count(`an-${dayOf(at).slice(0, 7)}:${nk}:n`, Object.fromEntries(names.map((n) => [n, 1])))]);
    } catch (err) {
      // Counting must never break reading.
      console.error('[host] not counted:', err && err.message);
    }
  }

  // Requests that count: a whole answer or "nothing changed" to a GET, not a part of a file, and not
  // to a program that says it's a robot.
  counts({ req, res, method }) {
    if (method !== 'GET' || isRobot(req.headers['user-agent'])) return false;
    return res.statusCode === 200 || (res.statusCode === 304 && !req.headers.range);
  }

  // One of the author's public files was served: the novel's page, a chapter's text, or neither.
  async served(ctx, novel) {
    if (!novel || !this.counts(ctx)) return;
    const path = plainPath(ctx.path);
    if (isNovelPage(novel, path)) return this.count(novel.self, { type: 'visit', campaign: campaignOf(ctx.query.get('from'), novel.data.campaigns) });
    const entry = ctx.catalog.entryAt(novel, path);
    if (entry) await this.opened(ctx, novel, entry);
  }

  // A chapter's text was served, publicly or through a personal link (`locked`). Which link is not
  // kept (7.1.7). Notices are announcements, not chapters.
  async opened(ctx, novel, entry, { locked = entry.access === 'locked' } = {}) {
    if (entry.type === 'notice' || !this.counts(ctx)) return;
    await this.count(novel.self, { type: 'open', entry: entry.id, locked, released: entry.published });
  }

  // The unlock page was opened for a locked chapter.
  async unlockPage(ctx, novel, entryId) {
    const entry = novel.byId.get(entryId);
    if (!entry || entry.access !== 'locked' || ctx.method !== 'GET' || isRobot(ctx.req.headers['user-agent'])) return;
    await this.count(novel.self, { type: 'unlock', entry: entryId });
  }

  // A sale was paid that began on this chapter's unlock page, whatever was bought.
  async saleBegan(novelSelf, entryId) {
    await this.count(novelSelf, { type: 'sale', entry: entryId });
  }

  // ---------- the counters ----------

  // The first day anything was counted for this novel. Counting begins when this is first asked.
  async since(nk, novelSelf) {
    if (!this.begun.has(nk)) {
      const first = { novel: plainPath(novelSelf), since: dayOf(this.host.now()) };
      const made = await this.host.store.put(`an:${nk}`, first, { ifAbsent: true });
      this.begun.set(nk, (made ? first : await this.host.store.get(`an:${nk}`)).since);
    }
    return this.begun.get(nk);
  }

  beganFor(novel) {
    return this.since(keyOf(novel.self), novel.self);
  }

  // The months from `from` to `to`, folded into totals per week. A month that is final is folded for
  // good: whoever gets there first stores it, everyone else uses that one, and then its counters go.
  async months(nk, from, to) {
    const { store, now } = this.host;
    if (from > to) return [];
    const names = monthsBetween(from, to);
    const done = await store.getMany(names.map((m) => `an-${m}:${nk}:done`));
    return Promise.all(
      names.map(async (m, i) => {
        if (done[i]) return done[i];
        const weeks = fold(await store.counts(`an-${m}:${nk}:n`));
        if (!periodOf(m, now()).final) return weeks;
        if (!(await store.put(`an-${m}:${nk}:done`, weeks, { ifAbsent: true }))) return store.get(`an-${m}:${nk}:done`);
        await store.del(`an-${m}:${nk}:n`);
        return weeks;
      }),
    );
  }

  // Everything counted so far, for the author-reported numbers (community 4.3).
  async soFar(novel) {
    const nk = keyOf(novel.self);
    const since = await this.since(nk, novel.self);
    const to = dayOf(this.host.now());
    const totals = totalsFor({ unit: 'all', to }, await this.months(nk, since, to));
    return { since, visits: totals.visit || 0, opens: openTotal(totals) };
  }

  // ---------- the author's file ----------

  async file(site, novel, name) {
    const { store } = this.host;
    const now = this.host.now();
    const nk = keyOf(novel.self);
    let period = periodOf(name, now);
    if (!period) throw new HttpError(400, 'invalid_request', 'Say which period: a month (period=2026-11), a week (period=2026-W47) or everything so far (period=all).');
    const kept = `an-${period.to.slice(0, 7)}:${nk}:file:${name}`;
    const before = period.final ? await store.get(kept) : null;
    if (before) return before;

    const [since, sales, comments] = await Promise.all([this.since(nk, novel.self), this.salesOf(site, novel), this.commentsOf(site, novel)]);
    if (name === 'all') period = periodOf(name, now, [since, ...sales.map((s) => dayOf(s.at))].sort()[0]);
    if (!period.begun) throw new HttpError(404, 'not_yet', name === 'all' ? 'The first week isn’t over yet: "all" goes up to the last week that is over (UTC). Ask for this week or this month instead.' : 'That period hasn’t begun yet.');
    // Before counting began there is only what the records say: sales and comments.
    const totals = period.to < since ? null : totalsFor(period, await this.months(nk, since > period.from ? since : period.from, period.to));
    const file = report({
      novel: novel.self,
      novelId: novel.data.id,
      countedBy: `${site.origin}/`,
      period,
      now,
      totals,
      chapters: novel.entries.filter((e) => e.type !== 'notice').sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity)).map((e) => ({ id: e.id, locked: e.access === 'locked', released: e.published })),
      campaigns: novel.data.campaigns,
      sales,
      comments,
    });
    if (period.final && !(await store.put(kept, file, { ifAbsent: true }))) return store.get(kept);
    return file;
  }

  // Every sale of this novel that was paid (refunded ones too). No reader goes along.
  async salesOf(site, novel) {
    const rows = await this.host.store.list('sale:');
    return rows
      .map((r) => r.value)
      .filter((s) => s && s.site === site.origin && s.novel === novel.self && (s.status === 'paid' || s.status === 'refunded') && s.paid_at)
      .map((s) => ({ at: s.paid_at, refunded: s.refunded_at || null, currency: s.currency, gross: s.amount, net: s.net, ...(s.what.kind === 'entry' ? { entry: s.what.entry } : { offer: s.what.offer.id }) }));
  }

  // Readers' comments that are on show.
  async commentsOf(site, novel) {
    const rows = await this.host.store.list('comment:');
    return rows
      .map((r) => r.value)
      .filter((c) => c && c.site === site.origin && c.novel === novel.self && !c.by_author && !c.private && !c.hidden && !c.deleted)
      .map((c) => ({ at: c.published, entry: c.entry, paragraph: c.paragraph, revision: c.revision }));
  }

  // Once a day on a long-running server (server.mjs): make the files that became final and fold
  // closed months, so nothing waits for the author to ask. Function hosts do it when asked.
  async tidy() {
    const now = this.host.now();
    if (this.tidied === dayOf(now)) return;
    this.tidied = dayOf(now);
    for (const { value } of await this.host.store.list('an:')) {
      const site = this.host.config.sites.find((s) => value.novel.startsWith(`${s.origin}/`));
      const novel = site && this.host.catalogs.get(site.origin).novelBySelf(value.novel);
      if (novel) for (const name of finishedPeriods(value.since, now)) await this.file(site, novel, name);
    }
  }

  // ---------- the address ----------

  // Where a novel's file is: its folder, or its permanent id if it is at the top of the site.
  pathOf(novel) {
    const id = /^urn:uuid:(.+)$/.exec(novel.data.id || '');
    return `/analytics/${novel.dir.slice(1, -1) || (id ? id[1] : '')}`;
  }

  async novelFor(ctx, name) {
    const at = name.replace(/\/+$/, '');
    const byFolder = ctx.catalog.novelAt(`/${at ? `${at}/` : ''}novel.json`);
    if (byFolder) return byFolder;
    const id = `urn:uuid:${at.replace(/^urn(?::|%3a)uuid(?::|%3a)/i, '')}`;
    const known = [`${ctx.site.origin}/novel.json`, ...Object.keys(ctx.site.novels).map((p) => ctx.site.origin + p), ...(await this.host.store.list('an:')).map((r) => r.value.novel)];
    for (const self of new Set(known)) {
      const novel = ctx.catalog.novelBySelf(self);
      if (novel && novel.data.id === id) return novel;
    }
    throw new HttpError(404, 'unknown_novel', 'That novel is not on this site.');
  }

  async handle(ctx, name) {
    if (ctx.method === 'OPTIONS') {
      ctx.res.writeHead(204, CORS_API);
      return ctx.res.end();
    }
    try {
      if (ctx.method !== 'GET' && ctx.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed', 'Use GET.');
      await this.host.limiter.check('admin', ctx.ip, 300, 60 * 1000);
      this.host.admin.authorize(ctx, { numbers: true });
      return sendJson(ctx.res, 200, await this.file(ctx.site, await this.novelFor(ctx, name), ctx.query.get('period') || ''), CORS_API);
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      return sendError(ctx.res, err, err.status === 401 ? { ...CORS_API, 'WWW-Authenticate': 'Bearer realm="analytics"' } : CORS_API);
    }
  }
}
