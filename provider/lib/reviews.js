'use strict';
// Reviews (community §3). They belong to the reader who wrote them and live here, at the reader's
// provider: authors can't delete them (they reply on their own host, 3.5, which never involves us).
//
//   GET    {reviews}?novel=…&novel_id=…[&entry=…][&after=…][&limit=…]   public list, newest first
//   GET    {reviews}/{rid}                    one review (its permanent address is its `id`); 410 once deleted
//   POST   {reviews}                          write one (scope openserial:reviews); 409 if you already did
//   PUT    {reviews}/{rid}                    edit your own; sets `edited`
//   DELETE {reviews}/{rid}                    delete your own
//   POST   {reviews}/{rid}/report { reason }  anyone (an author too) can report abuse to the provider
const { HttpError, readJson, sendJson, send, clientIp, API_CORS } = require('./http');
const { check } = require('./schema-check');
const { randomId, sha256url, b64url } = require('./secure');
const accounts = require('./accounts');

const h = (s) => sha256url(String(s));
const addresses = (f) => [f.novel, ...(Array.isArray(f.previous) ? f.previous : [])];
const finishedCount = (f) => (typeof f.read_through === 'number' ? f.read_through : 0) + (Array.isArray(f.read) ? f.read.length : 0);
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

function makeReviews(ctx) {
  const base = () => `${ctx.cfg.issuer}/api/reviews`;
  const iso = (ms) => new Date(ms).toISOString();

  // Every address we know for a novel: the one asked for, plus others linked by its permanent id.
  async function novelAddresses(novel, novelId) {
    const out = new Set(novel ? [novel] : []);
    let id = novelId || null;
    if (!id && novel) id = await ctx.store.get(`novel-id-of:${h(novel)}`);
    if (id) for (const a of await ctx.store.setMembers(`novel-addresses:${h(id)}`)) out.add(a);
    return { addresses: [...out], novelId: id };
  }

  async function linkNovel(novel, novelId) {
    if (!novelId) return;
    await ctx.store.setAdd(`novel-addresses:${h(novelId)}`, novel);
    await ctx.store.put(`novel-id-of:${h(novel)}`, novelId);
    await ctx.store.put(`novel-latest:${h(novelId)}`, novel);
  }

  // How we decide `verified_reader` (3.2.4): the reader's synced Library showed finished chapters of
  // this novel at least `verified_after_hours` before the review was written or last edited.
  async function noteLibrary(user, doc) {
    const seen = (await ctx.store.get(`seen:${user.id}`)) || [];
    let changed = false;
    for (const f of doc.follows) {
      if (finishedCount(f) <= 0) continue;
      const a = addresses(f);
      const hit = seen.find((s) => s.a.some((x) => a.includes(x)));
      if (hit) {
        const merged = [...new Set([...hit.a, ...a])];
        if (merged.length !== hit.a.length) { hit.a = merged.slice(0, 20); changed = true; }
      } else {
        seen.push({ a: a.slice(0, 20), t: ctx.now() });
        changed = true;
      }
    }
    if (changed) await ctx.store.put(`seen:${user.id}`, seen.slice(-5000));
  }

  async function isVerified(userId, novelAddrs, at) {
    const seen = (await ctx.store.get(`seen:${userId}`)) || [];
    const hit = seen.find((s) => s.a.some((x) => novelAddrs.includes(x)));
    return Boolean(hit && hit.t <= at - ctx.cfg.reviews.verified_after_hours * 3600000);
  }

  function publicItem(r, user) {
    return {
      id: `${base()}/${r.rid}`, novel: r.novel, ...(r.novel_id ? { novel_id: r.novel_id } : {}), ...(r.entry ? { entry: r.entry } : {}),
      reviewer: { name: user ? user.name : 'A reader', id: r.user, ...(user && user.picture ? { avatar: user.picture } : {}) },
      rating: r.rating, ...(r.title ? { title: r.title } : {}), ...(r.text ? { text: r.text } : {}), ...(r.spoiler ? { spoiler: true } : {}),
      ...(r.read_up_to ? { read_up_to: r.read_up_to } : {}), verified_reader: Boolean(r.verified), published: r.published, ...(r.edited ? { edited: r.edited } : {}),
    };
  }

  async function withReviewers(records) {
    const ids = [...new Set(records.map((r) => r.user))];
    const users = new Map((await ctx.store.getMany(ids.map((u) => `user:${u}`))).filter(Boolean).map((u) => [u.id, u]));
    return records.map((r) => publicItem(r, users.get(r.user)));
  }

  async function recordsFor(addrs, novelId) {
    const sets = await Promise.all([...addrs.map((a) => ctx.store.setMembers(`reviews-by-novel:${h(a)}`)), novelId ? ctx.store.setMembers(`reviews-by-id:${h(novelId)}`) : []]);
    const rids = [...new Set(sets.flat())];
    return (await ctx.store.getMany(rids.map((r) => `review:${r}`))).filter((r) => r && !r.deleted && !r.hidden);
  }

  // ---------- fields ----------

  function fields(body, { editing } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'invalid_request', 'Send the review as an object');
    const problems = [];
    const text = (name, max) => {
      if (body[name] === undefined || body[name] === null || body[name] === '') return undefined;
      if (typeof body[name] !== 'string') { problems.push(`${name} must be text`); return undefined; }
      const v = body[name].normalize('NFC').trim();
      if ([...v].length > max) problems.push(`${name} must be at most ${max} characters`);
      if (CONTROL.test(v)) problems.push(`${name} has characters that can't be shown`);
      return v || undefined;
    };
    const out = {
      rating: body.rating, title: text('title', 200), text: text('text', 20000), read_up_to: text('read_up_to', 200),
      spoiler: body.spoiler === undefined ? false : body.spoiler,
    };
    if (!Number.isInteger(out.rating) || out.rating < 1 || out.rating > 5) problems.push('rating must be a whole number from 1 to 5');
    if (typeof out.spoiler !== 'boolean') problems.push('spoiler must be true or false');
    if (!editing || body.novel !== undefined) out.novel = typeof body.novel === 'string' ? body.novel.trim() : body.novel;
    if (body.novel_id !== undefined) out.novel_id = body.novel_id;
    if (body.entry !== undefined && body.entry !== null && body.entry !== '') out.entry = body.entry;
    if (out.entry !== undefined && (typeof out.entry !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(out.entry))) problems.push('entry must be a chapter id');
    if (problems.length) throw new HttpError(422, 'invalid_review', problems.join('; '), { body: { problems } });
    return out;
  }

  // The finished review must fit the standard's schema (novel address rules, novel_id form…).
  function schemaProblems(record) {
    return check({ spec: '1.0', kind: 'reviews', items: [publicItem(record, { name: 'x' })] }, 'reviews').map((p) => p.replace('/items/0/', ''));
  }

  // ---------- handlers ----------

  async function list(req, res) {
    await accounts.limit(ctx, 'api-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.api_per_ip);
    const q = new URL(req.url, ctx.cfg.issuer).searchParams;
    const novel = q.get('novel');
    const novelId = q.get('novel_id');
    if (!novel && !novelId) throw new HttpError(400, 'invalid_request', 'Say which novel: ?novel=<public address> or ?novel_id=<permanent id>');
    const limit = Math.min(Math.max(Number(q.get('limit')) || ctx.cfg.reviews.page_size, 1), ctx.cfg.reviews.max_page_size);
    const entry = q.get('entry');
    let after = null;
    if (q.get('after')) {
      try { after = JSON.parse(Buffer.from(q.get('after'), 'base64url').toString('utf8')); } catch { throw new HttpError(400, 'invalid_request', 'after is not a cursor from this list'); }
      if (!Array.isArray(after) || after.length !== 2) throw new HttpError(400, 'invalid_request', 'after is not a cursor from this list');
    }
    const { addresses: addrs, novelId: id } = await novelAddresses(novel, novelId);
    let records = await recordsFor(addrs, id);
    if (entry !== null) records = records.filter((r) => (r.entry || '') === entry);
    // Newest first; ties broken by id, so paging never skips or repeats a review.
    records.sort((a, b) => (a.published === b.published ? (a.rid < b.rid ? 1 : -1) : a.published < b.published ? 1 : -1));
    if (after) records = records.filter((r) => r.published < after[0] || (r.published === after[0] && r.rid < after[1]));
    const page = records.slice(0, limit);
    const out = { spec: '1.0', kind: 'reviews', items: await withReviewers(page) };
    if (records.length > limit) out.next = b64url(JSON.stringify([page[page.length - 1].published, page[page.length - 1].rid]));
    sendJson(res, 200, out, { 'Cache-Control': 'public, max-age=60' });
  }

  async function loadOwn(rid, user, { allowDeleted } = {}) {
    const r = /^r-[a-z0-9]{8,40}$/.test(rid) ? await ctx.store.get(`review:${rid}`) : null;
    if (!r) throw new HttpError(404, 'not_found', 'No such review');
    if (r.deleted && !allowDeleted) throw new HttpError(410, 'gone', 'This review was deleted');
    if (user && r.user !== user.id) throw new HttpError(403, 'forbidden', 'Only the reader who wrote a review can change or delete it');
    return r;
  }

  async function getOne(req, res, rid) {
    const r = await loadOwn(rid, null, { allowDeleted: true });
    if (r.deleted || r.hidden) throw new HttpError(410, 'gone', r.hidden ? 'This review was removed by the provider' : 'This review was deleted');
    sendJson(res, 200, { spec: '1.0', kind: 'reviews', items: await withReviewers([r]) }, { 'Cache-Control': 'public, max-age=60' });
  }

  async function uniqueKeys(userId, record) {
    const entry = record.entry || '';
    const keys = [`review-key:${userId}:${h(`a|${record.novel}|${entry}`)}`];
    if (record.novel_id) keys.push(`review-key:${userId}:${h(`i|${record.novel_id}|${entry}`)}`);
    // Also the novel's other addresses we know, so a moved novel still gets one review per reader.
    const { addresses: addrs } = await novelAddresses(record.novel, record.novel_id);
    for (const a of addrs) if (a !== record.novel) keys.push(`review-key:${userId}:${h(`a|${a}|${entry}`)}`);
    return keys;
  }

  async function create(req, res) {
    const auth = await ctx.authenticate(req, 'openserial:reviews');
    const user = auth.user;
    const ageHours = (ctx.now() - Date.parse(user.created)) / 3600000;
    if (ageHours < ctx.cfg.reviews.min_account_age_hours) {
      throw new HttpError(403, 'account_too_new', `New accounts can write reviews after ${ctx.cfg.reviews.min_account_age_hours} hours`, { retryAfter: Math.ceil((ctx.cfg.reviews.min_account_age_hours - ageHours) * 3600) });
    }
    const f = fields(await readJson(req, 64 * 1024));
    const now = ctx.now();
    const record = { rid: randomId('r-', 16), user: user.id, ...f, published: iso(now) };
    for (const k of Object.keys(record)) if (record[k] === undefined) delete record[k];
    if (!record.spoiler) delete record.spoiler;
    const problems = schemaProblems(record);
    if (problems.length) throw new HttpError(422, 'invalid_review', problems.join('; '), { body: { problems } });

    const keys = await uniqueKeys(user.id, record);
    for (const k of keys) {
      const existing = await ctx.store.get(k);
      if (existing) throw new HttpError(409, 'already_reviewed', 'You already reviewed this; edit that review instead (one per reader per novel or chapter)', { headers: { Location: `${base()}/${existing}` }, body: { existing: `${base()}/${existing}` } });
    }
    await accounts.limit(ctx, 'review-hour', user.id, [ctx.cfg.reviews.per_hour, 3600]);
    await accounts.limit(ctx, 'review-day', user.id, [ctx.cfg.reviews.per_day, 86400]);
    const taken = [];
    for (const k of keys) {
      if (await ctx.store.add(k, record.rid)) taken.push(k);
      else { // another request made one at the same moment
        for (const t of taken) await ctx.store.del(t);
        throw new HttpError(409, 'already_reviewed', 'You already reviewed this; edit that review instead');
      }
    }
    record.keys = keys;
    const { addresses: addrs } = await novelAddresses(record.novel, record.novel_id);
    record.verified = await isVerified(user.id, addrs, now);
    await ctx.store.put(`review:${record.rid}`, record);
    await ctx.store.setAdd(`reviews-by-novel:${h(record.novel)}`, record.rid);
    if (record.novel_id) await ctx.store.setAdd(`reviews-by-id:${h(record.novel_id)}`, record.rid);
    await ctx.store.setAdd(`reviews-by-user:${user.id}`, record.rid);
    await linkNovel(record.novel, record.novel_id);
    await ctx.stats.invalidate();
    const [item] = await withReviewers([record]);
    sendJson(res, 201, item, { Location: item.id });
  }

  async function edit(req, res, rid) {
    const auth = await ctx.authenticate(req, 'openserial:reviews');
    const r = await loadOwn(rid, auth.user);
    if (r.hidden) throw new HttpError(410, 'gone', 'This review was removed by the provider');
    const f = fields(await readJson(req, 64 * 1024), { editing: true });
    if (f.novel !== undefined && f.novel !== r.novel) throw new HttpError(422, 'invalid_review', 'A review can\'t move to another novel');
    if ((f.entry || r.entry) && f.entry !== undefined && f.entry !== r.entry) throw new HttpError(422, 'invalid_review', 'A review can\'t move to another chapter');
    if (f.novel_id !== undefined && r.novel_id && f.novel_id !== r.novel_id) throw new HttpError(422, 'invalid_review', 'novel_id can\'t change');
    const next = { ...r, rating: f.rating, title: f.title, text: f.text, read_up_to: f.read_up_to, spoiler: f.spoiler || undefined, edited: iso(ctx.now()) };
    if (f.novel_id && !r.novel_id) next.novel_id = f.novel_id;
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    const problems = schemaProblems(next);
    if (problems.length) throw new HttpError(422, 'invalid_review', problems.join('; '), { body: { problems } });
    if (next.novel_id && !r.novel_id) {
      const k = `review-key:${auth.user.id}:${h(`i|${next.novel_id}|${next.entry || ''}`)}`;
      if (!(await ctx.store.add(k, r.rid))) throw new HttpError(409, 'already_reviewed', 'You already reviewed this novel under its permanent id');
      next.keys = [...(r.keys || []), k];
      await ctx.store.setAdd(`reviews-by-id:${h(next.novel_id)}`, r.rid);
      await linkNovel(next.novel, next.novel_id);
    }
    const { addresses: addrs } = await novelAddresses(next.novel, next.novel_id);
    next.verified = await isVerified(auth.user.id, addrs, ctx.now());
    await ctx.store.put(`review:${r.rid}`, next);
    await ctx.stats.invalidate();
    sendJson(res, 200, (await withReviewers([next]))[0]);
  }

  async function removeRecord(r) {
    for (const k of r.keys || []) await ctx.store.del(k);
    await ctx.store.setRemove(`reviews-by-novel:${h(r.novel)}`, r.rid);
    if (r.novel_id) await ctx.store.setRemove(`reviews-by-id:${h(r.novel_id)}`, r.rid);
    await ctx.store.setRemove(`reviews-by-user:${r.user}`, r.rid);
    // Only a tombstone stays, so the permanent address answers "gone" and collectors drop it.
    await ctx.store.put(`review:${r.rid}`, { rid: r.rid, user: r.user, deleted: iso(ctx.now()) });
  }

  async function remove(req, res, rid) {
    const auth = await ctx.authenticate(req, 'openserial:reviews');
    const r = await loadOwn(rid, auth.user);
    await removeRecord(r);
    await ctx.stats.invalidate();
    send(res, 204, undefined, API_CORS);
  }

  async function report(req, res, rid) {
    await accounts.limit(ctx, 'report-ip', clientIp(req, ctx.cfg.trust_proxy), ctx.cfg.limits.reports_per_ip);
    const r = await loadOwn(rid, null);
    const body = await readJson(req, 16 * 1024);
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1000) : '';
    if (!reason) throw new HttpError(422, 'invalid_request', 'Say what is wrong with the review (reason)');
    const id = randomId('rep-', 12);
    await ctx.store.put(`report:${id}`, { id, review: r.rid, reason, at: iso(ctx.now()) });
    await ctx.store.setAdd('reports', id);
    sendJson(res, 202, { received: true });
  }

  // ---------- provider moderation (admin token) ----------

  async function adminReports(req, res) {
    await ctx.requireAdmin(req);
    const ids = await ctx.store.setMembers('reports');
    const reports = (await ctx.store.getMany(ids.map((i) => `report:${i}`))).filter(Boolean).sort((a, b) => (a.at < b.at ? 1 : -1));
    const reviews = new Map((await ctx.store.getMany(reports.map((r) => `review:${r.review}`))).filter(Boolean).map((r) => [r.rid, r]));
    sendJson(res, 200, { reports: reports.map((p) => ({ ...p, review: `${base()}/${p.review}`, text: reviews.get(p.review) ? reviews.get(p.review).text || '' : null, hidden: Boolean(reviews.get(p.review) && reviews.get(p.review).hidden) })) });
  }

  async function adminHide(req, res, rid, hide) {
    await ctx.requireAdmin(req);
    const r = await loadOwn(rid, null);
    const body = hide ? await readJson(req, 16 * 1024) : {};
    if (hide) r.hidden = { at: iso(ctx.now()), reason: String(body.reason || 'abuse').slice(0, 500) };
    else delete r.hidden;
    await ctx.store.put(`review:${rid}`, r);
    await ctx.stats.invalidate();
    sendJson(res, 200, { id: `${base()}/${rid}`, hidden: Boolean(r.hidden) });
  }

  // ---------- for other modules ----------

  // Summary of the public whole-novel reviews (chapter reviews don't count, 3.4) for stats.
  async function ratingsFor(addrs, novelId) {
    const records = (await recordsFor(addrs, novelId)).filter((r) => !r.entry);
    if (!records.length) return null;
    const histogram = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of records) histogram[r.rating]++;
    const sum = records.reduce((s, r) => s + r.rating, 0);
    return { count: records.length, average: Math.round((sum / records.length) * 100) / 100, verified_count: records.filter((r) => r.verified).length, histogram };
  }

  async function exportFor(user) {
    const rids = await ctx.store.setMembers(`reviews-by-user:${user.id}`);
    const records = (await ctx.store.getMany(rids.map((r) => `review:${r}`))).filter((r) => r && !r.deleted);
    return { spec: '1.0', kind: 'reviews', items: records.map((r) => publicItem(r, user)) };
  }

  async function forgetUser(user) {
    const rids = await ctx.store.setMembers(`reviews-by-user:${user.id}`);
    for (const r of await ctx.store.getMany(rids.map((x) => `review:${x}`))) if (r && !r.deleted) await removeRecord(r);
    await ctx.store.del(`reviews-by-user:${user.id}`);
    await ctx.store.del(`seen:${user.id}`);
    await ctx.stats.invalidate();
  }

  const one = /^\/api\/reviews\/(r-[a-z0-9]{8,40})$/;
  const reportPath = /^\/api\/reviews\/(r-[a-z0-9]{8,40})\/report$/;
  const adminPath = /^\/admin\/reviews\/(r-[a-z0-9]{8,40})\/(hide|restore)$/;
  return {
    routes: {
      'GET /api/reviews': (c, req, res) => list(req, res),
      'POST /api/reviews': (c, req, res) => create(req, res),
      'GET /admin/reports': (c, req, res) => adminReports(req, res),
    },
    patterns: [
      ['GET', one, (req, res, m) => getOne(req, res, m[1])],
      ['PUT', one, (req, res, m) => edit(req, res, m[1])],
      ['DELETE', one, (req, res, m) => remove(req, res, m[1])],
      ['POST', reportPath, (req, res, m) => report(req, res, m[1])],
      ['POST', adminPath, (req, res, m) => adminHide(req, res, m[1], m[2] === 'hide')],
    ],
    noteLibrary, ratingsFor, exportFor, forgetUser, novelAddresses,
  };
}

module.exports = { makeReviews };
