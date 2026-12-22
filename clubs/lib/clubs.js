'use strict';
// Clubs (spec 8-discovery.md §10): shared lists of novels that anyone can start and join with a
// six-digit code, a link or a QR code. What a club shows is always read from the novels themselves.
const crypto = require('crypto');
const { Index, listParams } = require('../../tools/lib/directory');
const { ClubError, sameWork } = require('./read-novel');

const ADDING = ['anyone', 'checked', 'owner'];
const MAX_NOVELS = 500; // in one club; the main club holds more
const MAX_MAIN = 5000;
const IN_CATALOG = 1000;
const FRESH_MS = 3600e3; // a novel is read again when it's older than this and someone looks
const LOST_MS = 7 * 86400e3; // not reachable for this long: left out until it answers again

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// What people type or paste: "482 913", "482-913".
const cleanCode = (v) => { const d = String(v ?? '').replace(/[\s.-]+/g, ''); return /^\d{6}$/.test(d) ? d : null; };

function createClubs({ store, reader, main = null, now = () => new Date(), randomInt = crypto.randomInt }) {
  const iso = () => now().toISOString();
  const isMain = (code) => Boolean(main && code === main.code);

  async function get(given) {
    const code = cleanCode(given);
    let club = code && (await store.club(code));
    if (!club && code && isMain(code)) {
      await store.createClub({ code, name: main.name, about: main.about, adding: 'anyone', owner: sha(main.ownerKey), created: iso(), changed: iso() });
      club = await store.club(code);
    }
    if (!club) throw new ClubError(404, 'no-club', 'No club has that code.');
    return club;
  }

  function owns(club, key) {
    if (!key) return false;
    const expected = isMain(club.code) ? sha(main.ownerKey) : club.owner;
    return crypto.timingSafeEqual(Buffer.from(sha(key)), Buffer.from(expected));
  }
  async function owned(code, key) {
    const club = await get(code);
    if (!owns(club, key)) throw new ClubError(403, 'not-owner', 'Only the person who started this club can do that.');
    return club;
  }

  // Apps never go back to an older list, so `changed` always moves forward.
  async function touch(code) {
    const club = await store.club(code);
    if (club) await store.updateClub(code, { changed: new Date(Math.max(now().getTime(), Date.parse(club.changed) + 1)).toISOString() });
  }

  const settings = ({ name, about, adding }) => {
    const out = {};
    if (name !== undefined) { out.name = line(name, 60); if (!out.name) throw new ClubError(400, 'no-name', 'Give your club a name.'); }
    if (about !== undefined) out.about = line(about, 300);
    if (adding !== undefined) { if (!ADDING.includes(adding)) throw new ClubError(400, 'bad-request', 'Unknown choice for who can add novels.'); out.adding = adding; }
    return out;
  };

  async function create(input) {
    const s = { about: '', adding: 'anyone', ...settings({ ...input, name: input.name ?? '' }) };
    const key = crypto.randomBytes(24).toString('base64url');
    for (let tries = 0; tries < 20; tries++) {
      const code = String(randomInt(100000, 1000000));
      if (isMain(code)) continue;
      const club = { code, name: s.name, about: s.about, adding: s.adding, owner: sha(key), created: iso(), changed: iso() };
      if (await store.createClub(club)) return { club, key };
    }
    throw new ClubError(503, 'busy', 'No free code was found. Please try again.');
  }

  async function change(code, key, input) {
    const club = await owned(code, key);
    const s = settings(input);
    if (Object.keys(s).length) await store.updateClub(club.code, s);
    await touch(club.code);
    return store.club(club.code);
  }

  async function close(code, key) {
    const club = await owned(code, key);
    if (isMain(club.code)) throw new ClubError(403, 'main-club', 'This club can’t be closed.');
    await store.deleteClub(club.code);
  }

  const row = (n) => ({ address: n.address, id: n.id, key: n.key, print: n.print, item: n.item, checked: iso(), seen: iso() });

  // Reads the novel again and passes on what changed to every club that lists it.
  async function refresh(address) {
    const before = await store.novel(address);
    if (!before) return;
    const clubs = await store.clubsWith(address);
    const tell = async () => { for (const c of clubs) await touch(c); };
    try {
      const n = await reader.read(address);
      // A novel that was signed must stay signed by the same author: whoever takes over an address can't take its place.
      if (before.key && n.key !== before.key) return store.failed(address);
      const back = now() - Date.parse(before.seen) > LOST_MS;
      await store.saveNovel(row(n));
      if (back || JSON.stringify(n.item) !== JSON.stringify(before.item)) await tell();
    } catch (err) {
      if (err.extra && err.extra.drop) { await store.dropNovel(address); return tell(); }
      if (err.code === 'moved' && err.extra.moved_to && before.key) {
        const next = await reader.read(err.extra.moved_to).catch(() => null);
        if (next && next.key === before.key && next.id === before.id) {
          await store.saveNovel(row(next));
          for (const c of clubs) { const l = await store.listing(c, address); if (l) await store.setListing(c, next.address, l.state, l.added, l.why); }
          await store.dropNovel(address);
          return tell();
        }
      }
      await store.failed(address);
    }
  }

  async function refreshStale({ code = null, limit = 5, olderThan = FRESH_MS } = {}) {
    const addresses = await store.stale(new Date(now().getTime() - olderThan).toISOString(), limit, code);
    await Promise.all(addresses.map(refresh));
    return addresses.length;
  }

  // Is this novel in the list already, under another address?
  //   same    the author's own novel, moved or published again (same id or same work, same signing key)
  //   forged  somebody else's file claiming a listed novel's id
  //   why     a person has to look: the same title and name, or the same first chapter, by another author
  function duplicate(n, listed) {
    const byId = n.id && listed.find((l) => l.id === n.id);
    if (byId) return n.key && byId.key === n.key ? { same: true, of: byId } : { forged: true, of: byId };
    const work = listed.find((l) => sameWork(l.item, n.item));
    if (work && n.key && work.key === n.key) return { same: true, of: work };
    if (work) return { why: 'same-title', of: work };
    const text = n.print && listed.find((l) => l.print === n.print && !(n.key && l.key === n.key));
    return text ? { why: 'same-text', of: text } : null;
  }

  async function add(code, address, key) {
    const club = await get(code);
    const owner = owns(club, key);
    if (club.adding === 'owner' && !owner) throw new ClubError(403, 'owner-only', 'Only the person who started this club adds novels to it.');
    const n = await reader.find(address);
    if (isMain(club.code)) {
      if (!n.key) throw new ClubError(422, 'not-signed', 'Only novels with the author’s seal can be listed here.');
      if (n.practice) throw new ClubError(422, 'practice', 'This is a practice novel, so it can’t be listed here.');
      if (!n.item.rating) throw new ClubError(422, 'no-rating', 'Choose an age rating first, so readers know who it’s for.');
      if (!n.item.chapters) throw new ClubError(422, 'no-chapters', 'Release a chapter first.');
    }
    const already = await store.listing(club.code, n.address);
    if (already && already.state === 'removed' && !owner) throw new ClubError(403, 'removed', 'This club’s owner has taken this novel off the list.');
    let why = already ? already.why : club.adding === 'checked' ? 'new' : null;
    if (!already) {
      const listed = await store.listed(club.code, MAX_MAIN + 1);
      const twin = duplicate(n, listed);
      if (twin && twin.same) await store.removeListing(club.code, twin.of.address); // the author's own: the newest address counts
      else if (twin && twin.forged) throw new ClubError(409, 'already-listed', 'This novel is already in the club, from its author’s own address.');
      else if (twin) why = twin.why;
      else if (listed.length >= (isMain(club.code) ? MAX_MAIN : MAX_NOVELS)) throw new ClubError(409, 'full', 'This club is full.');
    }
    const before = await store.novel(n.address);
    if (before && before.key && before.key !== n.key) throw new ClubError(409, 'author-changed', 'This address used to belong to another author, so it needs checking first.');
    await store.saveNovel(row(n));
    const state = owner ? 'listed' : already ? already.state : why ? 'waiting' : 'listed';
    if (!already || already.state !== state) await store.setListing(club.code, n.address, state, iso(), state === 'waiting' ? why : null);
    for (const c of new Set([club.code, ...(await store.clubsWith(n.address))])) await touch(c);
    return { state, why: state === 'waiting' ? why : null, already: Boolean(already), item: n.item };
  }

  // The owner's decisions: keep a waiting or reported novel, or take one off the list.
  async function decide(code, key, address, keep) {
    const club = await owned(code, key);
    if (!(await store.listing(club.code, address))) throw new ClubError(404, 'not-listed', 'That novel isn’t in this club.');
    await store.setListing(club.code, address, keep ? 'listed' : 'removed', iso());
    await touch(club.code);
  }

  async function report(code, address) {
    const club = await get(code);
    if (await store.listing(club.code, address)) await store.report(club.code, address);
  }

  async function overview(code, key) {
    const club = await owned(code, key);
    const rows = await store.listed(club.code, MAX_MAIN);
    // For a possible copy, the owner sees the novel it looks like, side by side.
    const like = (r) => { const t = r.why && r.why !== 'new' && duplicate(r, rows.filter((x) => x.address !== r.address && x.state === 'listed')); return t ? { like: t.of.item } : {}; };
    const pick = (test) => rows.filter(test).map((r) => ({ ...r.item, state: r.state, why: r.why, reports: r.reports, ...(r.state === 'waiting' ? like(r) : {}) }));
    return { waiting: pick((r) => r.state === 'waiting'), reported: pick((r) => r.state === 'listed' && r.reports > 0), removed: pick((r) => r.state === 'removed') };
  }

  // The club's list as a searchable index, kept until something changes.
  const kept = new Map();
  async function index(club) {
    const k = kept.get(club.code);
    if (k && k.changed === club.changed && now() - k.at < 60e3) return k.index;
    const lost = new Date(now().getTime() - LOST_MS).toISOString();
    const idx = new Index();
    for (const r of await store.listed(club.code, MAX_MAIN)) if (r.state === 'listed' && r.seen > lost) idx.add(r.item);
    if (kept.size > 200) kept.clear();
    kept.set(club.code, { changed: club.changed, at: now(), index: idx });
    return idx;
  }

  async function catalog(club) {
    const idx = await index(club);
    const items = idx.items.map(({ _text, ...item }) => item);
    return { updated: club.changed, total: items.length, items: items.slice(0, IN_CATALOG) };
  }

  async function search(club, params) { return (await index(club)).search(params); }

  async function list(club, name, params = {}) {
    const p = listParams(name, { now: iso() });
    if (!p) throw new ClubError(404, 'no-list', 'There’s no list with that name.');
    // "Popular" and "rising" need real counts, which a club doesn't have (9.3): better empty than made up.
    if (name === 'popular' || name === 'rising') return { total: 0, items: [] };
    return (await index(club)).search({ ...p, ...params });
  }

  return { get, owns, create, change, close, add, decide, report, overview, catalog, search, list, index, refresh, refreshStale, tidy: () => store.tidy(), hit: (k, s) => store.hit(k, s) };
}

module.exports = { createClubs, cleanCode, ADDING };
