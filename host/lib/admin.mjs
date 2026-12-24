// The author's API, for a dashboard (the author app, or any tool). Every request needs
// "Authorization: Bearer <admin token>" (the token whose sha256 is in the configuration).
// Everything is about the site the request is sent to; ?novel=<public address> narrows to one novel.
//
//   GET  /admin/api/overview                       novels, locked chapters with no text, store, adapter,
//                                                  and where each novel's analytics are
//   GET  /admin/api/sales?novel=&status=           every sale: amount, fee, net, revenue split
//   GET  /admin/api/sales/totals?novel=&by=day|month|offer
//   POST /admin/api/sales/{id}/refund   { reason } refund through the payment service; access is removed
//   GET  /admin/api/supporters?novel=              readers with their level, subscription, purchases
//   GET  /admin/api/links?novel=                   personal links, with leak warnings
//   POST /admin/api/links/{id}/revoke   { reason, restorable }
//   POST /admin/api/trace               { novel, entry, text }   which link a leaked text came from
//   GET  /admin/api/comments?novel=&entry=&filter=all|reported|hidden
//   POST /admin/api/comments            { novel, entry, parent, paragraph, text }  reply as the author
//   POST /admin/api/comments/{id}/hide|unhide|pin|unpin|delete
//   POST /admin/api/readers/{id}/block|unblock
//   GET  /admin/api/reported?novel=                numbers for the novel file's "reported" (community 4.3)
import { HttpError, sendJson, sendError, readFields, bearer, CORS_API } from './http.mjs';
import { sha256, safeEqual } from './secure.mjs';
import { iso } from './durations.mjs';
import { novelKey } from './links.mjs';
import { isId } from './novels.mjs';

export class Admin {
  constructor(host) {
    this.host = host;
  }

  // numbers: also accept the key that can only read the author's numbers (community 7.1.1a).
  authorize(ctx, { numbers = false } = {}) {
    const hashes = [this.host.config.adminTokenHash, ctx.site.adminTokenHash, ...(numbers ? [this.host.config.numbersTokenHash, ctx.site.numbersTokenHash] : [])].filter(Boolean);
    if (!hashes.length) throw new HttpError(404, 'not_found', 'The admin API is off: set an admin token in the configuration.');
    const token = bearer(ctx.req);
    if (!token || !hashes.some((h) => safeEqual(sha256(token), h))) throw new HttpError(401, 'invalid_token', 'Send the admin token as "Authorization: Bearer <token>".');
  }

  async handle(ctx, rest) {
    if (ctx.method === 'OPTIONS') {
      ctx.res.writeHead(204, CORS_API);
      return ctx.res.end();
    }
    const send = (status, body) => sendJson(ctx.res, status, body, CORS_API);
    try {
      await this.host.limiter.check('admin', ctx.ip, 300, 60 * 1000);
      this.authorize(ctx);
      const r = (method, re) => ctx.method === method && re.exec(rest);
      let m;
      if (r('GET', /^overview$/)) return send(200, await this.overview(ctx));
      if (r('GET', /^sales$/)) return send(200, { items: await this.sales(ctx) });
      if (r('GET', /^sales\/totals$/)) return send(200, await this.totals(ctx));
      if ((m = r('POST', /^sales\/(sl_[A-Za-z0-9_-]+)\/refund$/))) return send(200, await this.refund(ctx, m[1]));
      if (r('GET', /^supporters$/)) return send(200, { items: await this.supporters(ctx) });
      if (r('GET', /^links$/)) return send(200, { items: await this.linkList(ctx) });
      if ((m = r('POST', /^links\/(ln_[A-Za-z0-9_-]+)\/revoke$/))) return send(200, await this.revoke(ctx, m[1]));
      if (r('POST', /^trace$/)) return send(200, await this.trace(ctx));
      if (r('GET', /^comments$/)) return send(200, { items: await this.commentList(ctx) });
      if (r('POST', /^comments$/)) return send(201, await this.reply(ctx));
      if ((m = r('POST', /^comments\/(c_[A-Za-z0-9_-]+)\/(hide|unhide|pin|unpin|delete)$/))) return send(200, await this.moderate(ctx, m[1], m[2]));
      if ((m = r('POST', /^readers\/(rd_[A-Za-z0-9_-]+)\/(block|unblock)$/))) return send(200, await this.block(ctx, m[1], m[2] === 'block'));
      if (r('GET', /^reported$/)) return send(200, await this.reported(ctx));
      throw new HttpError(404, 'not_found', 'No such admin address.');
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      return sendError(ctx.res, err, CORS_API);
    }
  }

  novelParam(ctx, value, { required = false } = {}) {
    const v = value ?? ctx.query.get('novel');
    if (!v) {
      if (required) throw new HttpError(400, 'invalid_request', 'Say which novel (novel=<public address>).');
      return null;
    }
    const n = ctx.catalog.novelBySelf(v) || ctx.catalog.novelAt(v);
    if (!n) throw new HttpError(404, 'unknown_novel', 'That novel is not on this site.');
    return n;
  }

  async all(prefix, ctx, novel) {
    return (await this.host.store.list(prefix)).map((r) => r.value).filter((v) => v && v.site === ctx.site.origin && (!novel || v.novel === novel.self || (prefix === 'sale:' && v.what && v.what.author)));
  }

  async overview(ctx) {
    const novels = [];
    const seen = new Set();
    for (const p of Object.keys(ctx.site.novels).concat(['/novel.json'])) {
      if (seen.has(p)) continue;
      seen.add(p);
      const n = ctx.catalog.novelAt(p);
      if (!n) continue;
      const locked = n.entries.filter((e) => e.access === 'locked');
      novels.push({
        novel: n.self,
        title: n.data.title,
        self_matches: n.declaredSelf === n.self,
        locked_entries: locked.length,
        locked_without_text: locked.filter((e) => !ctx.catalog.hasLockedText(n, e.id)).map((e) => e.id),
        comments_api: `${ctx.site.origin}${n.dir}api/comments`,
        connect: { page: `${ctx.site.origin}/unlock`, token: `${ctx.site.origin}/unlock/token` },
        analytics: { url: ctx.absLocal(this.host.analytics.pathOf(n)), since: await this.host.analytics.beganFor(n) },
      });
    }
    return { site: ctx.site.origin, novels, store: this.host.store.kind, payments: { adapter: this.host.adapter.name, live: this.host.adapter.live, untested: Boolean(this.host.adapter.untested) }, fees: this.host.config.fees };
  }

  async sales(ctx) {
    const novel = this.novelParam(ctx);
    const status = ctx.query.get('status');
    return (await this.all('sale:', ctx, novel))
      .filter((s) => !status || s.status === status)
      .sort((a, b) => Date.parse(b.created) - Date.parse(a.created))
      .map((s) => ({
        id: s.id,
        novel: s.novel,
        action: s.action,
        title: s.title,
        what: s.what.kind === 'entry' ? { entry: s.what.entry } : { offer: s.what.offer.id, type: s.what.offer.type, author_wide: Boolean(s.what.author) },
        currency: s.currency,
        gross: s.amount,
        fee: s.fee,
        platform_fee: s.platform_fee,
        payment_fee: s.payment_fee,
        net: s.net,
        splits: s.splits,
        status: s.status,
        created: s.created,
        paid_at: s.paid_at || null,
        refunded_at: s.refunded_at || null,
        reader: s.reader,
        link: s.link,
        adapter: s.adapter,
      }));
  }

  async totals(ctx) {
    const by = ctx.query.get('by') || 'day';
    if (!['day', 'month', 'offer'].includes(by)) throw new HttpError(400, 'invalid_request', 'by must be day, month or offer.');
    const groups = new Map();
    for (const s of await this.sales(ctx)) {
      if (s.status !== 'paid' && s.status !== 'refunded') continue;
      const key = by === 'offer' ? (s.what.entry ? `entry:${s.what.entry}` : `offer:${s.what.offer}`) : (s.paid_at || s.created).slice(0, by === 'day' ? 10 : 7);
      const g = groups.get(`${key}|${s.currency}`) || { key, currency: s.currency, count: 0, gross: 0, fee: 0, net: 0, refunded: 0, refunded_gross: 0 };
      if (s.status === 'paid') {
        g.count++;
        g.gross += s.gross;
        g.fee += s.fee;
        g.net += s.net;
      } else {
        g.refunded++;
        g.refunded_gross += s.gross;
      }
      groups.set(`${key}|${s.currency}`, g);
    }
    const totals = [...groups.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.currency < b.currency ? -1 : 1));
    const all = new Map();
    for (const g of totals) {
      const t = all.get(g.currency) || { currency: g.currency, count: 0, gross: 0, fee: 0, net: 0, refunded: 0 };
      t.count += g.count;
      t.gross += g.gross;
      t.fee += g.fee;
      t.net += g.net;
      t.refunded += g.refunded;
      all.set(g.currency, t);
    }
    return { by, totals, overall: [...all.values()] };
  }

  async refund(ctx, id) {
    const sale = await this.host.sales.get(id);
    if (!sale || sale.site !== ctx.site.origin) throw new HttpError(404, 'not_found', 'No such sale.');
    if (sale.status !== 'paid') throw new HttpError(409, 'not_paid', `This sale is ${sale.status}.`);
    const f = await readFields(ctx.req, 8 * 1024);
    let refundId = null;
    try {
      ({ refundId } = await this.host.adapter.refund({ sale }));
    } catch (e) {
      throw new HttpError(502, 'refund_failed', `The payment service refused the refund: ${e.message}`);
    }
    const done = await this.host.sales.refund(id, { reason: f.reason || 'refunded by the author' });
    await this.host.store.update(`sale:${id}`, (s) => (s ? { ...s, refund_id: refundId } : undefined));
    return { id, status: done.status, refund_id: refundId };
  }

  async linkList(ctx) {
    const novel = this.novelParam(ctx);
    return (await this.all('link:', ctx, novel))
      .filter((l) => l.status !== 'merged')
      .map((l) => ({ id: l.id, novel: l.novel, account: l.account, status: l.status, created: l.created, updated: l.updated, revoked: l.revoked || null, replaced_by: l.replaced_by || null, suspected_leak: l.suspected || null, grants: (l.grants || []).filter((g) => g.status === 'active').length }));
  }

  async supporters(ctx) {
    const novel = this.novelParam(ctx, null, { required: true });
    const out = [];
    for (const l of (await this.all('link:', ctx, novel)).filter((x) => x.status === 'active')) {
      const reader = l.account ? await this.host.accounts.get(l.account) : null;
      const info = this.host.links.readerInfo(ctx.site, novel, l, reader, ctx.catalog);
      out.push({ link: l.id, reader: reader ? { id: reader.id, name: reader.name, email: reader.email, blocked: Boolean(reader.blocked) } : null, ...info, purchases: (l.paid || []).length + ((reader && reader.paid) || []).length });
    }
    return out.sort((a, b) => (b.level || 0) - (a.level || 0) || b.purchases - a.purchases);
  }

  async revoke(ctx, id) {
    const link = await this.host.links.get(id);
    if (!link || link.site !== ctx.site.origin) throw new HttpError(404, 'not_found', 'No such link.');
    const f = await readFields(ctx.req, 8 * 1024);
    const done = await this.host.links.revoke(link, { reason: f.reason || 'leaked', restorable: f.restorable !== false && f.restorable !== 'false' });
    return { id, status: done.status, revoked: done.revoked };
  }

  async trace(ctx) {
    const f = await readFields(ctx.req, 2 * 1024 * 1024);
    const novel = this.novelParam(ctx, f.novel, { required: true });
    if (!isId(f.entry) || !novel.byId.has(f.entry)) throw new HttpError(400, 'unknown_entry', 'Say which locked entry the text is from.');
    if (typeof f.text !== 'string' || !f.text.trim()) throw new HttpError(400, 'invalid_request', 'Paste the leaked text as "text".');
    const r = await this.host.links.trace(novel, f.entry, f.text, ctx.catalog);
    if (!r) throw new HttpError(404, 'no_text', 'This host has no text for that entry.');
    return r;
  }

  async commentList(ctx) {
    const novel = this.novelParam(ctx);
    const filter = ctx.query.get('filter') || 'all';
    const entry = ctx.query.get('entry');
    const list = (await this.all('comment:', ctx, novel)).filter((c) => (!entry || c.entry === entry) && (filter === 'all' || (filter === 'reported' && (c.reports || []).length && !c.deleted) || (filter === 'hidden' && c.hidden)));
    const out = [];
    for (const c of list.sort((a, b) => Date.parse(b.published) - Date.parse(a.published))) {
      const reader = c.reader ? await this.host.accounts.get(c.reader) : null;
      out.push({
        id: c.id,
        novel: c.novel,
        entry: c.entry,
        paragraph: c.paragraph,
        revision: c.revision,
        parent: c.parent || null,
        author: c.by_author ? { is_author: true } : { reader: c.reader, name: reader ? reader.name : null, blocked: Boolean(reader && reader.blocked) },
        text: c.text || null,
        spoiler: Boolean(c.spoiler),
        published: c.published,
        hidden: Boolean(c.hidden),
        pinned: Boolean(c.pinned),
        deleted: c.deleted || null,
        likes: (c.likes || []).length,
        reports: c.reports || [],
        private: Boolean(c.private),
      });
    }
    return out;
  }

  async reply(ctx) {
    const f = await readFields(ctx.req, 64 * 1024);
    const novel = this.novelParam(ctx, f.novel, { required: true });
    return this.host.comments.post(ctx, novel, { asAuthor: true, fields: f });
  }

  async moderate(ctx, id, action) {
    const c = await this.host.store.get(`comment:${id}`);
    if (!c || c.site !== ctx.site.origin) throw new HttpError(404, 'not_found', 'No such comment.');
    const novel = ctx.catalog.novelBySelf(c.novel) || { self: c.novel };
    const now = iso(this.host.now());
    const fns = {
      hide: (x) => ({ ...x, hidden: true, pinned: false }),
      unhide: (x) => ({ ...x, hidden: false }),
      pin: (x) => (x.parent ? undefined : { ...x, pinned: true }),
      unpin: (x) => ({ ...x, pinned: false }),
      delete: (x) => ({ ...x, text: undefined, deleted: { at: now, by: 'author' }, pinned: false }),
    };
    if (action === 'pin' && c.parent) throw new HttpError(400, 'invalid_request', 'Only comments that are not replies can be pinned.');
    const after = await this.host.comments.change(novel, id, fns[action]);
    return { id, hidden: Boolean(after.hidden), pinned: Boolean(after.pinned), deleted: Boolean(after.deleted) };
  }

  async block(ctx, id, on) {
    const reader = await this.host.accounts.get(id);
    if (!reader || reader.site !== ctx.site.origin) throw new HttpError(404, 'not_found', 'No such reader.');
    const after = await this.host.accounts.updateReader(id, (r) => ({ ...r, blocked: on }));
    return { id, blocked: Boolean(after.blocked) };
  }

  // Author-reported numbers (community 4.3), ready to copy into the novel file's "reported".
  // Views are visits to the novel's page, downloads are chapter opens, both as in the author's
  // analytics. "cnt:" holds the totals per day that older versions of this host counted.
  async reported(ctx) {
    const novel = this.novelParam(ctx, null, { required: true });
    const nk = novelKey(novel.self);
    const counters = await this.host.store.list(`cnt:${nk}:`);
    const counted = await this.host.analytics.soFar(novel);
    let views = counted.visits;
    let downloads = counted.opens;
    let since = counted.since;
    for (const { key, value } of counters) {
      const [, , day, what] = key.split(':');
      if (what === 'views') views += Number(value) || 0;
      if (what === 'downloads') downloads += Number(value) || 0;
      if (day < since) since = day;
    }
    const sales = (await this.all('sale:', ctx, novel)).filter((s) => s.status === 'paid' && s.novel === novel.self);
    const supporters = new Set(sales.map((s) => s.reader || s.link).filter(Boolean)).size;
    const links = await this.all('link:', ctx, novel);
    const waits = links.reduce((t, l) => t + (l.grants || []).filter((g) => g.kind === 'wait').length, 0);
    const comments = (await this.all('comment:', ctx, novel)).filter((c) => !c.private);
    const out = {
      views,
      downloads,
      supporters,
      unlocks: sales.filter((s) => s.action === 'unlock' && !(s.what.offer && s.what.offer.type === 'tip')).length + waits,
      comments: comments.filter((c) => !c.deleted && !c.hidden).length,
      likes: comments.reduce((t, c) => t + (c.likes || []).length, 0),
    };
    out.since = `${since}T00:00:00Z`;
    out.updated = iso(this.host.now());
    return out;
  }
}
