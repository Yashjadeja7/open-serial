// The connect flow (monetization §7): the page a reader app opens in the system browser to buy,
// sign in, restore access or give a gift, and the token address where the app swaps the one-time
// code for the result.
//
//   GET  /unlock?action=…&novel=…&client_id=…&return_to=…&state=…&code_challenge=…&code_challenge_method=S256
//        checks everything, saves the request as a "flow" and shows /unlock?flow=<id>
//   POST /unlock/choose     pick a way to pay (or a free "wait" unlock)
//   GET|POST /unlock/return back from the payment service (test mode: the pretend card form)
//   POST /unlock/allow      explicit OK for signin and restore; accept a gift; "I already have it"
//   POST /unlock/recover    restore with a recovery code (readers who never signed in, 7.6)
//   POST /unlock/continue   after the recovery code was shown
//   POST /unlock/cancel     back to the app with error=cancelled, or error=failed when the host
//                           can't complete the request (7.10; the page says why first)
//   POST /unlock/signin, /unlock/register, /unlock/signout
//   POST /unlock/token      the token address (connect.token): code -> { private } / { access_token } / { gift_link }
//   POST /unlock/webhook    payment service notifications
//
// Every form is protected against cross-site posting (a per-browser token, SameSite cookies and an
// Origin check), every flow is tied to the browser that started it, and the connect pages can't be
// framed. Codes are single-use, expire after 10 minutes and need the PKCE verifier.
import { HttpError, sendJson, sendError, redirect, readFields, readBody, CORS_API, cookie, addHeader } from './http.mjs';
import { randomSecret, sha256, hmac, safeEqual, verifyPkce, CHALLENGE, seal, unseal } from './secure.mjs';
import { accessibleEntries, waitNext, turnedFree } from './access.mjs';
import { moneyPrices, priceIn, currenciesOf, feeFor, belowMinimum, formatMoney, parseAmount, toMajor } from './money.mjs';
import { parseDuration, iso } from './durations.mjs';
import { MINUTE, HOUR } from './ratelimit.mjs';
import * as P from './pages.mjs';

import offers from '../../tools/lib/offers.js';

const { unlockOptions, offerUnlocks, KNOWN_TYPES } = offers;

const ACTIONS = new Set(['unlock', 'signin', 'restore', 'gift']);
const FLOW_TTL = 2 * HOUR;
const CODE_TTL = 10 * MINUTE;
const h = P.h;

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
function durationText(d) {
  const p = parseDuration(d);
  if (!p) return d;
  const parts = [];
  if (p.years) parts.push(plural(p.years, 'year'));
  if (p.months) parts.push(plural(p.months, 'month'));
  if (p.weeks) parts.push(plural(p.weeks, 'week'));
  if (p.days) parts.push(plural(p.days, 'day'));
  if (p.hours) parts.push(plural(p.hours, 'hour'));
  if (p.minutes) parts.push(plural(p.minutes, 'minute'));
  return parts.join(' ');
}
const dateText = (ms) => new Date(ms).toUTCString().replace(/:\d\d GMT$/, ' UTC');
function waitText(ms) {
  const hrs = Math.ceil(ms / HOUR);
  return hrs >= 48 ? `${Math.round(hrs / 24)} days` : plural(hrs, 'hour');
}

const entryLabel = (e) => (e.type === 'notice' ? e.title : `${e.label || `Chapter ${e.number}`}: ${e.title}`);

export class Connect {
  constructor(host) {
    this.host = host;
  }

  // ---------- cookies, form protection ----------

  cookieNames(ctx) {
    const secure = ctx.site.origin.startsWith('https:') && !ctx.dev;
    return secure ? { browser: '__Host-os-b', session: '__Host-os-s', secure } : { browser: `os-b-${ctx.site.index}`, session: `os-s-${ctx.site.index}`, secure: false };
  }

  browserId(ctx, { create = true } = {}) {
    const names = this.cookieNames(ctx);
    let id = ctx.cookies[names.browser];
    if (id && /^[A-Za-z0-9_-]{20,64}$/.test(id)) return id;
    if (!create) return null;
    id = randomSecret(18);
    ctx.cookies[names.browser] = id;
    addHeader(ctx.res, 'Set-Cookie', cookie(names.browser, id, { secure: names.secure, maxAge: 365 * 24 * 3600 }));
    return id;
  }

  csrfToken(ctx) {
    return hmac(this.host.hostSecret, `csrf:${ctx.site.origin}:${this.browserId(ctx)}`).slice(0, 32);
  }

  checkForm(ctx, fields) {
    const origin = ctx.req.headers.origin;
    if (origin && origin !== 'null' && origin !== ctx.requestOrigin && origin !== ctx.site.origin) throw new HttpError(403, 'bad_origin', 'This form was sent from another website.');
    const id = this.browserId(ctx, { create: false });
    if (!id) throw new HttpError(403, 'no_cookies', 'This page needs cookies to keep your payment safe. Allow cookies for this site and try again.');
    if (!safeEqual(String(fields.csrf || ''), this.csrfToken(ctx))) throw new HttpError(403, 'bad_form', 'This form has expired. Go back and try again.');
  }

  async reader(ctx) {
    const token = ctx.cookies[this.cookieNames(ctx).session];
    return token ? this.host.accounts.session(ctx.site, token) : null;
  }

  // ---------- pages ----------

  sendPage(ctx, status, { title, body, script = false, flow = null }) {
    const nonce = randomSecret(12);
    // Forms may lead back to the app (the redirect after a form counts as the form's target).
    const targets = ["'self'"];
    if (flow && flow.client) {
      const u = new URL(flow.client.return_to);
      targets.push(u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : u.protocol);
    }
    const html = P.layout({ title, body, nonce, testMode: !this.host.adapter.live, site: ctx.site.host, script });
    const bytes = Buffer.from(html, 'utf8');
    ctx.res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': bytes.length,
      'Cache-Control': 'no-store',
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src 'self' data:; form-action ${targets.join(' ')}; frame-ancestors 'none'; base-uri 'none'`,
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    ctx.res.end(ctx.method === 'HEAD' ? undefined : bytes);
  }

  // `failed`: the request can't be completed (7.10), so going back tells the app error=failed.
  errorPage(ctx, status, message, flow = null, { failed = false } = {}) {
    const back = flow && flow.client ? P.cancelForm({ local: ctx.local, csrf: this.csrfToken(ctx), flowId: flow.id, app: flow.client, failed }) : '';
    this.sendPage(ctx, status, { title: 'Something went wrong', body: `<h1>Something went wrong</h1>${P.errorBox(message)}${back}`, flow });
  }

  // ---------- routing ----------

  async handle(ctx) {
    const p = ctx.path;
    const m = ctx.method;
    if (p === '/unlock/token') return this.token(ctx);
    if (p === '/unlock/webhook' && m === 'POST') return this.webhook(ctx);
    try {
      if (p === '/unlock' && (m === 'GET' || m === 'HEAD')) return await (ctx.query.has('flow') ? this.show(ctx) : this.start(ctx));
      if (p === '/unlock/return' && (m === 'GET' || m === 'HEAD' || m === 'POST')) return await this.paymentReturn(ctx);
      const posts = { '/unlock/choose': 'choose', '/unlock/allow': 'allow', '/unlock/recover': 'recover', '/unlock/continue': 'cont', '/unlock/cancel': 'cancel', '/unlock/signin': 'signin', '/unlock/register': 'register', '/unlock/signout': 'signout' };
      if (posts[p]) {
        if (m !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Use the buttons on the page.');
        const fields = await readFields(ctx.req, 16 * 1024);
        this.checkForm(ctx, fields);
        const flow = await this.loadFlow(ctx, fields.flow);
        return await this[posts[p]](ctx, flow, fields);
      }
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      if (err.status === 429) ctx.res.setHeader('Retry-After', String(err.retryAfter || 60));
      // Errors that carry a flow are ones the host gave up on, for an app it trusts (7.10).
      return this.errorPage(ctx, err.status, err.description || err.message, err.flow || null, { failed: Boolean(err.flow) });
    }
    return false;
  }

  async loadFlow(ctx, id) {
    if (typeof id !== 'string' || !/^fl_[A-Za-z0-9_-]+$/.test(id)) throw new HttpError(400, 'no_flow', 'This page has expired. Go back to the app and try again.');
    const flow = await this.host.store.get(`flow:${id}`);
    if (!flow || flow.site !== ctx.site.origin) throw new HttpError(400, 'no_flow', 'This page has expired. Go back to the app and try again.');
    const browser = this.browserId(ctx, { create: false });
    if (!browser || flow.browser !== sha256(browser)) throw new HttpError(403, 'other_browser', 'This page was opened in another browser. Go back to the app and start again here.');
    return flow;
  }

  saveFlow(flow) {
    return this.host.store.put(`flow:${flow.id}`, flow, { ttlMs: FLOW_TTL });
  }

  // Step 1: check the request and remember it. The app is checked first: if its client info can't
  // be loaded or doesn't list return_to, nothing ever goes back to that address (7.10). Once the
  // app is trusted, a request the host can't complete shows why, then goes back with error=failed.
  async start(ctx) {
    await this.host.limiter.check('connect', ctx.ip, 60, MINUTE);
    const q = Object.fromEntries(ctx.query);
    const action = q.action;

    let client = null;
    if (q.client_id || q.return_to) {
      if (!q.client_id || !q.return_to) throw new HttpError(400, 'invalid_request', 'The app must send both client_id and return_to.');
      const found = await this.host.clients.get(q.client_id);
      if (found.error) throw new HttpError(400, 'invalid_client', found.error + '.');
      // Exact match against the app's own list: anything else could send the code to someone else (7.1).
      if (!found.info.return_to.includes(q.return_to)) throw new HttpError(400, 'invalid_return_to', `${found.info.name} did not list this return address, so you can't be sent back there.`);
      if (!q.state || q.state.length > 512) throw new HttpError(400, 'invalid_request', 'The app did not send a state value.');
      if (q.code_challenge_method !== 'S256' || !CHALLENGE.test(q.code_challenge || '')) throw new HttpError(400, 'invalid_request', 'The app did not send a valid PKCE challenge (code_challenge_method must be S256).');
      const r = new URL(q.return_to);
      client = { client_id: q.client_id, name: found.info.name, return_to: q.return_to, returnLabel: r.protocol === 'https:' || r.protocol === 'http:' ? r.host : found.info.name };
    } else if (action === 'signin') {
      throw new HttpError(400, 'invalid_request', 'Signing in is for apps: open this page from a reader app.');
    }

    const flow = { id: `fl_${randomSecret(15)}`, site: ctx.site.origin, browser: sha256(this.browserId(ctx)), created: iso(this.host.now()), action, client, stage: 'choose' };
    if (client) Object.assign(flow, { state: q.state, code_challenge: q.code_challenge });
    const giveUp = (status, code, message) => this.giveUp(flow, status, code, message);
    if (!ACTIONS.has(action)) throw await giveUp(400, 'invalid_request', 'Unknown action. It must be unlock, signin, restore or gift.');
    const novel = ctx.catalog.novelBySelf(q.novel || '');
    if (!novel) throw await giveUp(404, 'unknown_novel', 'That novel is not on this site.');
    Object.assign(flow, { novel: novel.self, novelPath: novel.path });
    if (action === 'unlock' || action === 'gift') {
      if (q.gift && action === 'unlock') {
        const gift = await this.host.store.get(`gift:${sha256(q.gift)}`);
        if (!gift || gift.site !== ctx.site.origin || gift.novel !== novel.self) throw await giveUp(404, 'unknown_gift', 'This gift link is not valid.');
        if (gift.status !== 'active' || gift.redeemed) throw await giveUp(410, 'gift_used', 'This gift has already been used.');
        flow.gift = gift.id;
      } else {
        if (q.entry) {
          const e = novel.byId.get(q.entry);
          if (!e) throw await giveUp(404, 'unknown_entry', 'That chapter is not in this novel.');
          flow.entry = e.id;
        }
        if (q.offer) {
          const o = this.findOffer(ctx, novel, q.offer);
          if (!o) throw await giveUp(404, 'unknown_offer', 'That offer is not available.');
          flow.offer = o.id;
        }
        if (!flow.entry && !flow.offer) throw await giveUp(400, 'invalid_request', 'Say what to unlock: an entry or an offer.');
        if (action === 'gift') {
          const o = flow.offer && this.findOffer(ctx, novel, flow.offer);
          if (!o || !o.giftable) throw await giveUp(400, 'not_giftable', 'This can’t be given as a gift.');
        }
      }
    }
    await Promise.all([this.saveFlow(flow), action === 'unlock' && flow.entry && this.host.analytics.unlockPage(ctx, novel, flow.entry)]);
    return redirect(ctx.res, 303, ctx.local(`/unlock?flow=${flow.id}`));
  }

  // The host can't complete this request (7.10). For an app it trusts, the flow is kept (as
  // "failed") so the error page can send the reader back with error=failed. Returns the error to throw.
  async giveUp(flow, status, code, message) {
    const err = new HttpError(status, code, message);
    if (flow && flow.client) {
      await this.saveFlow({ ...flow, stage: 'failed', failure: { status, message } });
      err.flow = flow;
    }
    return err;
  }

  // An offer of this novel, or an author-wide offer (monetization 2.4) of a verified author.
  findOffer(ctx, novel, id) {
    const o = (novel.data.offers || []).find((x) => x.id === id) || ctx.catalog.authorOffers(novel).find((x) => x.id === id);
    if (!o || !KNOWN_TYPES.has(o.type) || (o.type === 'subscription' && !['week', 'month', 'year'].includes(o.period))) return null;
    return o;
  }

  novelOf(ctx, flow) {
    const novel = flow.novelPath ? ctx.catalog.novelAt(flow.novelPath) : null;
    if (!novel) {
      const err = new HttpError(404, 'unknown_novel', 'That novel is no longer on this site.');
      if (flow.client) err.flow = flow;
      throw err;
    }
    return novel;
  }

  // Every way to get what the flow asks for, priced in `currency`, as the page shows them.
  async options(ctx, flow, novel, reader, currency) {
    const now = this.host.now();
    const entry = flow.entry ? novel.byId.get(flow.entry) : null;
    const authorOffers = ctx.catalog.authorOffers(novel);
    let routes;
    if (flow.offer) {
      const o = this.findOffer(ctx, novel, flow.offer);
      routes = o ? [{ route: o.type, offer: o, author: Boolean(o.author) }] : [];
    } else if (entry) {
      routes = unlockOptions(novel.data, entry, { authorOffers });
    } else routes = [];
    if (flow.action === 'gift') routes = routes.filter((r) => r.offer && r.offer.giftable && r.offer.type !== 'wait');
    const priceLists = routes.map((r) => (r.route === 'chapter' ? r.price : r.offer ? r.offer.price : null)).filter(Boolean);
    const currencies = currenciesOf(priceLists, now);
    const cur = currencies.includes(currency) ? currency : currencies[0] || null;
    const link = reader ? (await this.host.links.linkForAccount(ctx.site, novel, reader.id, { create: false })).link : null;
    const grants = link ? this.host.links.grantsFor(novel, link, reader, ctx.catalog) : reader ? this.host.links.grantsFor(novel, { grants: [] }, reader, ctx.catalog) : [];
    const out = [];
    const notes = [];
    for (const r of routes) {
      if (r.route === 'free_on') {
        notes.push(`Free for everyone from ${dateText(Date.parse(r.date))}.`);
        continue;
      }
      if (r.route === 'tip' && flow.action !== 'unlock') continue;
      const o = r.offer;
      const opt = { key: r.route === 'chapter' ? 'entry' : `offer:${o.id}`, title: r.route === 'chapter' ? `Just this chapter: ${entryLabel(entry)}` : o.title, description: o && o.description };
      if (r.route === 'chapter') opt.kind = 'yours to keep';
      else if (o.type === 'subscription') opt.kind = `subscription, renews only when you pay again each ${o.period}${o.tier ? `, tier ${o.tier}` : ''}${r.author ? `, all of ${novel.authorName}’s novels` : ''}`;
      else if (o.type === 'pass') opt.kind = `pass for ${durationText(o.duration)}`;
      else if (o.type === 'bundle') opt.kind = 'bundle, yours to keep';
      else if (o.type === 'book') opt.kind = 'the whole book, including future chapters, yours to keep';
      else if (o.type === 'tip') opt.kind = 'a tip (unlocks nothing)';
      else if (o.type === 'wait') opt.kind = `free, one chapter every ${durationText(o.interval)}`;
      if (o && o.includes && o.includes.includes('audio')) opt.kind += ', with narration';

      if (o && o.type === 'wait') {
        // 2.1.7: chapters opened this way are borrowed; any time limit is shown before choosing.
        const keep = novel.settings.waitKeep;
        opt.note = keep
          ? `Each chapter you open this way stays open for ${durationText(keep)}, and only while ${novel.authorName} offers this.`
          : `Chapters you open this way stay open while ${novel.authorName} offers this.`;
        const next = reader && waitNext(grants, o, now);
        if (entry && !offerUnlocks(o, entry)) opt.unavailable = 'This doesn’t cover that chapter.';
        else if (!reader) opt.unavailable = 'Sign in to use this: the waiting time is kept with your account.';
        else if (next) opt.unavailable = `Your next free chapter is ready in ${waitText(next - now)} (${dateText(next)}).`;
        else if (entry) Object.assign(opt, { free: true, button: 'Unlock for free' });
        else {
          // The wait offer alone names nothing to open, so the reader picks the chapter (7.11).
          const has = accessibleEntries(novel, grants, now);
          opt.choices = novel.entries.filter((e) => offerUnlocks(o, e) && !turnedFree(e, now) && !has.has(e.id)).map((e) => ({ id: e.id, label: entryLabel(e) }));
          if (opt.choices.length) Object.assign(opt, { free: true, button: 'Unlock for free' });
          else opt.unavailable = 'You already have every chapter this opens.';
        }
        out.push(opt);
        continue;
      }
      if (r.author && !reader) {
        opt.unavailable = `Sign in to join: it covers all of ${novel.authorName}’s novels, so it is kept with your account.`;
        out.push(opt);
        continue;
      }
      const list = r.route === 'chapter' ? r.price : o.price;
      const p = cur && priceIn(list, cur, now);
      if (!p) {
        const coinsOnly = (list || []).length && moneyPrices(list, now).length === 0;
        opt.unavailable = coinsOnly ? 'Sold only for coins, which this host can’t take yet.' : `Not sold in ${cur || 'this currency'}.`;
        out.push(opt);
        continue;
      }
      if (belowMinimum(p.charge, cur, this.host.config.fees)) {
        opt.unavailable = `Below this host’s smallest payment (${formatMoney(this.host.config.fees.minimum[cur], cur)}). Choose a bundle, pass or subscription.`;
        out.push(opt);
        continue;
      }
      const f = feeFor(p.charge, cur, this.host.config.fees);
      Object.assign(opt, {
        charge: p.charge,
        flexible: Boolean(o && (o.flexible || o.type === 'tip')),
        priceText: formatMoney(p.charge, cur) + (o && o.type === 'subscription' ? ` / ${o.period}` : ''),
        amountMajor: toMajor(p.charge, cur),
        wasText: p.sale ? formatMoney(p.was, cur) : null,
        until: p.sale ? dateText(Date.parse(p.until)) : null,
        feeText: `Total ${formatMoney(f.gross, cur)}. ${formatMoney(f.net, cur)} goes to ${novel.authorName}; the fee is ${formatMoney(f.fee, cur)}.`,
        button: flow.action === 'gift' ? `Buy as a gift: ${formatMoney(p.charge, cur)}` : o && o.type === 'tip' ? 'Send tip' : `Pay ${formatMoney(p.charge, cur)}`,
        offer: o,
        author: r.author,
      });
      out.push(opt);
    }
    return { options: out, notes, currencies, currency: cur, entry };
  }

  // The page for a flow, depending on where it is.
  async show(ctx) {
    const flow = await this.loadFlow(ctx, ctx.query.get('flow'));
    if (ctx.query.has('currency') && /^[A-Z]{3}$/.test(ctx.query.get('currency'))) {
      flow.currency = ctx.query.get('currency');
      await this.saveFlow(flow);
    }
    return this.render(ctx, flow);
  }

  async render(ctx, flow, { error = null, status = 200, failed = false } = {}) {
    if (flow.stage === 'failed') return this.errorPage(ctx, (flow.failure && flow.failure.status) || 410, (flow.failure && flow.failure.message) || 'This can’t be completed.', flow, { failed: true });
    if (flow.stage === 'paid') return this.finish(ctx, flow);
    if (flow.stage === 'done') return this.sendPage(ctx, 200, { title: 'Done', body: '<h1>All done</h1><p class="done">You can close this page.</p>' });
    const novel = this.novelOf(ctx, flow);
    const reader = await this.reader(ctx);
    const csrf = this.csrfToken(ctx);
    const base = { local: ctx.local, csrf, flowId: flow.id };
    const who = P.whoBox({ app: flow.client, action: flow.action, novelTitle: novel.data.title, siteHost: ctx.site.host });
    const cancel = P.cancelForm({ ...base, app: flow.client, failed });
    const title = h(novel.data.title);
    let body;

    if (flow.action === 'signin') {
      body = `<h1>Sign in to comment on <em>${title}</em></h1>${who}${P.errorBox(error)}`;
      body += reader
        ? `${P.accountBox({ ...base, reader })}${P.form(ctx.local('/unlock/allow'), { csrf, flow: flow.id }, `<button type="submit">Allow ${h(flow.client.name)}</button>`)}`
        : P.accountBox({ ...base, required: true, purpose: 'Comments need an account on this site.' });
      body += cancel;
    } else if (flow.action === 'restore') {
      body = `<h1>Get your access to <em>${title}</em> back</h1>${who}${P.errorBox(error)}`;
      if (reader) body += `${P.accountBox({ ...base, reader })}${P.form(ctx.local('/unlock/allow'), { csrf, flow: flow.id }, `<button type="submit">${flow.client ? `Allow ${h(flow.client.name)}` : 'Show my personal link'}</button>`)}`;
      else {
        body += P.accountBox({ ...base, required: true, purpose: 'Sign in with the account you used to buy.' });
        body += `<div class="box"><h2>Bought without an account?</h2>${P.form(ctx.local('/unlock/recover'), { csrf, flow: flow.id }, '<label for="rc">Your recovery code</label><input id="rc" name="code" type="text" autocomplete="off" placeholder="XXXX-XXXX-XXXX-XXXX" required><button type="submit">Use recovery code</button>')}</div>`;
      }
      body += cancel;
    } else if (flow.gift) {
      const gift = await this.host.store.get(`gift:${flow.gift}`);
      if (!gift || gift.status !== 'active' || gift.redeemed) return this.errorPage(ctx, 410, 'This gift has already been used.', flow, { failed: true });
      body = `<h1>A gift for you: ${h(gift.title)}</h1><p>From <em>${title}</em> by ${h(novel.authorName)}.</p>${who}${P.errorBox(error)}`;
      body += P.accountBox({ ...base, reader, purpose: 'Signing in keeps the gift with your account, so you can restore it on any device.' });
      body += P.form(ctx.local('/unlock/allow'), { csrf, flow: flow.id }, '<button type="submit">Accept the gift</button>') + cancel;
    } else {
      const { options, notes, currencies, currency, entry } = await this.options(ctx, flow, novel, reader, flow.currency);
      const heading = flow.action === 'gift' ? `Give <em>${title}</em> as a gift` : entry ? `Unlock ${h(entryLabel(entry))}` : `<em>${title}</em>`;
      body = `<h1>${heading}</h1><p>${title} by ${h(novel.authorName)}</p>${who}${P.errorBox(error)}`;
      if (entry && reader && flow.action === 'unlock') {
        const { link } = await this.host.links.linkForAccount(ctx.site, novel, reader.id, { create: false });
        const has = link && accessibleEntries(novel, this.host.links.grantsFor(novel, link, reader, ctx.catalog), this.host.now()).has(entry.id);
        if (has) {
          body += `${P.accountBox({ ...base, reader })}<div class="box"><p class="done">You already have this chapter.</p>${P.form(ctx.local('/unlock/allow'), { csrf, flow: flow.id }, '<button type="submit">Continue</button>')}</div>${cancel}`;
          return this.sendPage(ctx, status, { title: 'Unlock', body, flow });
        }
      }
      body += P.accountBox({ ...base, reader, purpose: 'Signing in keeps all your purchases together, lets you restore them on a new device, and lets you comment.' });
      body += P.currencyNav({ currencies, currency, local: ctx.local, flowId: flow.id });
      // Said before anyone pays (9.2).
      if (novel.settings.tracing && options.some((o) => o.button)) notes.push('Each copy carries small marks that lead back to its purchase, in case it’s shared. The story is the same for everybody.');
      body += `<div class="box"><h2>${flow.action === 'gift' ? 'Choose the gift' : 'Ways to get it'}</h2>${options.length ? options.map((o) => P.optionBlock(o, { ...base, currency })).join('') : '<p>Nothing can be bought here right now.</p>'}${notes.map((n) => `<p class="small">${h(n)}</p>`).join('')}</div>`;
      // Nothing to choose: the reader can't fix that here, so going back is error=failed (7.10).
      body += options.length ? cancel : P.cancelForm({ ...base, app: flow.client, failed: true });
    }
    return this.sendPage(ctx, status, { title: `${novel.data.title}: ${flow.action}`, body, flow });
  }

  // ---------- form handlers ----------

  async signin(ctx, flow, fields) {
    await this.host.limiter.check('signin-ip', ctx.ip, 20, 15 * MINUTE, 'Too many sign-in attempts. Please wait 15 minutes.');
    await this.host.limiter.check('signin-email', `${ctx.site.origin}|${String(fields.email || '').toLowerCase()}`, 10, HOUR, 'Too many sign-in attempts for this email. Please wait an hour.');
    const reader = await this.host.accounts.signIn(ctx.site, fields.email, fields.password);
    if (!reader) return this.render(ctx, flow, { error: 'That email and password don’t match an account here.', status: 401 });
    await this.setSession(ctx, reader);
    return redirect(ctx.res, 303, ctx.local(`/unlock?flow=${flow.id}`));
  }

  async register(ctx, flow, fields) {
    await this.host.limiter.check('register', ctx.ip, 10, HOUR, 'Too many new accounts from this network. Please wait an hour.');
    let reader;
    try {
      reader = await this.host.accounts.register(ctx.site, fields);
    } catch (e) {
      if (e instanceof HttpError) return this.render(ctx, flow, { error: e.description, status: e.status });
      throw e;
    }
    await this.setSession(ctx, reader);
    return redirect(ctx.res, 303, ctx.local(`/unlock?flow=${flow.id}`));
  }

  async setSession(ctx, reader) {
    const names = this.cookieNames(ctx);
    const old = ctx.cookies[names.session];
    if (old) await this.host.accounts.endSession(old);
    const token = await this.host.accounts.startSession(ctx.site, reader.id);
    addHeader(ctx.res, 'Set-Cookie', cookie(names.session, token, { secure: names.secure, maxAge: this.host.config.sessionTtl }));
  }

  async signout(ctx, flow) {
    const names = this.cookieNames(ctx);
    await this.host.accounts.endSession(ctx.cookies[names.session]);
    addHeader(ctx.res, 'Set-Cookie', cookie(names.session, '', { secure: names.secure, maxAge: 0 }));
    return redirect(ctx.res, 303, ctx.local(`/unlock?flow=${flow.id}`));
  }

  async cancel(ctx, flow, fields = {}) {
    await this.host.store.del(`flow:${flow.id}`);
    const why = flow.stage === 'failed' || fields.why === 'failed' ? 'failed' : 'cancelled';
    if (flow.client) return redirect(ctx.res, 303, this.returnUrl(flow, { error: why }));
    return this.sendPage(ctx, 200, { title: 'Cancelled', body: '<h1>Cancelled</h1><p>Nothing was charged. You can close this page.</p>' });
  }

  returnUrl(flow, params) {
    const u = new URL(flow.client.return_to);
    u.searchParams.set('state', flow.state);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u.href;
  }

  async choose(ctx, flow, fields) {
    if (flow.stage !== 'choose' || flow.gift || !['unlock', 'gift'].includes(flow.action)) return this.render(ctx, flow);
    const novel = this.novelOf(ctx, flow);
    const reader = await this.reader(ctx);
    const asked = /^[A-Z]{3}$/.test(fields.currency || '') ? fields.currency : flow.currency;
    const { options, currency: cur } = await this.options(ctx, flow, novel, reader, asked);
    const opt = options.find((o) => o.key === fields.option);
    if (!opt) return this.render(ctx, flow, { error: 'Choose one of the ways shown.', status: 400 });
    if (opt.unavailable) return this.render(ctx, flow, { error: opt.unavailable, status: 400 });

    if (opt.free) {
      // "Free after waiting": one chapter per interval, kept with the reader's account.
      const entry = flow.entry ? novel.byId.get(flow.entry) : opt.choices && opt.choices.some((c) => c.id === fields.entry) ? novel.byId.get(fields.entry) : null;
      if (!entry) return this.render(ctx, flow, { error: 'Choose a chapter to unlock for free.', status: 400 });
      await this.host.limiter.check('wait', reader.id, 5, MINUTE);
      const { link, refused } = await this.host.links.linkForAccount(ctx.site, novel, reader.id);
      if (refused) return this.render(ctx, flow, { error: 'The author stopped access for this account. Contact them.', status: 403 });
      const offer = opt.key.slice(6) && this.findOffer(ctx, novel, opt.key.slice(6));
      let used = false;
      const now = this.host.now();
      await this.host.store.update(`link:${link.id}`, (l) => {
        used = false;
        if (!l) return undefined;
        if (waitNext(l.grants || [], offer, now)) {
          used = true;
          return undefined;
        }
        return { ...l, grants: [...(l.grants || []), { id: `gr_${randomSecret(12)}`, site: ctx.site.origin, novel: novel.self, kind: 'wait', entry: entry.id, offer, from: iso(now), status: 'active', created: iso(now) }], updated: iso(now) };
      });
      if (used) return this.render(ctx, flow, { error: 'Your free chapter for now is already used.', status: 409 });
      flow.stage = 'paid';
      flow.result = { link: link.id };
      await this.saveFlow(flow);
      return this.finish(ctx, flow);
    }

    let amount = opt.charge;
    if (opt.flexible) {
      const typed = parseAmount(fields.amount, cur);
      if (!typed || typed < opt.charge) return this.render(ctx, flow, { error: `Enter an amount of at least ${opt.priceText.split(' /')[0]}.`, status: 400 });
      if (typed > 100 * opt.charge && typed > 10000000) return this.render(ctx, flow, { error: 'That amount is too large.', status: 400 });
      amount = typed;
    }
    const what = opt.key === 'entry' ? { kind: 'entry', entry: flow.entry } : { kind: 'offer', offer: structuredClone(opt.offer), ...(opt.author ? { author: opt.offer.author } : {}) };
    if (what.offer) delete what.offer.author;
    const on = flow.action === 'unlock' && novel.byId.get(flow.entry);
    const sale = await this.host.sales.create({ site: ctx.site, novel, action: flow.action, what, currency: cur, amount, reader, flow: flow.id, adapter: this.host.adapter.name, title: opt.key === 'entry' ? entryLabel(novel.byId.get(flow.entry)) : opt.offer.title, began: on && on.access === 'locked' ? on.id : null });
    let checkout;
    try {
      checkout = await this.host.adapter.createCheckout({
        sale,
        description: `${novel.data.title}: ${sale.title}${flow.action === 'gift' ? ' (gift)' : ''}`,
        returnUrl: ctx.absLocal(`/unlock/return?sale=${sale.id}`),
        cancelUrl: ctx.absLocal(`/unlock?flow=${flow.id}`),
      });
    } catch (e) {
      await this.host.sales.fail(sale.id, e.message);
      // Payments are down: the reader may try again, or go back to the app with error=failed (7.10).
      return this.render(ctx, flow, { error: 'The payment service could not start the payment. Please try again later.', status: 502, failed: true });
    }
    await this.host.sales.setCheckout(sale, checkout.checkoutId);
    flow.stage = 'paying';
    flow.sale = sale.id;
    await this.saveFlow(flow);
    return redirect(ctx.res, 303, checkout.redirectUrl);
  }

  // Back from the payment service (or the test card form).
  async paymentReturn(ctx) {
    let fields = {};
    if (ctx.method === 'POST') {
      fields = await readFields(ctx.req, 8 * 1024);
      this.checkForm(ctx, fields);
    }
    const sale = await this.host.sales.get(fields.sale || ctx.query.get('sale'));
    if (!sale || sale.site !== ctx.site.origin || !sale.flow) throw new HttpError(404, 'unknown_sale', 'This payment was not found.');
    const flow = await this.loadFlow(ctx, sale.flow);
    const novel = this.novelOf(ctx, flow);
    if (sale.status === 'paid') {
      const done = await this.host.sales.complete(sale.id, { site: ctx.site, novel });
      return this.finish(ctx, (await this.host.store.get(`flow:${flow.id}`)) || { ...flow, stage: 'paid', result: done.result });
    }
    if (sale.status !== 'pending') return this.render(ctx, { ...flow, stage: 'choose' }, { error: 'This payment did not go through. You can try again.', status: 402 });
    if (ctx.method === 'POST' && 'card' in fields) await this.host.limiter.check('pay', ctx.ip, 20, 10 * MINUTE);
    let r;
    try {
      r = await this.host.adapter.confirm({ sale, params: ctx.method === 'POST' ? { card: fields.card } : {} });
    } catch {
      return this.sendPage(ctx, 502, { title: 'Checking payment', body: `<h1>We couldn’t check your payment yet</h1><p>Please try again in a moment.</p><p><a href="${h(ctx.local(`/unlock/return?sale=${sale.id}`))}">Check again</a></p>`, flow });
    }
    if (r.status === 'paid') {
      await this.host.sales.complete(sale.id, { site: ctx.site, novel, paymentId: r.paymentId, fee: r.fee });
      return this.finish(ctx, await this.host.store.get(`flow:${flow.id}`));
    }
    if (r.status === 'failed') {
      if (this.host.adapter.name === 'test') return this.testCard(ctx, sale, novel, r.reason, flow);
      await this.host.sales.fail(sale.id, r.reason);
      flow.stage = 'choose';
      delete flow.sale;
      await this.saveFlow(flow);
      return this.render(ctx, flow, { error: `The payment did not go through: ${r.reason || 'declined'}. You can try again.`, status: 402 });
    }
    if (this.host.adapter.name === 'test') return this.testCard(ctx, sale, novel, null, flow);
    return this.sendPage(ctx, 202, { title: 'Waiting for payment', body: `<h1>Waiting for the payment service</h1><p>This usually takes a few seconds.</p><p><a href="${h(ctx.local(`/unlock/return?sale=${sale.id}`))}">Check again</a></p>`, flow });
  }

  testCard(ctx, sale, novel, error, flow) {
    const f = { what: `${novel.data.title}: ${sale.title}${sale.action === 'gift' ? ' (gift)' : ''}`, total: formatMoney(sale.amount, sale.currency), fee: `${formatMoney(sale.net, sale.currency)} goes to ${novel.authorName}; the fee is ${formatMoney(sale.fee, sale.currency)}.` };
    return this.sendPage(ctx, error ? 402 : 200, { title: 'Pay (test mode)', body: P.errorBox(error) + P.testCardForm({ local: ctx.local, csrf: this.csrfToken(ctx), saleId: sale.id, summary: f }), flow });
  }

  // OK buttons: signin, restore, accept a gift, "I already have it".
  async allow(ctx, flow) {
    if (flow.stage !== 'choose') return this.render(ctx, flow);
    const novel = this.novelOf(ctx, flow);
    const reader = await this.reader(ctx);
    if (flow.action === 'signin') {
      if (!reader) return this.render(ctx, flow, { error: 'Sign in first.', status: 401 });
      flow.result = { reader: reader.id };
    } else if (flow.gift) {
      flow.result = await this.redeemGift(ctx, flow, novel, reader);
      if (flow.result.error) return this.errorPage(ctx, 410, flow.result.error, flow, { failed: true });
    } else {
      if (!reader) return this.render(ctx, flow, { error: 'Sign in first.', status: 401 });
      const { link, refused } = await this.host.links.linkForAccount(ctx.site, novel, reader.id);
      if (refused) return this.render(ctx, flow, { error: 'The author stopped access for this account. Contact them if you think this is a mistake.', status: 403 });
      flow.result = { link: link.id };
    }
    flow.stage = 'paid';
    await this.saveFlow(flow);
    return this.finish(ctx, flow);
  }

  // A gift link is single-use (7.7): the first reader to accept it gets it.
  async redeemGift(ctx, flow, novel, reader) {
    let target;
    let recovery = null;
    if (reader) {
      const r = await this.host.links.linkForAccount(ctx.site, novel, reader.id);
      if (r.refused) return { error: 'The author stopped access for this account.' };
      target = r.link;
    }
    let mine = false;
    const gift = await this.host.store.update(`gift:${flow.gift}`, (g) => {
      mine = false;
      if (!g || g.status !== 'active' || g.redeemed) return undefined;
      mine = true;
      return { ...g, redeemed: { at: iso(this.host.now()), flow: flow.id } };
    });
    if (!mine) return { error: 'This gift has already been used.' };
    if (!target) {
      const made = await this.host.links.create(ctx.site, novel, {});
      target = made.link;
      recovery = made.recovery;
    }
    const grants = this.host.sales.makeGrants(target.grants || [], { site: ctx.site, novelSelf: novel.self, novel, what: gift.what, id: `gr_g${gift.id.slice(0, 20)}`, giftId: gift.id });
    await this.host.links.addGrants(target.id, grants);
    await this.host.links.keepGranted(novel, grants, ctx.catalog);
    await this.host.store.update(`gift:${gift.id}`, (g) => (g ? { ...g, redeemed: { ...g.redeemed, link: target.id } } : undefined));
    const result = { link: target.id };
    if (recovery) result.recovery_enc = seal(this.host.hostSecret, 'recovery', recovery);
    return result;
  }

  async recover(ctx, flow, fields) {
    await this.host.limiter.check('recover', ctx.ip, 10, HOUR, 'Too many tries. Please wait an hour.');
    const novel = this.novelOf(ctx, flow);
    let link = await this.host.links.findByRecovery(ctx.site, novel, fields.code);
    if (!link) return this.render(ctx, flow, { error: 'That recovery code doesn’t match a purchase of this novel.', status: 400 });
    if (link.status === 'revoked') {
      if (!(link.revoked && link.revoked.restorable)) return this.render(ctx, flow, { error: 'The author stopped this access. Contact them if you think this is a mistake.', status: 403 });
      link = await this.host.links.replace(ctx.site, link);
    }
    const reader = await this.reader(ctx);
    if (reader && !link.account) {
      // Signed in now: the purchases join the account.
      const r = await this.host.links.linkForAccount(ctx.site, novel, reader.id);
      if (r.link) link = await this.host.links.mergeInto(ctx.site, link, r.link);
    }
    flow.result = { link: link.id };
    flow.stage = 'paid';
    flow.recovery_shown = true;
    await this.saveFlow(flow);
    return this.finish(ctx, flow);
  }

  async cont(ctx, flow) {
    if (flow.stage !== 'paid') return this.render(ctx, flow);
    flow.recovery_shown = true;
    if (flow.result) delete flow.result.recovery_enc;
    await this.saveFlow(flow);
    if (flow.sale) await this.host.store.update(`sale:${flow.sale}`, (s) => (s && s.result ? { ...s, result: { ...s.result, recovery_enc: undefined } } : undefined));
    return this.finish(ctx, flow);
  }

  // The end of a flow: show the recovery code once (7.6), then go back to the app with a code, or
  // (without an app, 7.5) show the personal link or gift link with a Copy button.
  async finish(ctx, flow) {
    const csrf = this.csrfToken(ctx);
    const recovery = !flow.recovery_shown && flow.result && flow.result.recovery_enc ? unseal(this.host.hostSecret, 'recovery', flow.result.recovery_enc) : null;
    if (recovery) {
      const body = `<h1>Thank you!</h1><p class="done">It’s yours.</p><div class="box"><h2>Your recovery code</h2><p>Write this down or save it somewhere safe. If you lose your phone or your access link, it gets your purchase back (choose “Restore” in your app).</p><p class="code">${h(recovery)}</p><p class="small">It is shown only once. Anyone with this code can get your purchase, so keep it private.</p></div>${P.form(ctx.local('/unlock/continue'), { csrf, flow: flow.id }, `<button type="submit">${flow.client ? `I saved it: continue to ${h(flow.client.name)}` : 'I saved it: continue'}</button>`)}`;
      return this.sendPage(ctx, 200, { title: 'Your recovery code', body, flow });
    }
    if (flow.client) {
      const code = randomSecret(32);
      await this.host.store.put(`code:${sha256(code)}`, { site: ctx.site.origin, flow: flow.id, action: flow.action, novel: flow.novel, client_id: flow.client.client_id, return_to: flow.client.return_to, code_challenge: flow.code_challenge, result: flow.result, created: iso(this.host.now()) }, { ttlMs: CODE_TTL });
      await this.saveFlow({ ...flow, stage: 'done', result: undefined });
      // Only the code travels in the address; the personal link itself only in the token reply (7.3).
      return redirect(ctx.res, 303, this.returnUrl(flow, { code }));
    }
    // Without an app (7.5).
    await this.saveFlow({ ...flow, stage: 'done' });
    if (flow.result && flow.result.gift) {
      const link = this.giftLink(ctx, flow.novel, this.host.sales.giftCodeFor(flow.sale));
      return this.sendPage(ctx, 200, { title: 'Your gift link', script: true, body: `<h1>Thank you!</h1><p class="done">Your gift is ready.</p><div class="box">${P.copyBox({ id: 'gift', label: 'Gift link', value: link, warning: 'Send it to one person. The first person to open it gets the gift.' })}</div>` });
    }
    const link = flow.result && flow.result.link ? await this.host.links.get(flow.result.link) : null;
    if (!link) return this.sendPage(ctx, 200, { title: 'Done', body: '<h1>All done</h1><p class="done">You can close this page.</p>' });
    const url = this.host.links.url(ctx.site, link);
    return this.sendPage(ctx, 200, {
      title: 'Your personal link',
      script: true,
      body: `<h1>Done</h1><p class="done">You can read it now.</p><div class="box">${P.copyBox({ id: 'plink', label: 'Your personal link', value: url, warning: 'Paste it into your reader app (Open a link). Keep it private: it works like a password, and sharing it can get it stopped.' })}</div>`,
    });
  }

  giftLink(ctx, novelSelf, code) {
    return `${ctx.site.origin}/unlock?action=unlock&novel=${encodeURIComponent(novelSelf)}&gift=${encodeURIComponent(code)}`;
  }

  // ---------- the token address (step 5) ----------

  async token(ctx) {
    const send = (status, body) => sendJson(ctx.res, status, body, { ...CORS_API, Pragma: 'no-cache' });
    if (ctx.method === 'OPTIONS') {
      ctx.res.writeHead(204, CORS_API);
      return ctx.res.end();
    }
    if (ctx.method !== 'POST') return send(405, { error: 'method_not_allowed', error_description: 'POST the code here.' });
    try {
      await this.host.limiter.check('token', ctx.ip, 60, MINUTE);
      const f = await readFields(ctx.req, 8 * 1024);
      for (const k of ['code', 'client_id', 'return_to', 'code_verifier']) {
        if (typeof f[k] !== 'string' || !f[k]) throw new HttpError(400, 'invalid_request', `${k} is missing.`);
      }
      // Single use (7.2): the first request takes the code, whatever happens next.
      let rec = null;
      await this.host.store.update(`code:${sha256(f.code)}`, (c) => {
        rec = null;
        if (!c || c.used) return undefined;
        rec = c;
        return { ...c, used: true };
      });
      if (!rec || rec.site !== ctx.site.origin) throw new HttpError(400, 'invalid_grant', 'This code is not valid, already used, or expired.');
      if (rec.client_id !== f.client_id || rec.return_to !== f.return_to) throw new HttpError(400, 'invalid_grant', 'client_id or return_to does not match the request that made this code.');
      if (!verifyPkce(f.code_verifier, rec.code_challenge)) throw new HttpError(400, 'invalid_grant', 'code_verifier does not match the code_challenge.');
      const result = rec.result || {};
      if (rec.action === 'signin') return send(200, await this.host.accounts.issueToken(ctx.site, result.reader, rec.client_id));
      if (rec.action === 'gift') {
        const gift = result.gift && (await this.host.store.get(`gift:${result.gift}`));
        if (!gift || gift.status !== 'active') throw new HttpError(400, 'invalid_grant', 'This gift is no longer available.');
        return send(200, { gift_link: this.giftLink(ctx, rec.novel, this.host.sales.giftCodeFor(gift.sale)) });
      }
      let link = await this.host.links.live(await this.host.links.get(result.link));
      if (!link || link.status !== 'active') throw new HttpError(400, 'invalid_grant', 'This access is no longer available.');
      // 7.4: join this purchase to the copy the app already has, so the reader keeps one link.
      if (typeof f.private === 'string' && f.private) link = await this.join(ctx, link, f.private);
      return send(200, { private: this.host.links.url(ctx.site, link) });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      return sendError(ctx.res, err, CORS_API);
    }
  }

  async join(ctx, link, address) {
    const other = await this.host.links.live(await this.host.links.fromAddress(ctx.site, address));
    if (!other || other.status !== 'active' || other.novel !== link.novel || other.id === link.id) return link;
    if (link.account && other.account && link.account !== other.account) return link; // two different people's accounts: never mixed
    if (link.account) return this.host.links.mergeInto(ctx.site, other, link);
    return this.host.links.mergeInto(ctx.site, link, other);
  }

  // ---------- payment service notifications ----------

  async webhook(ctx) {
    const rawBody = await readBody(ctx.req, 64 * 1024);
    let ev;
    try {
      ev = await this.host.adapter.verifyWebhook({ headers: ctx.req.headers, rawBody });
    } catch (e) {
      return sendJson(ctx.res, 400, { error: 'invalid_signature', error_description: e.message });
    }
    if (ev.type === 'paid') {
      const sale = await this.host.sales.byCheckout(ev.checkoutId);
      if (sale && sale.site === ctx.site.origin) {
        const novel = ctx.catalog.novelBySelf(sale.novel);
        if (novel) await this.host.sales.complete(sale.id, { site: ctx.site, novel, paymentId: ev.paymentId, fee: ev.fee });
      }
    } else if (ev.type === 'failed') {
      const sale = await this.host.sales.byCheckout(ev.checkoutId);
      if (sale) await this.host.sales.fail(sale.id, 'expired');
    } else if (ev.type === 'refunded') {
      const sale = (ev.paymentId && (await this.host.sales.byPayment(ev.paymentId))) || (ev.checkoutId && (await this.host.sales.byCheckout(ev.checkoutId)));
      if (sale) await this.host.sales.refund(sale.id, { reason: 'refunded or disputed at the payment service' });
    }
    return sendJson(ctx.res, 200, { received: true });
  }
}

