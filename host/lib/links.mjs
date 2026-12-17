// Personal links and private copies (monetization §6, §8, §9).
//
// A personal link is https://<site>/r/<secret>/novel.json: one per reader per novel (6.5). The
// secret is 192 random bits (6.4). The host keeps a hash of it (to find the link) and an encrypted
// copy (to give the same link back on Restore and when joining purchases, 7.4 and 7.6).
//
// Under the link:
//   novel.json           the reader's private copy: an overlay listing only the locked entries they
//                        may open, with their `content` links and paid audio (6.1-6.2)
//   <entry id>.md        the locked chapter text, with this reader's tracing marks (9.2)
//   audio/<file>         paid narration
//   images/<file>        pictures used by locked chapters the reader may open (text 5.6)
//
// A revoked link answers 410 (9.1). A link merged into another (7.4) answers 301 to it.
//
// Records:
//   link:<id>                         the link, with its grants (what it opens) and paid purchases
//   lsec:<secret hash>                -> link id
//   lacct:<site>:<novel>:<account>    -> the account's link for that novel
//   lrec:<recovery code hash>         -> link id
import { randomSecret, sha256, seal, unseal, newRecoveryCode, normalizeRecoveryCode, hmac } from './secure.mjs';
import { accessibleEntries, supporterLevel, waitNext, grantActive } from './access.mjs';
import { iso } from './durations.mjs';
import { siteKey } from './accounts.mjs';

import tracing from '../../tools/lib/tracing.js';

const LINK_PATH = /^\/r\/([A-Za-z0-9_-]{22,64})\/(.*)$/;
export const novelKey = (self) => sha256(self).slice(0, 16);
const acctKey = (siteOrigin, novelSelf, account) => `lacct:${siteKey({ origin: siteOrigin })}:${novelKey(novelSelf)}:${account}`;

const addUnique = (list, items) => {
  const ids = new Set(list.map((x) => x.id));
  return [...list, ...items.filter((x) => !ids.has(x.id))];
};

export class Links {
  constructor({ store, now, hostSecret }) {
    this.store = store;
    this.now = now;
    this.hostSecret = hostSecret;
  }

  async get(id) {
    return typeof id === 'string' && /^ln_[A-Za-z0-9_-]+$/.test(id) ? this.store.get(`link:${id}`) : null;
  }

  async bySecret(site, secret) {
    const id = await this.store.get(`lsec:${sha256(secret)}`);
    const link = id ? await this.get(id) : null;
    return link && link.site === site.origin ? link : null;
  }

  secretOf(link) {
    return unseal(this.hostSecret, 'personal-link', link.secret_enc);
  }

  url(site, link) {
    return `${site.origin}/r/${this.secretOf(link)}/novel.json`;
  }

  // The link an app sent back ("private" at the token address, 7.4), if it is one of ours.
  async fromAddress(site, address) {
    let u;
    try {
      u = new URL(address);
    } catch {
      return null;
    }
    if (u.origin !== site.origin) return null;
    const m = LINK_PATH.exec(u.pathname);
    if (!m || m[2] !== 'novel.json') return null;
    return this.bySecret(site, m[1]);
  }

  // Follow merges to the link that holds the purchases now.
  async live(link) {
    let l = link;
    for (let i = 0; l && l.status === 'merged' && i < 20; i++) l = await this.get(l.merged_into);
    return l;
  }

  // A new link. Anonymous links get a recovery code (7.6), returned once and never stored as text.
  async create(site, novel, { account = null, recoveryHashes = [], grants = [], paid = [], history = [] } = {}) {
    const secret = randomSecret(24);
    const link = {
      id: `ln_${randomSecret(12)}`,
      site: site.origin,
      novel: novel.self,
      secret_hash: sha256(secret),
      secret_enc: seal(this.hostSecret, 'personal-link', secret),
      account,
      status: 'active',
      created: iso(this.now()),
      updated: iso(this.now()),
      recovery_hashes: [...recoveryHashes],
      grants,
      paid,
      history, // earlier links whose purchases this one took over (merged or replaced)
    };
    let recovery = null;
    if (!account && !recoveryHashes.length) {
      recovery = newRecoveryCode();
      link.recovery_hashes.push(sha256(normalizeRecoveryCode(recovery)));
    }
    await this.store.put(`link:${link.id}`, link);
    await this.store.put(`lsec:${link.secret_hash}`, link.id);
    for (const h of link.recovery_hashes) await this.store.put(`lrec:${h}`, link.id);
    if (account) await this.store.put(acctKey(site.origin, novel.self, account), link.id);
    return { link, recovery };
  }

  // The account's link for this novel (possibly revoked).
  async accountLink(site, novel, accountId) {
    const id = await this.store.get(acctKey(site.origin, novel.self, accountId));
    return id ? this.get(id) : null;
  }

  // The account's working link for a novel: its current one, a replacement for a revoked one that
  // may be restored, or a new one. Returns { link, refused } (refused: revoked for good).
  async linkForAccount(site, novel, accountId, { create = true } = {}) {
    const cur = await this.live(await this.accountLink(site, novel, accountId));
    if (cur && cur.status === 'active') return { link: cur };
    if (cur && cur.status === 'revoked') {
      if (!(cur.revoked && cur.revoked.restorable)) return { refused: true, link: null };
      return { link: await this.replace(site, cur) };
    }
    return create ? this.create(site, novel, { account: accountId }) : { link: null };
  }

  async addGrants(linkId, grants, paid = []) {
    return this.store.update(`link:${linkId}`, (l) => {
      if (!l) return undefined;
      l.grants = addUnique(l.grants || [], grants);
      l.paid = addUnique(l.paid || [], paid);
      l.updated = iso(this.now());
      return l;
    });
  }

  // Join one link's purchases into another (7.4). The old link then redirects to the new one, so
  // devices still using it keep working.
  async mergeInto(site, from, into) {
    if (from.id === into.id) return into;
    const merged = await this.store.update(`link:${into.id}`, (l) => {
      if (!l) return undefined;
      l.grants = addUnique(l.grants || [], from.grants || []);
      l.paid = addUnique(l.paid || [], from.paid || []);
      l.recovery_hashes = [...new Set([...(l.recovery_hashes || []), ...(from.recovery_hashes || [])])];
      l.history = [...new Set([...(l.history || []), from.id, ...(from.history || [])])];
      if (!l.account && from.account) l.account = from.account;
      l.updated = iso(this.now());
      return l;
    });
    await this.store.update(`link:${from.id}`, (l) => (l ? { ...l, status: 'merged', merged_into: into.id, grants: [], paid: [], recovery_hashes: [], updated: iso(this.now()) } : undefined));
    for (const h of from.recovery_hashes || []) await this.store.put(`lrec:${h}`, into.id);
    if (merged && merged.account) await this.store.put(acctKey(site.origin, into.novel, merged.account), into.id);
    return merged;
  }

  // A fresh link for a revoked one (Restore after a leak, identity 5.3): same purchases, new secret.
  // The old link keeps answering 410.
  async replace(site, old) {
    const { link } = await this.create(site, { self: old.novel }, {
      account: old.account,
      recoveryHashes: old.recovery_hashes || [],
      grants: old.grants || [],
      paid: old.paid || [],
      history: [...(old.history || []), old.id],
    });
    await this.store.update(`link:${old.id}`, (l) => (l ? { ...l, replaced_by: link.id, grants: [], paid: [], recovery_hashes: [] } : undefined));
    return link;
  }

  async revoke(link, { reason = 'revoked', restorable = true } = {}) {
    return this.store.update(`link:${link.id}`, (l) =>
      l ? { ...l, status: 'revoked', revoked: { at: iso(this.now()), reason: String(reason).slice(0, 200), restorable: Boolean(restorable) }, updated: iso(this.now()) } : undefined,
    );
  }

  async findByRecovery(site, novel, code) {
    const id = await this.store.get(`lrec:${sha256(normalizeRecoveryCode(code))}`);
    const l = await this.live(id ? await this.get(id) : null);
    return l && l.site === site.origin && l.novel === novel.self ? l : null;
  }

  // ---------- what a link opens ----------

  // The grants that count for this link: its own, plus author-wide memberships of its account.
  grantsFor(novel, link, reader, catalog) {
    const own = link.grants || [];
    if (!reader || !(reader.grants || []).length) return own;
    const authors = new Set(catalog.authorOffers(novel).map((o) => o.author));
    return [...own, ...reader.grants.filter((g) => g.author && authors.has(g.author))];
  }

  // A reader's standing (monetization §5): for the private copy's "reader" part and for comments.
  readerInfo(site, novel, link, reader, catalog) {
    const now = this.now();
    const grants = this.grantsFor(novel, link, reader, catalog);
    const paid = [...(link.paid || []), ...((reader && reader.paid) || [])];
    const level = supporterLevel(site.levels, { paid, grants, now });
    const info = {};
    if (level && level.level !== undefined) {
      info.level = level.level;
      if (level.label) info.label = level.label;
    }
    if (level && level.since) info.since = level.since;
    const offerIds = new Set((novel.data.offers || []).map((o) => o.id));
    const sub = grants
      .filter((g) => g.kind === 'offer' && g.offer.type === 'subscription' && offerIds.has(g.offer.id) && grantActive(g, now, novel))
      .sort((a, b) => Date.parse(b.until) - Date.parse(a.until))[0];
    if (sub) info.subscription = { offer: sub.offer.id, until: sub.until };
    if (link.account) {
      for (const o of (novel.data.offers || []).filter((x) => x.type === 'wait')) {
        const next = waitNext(grants, o, now);
        if (next && (!info.wait_until || next < Date.parse(info.wait_until))) info.wait_until = iso(next);
      }
    }
    return info;
  }

  // The private copy (6.1-6.2): only the entries this reader may open beyond the public copy.
  privateCopy(site, novel, link, secret, reader, catalog) {
    const now = this.now();
    const access = accessibleEntries(novel, this.grantsFor(novel, link, reader, catalog), now);
    const entries = [];
    for (const e of novel.entries) {
      const a = access.get(e.id);
      if (!a || !a.includes.has('text') || !catalog.hasLockedText(novel, e.id)) continue;
      const out = structuredClone(e);
      out.content = `${e.id}.md`;
      delete out.content_hash; // each reader's copy differs (tracing marks), so there is no shared fingerprint
      const narration = out.extras && out.extras.narration;
      if (narration && narration.access === 'locked') {
        const audio = a.includes.has('audio') && catalog.lockedAudio(novel, e.id);
        if (audio) narration.url = `audio/${audio.name}`;
      }
      entries.push(out);
    }
    const copy = { spec: '1.0', kind: novel.data.kind };
    if (novel.data.id) copy.id = novel.data.id;
    Object.assign(copy, { self: `${site.origin}/r/${secret}/novel.json`, public: novel.self, private: true });
    const info = this.readerInfo(site, novel, link, reader, catalog);
    if (Object.keys(info).length) copy.reader = info;
    const updated = Math.max(Date.parse(novel.data.updated || 0) || 0, Date.parse(link.updated) || 0);
    if (updated) copy.updated = iso(updated);
    copy.entries = entries;
    return { copy, access };
  }

  // The locked text for this reader, with their tracing marks (identity 5.2). The marks come from
  // the host's secret and the link (its secret's hash), so nobody else can predict or forge them.
  chapterText(novel, link, entryId, catalog) {
    const text = catalog.lockedText(novel, entryId);
    if (text === null) return null;
    if (!novel.settings.tracing) return text;
    return tracing.mark(text, { secret: this.traceSecret(novel), reader: link.secret_hash, chapter: entryId, pairs: novel.settings.tracing.pairs });
  }

  traceSecret(novel) {
    return hmac(this.hostSecret, `tracing:${novel.self}`);
  }

  // Which personal link did a leaked text come from? (identity 5.3, step 1)
  async trace(novel, entryId, leaked, catalog) {
    const original = catalog.lockedText(novel, entryId);
    if (original === null) return null;
    const links = (await this.store.list('link:')).map((r) => r.value).filter((l) => l.novel === novel.self);
    const result = tracing.identify(leaked, { secret: this.traceSecret(novel), original, chapter: entryId, candidates: links.map((l) => l.secret_hash), pairs: novel.settings.tracing ? novel.settings.tracing.pairs : [] });
    const byHash = new Map(links.map((l) => [l.secret_hash, l]));
    const show = (h) => {
      const l = byHash.get(h);
      return { link: l.id, status: l.status, account: l.account };
    };
    return {
      link: result.reader ? show(result.reader).link : null,
      observed: result.observed,
      spots: result.spotsInOriginal,
      ranking: result.ranking.slice(0, 5).map((r) => ({ ...show(r.reader), matches: r.matches, observed: r.observed, score: r.score, chance: r.chance })),
    };
  }

  // Leak warning (9.1): how many different network addresses fetched this link today. Only a keyed
  // hash of each address is kept, for two days. Over the threshold, the link is flagged for the author.
  async noteFetch(link, ip, threshold) {
    const day = iso(this.now()).slice(0, 10);
    const tag = hmac(this.hostSecret, `${day}:${ip}`).slice(0, 12);
    const seen = await this.store.update(`seen:${link.id}:${day}`, (s) => {
      const list = (s && s.a) || [];
      if (list.includes(tag) || list.length > threshold * 4) return undefined;
      return { a: [...list, tag] };
    }, { ttlMs: 2 * 24 * 3600 * 1000 });
    const n = seen ? seen.a.length : 0;
    if (n > threshold && !(link.suspected && link.suspected.day === day)) {
      await this.store.update(`link:${link.id}`, (l) => (l ? { ...l, suspected: { day, addresses: n } } : undefined));
    }
  }

  static parsePath(urlPath) {
    const m = LINK_PATH.exec(urlPath);
    return m ? { secret: m[1], rest: m[2] } : null;
  }
}
