// The bridge: every address it answers. (req, res) in, so it runs as a server or as a function.
//
//   POST /novels                              an author's app asks: { novel } -> { state, handle, page, followers }
//   GET  /.well-known/webfinger?resource=…    @salt-lantern@this.server -> the account's address
//   GET  /@salt-lantern                       the profile, for people
//   GET  /novels/<id>  …/outbox  …/followers  …/posts/<id>      the same for servers (ActivityPub)
//   POST /novels/<id>/inbox and /inbox        messages from other servers
//   GET, POST, DELETE /admin/blocks, GET and DELETE /admin/reports      for whoever runs it (Authorization: Bearer <key>)
//   GET  /cron                                look at novels and send what is due, on hosts without a clock of their own
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { createBridge } from './bridge.mjs';
import { addresses, linkTo, withContext } from './words.mjs';
import { homePage, policyPage, profilePage } from './pages.mjs';

const require = createRequire(import.meta.url);
const { readBody, readJson, clientIp, send: answer, sendJson, HttpError, API_CORS } = require('../../provider/lib/http');
const { ClubError } = require('../../clubs/lib/read-novel.js');

// config: { url, reader, contact, ownerKey, cronSecret, trustProxy }
// background(promise): lets work finish after the answer went out, on hosts that need telling.
export function createApp({ config, store, reader, send, log = () => {}, background = (p) => p.catch(log), now, patience }) {
  const bridge = createBridge({ config, store, reader, send, log, now, patience });
  const base = config.url;
  const salt = crypto.randomBytes(8).toString('hex');
  // Visitors are counted for limits without keeping their address: a hash that can't be matched later.
  const who = (req) => crypto.createHash('sha256').update(`${config.ownerKey || salt}|${new Date().toISOString().slice(0, 10)}|${clientIp(req, config.trustProxy)}`).digest('hex').slice(0, 24);
  const limit = async (key, max) => { if ((await store.hit(key, 3600)) > max) throw new ClubError(429, 'slow-down', 'That’s a lot in a short time. Please try again later.'); };
  const same = (a, b) => { const h = (s) => crypto.createHash('sha256').update(String(s)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };
  const bearer = (req) => (/^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '') || [])[1] || '';
  const allowed = (req, key) => { if (!key || !same(bearer(req), key)) throw new ClubError(403, 'forbidden', 'Not allowed.'); };

  const activity = (res, doc, status = 200) => answer(res, status, JSON.stringify(doc), { 'Content-Type': 'application/activity+json; charset=utf-8', 'Cache-Control': 'public, max-age=60', Vary: 'Accept', ...API_CORS });
  const html = (res, status, page) => answer(res, status, page, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60', Vary: 'Accept', 'Content-Security-Policy': "default-src 'none'; img-src https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" });
  const isServer = (req) => /application\/(activity\+json|ld\+json|json)/i.test(req.headers.accept || '');

  async function inbox(req, res, record) {
    const body = await readBody(req, 128 * 1024);
    const did = await bridge.receive(record, { method: 'POST', url: req.url, headers: req.headers, body, fair: (host) => limit(`in:${host}`, 3000) });
    if (did === 'following') background(bridge.deliverDue());
    return answer(res, 202, null);
  }

  async function route(req, res) {
    const url = new URL(req.url, base);
    let parts;
    try { parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { throw new ClubError(400, 'bad-request', 'That address can’t be read.'); }
    const is = (m) => req.method === m || (m === 'GET' && req.method === 'HEAD');
    const path = parts.join('/');
    if (req.method === 'OPTIONS') return answer(res, 204, null, { ...API_CORS, 'Access-Control-Allow-Methods': 'GET, POST, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' });

    if (!path && is('GET')) return html(res, 200, homePage(config));
    if (path === 'policy' && is('GET')) return html(res, 200, policyPage(config));
    if (path === 'healthz' && is('GET')) return sendJson(res, 200, { ok: true });

    if (path === '.well-known/webfinger' && is('GET')) {
      const record = await bridge.find((url.searchParams.get('resource') || '').slice(0, 1000));
      if (!record) throw new ClubError(404, 'not-found', 'Nobody has that name here.');
      const me = addresses(base, record);
      return answer(res, 200, JSON.stringify({
        subject: `acct:${record.name}@${new URL(base).host}`, aliases: [me.page, me.actor],
        links: [{ rel: 'http://webfinger.net/rel/profile-page', type: 'text/html', href: me.page }, { rel: 'self', type: 'application/activity+json', href: me.actor }],
      }), { 'Content-Type': 'application/jrd+json; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...API_CORS });
    }
    // Some servers look here first to see whom they are talking to.
    if (path === '.well-known/nodeinfo' && is('GET')) return sendJson(res, 200, { links: [{ rel: 'http://nodeinfo.diaspora.software/ns/schema/2.0', href: `${base}nodeinfo/2.0` }] });
    if (path === 'nodeinfo/2.0' && is('GET')) return sendJson(res, 200, { version: '2.0', software: { name: 'open-serial-bridge', version: '1.0.0' }, protocols: ['activitypub'], services: { inbound: [], outbound: [] }, openRegistrations: false, usage: { users: {} }, metadata: {} });

    if (path === 'novels' && is('POST')) {
      const input = (await readJson(req, 8 * 1024)) || {};
      if (typeof input.novel !== 'string' || input.novel.length > 2000) throw new ClubError(400, 'bad-request', 'Which novel?');
      await limit(`ask:${who(req)}`, 60);
      let state;
      try { state = await bridge.ask(input.novel); } finally { background(bridge.deliverDue()); }
      return sendJson(res, 200, state);
    }
    if (path === 'inbox' && is('POST')) return inbox(req, res, null);

    if (parts.length === 1 && parts[0].startsWith('@') && is('GET')) {
      const record = await store.named(parts[0].slice(1).split('@')[0].toLowerCase());
      if (!record) throw new ClubError(404, 'not-found', 'Nobody has that name here.');
      return isServer(req) ? activity(res, bridge.actor(record)) : html(res, 200, profilePage({ record, config, actor: addresses(base, record).actor }));
    }

    if (parts[0] === 'novels' && /^[0-9a-f]{16}$/.test(parts[1] || '')) {
      const record = await store.novel(parts[1]);
      if (!record) throw new ClubError(404, 'not-found', 'There’s nothing at this address.');
      const me = addresses(base, record);
      if (record.state !== 'on') return activity(res, withContext({ id: me.actor, type: 'Tombstone' }), 410);
      const what = parts.slice(2).join('/');
      if (what === 'inbox' && is('POST')) return inbox(req, res, record);
      if (is('GET')) {
        if (!what) return isServer(req) ? activity(res, bridge.actor(record)) : answer(res, 302, null, { Location: me.page, Vary: 'Accept' });
        if (what === 'outbox') return activity(res, await bridge.outbox(record));
        if (what === 'followers') return activity(res, await bridge.followers(record));
        if (parts[2] === 'posts' && parts.length === 4) {
          const post = await store.post(record.id, parts[3]);
          if (!post) return activity(res, withContext({ id: me.post(parts[3]), type: 'Tombstone' }), 404);
          return isServer(req) ? activity(res, withContext(post.note)) : answer(res, 302, null, { Location: post.note.url || linkTo(record.profile, null, config.reader), Vary: 'Accept' });
        }
      }
    }

    if (parts[0] === 'admin') {
      allowed(req, config.ownerKey);
      if (path === 'admin/blocks') {
        if (is('GET')) return sendJson(res, 200, { blocks: await store.blocks() });
        const { what } = (await readJson(req, 8 * 1024)) || {};
        if (is('POST')) await bridge.block(what); else if (is('DELETE')) await store.unblock(String(what || ''));
        return sendJson(res, 200, { blocks: await store.blocks() });
      }
      if (path === 'admin/reports') {
        if (is('DELETE')) await store.clearReports(String(((await readJson(req, 8 * 1024)) || {}).novel || ''));
        return sendJson(res, 200, { reports: await store.reports(), waiting: await store.waiting() });
      }
    }
    if (path === 'cron' && is('GET')) {
      allowed(req, config.cronSecret);
      const until = Date.now() + 40e3;
      let looked = 0;
      for (let n = 1; n && Date.now() < until; looked += n) n = await bridge.refreshDue({ limit: 10 });
      const sent = await bridge.deliverDue({ until });
      await bridge.tidy();
      return sendJson(res, 200, { looked, sent });
    }
    throw new ClubError(404, 'not-found', 'There’s nothing at this address.');
  }

  async function handle(req, res) {
    try {
      await route(req, res);
    } catch (err) {
      if (err instanceof ClubError || err instanceof HttpError) return sendJson(res, err.status, { error: err.code, message: err.message });
      log(err);
      return sendJson(res, 500, { error: 'trouble', message: 'Something went wrong. Please try again.' });
    }
  }
  return { handle, bridge };
}
