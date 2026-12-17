// The comments API (community §2), one per novel, at <novel folder>/api/comments:
//
//   GET    {api}?entry=<id>&after=<cursor>&limit=<n>   one page (schema/comments.schema.json)
//   POST   {api}                                       post: { entry, paragraph, revision, parent, text, spoiler }
//   DELETE {api}/{id}                                  delete your own comment
//   POST   {api}/{id}/like, DELETE {api}/{id}/like     like, unlike
//   POST   {api}/{id}/report  { reason }               report to the author
//
// Posting needs the host's own token (from the connect flow, action=signin) as
// "Authorization: Bearer <token>". Comments on the whole novel have no entry.
//
// Records:
//   comment:<id>                     one comment
//   thread:<novel key>:<entry|_>     the order of comments on one entry, with who replies to whom and
//                                    which are still visible, so a page never needs every comment
import { HttpError, sendJson, sendJsonCached, sendError, readFields, bearer, CORS_API } from './http.mjs';
import { randomSecret } from './secure.mjs';
import { iso } from './durations.mjs';
import { MINUTE, DAY } from './ratelimit.mjs';
import { isId } from './novels.mjs';
import { novelKey } from './links.mjs';

export const MAX_TEXT = 10000;
const MAX_PINS = 3;

// Text rules (2.5.1): inline styles only (bold, italic, underline), no links, no headings or
// pictures, at most 10,000 characters. Returns { text } or { error }.
export function checkCommentText(raw) {
  if (typeof raw !== 'string') return { error: 'text is missing.' };
  // Invisible direction-changing characters can disguise text; they are removed.
  const text = raw.replace(/\r\n?/g, '\n').replace(/[\u202A-\u202E\u2066-\u2069]/g, '').trim();
  if (!text) return { error: 'The comment is empty.' };
  if ([...text].length > MAX_TEXT) return { error: `Comments can be at most ${MAX_TEXT.toLocaleString('en')} characters.` };
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) return { error: 'The comment contains control characters.' };
  if (/\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\bmailto:|\]\(|<a[\s>]/i.test(text)) return { error: 'Links aren’t allowed in comments.' };
  if (/^\s{0,3}!\[/m.test(text)) return { error: 'Pictures aren’t allowed in comments.' };
  if (/^\s{0,3}#{1,3}\s/m.test(text)) return { error: 'Headings aren’t allowed in comments: use bold or italic instead.' };
  return { text };
}

const threadKey = (nk, entry) => `thread:${nk}:${entry || '_'}`;

export class Comments {
  constructor(host) {
    this.host = host;
  }

  // ctx.novel is the novel; ctx.rest is what follows "api/comments" in the path.
  async handle(ctx, novel, rest) {
    const send = (status, body) => sendJson(ctx.res, status, body, CORS_API);
    if (ctx.method === 'OPTIONS') {
      ctx.res.writeHead(204, CORS_API);
      return ctx.res.end();
    }
    try {
      const m = /^(?:\/([A-Za-z0-9_-]{1,64})(?:\/(like|report))?)?\/?$/.exec(rest);
      if (!m) throw new HttpError(404, 'not_found', 'No such address.');
      const [, id, sub] = m;
      if (!id) {
        if (ctx.method === 'GET' || ctx.method === 'HEAD') return await this.list(ctx, novel);
        if (ctx.method === 'POST') return send(201, await this.post(ctx, novel));
        throw new HttpError(405, 'method_not_allowed', 'Use GET or POST.');
      }
      if (!sub && ctx.method === 'DELETE') {
        await this.remove(ctx, novel, id);
        ctx.res.writeHead(204, CORS_API);
        return ctx.res.end();
      }
      if (!sub && ctx.method === 'GET') return send(200, { spec: '1.0', kind: 'comments', items: [await this.one(ctx, novel, id)] });
      if (sub === 'like' && (ctx.method === 'POST' || ctx.method === 'DELETE')) return send(200, await this.like(ctx, novel, id, ctx.method === 'POST'));
      if (sub === 'report' && ctx.method === 'POST') return send(202, await this.report(ctx, novel, id));
      throw new HttpError(405, 'method_not_allowed', 'That method is not allowed here.');
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      const headers = { ...CORS_API };
      if (err.status === 401) headers['WWW-Authenticate'] = 'Bearer realm="comments"';
      if (err.status === 429) headers['Retry-After'] = String(err.retryAfter || 60);
      return sendError(ctx.res, err, headers);
    }
  }

  async authed(ctx) {
    const token = bearer(ctx.req);
    const reader = token && (await this.host.accounts.tokenReader(ctx.site, token));
    if (!reader) throw new HttpError(401, 'invalid_token', 'Sign in to this host first (connect flow, action=signin) and send its token.');
    return reader;
  }

  async get(novel, id) {
    const c = await this.host.store.get(`comment:${id}`);
    return c && c.novel === novel.self && !c.private ? c : null;
  }

  // ---------- reading ----------

  async list(ctx, novel) {
    const q = ctx.query;
    const entry = q.get('entry') || null;
    if (entry !== null && (!isId(entry) || !novel.byId.has(entry))) throw new HttpError(404, 'unknown_entry', 'That entry is not in this novel.');
    let limit = q.has('limit') ? Number(q.get('limit')) : 50;
    if (!Number.isInteger(limit) || limit < 1) throw new HttpError(400, 'invalid_request', 'limit must be a whole number from 1 to 200.');
    limit = Math.min(limit, 200);
    const thread = (await this.host.store.get(threadKey(novelKey(novel.self), entry))) || { items: [], pinned: [] };
    const after = q.get('after');
    const replies = new Map();
    for (const it of thread.items) if (it.p && it.v) replies.set(it.p, (replies.get(it.p) || 0) + 1);
    // Removed comments are shown (as "comment removed") only when visible replies hang on them.
    const shown = (it) => it.v || replies.get(it.i);
    const pinned = after ? [] : (thread.pinned || []).filter((id) => thread.items.some((it) => it.i === id && it.v));
    const stream = thread.items.filter((it) => shown(it) && !(thread.pinned || []).includes(it.i));
    let start = 0;
    if (after) {
      const i = thread.items.findIndex((it) => it.i === after);
      if (i < 0) throw new HttpError(400, 'invalid_cursor', 'Unknown "after" value.');
      start = stream.findIndex((it) => thread.items.indexOf(it) > i);
      if (start < 0) start = stream.length;
    }
    const room = Math.max(1, limit - pinned.length);
    const page = stream.slice(start, start + room);
    const ids = [...pinned, ...page.map((it) => it.i)];
    const records = await this.host.store.getMany(ids.map((id) => `comment:${id}`));
    const people = new Map();
    const items = [];
    for (const c of records) if (c) items.push(await this.item(ctx, novel, c, replies, people));
    const body = { spec: '1.0', kind: 'comments', items };
    if (start + room < stream.length) body.next = page[page.length - 1].i;
    return sendJsonCached(ctx.req, ctx.res, body, { ...CORS_API, 'Cache-Control': 'no-cache' });
  }

  async one(ctx, novel, id) {
    const c = await this.get(novel, id);
    if (!c) throw new HttpError(404, 'not_found', 'No such comment.');
    const thread = (await this.host.store.get(threadKey(novelKey(novel.self), c.entry))) || { items: [] };
    const replies = new Map();
    for (const it of thread.items) if (it.p && it.v) replies.set(it.p, (replies.get(it.p) || 0) + 1);
    return this.item(ctx, novel, c, replies, new Map());
  }

  // Who wrote it, as shown to readers: name, the author's mark, supporter level (§5).
  async person(ctx, novel, c, people) {
    if (c.by_author) return { name: novel.authorName, is_author: true };
    if (people.has(c.reader)) return people.get(c.reader);
    const reader = await this.host.accounts.get(c.reader);
    const out = { name: reader ? reader.name : 'Reader' };
    if (reader && this.host.accounts.isAuthor(ctx.site, reader)) out.is_author = true;
    if (reader) {
      const link = await this.host.links.accountLink(ctx.site, novel, reader.id);
      const info = this.host.links.readerInfo(ctx.site, novel, link && link.status === 'active' ? link : { grants: [], paid: [] }, reader, ctx.catalog);
      if (info.level !== undefined) out.level = info.level;
      if (info.label) out.label = info.label;
    }
    people.set(c.reader, out);
    return out;
  }

  async item(ctx, novel, c, replies, people) {
    const base = { id: c.id };
    if (c.entry) base.entry = c.entry;
    if (c.paragraph) base.paragraph = c.paragraph;
    if (c.revision) base.revision = c.revision;
    if (c.parent) base.parent = c.parent;
    if (c.deleted || c.hidden) return { ...base, author: { name: '[removed]' }, deleted: true, published: c.published };
    const out = { ...base, author: await this.person(ctx, novel, c, people), text: c.text };
    if (c.spoiler) out.spoiler = true;
    out.published = c.published;
    if (c.edited) out.edited = c.edited;
    out.likes = (c.likes || []).length;
    if (!c.parent) out.replies = replies.get(c.id) || 0;
    return out;
  }

  // ---------- writing ----------

  async post(ctx, novel, { asAuthor = false, fields = null } = {}) {
    const reader = asAuthor ? null : await this.authed(ctx);
    if (!asAuthor) {
      if (!ctx.site.comments.open) throw new HttpError(403, 'comments_closed', 'Comments are closed on this site.');
      if (reader.blocked) throw new HttpError(403, 'blocked', 'You can’t comment on this site.');
      await this.host.limiter.check('comment-min', reader.id, ctx.site.comments.perMinute, MINUTE, 'You’re commenting very fast. Please wait a minute.');
      await this.host.limiter.check('comment-day', reader.id, ctx.site.comments.perDay, DAY, 'That’s enough comments for today.');
    }
    const f = fields || (await readFields(ctx.req, 64 * 1024));
    const entry = f.entry === undefined || f.entry === null || f.entry === '' ? null : f.entry;
    if (entry !== null && (!isId(entry) || !novel.byId.has(entry))) throw new HttpError(400, 'unknown_entry', 'That entry is not in this novel.');
    const intOrNull = (v, name) => {
      if (v === undefined || v === null || v === '') return null;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 1e6) throw new HttpError(400, 'invalid_request', `${name} must be a whole number from 1.`);
      return n;
    };
    const paragraph = intOrNull(f.paragraph, 'paragraph');
    const revision = intOrNull(f.revision, 'revision');
    if (paragraph && !entry) throw new HttpError(400, 'invalid_request', 'A paragraph comment needs an entry.');
    const { text, error } = checkCommentText(f.text);
    if (error) throw new HttpError(400, 'invalid_text', error);
    let parent = null;
    if (f.parent) {
      const p = typeof f.parent === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(f.parent) ? await this.get(novel, f.parent) : null;
      if (!p || (p.entry || null) !== entry) throw new HttpError(400, 'unknown_parent', 'The comment you reply to is not on this entry.');
      // Two levels (2.3): a reply to a reply joins the first comment's replies.
      parent = p.parent || p.id;
    }
    const c = {
      id: `c_${randomSecret(12)}`,
      site: ctx.site.origin,
      novel: novel.self,
      entry,
      reader: reader ? reader.id : null,
      text,
      published: iso(this.host.now()),
      likes: [],
      reports: [],
    };
    if (asAuthor) c.by_author = true;
    if (paragraph) c.paragraph = paragraph;
    if (revision) c.revision = revision;
    if (parent) c.parent = parent;
    if (f.spoiler === true || f.spoiler === 'true') c.spoiler = true;
    await this.host.store.put(`comment:${c.id}`, c);
    await this.host.store.update(threadKey(novelKey(novel.self), entry), (t) => {
      const th = t || { items: [], pinned: [] };
      if (th.items.some((it) => it.i === c.id)) return undefined;
      return { ...th, items: [...th.items, { i: c.id, p: parent, v: 1 }] };
    });
    const replies = new Map();
    return this.item(ctx, novel, c, replies, new Map());
  }

  // Change one comment and keep its thread summary in step.
  async change(novel, id, fn) {
    let changed = null;
    const c = await this.host.store.update(`comment:${id}`, (cur) => {
      changed = null;
      if (!cur || cur.novel !== novel.self) return undefined;
      const next = fn(cur);
      if (next !== undefined) changed = next;
      return next;
    });
    if (!changed) return c;
    const visible = !(c.deleted || c.hidden);
    await this.host.store.update(threadKey(novelKey(novel.self), c.entry), (t) => {
      if (!t) return undefined;
      const items = t.items.map((it) => (it.i === id ? { ...it, v: visible ? 1 : 0 } : it));
      const pinned = (t.pinned || []).filter((p) => p !== id || (visible && c.pinned));
      if (c.pinned && visible && !pinned.includes(id)) pinned.push(id);
      return { ...t, items, pinned: pinned.slice(-MAX_PINS) };
    });
    return c;
  }

  async remove(ctx, novel, id) {
    const reader = await this.authed(ctx);
    const c = await this.get(novel, id);
    if (!c || c.deleted) throw new HttpError(404, 'not_found', 'No such comment.');
    if (c.reader !== reader.id) throw new HttpError(403, 'not_yours', 'You can only delete your own comments.');
    await this.change(novel, id, (cur) => ({ ...cur, text: undefined, deleted: { at: iso(this.host.now()), by: 'reader' }, pinned: false }));
  }

  async like(ctx, novel, id, on) {
    const reader = await this.authed(ctx);
    await this.host.limiter.check('like', reader.id, 60, MINUTE);
    const c = await this.get(novel, id);
    if (!c || c.deleted || c.hidden) throw new HttpError(404, 'not_found', 'No such comment.');
    const after = await this.host.store.update(`comment:${id}`, (cur) => {
      if (!cur) return undefined;
      const likes = cur.likes || [];
      const has = likes.includes(reader.id);
      if (on === has) return undefined;
      return { ...cur, likes: on ? [...likes, reader.id] : likes.filter((r) => r !== reader.id) };
    });
    return { id, likes: (after.likes || []).length, liked: (after.likes || []).includes(reader.id) };
  }

  async report(ctx, novel, id) {
    const reader = await this.authed(ctx);
    await this.host.limiter.check('report', reader.id, 20, DAY, 'You’ve sent many reports today. The author will look at them.');
    const f = await readFields(ctx.req, 8 * 1024);
    const reason = typeof f.reason === 'string' ? f.reason.trim().slice(0, 1000) : '';
    if (!reason) throw new HttpError(400, 'invalid_request', 'Say why you are reporting this comment (reason).');
    const c = await this.get(novel, id);
    if (!c || c.deleted) throw new HttpError(404, 'not_found', 'No such comment.');
    await this.host.store.update(`comment:${id}`, (cur) => {
      if (!cur) return undefined;
      const reports = (cur.reports || []).filter((r) => r.reader !== reader.id);
      return { ...cur, reports: [...reports, { reader: reader.id, reason, at: iso(this.host.now()) }] };
    });
    return { reported: true };
  }
}
