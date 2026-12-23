'use strict';
// The club service: every address it answers. (req, res) in, so it runs as a server or as a function.
//
//   POST /clubs                 start a club                 -> { club, owner_key }
//   POST /report                tell every club here that lists a novel, and whoever runs this, that something is wrong
//   GET  /482913                the invite page (what the link and the QR code open)
//   GET  /c/482913/             the club, as directory info (schema/directory.schema.json)
//        …/catalog.json …/search …/lists/<name> …/qr.svg …/add …/report
//        PATCH and DELETE /c/482913/, …/manage, …/decide     for its owner (Authorization: Bearer <owner key>)
const crypto = require('crypto');
const { readJson, clientIp, send, sendJson, HttpError, API_CORS } = require('../../provider/lib/http');
const { createClubs, cleanCode } = require('./clubs');
const { ClubError } = require('./read-novel');
const { qrSvg } = require('./qr');
const { invitePage, policyPage, noClubPage } = require('./pages');

const SEARCH_LISTS = ['tags', 'without_warnings'];
const SEARCH_WORDS = ['q', 'language', 'status', 'max_rating', 'min_chapters', 'updated_after', 'started_after', 'sort', 'limit', 'after'];

function searchParams(q) {
  const p = {};
  for (const k of SEARCH_WORDS) if (q.get(k)) p[k] = q.get(k).slice(0, 200);
  for (const k of SEARCH_LISTS) if (q.get(k)) p[k] = q.get(k).split(',').filter(Boolean).slice(0, 30);
  if (/^(1|true)$/.test(q.get('free_to_start') || '')) p.free_to_start = true;
  return p;
}

// config: { url, reader, writer, contact, trustProxy, cronSecret }
// background(promise): lets work finish after the answer went out, on hosts that need telling.
function createApp({ config, store, reader, main, log = () => {}, background = (p) => p.catch(() => {}), now }) {
  const clubs = createClubs({ store, reader, main, now });
  const base = config.url.replace(/\/*$/, '/');
  const salt = crypto.randomBytes(8).toString('hex');
  // Visitors are counted for limits without keeping their address: a hash that can't be matched later.
  const who = (req) => crypto.createHash('sha256').update(`${main ? main.ownerKey : salt}|${new Date().toISOString().slice(0, 10)}|${clientIp(req, config.trustProxy)}`).digest('hex').slice(0, 24);
  const limit = async (req, what, max, seconds = 3600) => {
    if ((await clubs.hit(`${what}:${who(req)}`, seconds)) > max) throw new ClubError(429, 'slow-down', 'That’s a lot in a short time. Please try again later.');
  };

  const at = (club) => `${base}c/${club.code}/`;
  const joinLink = (club) => `${base}${club.code}`;
  async function info(club) {
    const { total } = await clubs.catalog(club);
    const out = {
      spec: '1.0', kind: 'directory', name: club.name, catalog: `${at(club)}catalog.json`, known: `${at(club)}catalog.json`, search: `${at(club)}search`, lists: `${at(club)}lists/`, submit: `${at(club)}add`,
      adding: club.adding, join: { code: club.code, link: joinLink(club), image: `${at(club)}qr.svg` }, total, updated: club.changed, policy: `${base}policy`, ranking: `${base}policy#order`, sponsored: false,
      report: `${at(club)}report`,
    };
    if (config.contact) out.contact = config.contact;
    if (club.about) out.description = club.about;
    return out;
  }

  const bearer = (req) => (/^Bearer\s+(\S{10,200})$/i.exec(req.headers.authorization || '') || [])[1] || null;
  // Public lists may be kept for half a minute by the network in between; the club's own answers never.
  const SHORT = { 'Cache-Control': 'public, max-age=0, s-maxage=30' };

  async function find(req, code) {
    try {
      return await clubs.get(code);
    } catch (err) {
      if (err.code === 'no-club') await limit(req, 'miss', 60);
      throw err;
    }
  }

  // A report, about one club's list or (code: null) about a novel wherever it is listed here.
  async function told(req, code) {
    const input = (await readJson(req, 8 * 1024)) || {};
    const novel = typeof input.novel === 'string' && input.novel.length <= 2000 && /^https?:\/\/[^\s]+$/i.test(input.novel) ? input.novel : null;
    if (!novel) throw new ClubError(400, 'bad-request', 'Which novel?');
    await limit(req, 'report', 20);
    // One report per person, novel and list a day.
    const print = crypto.createHash('sha256').update(novel).digest('hex').slice(0, 16);
    const first = async (box) => (await clubs.hit(`r:${box}:${who(req)}:${print}`, 86400)) === 1;
    return { ok: true, ...(await clubs.report(novel, input, { code, first })), ...(config.contact ? { contact: config.contact } : {}) };
  }

  async function route(req, res) {
    const url = new URL(req.url, base);
    let parts;
    try { parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { throw new ClubError(400, 'bad-request', 'That address can’t be read.'); }
    const is = (m) => req.method === m || (m === 'GET' && req.method === 'HEAD');
    if (req.method === 'OPTIONS') return send(res, 204, null, { ...API_CORS, 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' });

    if (!parts.length && is('GET')) return send(res, 302, null, { Location: `${config.reader}#/clubs`, ...API_CORS });
    if (parts[0] === 'policy' && is('GET')) return html(res, 200, policyPage(config));
    if (parts[0] === 'healthz' && is('GET')) return sendJson(res, 200, { ok: true });
    if (url.pathname === '/.well-known/openserial-directory.json' && is('GET') && main) return sendJson(res, 200, await info(await clubs.get(main.code)), SHORT);
    if (parts[0] === 'cron' && is('GET')) {
      if (!config.cronSecret || req.headers.authorization !== `Bearer ${config.cronSecret}`) throw new ClubError(403, 'forbidden', 'Not allowed.');
      const until = Date.now() + 40e3;
      let checked = 0;
      for (let n = 1; n && Date.now() < until; checked += n) n = await clubs.refreshStale({ limit: 10, olderThan: 6 * 3600e3 });
      await clubs.tidy();
      return sendJson(res, 200, { checked });
    }

    if (parts[0] === 'clubs' && parts.length === 1) {
      if (!is('POST')) throw new ClubError(405, 'method', 'Use POST.');
      const input = (await readJson(req, 8 * 1024)) || {};
      await limit(req, 'start', 10);
      const { club, key } = await clubs.create(input);
      return sendJson(res, 201, { club: await info(club), address: at(club), owner_key: key });
    }

    if (parts[0] === 'report' && parts.length === 1) {
      if (is('GET')) return send(res, 302, null, { Location: `${base}policy#reports`, ...API_CORS });
      if (!is('POST')) throw new ClubError(405, 'method', 'Use POST.');
      return sendJson(res, 200, await told(req, null));
    }

    // The invite page. Apps find the club through its discovery tag, like any page (core 12.1).
    if (parts.length === 1 && is('GET')) {
      const code = cleanCode(parts[0]);
      const club = code && (await find(req, code).catch((e) => { if (e.code === 'no-club') return null; throw e; }));
      if (!club) return html(res, 404, noClubPage(config));
      const { items, total } = await clubs.catalog(club);
      return html(res, 200, invitePage({ club, total, items, address: at(club), link: joinLink(club), config }), SHORT);
    }

    if (parts[0] === 'c' && parts[1]) {
      const club = await find(req, parts[1]);
      const what = parts.slice(2).join('/');
      if (!what || what === 'directory.json') {
        if (is('GET')) return sendJson(res, 200, await info(club), SHORT);
        if (is('PATCH')) return sendJson(res, 200, await info(await clubs.change(club.code, bearer(req), (await readJson(req, 8 * 1024)) || {})));
        if (is('DELETE')) { await clubs.close(club.code, bearer(req)); return sendJson(res, 200, { closed: true }); }
      }
      if (what === 'catalog.json' && is('GET')) {
        background(clubs.refreshStale({ code: club.code }));
        return sendJson(res, 200, { spec: '1.0', kind: 'catalog', self: `${at(club)}catalog.json`, name: club.name, policy: `${base}policy`, ...(await clubs.catalog(club)) }, SHORT);
      }
      if (what === 'search' && is('GET')) return sendJson(res, 200, await clubs.search(club, searchParams(url.searchParams)), SHORT);
      if (parts[2] === 'lists' && is('GET')) return sendJson(res, 200, { spec: '1.0', kind: 'search-results', ...(await clubs.list(club, parts.slice(3).join('/'), searchParams(url.searchParams))) }, SHORT);
      if (what === 'qr.svg' && is('GET')) return send(res, 200, qrSvg(joinLink(club)), { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400', ...API_CORS });
      if (what === 'manage' && is('GET')) return sendJson(res, 200, await clubs.overview(club.code, bearer(req)));
      if (is('POST') && what === 'report') return sendJson(res, 200, await told(req, club.code));
      if (is('POST') && ['add', 'decide'].includes(what)) {
        const input = (await readJson(req, 8 * 1024)) || {};
        if (typeof input.novel !== 'string') throw new ClubError(400, 'bad-request', 'Which novel?');
        if (what === 'add') { await limit(req, 'add', 60); return sendJson(res, 200, await clubs.add(club.code, input.novel, bearer(req))); }
        await clubs.decide(club.code, bearer(req), input.novel, input.keep === true, { everywhere: input.everywhere === true });
        return sendJson(res, 200, { ok: true });
      }
    }
    throw new ClubError(404, 'not-found', 'There’s nothing at this address.');
  }

  const html = (res, status, page, headers = {}) => send(res, status, page, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: http:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...API_CORS, ...headers });

  async function handle(req, res) {
    try {
      await route(req, res);
    } catch (err) {
      if (err instanceof ClubError || err instanceof HttpError) return sendJson(res, err.status, { error: err.code, message: err.message, ...(err.extra && err.extra.novel ? { novel: err.extra.novel } : {}) });
      log(err);
      return sendJson(res, 500, { error: 'trouble', message: 'Something went wrong. Please try again.' });
    }
  }
  return { handle, clubs };
}

module.exports = { createApp };
