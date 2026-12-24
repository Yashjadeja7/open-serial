// Author analytics (community §7): the counting itself, and the file the author gets.
//
// Plain data in, plain data out: this module imports nothing, keeps nothing and has no clock, so any
// server can use it. (As CommonJS: copy it and turn the last statement into module.exports = { … }.)
//
//   1. Something happens: countersFor(event) names the counters that go up by one.
//   2. The server keeps the counters, one set per novel and month: { '2026-11-15:open:c1': 12, … }
//   3. When a month is over and final, fold(counters) keeps one set of totals per week, without days.
//   4. The author asks for a period: periodOf() reads its name, totalsFor() adds up the folded months
//      it touches, report() makes the file (schema/analytics.schema.json).
//
// Counters: "visit" (the novel's page), "from:<tag>" (visits by a campaign link), "open:<entry>"
// (chapters free to all), "locked:<entry>" (locked chapters), "hour:<0-6>:<0-23>" (opens by weekday
// from Monday and UTC hour), "unlock:<entry>" (unlock pages opened), "began:<entry>" (paid sales that
// began there). None says who. Hours are kept apart from chapters, so the two can't be joined.
//
// Times go in as milliseconds or ISO 8601; days are UTC days, "2026-11-15"; weeks are ISO weeks.

const DAY = 24 * 3600 * 1000;
const THRESHOLD = 10; // counts that could point to readers: never shown below this (7.1.3) …
const ROUNDED_TO = 5; // … and rounded to a multiple of this
const FINAL_AFTER = 8 * DAY; // after a period closed (7.1.6)
const SETTLED = 7 * DAY; // chapters younger than this are left out of the hours: releases distort them
const HOURS_FROM = 200; // the fewest opens that say anything about hours
const MAX_CAMPAIGNS = 50;
const MAX_PARAGRAPHS = 100;

const ms = (time) => (typeof time === 'number' ? time : Date.parse(time));
const dayOf = (time) => new Date(ms(time)).toISOString().slice(0, 10);
const isoTime = (time) => new Date(ms(time)).toISOString().replace(/\.\d{3}Z$/, 'Z');
const addDays = (day, n) => dayOf(ms(day) + n * DAY);
const weekday = (day) => (new Date(ms(day)).getUTCDay() + 6) % 7; // Monday = 0

// The ISO week a day is in: it belongs to the year its Thursday is in.
function weekOf(day) {
  const thursday = addDays(day, 3 - weekday(day));
  const year = thursday.slice(0, 4);
  return `${year}-W${String(Math.floor((ms(thursday) - ms(`${year}-01-01`)) / (7 * DAY)) + 1).padStart(2, '0')}`;
}

// ---------- counting ----------

// Programs that say they're robots, and the ones that fetch a page to show a preview of a link.
// ("Cubot" is a make of phone.)
const ROBOT = /(?<!cu)bots?(?![a-z])|crawl|spider|slurp|scrap(?:er|y|ing)|archiver|feedfetcher|mediapartners|externalhit|externalagent|uripreview|^whatsapp\//i;
const isRobot = (userAgent) => ROBOT.test(String(userAgent || ''));

// The campaign tags a novel allows (its "campaigns"), and the tag of one visit if it's among them.
// Any other tag counts as an ordinary visit and isn't kept: a tag made for one person does nothing.
const campaignsIn = (list) => [...new Set((Array.isArray(list) ? list : []).filter((c) => typeof c === 'string' && /^[a-z0-9][a-z0-9-]{0,31}$/.test(c)))].slice(0, MAX_CAMPAIGNS);
const campaignOf = (tag, list) => (tag && campaignsIn(list).includes(tag) ? tag : null);

// The counters one event adds 1 to, as "<day>:<name>". Events:
//   { type: 'visit', at, campaign? }                   the novel's page
//   { type: 'open', at, entry, locked, released }      a chapter's text (not a notice)
//   { type: 'unlock', at, entry }                      the unlock page for a locked chapter
//   { type: 'sale', at, entry }                        a sale was paid that began on that page
function countersFor({ type, at, entry, locked = false, released = null, campaign = null }) {
  const day = dayOf(at);
  const names = [];
  if (type === 'visit') {
    names.push('visit');
    if (campaign) names.push(`from:${campaign}`);
  } else if (type === 'open') {
    names.push(`${locked ? 'locked' : 'open'}:${entry}`);
    // Locked chapters stay out of the hours too: the exact total of the hours would give theirs away.
    if (!locked && ms(at) - ms(released) > SETTLED) names.push(`hour:${weekday(day)}:${new Date(ms(at)).getUTCHours()}`);
  } else if (type === 'unlock') names.push(`unlock:${entry}`);
  else if (type === 'sale') names.push(`began:${entry}`);
  return names.map((n) => `${day}:${n}`);
}

const plus = (into, name, n) => {
  into[name] = (into[name] || 0) + n;
};

// One month's counters without their days: { '2026-W45': { 'open:c1': 80, … }, … }. A week that is
// partly in another month has its other part there.
function fold(counters) {
  const weeks = {};
  for (const [key, n] of Object.entries(counters)) {
    const week = weekOf(key.slice(0, 10));
    plus((weeks[week] = weeks[week] || {}), key.slice(11), Number(n) || 0);
  }
  return weeks;
}

// ---------- periods (7.1.2) ----------

// "2026-11", "2026-W47" or "all" -> { unit, name, from, to, begun, running, final }, or null for
// anything else. `from` and `to` are the period's first and last day; "all" goes from `since`, the
// first day anything was counted, to the end of the last week that is over. Not `begun`: there is
// nothing yet. `running`: more is still being counted.
function periodOf(name, now, since = null) {
  const today = dayOf(now);
  let unit, from, to;
  if (name === 'all') {
    from = since || today;
    to = addDays(today, -weekday(today) - 1);
    return { unit: 'all', name, from, to, begun: from <= to, running: false, final: false }; // next week there's a new one
  }
  let m = /^(2\d{3})-(0[1-9]|1[0-2])$/.exec(name);
  if (m) {
    unit = 'month';
    from = `${name}-01`;
    to = dayOf(Date.UTC(Number(m[1]), Number(m[2]), 0));
  } else if ((m = /^(2\d{3})-W(\d{2})$/.exec(name))) {
    unit = 'week';
    const jan4 = `${m[1]}-01-04`; // always in week 1
    from = addDays(jan4, 7 * (Number(m[2]) - 1) - weekday(jan4));
    to = addDays(from, 6);
    if (weekOf(from) !== name) return null; // most years have no week 53
  } else return null;
  return { unit, name, from, to, begun: from <= today, running: to >= today, final: ms(now) >= ms(to) + DAY + FINAL_AFTER };
}

// The months ("2026-11") between two days.
function monthsBetween(from, to) {
  const out = [];
  for (let d = `${from.slice(0, 7)}-01`; d <= to; d = dayOf(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 1))) out.push(d.slice(0, 7));
  return out;
}

// Every week and month since `since` that is final by now, oldest first.
function finishedPeriods(since, now) {
  const names = new Set();
  for (let d = since; d <= dayOf(now); d = addDays(d, 1)) {
    names.add(d.slice(0, 7));
    names.add(weekOf(d));
  }
  return [...names].filter((n) => periodOf(n, now).final);
}

// A period's totals, { 'open:c1': 80, … }, from the folded months it touches.
function totalsFor(period, months) {
  const last = weekOf(period.to);
  const inside = { week: (w) => w === period.name, month: () => true, all: (w) => w <= last }[period.unit];
  const out = {};
  for (const weeks of months) for (const [week, names] of Object.entries(weeks)) if (inside(week)) for (const [name, n] of Object.entries(names)) plus(out, name, n);
  return out;
}

// ---------- the author's file ----------

// A count that could point to readers: named in "few" below the threshold, rounded above it (7.1.3).
const rounded = (n) => Math.round(n / ROUNDED_TO) * ROUNDED_TO;
function people(out, name, n) {
  if (n >= THRESHOLD) out[name] = rounded(n);
  else (out.few = out.few || []).push(name);
}

const share = (part, whole) => Math.min(100, Math.round((100 * part) / whole));

// Chapters with counters of these kinds that the author has since taken out of the novel.
function takenOut(totals, chapters, kinds) {
  const known = new Set(chapters.map((c) => c.id));
  const ids = Object.keys(totals).filter((k) => kinds.includes(k.split(':')[0])).map((k) => k.slice(k.indexOf(':') + 1));
  return [...new Set(ids)].filter((id) => !known.has(id)).sort();
}

function chapterOpens({ totals, period, chapters }) {
  const count = (kind, id) => totals[`${kind}:${id}`] || 0;
  const out = [];
  for (const c of chapters) {
    const free = count('open', c.id);
    const locked = count('locked', c.id);
    if (c.released && dayOf(c.released) > period.to && !free && !locked) continue; // not out yet then
    const item = { entry: c.id };
    // Locked at any time in the period: the host knows who bought it, so its opens follow 7.1.3 (7.1.5).
    // While the period runs they are left out: asking every hour would show each one arrive.
    if (!c.locked && !locked) item.opens = free;
    else if (!period.running) people(item, 'opens', free + locked);
    out.push(item);
  }
  for (const id of takenOut(totals, chapters, ['open', 'locked'])) {
    const free = count('open', id);
    const locked = count('locked', id);
    // Not even listed below the threshold: being on the list would say that somebody opened it.
    if (!locked) out.push({ entry: id, opens: free });
    else if (!period.running && free + locked >= THRESHOLD) out.push({ entry: id, opens: rounded(free + locked) });
  }
  return out;
}

function hourGrid(totals) {
  const grid = Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => totals[`hour:${d}:${h}`] || 0));
  return grid.flat().reduce((t, n) => t + n, 0) >= HOURS_FROM ? grid : null;
}

function unlockPages({ totals, period, chapters }) {
  const out = [];
  for (const c of [...chapters, ...takenOut(totals, chapters, ['unlock', 'began']).map((id) => ({ id }))]) {
    const opened = totals[`unlock:${c.id}`] || 0;
    const bought = totals[`began:${c.id}`] || 0;
    if (!opened && bought < THRESHOLD && (!c.locked || (c.released && dayOf(c.released) > period.to))) continue;
    const item = { entry: c.id, opened_unlock: opened };
    // "1 sale began at chapter 12", next to the only name in that day's sales, says where that reader
    // was: like locked opens, a small number stays out, and nothing is said while the period runs.
    if (!period.running) people(item, 'bought', bought);
    if (opened && item.bought) item.bought_share = share(item.bought, opened);
    out.push(item);
  }
  return out;
}

// Paid sales by the day they were paid, refunds by the day they were paid back (so a later refund
// changes nothing in an older period). Currencies are never added together.
function moneyIn(sales, period) {
  const inside = (time) => Boolean(time) && dayOf(time) >= period.from && dayOf(time) <= period.to;
  const currencies = new Map();
  const of = (currency) => {
    if (!currencies.has(currency)) currencies.set(currency, { currency, sales: 0, gross: 0, fees: 0, net: 0, refunded: 0, by: new Map() });
    return currencies.get(currency);
  };
  for (const s of sales) {
    if (inside(s.at)) {
      const c = of(s.currency);
      const what = s.entry ? { entry: s.entry } : { offer: s.offer };
      const key = JSON.stringify(what);
      const b = c.by.get(key) || { ...what, sales: 0, gross: 0, net: 0 };
      c.by.set(key, b);
      for (const t of [c, b]) {
        t.sales++;
        t.gross += s.gross;
        t.net += s.net;
      }
      c.fees += s.gross - s.net;
    }
    if (inside(s.refunded)) of(s.currency).refunded += s.gross;
  }
  return [...currencies.values()].map((c) => ({ ...c, by: [...c.by.values()].sort((a, b) => b.net - a.net || b.sales - a.sales) })).sort((a, b) => b.sales - a.sales || (a.currency < b.currency ? -1 : 1));
}

function campaignVisits(totals, listed) {
  const tags = new Set([...campaignsIn(listed), ...Object.keys(totals).filter((k) => k.startsWith('from:')).map((k) => k.slice(5))]);
  return [...tags].map((campaign) => ({ campaign, visits: totals[`from:${campaign}`] || 0 })).sort((a, b) => b.visits - a.visits);
}

// The paragraphs with the most comments (at most 100).
function commentedParagraphs(comments, period) {
  const spots = new Map();
  for (const c of comments) {
    const day = dayOf(c.at);
    if (!c.entry || !c.paragraph || day < period.from || day > period.to) continue;
    const revision = c.revision || 1;
    const key = `${c.entry}:${revision}:${c.paragraph}`;
    const s = spots.get(key) || { entry: c.entry, revision, paragraph: c.paragraph, comments: 0 };
    s.comments++;
    spots.set(key, s);
  }
  return [...spots.values()].sort((a, b) => b.comments - a.comments).slice(0, MAX_PARAGRAPHS);
}

// The author's file for one period. Parts given as null weren't counted and are left out (7.1.4).
//   period      from periodOf()
//   totals      from totalsFor(): opens, visits, unlock pages, campaigns
//   chapters    [{ id, locked, released }] in reading order, without notices
//   campaigns   the novel's list of allowed tags
//   sales       [{ at, refunded, currency, gross, net, entry | offer }], every one that was paid
//   comments    [{ at, entry, paragraph, revision }], readers' public ones
function report({ novel, novelId = null, countedBy, period, now, totals = null, chapters = [], campaigns = [], sales = null, comments = null }) {
  const { unit, name, from, to, final } = period;
  const out = { spec: '1.0', kind: 'analytics', novel };
  if (/^urn:uuid:/.test(novelId || '')) out.novel_id = novelId;
  Object.assign(out, { counted_by: countedBy, period: { unit, name, from, to, final }, generated: isoTime(now), threshold: THRESHOLD, rounded_to: ROUNDED_TO });
  if (totals) {
    out.page_visits = totals.visit || 0;
    out.chapters = chapterOpens({ totals, period, chapters });
    const hours = hourGrid(totals);
    if (hours) out.opens_by_hour = hours;
    out.unlocks = unlockPages({ totals, period, chapters });
  }
  if (sales) out.money = moneyIn(sales, period);
  if (totals) out.campaigns = campaignVisits(totals, campaigns);
  if (comments) out.paragraphs = commentedParagraphs(comments, period);
  return out;
}

// All opens so far as one number for a public total (community 4.3): exact for free chapters, by the
// small-number rule for locked ones.
function openTotal(totals) {
  const sum = (kind) => Object.entries(totals).reduce((t, [k, n]) => (k.startsWith(`${kind}:`) ? t + n : t), 0);
  const locked = sum('locked');
  return sum('open') + (locked >= THRESHOLD ? rounded(locked) : 0);
}

module.exports = { THRESHOLD, ROUNDED_TO, dayOf, weekOf, isRobot, campaignsIn, campaignOf, countersFor, fold, periodOf, monthsBetween, finishedPeriods, totalsFor, report, openTotal };
