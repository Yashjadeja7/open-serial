'use strict';
// Numbers for authors (community §7) about the novels they put online here: what is counted while
// public.js serves them, where it's kept, and the address their writing app gets them from. The
// counting rules are in analytics.js, a copy of host/lib/analytics.mjs.
//
//   GET {publish}/analytics/<novel folder>?period=2026-11 | 2026-W47 | all      scope openserial:publish
//
// Nothing about a reader is kept: no address, account or time, only "one more" on a counter.
//
// The record of what's online (publish.js) says what is counted: `counting`, { id, novels: [[folder,
// the first day it was online], …] }. The id is made up when an author first puts something online
// and ends when they take it down, so nothing old can turn up in later numbers. Kept under:
//   an:<id>:<novel>:2026-11:n       a month's counters while it runs, per day
//   an:<id>:<novel>:2026-11:done    the closed month, folded into totals per week; the counters go
//   an:<id>:<novel>:file:<period>   the author's file of a week or month, once final: from then on
//                                   it's given out as it was made (7.1.6)
const { HttpError, sendJson, API_CORS } = require('./http');
const { sha256url, randomId } = require('./secure');
const { SCOPE } = require('./publish');
const { dayOf, weekOf, isRobot, campaignOf, countersFor, fold, periodOf, monthsBetween, finishedPeriods, totalsFor, report } = require('./analytics');

const DAY = 86400000;
const MAX_NOVELS = 200; // counted per author
const MAX_READ = 32 * 1024 * 1024; // of one novel's files, to learn which text belongs to which chapter
const KINDS = ['novel', 'book', 'articles', 'documents'];

const inFolder = (folder, file) => (folder ? `${folder}/${file}` : file);
const foldersIn = (paths) => [...paths].filter((p) => /(?:^|\/)novel\.json$/.test(p)).map((p) => p.slice(0, -'/novel.json'.length));
const inAddress = (path) => path.split('/').map(encodeURIComponent).join('/');

function makeAnalytics(ctx) {
  const homeOf = (name) => `${ctx.cfg.issuer}/@${name}/`;
  const keyFor = (id, folder, ...rest) => `an:${id}:${sha256url(folder).slice(0, 12)}:${rest.join(':')}`;
  const today = () => dayOf(ctx.now());

  // ---------- what is counted ----------

  // The `counting` of a site that is about to go online, from the one before it (or null). Novels
  // that were ever online stay in it, so their numbers can be found and deleted.
  function begin(before, versions) {
    const novels = new Map((before ? before.novels : []).filter(([, since]) => since <= today()));
    for (const { from, entries } of versions) {
      for (const folder of foldersIn(entries.map(([path]) => path))) {
        if (!novels.has(folder) && novels.size < MAX_NOVELS) novels.set(folder, from ? dayOf(from) : today());
      }
    }
    return { id: before ? before.id : randomId('', 16), novels: [...novels] };
  }
  const sinceOf = (site, folder) => (site && site.counting ? new Map(site.counting.novels).get(folder) : undefined);

  // For the publishing status: each novel readers see now, and where its numbers are.
  function novelsIn(site, files) {
    return foldersIn(files.keys()).sort().map((folder) => {
      const since = sinceOf(site, folder);
      return { folder, ...(since ? { analytics: { url: `${ctx.cfg.issuer}/api/publish/analytics${folder && `/${inAddress(folder)}`}`, since } } : {}) };
    });
  }

  // ---------- the novel in a folder ----------
  // Authors make these files, so anything in them can be missing or odd: then it isn't counted.

  const known = new WeakMap(); // the files of one version -> its novels, each read once

  function novelIn(files, folder, home) {
    if (!known.has(files)) known.set(files, new Map());
    const novels = known.get(files);
    if (!novels.has(folder)) novels.set(folder, readNovel(files, folder, home).catch((err) => { novels.delete(folder); throw err; }));
    return novels.get(folder);
  }

  async function readNovel(files, folder, home) {
    let room = MAX_READ;
    const open = async (path) => {
      const file = files.get(path);
      if (!file || (room -= file.size) < 0) return null;
      const bytes = await ctx.files.read(file.owner, file.name);
      try { return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); } catch { return null; }
    };
    // Where a link leads, as a path among these files (null: somewhere else).
    const pathOf = (link, base) => {
      if (typeof link !== 'string' || !URL.canParse(link, base)) return null;
      const url = new URL(link, base);
      const at = (url.origin + url.pathname).replace('/%40', '/@');
      try { return at.startsWith(home) ? decodeURIComponent(at.slice(home.length)) : null; } catch { return null; }
    };
    const self = home + inAddress(inFolder(folder, 'novel.json'));
    const data = await open(inFolder(folder, 'novel.json'));
    if (!data || !KINDS.includes(data.kind) || data.private === true || !Array.isArray(data.entries)) return null;
    const lists = [[data.entries, self]];
    for (const path of new Set((Array.isArray(data.archives) ? data.archives : []).map((a) => pathOf(a && a.url, self)))) {
      const archive = path && await open(path);
      if (archive && archive.kind === 'archive' && Array.isArray(archive.entries)) lists.push([archive.entries, home + inAddress(path)]);
    }
    const chapters = new Map(); // by id
    const texts = new Map(); // path -> chapter
    for (const [entries, base] of lists) {
      for (const e of entries) {
        if (!e || typeof e.id !== 'string' || !/^(?!\.\.?$)[A-Za-z0-9._-]{1,64}$/.test(e.id)) continue;
        if (!chapters.has(e.id)) {
          chapters.set(e.id, {
            id: e.id, number: typeof e.number === 'number' ? e.number : Infinity, notice: e.type === 'notice',
            locked: e.access === 'locked', released: typeof e.published === 'string' && Date.parse(e.published) ? e.published : null,
          });
        }
        const text = pathOf(e.content, base);
        // The same chapter as a web page: beside its text under the same name (discovery 7.3), or where `page` says.
        for (const path of [text, text && text.replace(/\.md$/i, '.html'), pathOf(e.page, base)]) if (path && !texts.has(path)) texts.set(path, chapters.get(e.id));
      }
    }
    const page = pathOf(data.page, self);
    return {
      id: data.id, campaigns: data.campaigns, texts,
      pages: new Set([inFolder(folder, 'index.html'), ...(page === null ? [] : [page === '' || page.endsWith('/') ? `${page}index.html` : page])]),
      chapters: [...chapters.values()].filter((c) => !c.notice).sort((a, b) => (a.number < b.number ? -1 : a.number > b.number ? 1 : 0)),
    };
  }

  // ---------- counting ----------

  // Called once an answer has gone out; the counting itself follows, so no reader waits for it.
  // What counts (7.2): a whole file or "nothing changed", not HEAD, not a part, not a robot.
  function served(req, res, { name, site, files, path, from }) {
    if (!site.counting || !/\.(?:html|md)$/i.test(path) || req.method !== 'GET' || isRobot(req.headers['user-agent'])) return;
    if (res.statusCode === 200 || (res.statusCode === 304 && !req.headers.range)) ctx.background(count(name, site, files, path, from));
  }

  async function count(name, site, files, path, from) {
    const at = ctx.now();
    const [folder, novel] = await novelAround(files, path, homeOf(name));
    if (!novel || !sinceOf(site, folder)) return;
    const chapter = novel.texts.get(path);
    let event;
    if (novel.pages.has(path)) event = { type: 'visit', campaign: campaignOf(from, novel.campaigns) };
    else if (chapter && !chapter.notice) event = { type: 'open', entry: chapter.id, locked: chapter.locked, released: chapter.released };
    else return;
    const { id } = site.counting;
    const key = keyFor(id, folder, dayOf(at).slice(0, 7), 'n');
    if (!(await ctx.store.count(key, Object.fromEntries(countersFor({ ...event, at }).map((n) => [n, 1]))))) return;
    // The first one of its kind today: a good moment to look up whether the site was taken down
    // while we counted (then this goes too), and to finish what's over.
    const [now, finished] = await ctx.store.getMany([`site:${name}`, `counted:${id}`]);
    if (!now || now.gone || !now.counting || now.counting.id !== id) await ctx.store.del(key);
    else if (finished !== today()) await finish(name, now, finished);
  }

  // The novel a file belongs to: the one in the nearest folder above it.
  async function novelAround(files, path, home) {
    const parts = path.split('/').slice(0, -1);
    for (let i = parts.length; i >= 0; i--) {
      const folder = parts.slice(0, i).join('/');
      const novel = files.has(inFolder(folder, 'novel.json')) ? await novelIn(files, folder, home) : null;
      if (novel) return [folder, novel];
    }
    return [null, null];
  }

  // Once a day, when the first reader comes: makes the files of the weeks and months that became final,
  // so they show the novel as it was then. A period nobody made in time is made when it's asked for.
  async function finish(name, site, before) {
    await ctx.store.put(`counted:${site.counting.id}`, today(), { ttl: 90 * 86400 });
    const files = await ctx.publish.liveFiles(name, site);
    for (const [folder, since] of site.counting.novels) {
      const made = new Set(before ? finishedPeriods(since, Date.parse(before)) : []);
      const novel = files.has(inFolder(folder, 'novel.json')) ? await novelIn(files, folder, homeOf(name)) : null;
      if (novel) for (const period of finishedPeriods(since, ctx.now())) if (!made.has(period)) await fileFor(name, site, folder, novel, period);
    }
  }

  // ---------- the author's file ----------

  // The months from `from` to `to`, folded into totals per week. A month that is final is folded for
  // good: whoever gets there first stores it, everyone else uses that one, and then its counters go.
  async function months(id, folder, from, to) {
    if (from > to) return [];
    const names = monthsBetween(from, to);
    const done = await ctx.store.getMany(names.map((m) => keyFor(id, folder, m, 'done')));
    return Promise.all(names.map(async (m, i) => {
      if (done[i]) return done[i];
      const weeks = fold(await ctx.store.counts(keyFor(id, folder, m, 'n')));
      if (!periodOf(m, ctx.now()).final) return weeks;
      if (!(await ctx.store.add(keyFor(id, folder, m, 'done'), weeks))) return ctx.store.get(keyFor(id, folder, m, 'done'));
      await ctx.store.del(keyFor(id, folder, m, 'n'));
      return weeks;
    }));
  }

  // novel: from novelIn(), or null if the author has taken it out since.
  async function fileFor(name, site, folder, novel, wanted) {
    const { id } = site.counting;
    const since = sinceOf(site, folder);
    const now = ctx.now();
    const period = periodOf(wanted, now, since);
    if (!period) throw new HttpError(400, 'invalid_request', 'Say which period: a month (period=2026-11), a week (period=2026-W47) or everything so far (period=all).');
    if (!period.begun) throw new HttpError(404, 'not_yet', wanted === 'all' ? 'The first week isn\'t over yet: "all" goes up to the last week that is over (UTC). Ask for this week or this month instead.' : 'That period hasn\'t begun yet.');
    const kept = keyFor(id, folder, 'file', wanted);
    const before = period.final ? await ctx.store.get(kept) : null;
    if (before) return before;
    const { unlocks, ...file } = report({ // unlock pages are at a host that sells: not counted here, so left out (7.1.4)
      novel: homeOf(name) + inAddress(inFolder(folder, 'novel.json')),
      novelId: novel && typeof novel.id === 'string' ? novel.id : null,
      countedBy: `${ctx.cfg.issuer}/`,
      period, now,
      totals: period.to < since ? null : totalsFor(period, await months(id, folder, since > period.from ? since : period.from, period.to)),
      chapters: novel ? novel.chapters : [],
      campaigns: novel ? novel.campaigns : [],
    });
    if (period.final && period.to >= since && !(await ctx.store.add(kept, file))) return ctx.store.get(kept); // older ones have no numbers to keep
    return file;
  }

  async function get(req, res, typed) {
    const { user } = await ctx.authenticate(req, SCOPE);
    let folder = null;
    try { folder = decodeURIComponent(typed); } catch { /* no such folder */ }
    const { name, site, files } = await ctx.publish.onlineFor(user);
    const novel = folder !== null && sinceOf(site, folder) && files.has(inFolder(folder, 'novel.json')) ? await novelIn(files, folder, homeOf(name)) : null;
    if (!novel) throw new HttpError(404, 'unknown_novel', 'You have no novel online in that folder.');
    const period = new URL(req.url, 'http://provider.invalid').searchParams.get('period') || '';
    sendJson(res, 200, await fileFor(name, site, folder, novel, period), { ...API_CORS, 'Cache-Control': 'no-store', Vary: 'Authorization' });
  }

  // For the author's download: a file for every week and month so far, and one for everything.
  async function* everything(user) {
    const { name, site, files } = await ctx.publish.onlineFor(user);
    for (const [folder, since] of site && site.counting ? site.counting.novels : []) {
      const novel = files.has(inFolder(folder, 'novel.json')) ? await novelIn(files, folder, homeOf(name)) : null;
      const periods = new Set();
      for (let t = Date.parse(since); t <= ctx.now(); t += DAY) periods.add(dayOf(t).slice(0, 7)).add(weekOf(dayOf(t)));
      if (periods.size && periodOf('all', ctx.now(), since).begun) periods.add('all');
      for (const period of periods) yield [`numbers/${inFolder(folder, `${period}.json`)}`, Buffer.from(JSON.stringify(await fileFor(name, site, folder, novel, period), null, 2))];
    }
  }

  async function forget({ id, novels }) {
    const keys = novels.flatMap(([folder, since]) => [
      ...monthsBetween(since, today()).flatMap((m) => [keyFor(id, folder, m, 'n'), keyFor(id, folder, m, 'done')]),
      ...finishedPeriods(since, ctx.now()).map((p) => keyFor(id, folder, 'file', p)),
    ]);
    await ctx.store.batch([...keys, `counted:${id}`].map((key) => ['del', key]));
  }

  return {
    begin, novelsIn, served, everything, forget,
    patterns: [['GET', /^\/api\/publish\/analytics(?:\/(.+))?$/, (req, res, m) => get(req, res, m[1] || '')]],
  };
}

module.exports = { makeAnalytics };
