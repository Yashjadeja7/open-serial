// Sales and what they give (monetization §2, §8, §11, §12).
//
// A sale is created when a reader picks a way to pay, and becomes "paid" when the payment adapter
// confirms it. Paying creates grants (what the reader may open) on the reader's personal link, or
// on their account for author-wide memberships. A refund takes them away again.
//
// Completing a sale is safe to repeat (the reader's return and a webhook can both report the same
// payment, and a serverless function can stop half-way): grant ids and gift codes are derived from
// the sale, so a second run finds them already there.
//
// Records: sale:<id>, sco:<checkout id> -> sale id, spay:<payment id> -> sale id, gift:<code hash>.
import { randomSecret, sha256, seal, unseal, hmac } from './secure.mjs';
import { feeFor, splitNet } from './money.mjs';
import { addDuration, addPeriod, iso } from './durations.mjs';
import { grantActive } from './access.mjs';
import { HttpError } from './http.mjs';

import offers from '../../tools/lib/offers.js';

const { offerUnlocks } = offers;

export class Sales {
  constructor({ store, links, accounts, now, hostSecret, config, catalogs = new Map(), analytics = null }) {
    this.catalogs = catalogs; // site origin -> Catalog, to keep owned chapters when they are bought
    this.analytics = analytics; // counts which chapter's unlock page sales began on
    this.store = store;
    this.links = links;
    this.accounts = accounts;
    this.now = now;
    this.hostSecret = hostSecret;
    this.config = config;
  }

  async get(id) {
    return typeof id === 'string' && /^sl_[A-Za-z0-9_-]+$/.test(id) ? this.store.get(`sale:${id}`) : null;
  }

  async byCheckout(checkoutId) {
    const id = checkoutId ? await this.store.get(`sco:${sha256(checkoutId)}`) : null;
    return id ? this.get(id) : null;
  }

  async byPayment(paymentId) {
    const id = paymentId ? await this.store.get(`spay:${sha256(paymentId)}`) : null;
    return id ? this.get(id) : null;
  }

  splitsFor(site, novel) {
    return novel.settings.splits || site.splits || [{ name: novel.authorName, role: 'author', share: 100 }];
  }

  // A new unpaid sale. what: { kind: 'entry', entry } or { kind: 'offer', offer (a copy), author? }.
  // began: the locked chapter whose unlock page it began on. It stays only until the sale is paid or
  // fails, then goes into a total: a buyer's record doesn't say where in the story they were.
  async create({ site, novel, action, what, currency, amount, reader, flow, adapter, title, began = null }) {
    const f = feeFor(amount, currency, this.config.fees);
    const sale = {
      id: `sl_${randomSecret(12)}`,
      site: site.origin,
      novel: novel.self,
      action,
      what,
      title,
      currency,
      amount,
      platform_fee: f.platform,
      payment_fee: f.payment,
      fee: f.fee,
      net: f.net,
      splits: splitNet(f.net, this.splitsFor(site, novel)),
      status: 'pending',
      reader: reader ? reader.id : null,
      link: null,
      flow: flow || null,
      adapter,
      created: iso(this.now()),
    };
    if (began) sale.began = began;
    await this.store.put(`sale:${sale.id}`, sale);
    return sale;
  }

  async setCheckout(sale, checkoutId) {
    await this.store.put(`sco:${sha256(checkoutId)}`, sale.id);
    return this.store.update(`sale:${sale.id}`, (s) => (s ? { ...s, checkout_id: checkoutId } : undefined));
  }

  // Grants for what a sale (or a gift) gives. Subscriptions and passes bought again extend the
  // current period instead of overlapping it. `existing`: the holder's grants now. Bundles and books
  // record the entries they cover now (`novel`, the public novel), so those stay owned if the author
  // later moves them to another volume or deletes them (monetization 2.1.3a, 6.9).
  makeGrants(existing, { site, novelSelf, novel = null, what, id, saleId = null, giftId = null }) {
    const now = this.now();
    const base = { id, site: site.origin, novel: what.author ? null : novelSelf, sale: saleId, gift: giftId, status: 'active', created: iso(now) };
    if (what.author) base.author = what.author;
    if (what.kind === 'entry') return [{ ...base, kind: 'entry', entry: what.entry, includes: ['text'] }];
    const o = what.offer;
    if (o.type === 'subscription' || o.type === 'pass') {
      const from = existing.filter((g) => g.kind === 'offer' && g.offer.id === o.id && grantActive(g, now, null)).reduce((t, g) => Math.max(t, Date.parse(g.until)), now);
      const until = o.type === 'subscription' ? addPeriod(from, o.period) : addDuration(from, o.duration);
      return [{ ...base, kind: 'offer', offer: o, from: iso(from), until: iso(until) }];
    }
    const grant = { ...base, kind: 'offer', offer: o };
    if ((o.type === 'bundle' || o.type === 'book') && novel && !what.author) grant.entries = novel.entries.filter((e) => offerUnlocks(o, e)).map((e) => e.id);
    return [grant];
  }

  // The gift code of a paid gift sale: derived from the sale and the host's secret, so it is the
  // same however many times the sale is completed, and nobody else can work it out.
  giftCodeFor(saleId) {
    return hmac(this.hostSecret, `gift:${saleId}`).slice(0, 32);
  }

  // Mark a sale paid and give what it bought. Returns the sale (with sale.result for the connect flow).
  async complete(saleId, { site, novel, paymentId, fee } = {}) {
    let began = null;
    let sale = await this.store.update(`sale:${saleId}`, (s) => {
      began = null;
      if (!s || s.status === 'paid' || s.status === 'refunded') return undefined;
      s.status = 'paid';
      began = s.began || null;
      delete s.began;
      s.paid_at = iso(this.now());
      if (paymentId) s.payment_id = paymentId;
      if (fee !== undefined && Number.isInteger(fee) && fee >= 0) {
        s.payment_fee = Math.min(fee, s.amount - s.platform_fee);
        s.fee = s.platform_fee + s.payment_fee;
        s.net = s.amount - s.fee;
        s.splits = splitNet(s.net, this.splitsFor(site, novel));
      }
      return s;
    });
    if (!sale || sale.status !== 'paid') return sale;
    if (began && this.analytics) await this.analytics.saleBegan(sale.novel, began);
    if (sale.payment_id) await this.store.put(`spay:${sha256(sale.payment_id)}`, sale.id);
    if (sale.granted) return sale;

    const result = {};
    const grantId = `gr_${sale.id.slice(3)}`;
    const paid = [{ id: sale.id, at: sale.paid_at }];
    if (sale.action === 'gift') {
      const code = this.giftCodeFor(sale.id);
      await this.store.put(`gift:${sha256(code)}`, { id: sha256(code), site: sale.site, novel: sale.novel, what: sale.what, title: sale.title, sale: sale.id, status: 'active', created: iso(this.now()) }, { ifAbsent: true });
      if (sale.reader) await this.accounts.updateReader(sale.reader, (r) => ({ ...r, paid: [...(r.paid || []).filter((p) => p.id !== sale.id), ...paid] }));
      result.gift = sha256(code);
    } else {
      let link;
      if (sale.what.author) {
        if (!sale.reader) throw new HttpError(400, 'sign_in_needed', 'Author-wide memberships need an account.');
        await this.accounts.updateReader(sale.reader, (r) => {
          const grants = r.grants || [];
          if (grants.some((g) => g.id === grantId)) return undefined;
          return { ...r, grants: [...grants, ...this.makeGrants(grants, { site, novelSelf: sale.novel, novel, what: sale.what, id: grantId, saleId: sale.id })], paid: [...(r.paid || []), ...paid] };
        });
        ({ link } = await this.links.linkForAccount(site, novel, sale.reader));
      } else if (sale.reader) {
        const r = await this.links.linkForAccount(site, novel, sale.reader);
        if (r.refused) throw new HttpError(403, 'access_stopped', 'The author stopped access for this account. Contact them.');
        link = r.link;
      } else if (sale.link) {
        link = await this.links.live(await this.links.get(sale.link));
      } else {
        const made = await this.links.create(site, novel, {});
        link = made.link;
        result.recovery_enc = seal(this.hostSecret, 'recovery', made.recovery);
      }
      if (link && !sale.what.author) {
        const grants = this.makeGrants(link.grants || [], { site, novelSelf: sale.novel, novel, what: sale.what, id: grantId, saleId: sale.id });
        await this.links.addGrants(link.id, grants, paid);
        if (novel) await this.links.keepGranted(novel, grants, this.catalogs.get(site.origin));
      }
      if (link) result.link = link.id;
    }
    sale = await this.store.update(`sale:${sale.id}`, (s) => (s ? { ...s, granted: true, link: result.link || s.link, gift: result.gift || s.gift, result: { ...(s.result || {}), ...result } } : undefined));
    if (sale.flow) await this.store.update(`flow:${sale.flow}`, (f) => (f ? { ...f, stage: 'paid', result: { ...sale.result } } : undefined));
    return sale;
  }

  async fail(saleId, reason) {
    return this.store.update(`sale:${saleId}`, (s) => (s && s.status === 'pending' ? { ...s, status: 'failed', failure: String(reason || '').slice(0, 200), began: undefined } : undefined));
  }

  // Refund or chargeback (§8): the purchase's entries leave the private copy. A refunded gift stops
  // working, and if it was already redeemed, what it gave is taken back too.
  async refund(saleId, { reason = 'refund' } = {}) {
    const sale = await this.store.update(`sale:${saleId}`, (s) => (s && s.status === 'paid' ? { ...s, status: 'refunded', refunded_at: iso(this.now()), refund_reason: String(reason).slice(0, 200) } : undefined));
    if (!sale || sale.status !== 'refunded') return sale;
    const takeBack = (holder) => {
      let changed = false;
      const grants = (holder.grants || []).map((g) => {
        if (g.status === 'active' && (g.sale === sale.id || (sale.gift && g.gift === sale.gift))) {
          changed = true;
          return { ...g, status: 'refunded' };
        }
        return g;
      });
      const paid = (holder.paid || []).filter((p) => p.id !== sale.id);
      if (!changed && paid.length === (holder.paid || []).length) return undefined;
      return { ...holder, grants, paid, updated: iso(this.now()) };
    };
    if (sale.link) {
      const link = await this.links.live(await this.links.get(sale.link));
      if (link) await this.store.update(`link:${link.id}`, (l) => (l ? takeBack(l) : undefined));
    }
    if (sale.reader) await this.accounts.updateReader(sale.reader, takeBack);
    if (sale.gift) {
      const gift = await this.store.update(`gift:${sale.gift}`, (g) => (g ? { ...g, status: 'refunded' } : undefined));
      if (gift && gift.redeemed && gift.redeemed.link) {
        const link = await this.links.live(await this.links.get(gift.redeemed.link));
        if (link) await this.store.update(`link:${link.id}`, (l) => (l ? takeBack(l) : undefined));
      }
    }
    return sale;
  }

  unsealRecovery(result) {
    return result && result.recovery_enc ? unseal(this.hostSecret, 'recovery', result.recovery_enc) : null;
  }
}
