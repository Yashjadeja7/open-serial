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
//   <entry id>.pictures.json  a comic's picture list for that chapter (a draft: spec/drafts.md D10)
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
//
// Owned chapters the author deletes (monetization 6.9): the author app replaces the private folder
// on each publish, so a deleted chapter's text goes from there too. To keep the promise of §8, the
// host keeps its own copy of each locked chapter that someone owns, as the public copy last listed
// it, and lists it in its owners' private copies marked "removed" once the public copy drops it:
//   kept:<novel key>                  { entries: { <entry id>: { entry, hash, kept, pictures? } } }
//   ktext:<novel key>:<entry id>      { hash, text, list? }
// A comic's picture list is kept with the text: `pictures` is { size } then, and `list` the list itself. The picture
// files are kept beside the records (kept-pictures.mjs).
import { randomSecret, sha256, seal, unseal, newRecoveryCode, normalizeRecoveryCode, hmac } from './secure.mjs';
import { accessibleEntries, supporterLevel, waitNext, grantActive, ownsEntries, recordedEntries } from './access.mjs';
import { iso } from './durations.mjs';
import { siteKey } from './accounts.mjs';

import tracing from '../../tools/lib/tracing.js';

const LINK_PATH = /^\/r\/([A-Za-z0-9_-]{22,64})\/(.*)$/;
export const novelKey = (self) => sha256(self).slice(0, 16);
const acctKey = (siteOrigin, novelSelf, account) => `lacct:${siteKey({ origin: siteOrigin })}:${novelKey(novelSelf)}:${account}`;

// An entry as kept for its owners: its public fields as they are now (6.9).
const keptEntry = (e) => {
  const out = structuredClone(e);
  delete out.content;
  delete out.content_hash;
  delete out.pictures;
  return out;
};

const addUnique = (list, items) => {
  const ids = new Set(list.map((x) => x.id));
  return [...list, ...items.filter((x) => !ids.has(x.id))];
};

export class Links {
  constructor({ store, now, hostSecret, pictures = null }) {
    this.pictures = pictures; // copies of the pictures in chapters somebody owns (kept-pictures.mjs)
    this.store = store;
    this.now = now;
    this.hostSecret = hostSecret;
    this.keptMemo = new Map(); // what this process already knows is kept, so most fetches skip the store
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

  // A fresh link for a revoked one (Restore after a leak, monetization 9.1): same purchases, new secret.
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

  // The private copy (6.1-6.2): only the entries this reader may open beyond the public copy, and
  // owned entries the author removed (6.9). Returns { copy, access }: access maps each entry id the
  // reader may open to { owned, includes, grants, removed? }.
  async privateCopy(site, novel, link, secret, reader, catalog) {
    const now = this.now();
    const grants = this.grantsFor(novel, link, reader, catalog);
    const access = accessibleEntries(novel, grants, now);
    await this.recordCovered(link, access);
    await this.keepOwned(novel, [...access].filter(([, a]) => a.owned).map(([id]) => id), catalog);
    const entries = [];
    // Everything else about a chapter is in the public copy (6.1), so a book of 3,000 chapters stays small.
    const add = (e, a, removed) => {
      const { extras, content_hash: _, content: __, pictures: ___, ...rest } = structuredClone(e); // each reader's text differs (tracing marks), so there is no shared fingerprint
      const out = removed ? { ...rest, removed: true } : { id: e.id, access: e.access };
      if (a.owned) out.owned = true;
      out.content = `${e.id}.md`;
      const pictures = removed ? a.pictures : catalog.lockedList(novel, e.id);
      if (pictures) out.pictures = { url: `${e.id}.pictures.json`, ...(pictures.size ? { size: pictures.size } : {}) };
      const audio = extras && extras.narration && extras.narration.access === 'locked' && a.includes.has('audio') && catalog.lockedAudio(novel, e.id);
      if (audio) out.extras = { narration: { ...extras.narration, url: `audio/${audio.name}` } };
      entries.push(out);
    };
    for (const e of novel.entries) {
      const a = access.get(e.id);
      if (a && a.includes.has('text') && catalog.hasLockedText(novel, e.id)) add(e, a);
    }
    const removed = [...(await this.removedOwned(novel, grants, now))].sort(([, x], [, y]) => (x.entry.number ?? Infinity) - (y.entry.number ?? Infinity));
    for (const [id, a] of removed) {
      access.set(id, a);
      add(a.entry, a, true);
    }
    const copy = { spec: '1.0', kind: novel.data.kind };
    if (novel.data.id) copy.id = novel.data.id;
    Object.assign(copy, { self: `${site.origin}/r/${secret}/novel.json`, public: novel.self, private: true });
    const info = this.readerInfo(site, novel, link, reader, catalog);
    // Paid back, and not open to them in another way: apps take these off the device, and nothing else they own.
    const undone = grants.filter((g) => g.status === 'refunded' && ownsEntries(g));
    const owned = [...accessibleEntries(novel, undone.map((g) => ({ ...g, status: 'active' })), now)].filter(([, a]) => a.owned).map(([id]) => id);
    const refunded = [...new Set([...owned, ...undone.flatMap(recordedEntries)])].filter((id) => !access.has(id));
    if (refunded.length) info.refunded = refunded;
    if (Object.keys(info).length) copy.reader = info;
    const updated = Math.max(Date.parse(novel.data.updated || 0) || 0, Date.parse(link.updated) || 0);
    if (updated) copy.updated = iso(updated);
    copy.entries = entries;
    return { copy, access };
  }

  // ---------- owned entries: covered, kept, removed (monetization 2.1.3a, 6.9) ----------

  // Bundles and books remember the entries they covered, so those stay owned when the author moves
  // them out of the bundle's volume or deletes them. Entries that came into scope after the purchase
  // are added here, when the reader's private copy is made (rarely more than one write per chapter).
  async recordCovered(link, access) {
    const add = new Map();
    for (const g of link.grants || []) {
      if (g.kind !== 'offer' || !ownsEntries(g) || g.status !== 'active') continue;
      const have = new Set(g.entries || []);
      const more = [...access].filter(([id, a]) => a.grants.includes(g.id) && !have.has(id)).map(([id]) => id);
      if (more.length) add.set(g.id, more);
    }
    if (!add.size) return;
    await this.store.update(`link:${link.id}`, (l) => {
      if (!l) return undefined;
      let changed = false;
      l.grants = (l.grants || []).map((g) => {
        const have = new Set(g.entries || []);
        const more = (add.get(g.id) || []).filter((id) => !have.has(id));
        if (!more.length) return g;
        changed = true;
        return { ...g, entries: [...(g.entries || []), ...more] };
      });
      return changed ? l : undefined;
    });
  }

  // Keep a copy of these owned locked entries (fields and text), if it changed since last kept.
  async keepOwned(novel, ids, catalog) {
    const nk = novelKey(novel.self);
    const fresh = [];
    for (const id of ids) {
      const e = novel.byId.get(id);
      const text = e && e.access === 'locked' ? catalog.lockedTextInfo(novel, id) : null;
      if (!text) continue;
      const l = catalog.lockedList(novel, id);
      this.keepPictures(novel, id, text, l, catalog);
      const t = l ? { text: text.text, hash: `${text.hash}+${l.hash}`, list: l.list, pictures: { size: l.size } } : text;
      const entry = keptEntry(e);
      const sig = `${t.hash}:${sha256(JSON.stringify(entry))}`;
      if (this.keptMemo.get(`${nk}:${id}`) !== sig) fresh.push({ id, entry, t, sig });
    }
    if (!fresh.length) return;
    const index = await this.store.get(`kept:${nk}`);
    const known = (index && index.entries) || {};
    const changed = fresh.filter((f) => !known[f.id] || known[f.id].hash !== f.t.hash || JSON.stringify(known[f.id].entry) !== JSON.stringify(f.entry));
    for (const f of changed) if (!known[f.id] || known[f.id].hash !== f.t.hash) await this.store.put(`ktext:${nk}:${f.id}`, { hash: f.t.hash, text: f.t.text, ...(f.t.list ? { list: f.t.list } : {}) });
    if (changed.length) {
      await this.store.update(`kept:${nk}`, (cur) => {
        const out = cur && cur.entries ? cur : { entries: {} };
        for (const f of changed) out.entries[f.id] = { entry: f.entry, hash: f.t.hash, kept: iso(this.now()), ...(f.t.list ? { pictures: f.t.pictures } : {}) };
        return out;
      });
    }
    if (this.keptMemo.size > 50000) this.keptMemo.clear();
    for (const f of fresh) this.keptMemo.set(`${nk}:${f.id}`, f.sig);
  }

  // Keep what new grants make the reader's own, right when they are given (a reader may not fetch
  // the private copy before the author deletes a chapter).
  async keepGranted(novel, grants, catalog) {
    if (!catalog || !grants.some(ownsEntries)) return;
    const access = accessibleEntries(novel, grants, this.now());
    await this.keepOwned(novel, [...access].filter(([, a]) => a.owned).map(([id]) => id), catalog);
  }

  keepPictures(novel, id, text, list, catalog) {
    const urls = this.pictures && this.pictures.dir ? catalog.lockedPictures(novel, id) : null;
    if (!urls || !urls.size) return;
    this.pictures.keep(novelKey(novel.self), id, { from: novel.settings.pictures, urls, version: list ? `${text.hash}+${list.hash}+${list.size}` : text.hash });
  }

  keptPicture(novel, entryId, url) {
    return this.pictures ? this.pictures.find(novelKey(novel.self), entryId, url) : null;
  }

  // Owned entries the public copy no longer lists, that the host kept: Map(id -> access, with the
  // entry as last listed). Borrowed entries (subscriptions, passes, waiting) are not kept.
  async removedOwned(novel, grants, now) {
    const want = new Map();
    for (const g of grants) {
      if (!ownsEntries(g) || !grantActive(g, now, novel)) continue;
      for (const id of recordedEntries(g)) if (!novel.byId.has(id)) want.set(id, [...(want.get(id) || []), g]);
    }
    if (!want.size) return new Map();
    const index = await this.store.get(`kept:${novelKey(novel.self)}`);
    const out = new Map();
    for (const [id, gs] of want) {
      const k = index && index.entries && index.entries[id];
      if (!k) continue;
      const includes = new Set(gs.flatMap((g) => (g.kind === 'entry' ? g.includes : g.offer.includes) || ['text']));
      out.set(id, { owned: true, removed: true, entry: k.entry, pictures: k.pictures, includes, grants: gs.map((g) => g.id) });
    }
    return out;
  }

  async keptText(novel, entryId) {
    const k = await this.store.get(`ktext:${novelKey(novel.self)}:${entryId}`);
    return k ? k.text : null;
  }

  // The text of an entry this reader may open (`a`, from the access map): from the private folder,
  // or the host's kept copy for a removed one.
  async textFor(novel, entryId, a, catalog) {
    return a && a.removed ? this.keptText(novel, entryId) : catalog.lockedText(novel, entryId);
  }

  // The picture list of a comic chapter this reader may open, or null. The same for every reader: only text has
  // tracing marks.
  async listFor(novel, entryId, a, catalog) {
    if (!a || !a.removed) return (catalog.lockedList(novel, entryId) || { list: null }).list;
    const k = a.pictures ? await this.store.get(`ktext:${novelKey(novel.self)}:${entryId}`) : null;
    return (k && k.list) || null;
  }

  // The locked text for this reader, with their tracing marks (monetization 9.2). The marks come from
  // the host's secret and the link (its secret's hash), so nobody else can predict or forge them.
  async chapterText(novel, link, entryId, catalog, a = null) {
    const text = await this.textFor(novel, entryId, a, catalog);
    if (text === null) return null;
    if (!novel.settings.tracing) return text;
    return tracing.mark(text, { secret: this.traceSecret(novel), reader: link.secret_hash, chapter: entryId, pairs: novel.settings.tracing.pairs });
  }

  traceSecret(novel) {
    return hmac(this.hostSecret, `tracing:${novel.self}`);
  }

  // Which personal link did a leaked text come from? (monetization 9.1, step 1)
  async trace(novel, entryId, leaked, catalog) {
    const original = catalog.lockedText(novel, entryId) ?? (await this.keptText(novel, entryId));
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
