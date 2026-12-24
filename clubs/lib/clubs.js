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
const REASONS = ['copied', 'rating', 'illegal', 'broken', 'spam', 'other'];
const REPORTS_KEPT = 50; // per novel and club, the newest ones
const REPORT_DAYS = 365; // what people wrote is deleted after this long
const NEW_SEAL = 'new-seal'; // why a novel waits: another seal than the one it was listed with
const OTHER_SEAL = 'other-seal'; // the same, for one that wasn't in this club before
const SEAL = [NEW_SEAL, OTHER_SEAL];
const BLOCKED = 'everywhere'; // why it was removed: whoever runs the service took it off every club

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
    if (await blocked(address)) return store.failed(address, iso()); // stays off, whatever is there now
    try {
      const n = await reader.read(address);
      // A novel that was sealed must keep its seal: whoever takes over an address can't take its place.
      // But authors lose a seal too, so a person looks at it; it's never dropped without a word.
      if (before.key && n.key !== before.key && !(n.key && (await reader.handover(n, before.key)))) {
        // No seal at all may just be a file that didn't load: that waits a week, like an unreachable site.
        if (!n.key && now() - Date.parse(before.seen) < LOST_MS) return store.failed(address, iso());
        await store.failed(address, iso());
        await store.setNewSeal(address, { key: n.key, item: n.item });
        let moved = false;
        for (const c of clubs) {
          const l = await store.listing(c, address);
          if (l && l.state === 'listed') { await store.setListing(c, address, 'waiting', l.added, NEW_SEAL); moved = true; }
        }
        return moved ? tell() : undefined;
      }
      // The old seal is back, and nobody has accepted another one meanwhile: as it was.
      if (before.key && (await store.newSeal(address))) {
        await store.setNewSeal(address, null);
        for (const c of clubs) {
          const l = await store.listing(c, address);
          if (l && l.state === 'waiting' && l.why === NEW_SEAL) await store.setListing(c, address, 'listed', l.added);
          if (l && l.state === 'waiting' && l.why === OTHER_SEAL) await store.setListing(c, address, 'waiting', l.added, 'new');
        }
        await store.saveNovel(row(n));
        return tell();
      }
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
      await store.failed(address, iso());
    }
  }

  // Taken off every club by whoever runs the service.
  async function blocked(address) {
    const l = main && (await store.listing(main.code, address));
    return Boolean(l && l.state === 'removed' && l.why === BLOCKED);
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
    if (await blocked(n.address)) throw new ClubError(403, 'blocked', 'This novel can’t be listed here.');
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
    const changed = before && before.key && before.key !== n.key && !(n.key && (await reader.handover(n, before.key)));
    if (changed && !owner) {
      // Another seal than the one this address had: a person looks first. What we know stays as it was.
      if (already && (already.state !== 'listed' || !n.key)) return { state: already.state, why: already.why, already: true, item: n.item };
      await store.setNewSeal(n.address, { key: n.key, item: n.item });
      const why = already ? NEW_SEAL : OTHER_SEAL;
      await store.setListing(club.code, n.address, 'waiting', iso(), why);
      await touch(club.code);
      return { state: 'waiting', why, already: Boolean(already), item: n.item };
    }
    if (changed) await takeSeal(club.code, n);
    else await store.saveNovel(row(n));
    const state = owner ? 'listed' : already ? already.state : why ? 'waiting' : 'listed';
    if (!already || already.state !== state) await store.setListing(club.code, n.address, state, iso(), state === 'waiting' ? why : null);
    for (const c of new Set([club.code, ...(await store.clubsWith(n.address))])) await touch(c);
    return { state, why: state === 'waiting' ? why : null, already: Boolean(already), item: n.item };
  }

  // One owner says it's still the same author. That goes for their club only: every other club that lists
  // the novel gets to look for itself, so nobody can wave a new seal through for the others.
  async function takeSeal(code, n) {
    for (const c of await store.clubsWith(n.address)) {
      const l = c !== code && (await store.listing(c, n.address));
      if (l && l.state === 'listed') { await store.setListing(c, n.address, 'waiting', l.added, NEW_SEAL); await touch(c); }
    }
    await store.saveNovel(row(n));
    await store.setNewSeal(n.address, null);
  }

  // The owner's decisions: keep a waiting or reported novel, or take one off the list. Whoever runs the
  // service may take one off every club (everywhere), and answers reports about novels Discover doesn't list.
  async function decide(code, key, address, keep, { everywhere = false } = {}) {
    const club = await owned(code, key);
    const operator = isMain(club.code);
    const listing = await store.listing(club.code, address);
    const box = boxOf(club.code);
    const reported = operator && (await store.reports('')).some((r) => r.address === address);
    if (!listing && !reported) throw new ClubError(404, 'not-listed', 'That novel isn’t in this club.');
    if (keep && !operator && (await blocked(address))) throw new ClubError(403, 'blocked', 'This novel can’t be listed here.');
    if (keep && listing) {
      // "It's still the same author": the seal that is there now becomes the one we know.
      if (SEAL.includes(listing.why)) {
        const n = await reader.read(address);
        if (operator && !n.key) throw new ClubError(422, 'not-signed', 'Only novels with the author’s seal can be listed here.');
        await takeSeal(club.code, n);
      }
      await store.setListing(club.code, address, 'listed', iso());
    } else if (!keep && operator && everywhere) {
      if (!(await store.novel(address))) throw new ClubError(404, 'not-listed', 'That novel isn’t in any club here.');
      for (const c of await store.clubsWith(address)) { await store.setListing(c, address, 'removed', iso(), BLOCKED); await store.clearReports(boxOf(c), address); await touch(c); }
      await store.setListing(club.code, address, 'removed', iso(), BLOCKED);
    } else if (!keep && listing) await store.setListing(club.code, address, 'removed', iso());
    await store.clearReports(box, address);
    await touch(club.code);
  }

  // Reports about the main club go to the same person as reports about the whole service: box ''.
  const boxOf = (code) => (isMain(code) ? '' : code);
  const webLink = (v) => { try { const u = new URL(String(v || '').trim().slice(0, 1000)); return u.protocol === 'https:' ? u.href : null; } catch { return null; } };

  // Somebody says something is wrong with a novel. It reaches the owner of the club it's about (or of
  // every club here that lists it) and always whoever runs the service, who alone sees the contact.
  // first(code): has this person not reported this novel there yet today?
  async function report(address, given, { code = null, first = async () => true } = {}) {
    const text = String(given.note ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, 1000);
    const r = { address, reason: REASONS.includes(given.reason) ? given.reason : 'other', note: text || null, original: webLink(given.original), contact: line(given.contact, 200) || null, at: iso() };
    const club = code && (await get(code));
    const clubs = [];
    for (const c of club ? [club.code] : await store.clubsWith(address)) if (((await store.listing(c, address)) || {}).state === 'listed') clubs.push(c);
    let fresh = false;
    for (const c of clubs) {
      if (!(await first(c))) continue;
      fresh = true;
      await store.report(c, address);
      if (!isMain(c)) await store.addReport(c, { ...r, contact: null }, REPORTS_KEPT);
    }
    if (main && (await first(''))) { fresh = true; await store.addReport('', r, REPORTS_KEPT); }
    return { clubs: clubs.filter((c) => !isMain(c)).length, discover: clubs.some(isMain), operator: Boolean(main), again: !fresh };
  }

  async function overview(code, key) {
    const club = await owned(code, key);
    const operator = isMain(club.code);
    const rows = await store.listed(club.code, MAX_MAIN);
    const written = await store.reports(boxOf(club.code));
    const said = (address) => written.filter((r) => r.address === address).map(({ address: _, ...r }) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null)));
    // For a possible copy, the owner sees the novel it looks like, side by side, and since when each is here.
    const like = (r) => { const t = r.why && !['new', ...SEAL].includes(r.why) && duplicate(r, rows.filter((x) => x.address !== r.address && x.state === 'listed')); return t ? { like: { ...t.of.item, first_seen: t.of.added } } : {}; };
    // For a changed seal: what was listed, and what is at that address today.
    const today = async (r) => { const s = SEAL.includes(r.why) && (await store.newSeal(r.address)); return s ? { today: { ...s.item, sealed: Boolean(s.key) } } : {}; };
    const pick = (test) => Promise.all(rows.filter(test).map(async (r) => ({ ...r.item, first_seen: r.added, state: r.state, why: r.why, reports: r.reports, said: said(r.address), ...(r.state === 'waiting' ? { ...like(r), ...(await today(r)) } : {}) })));
    const out = { waiting: await pick((r) => r.state === 'waiting'), reported: await pick((r) => r.state === 'listed' && r.reports > 0), removed: await pick((r) => r.state === 'removed') };
    if (operator) {
      // Novels people wrote about that aren't in Discover: in other clubs here, or only out on the web.
      const shown = new Set([...out.waiting, ...out.reported].map((r) => r.novel));
      out.elsewhere = [];
      for (const address of new Set(written.map((r) => r.address))) {
        if (shown.has(address)) continue;
        const n = await store.novel(address);
        const clubs = (await store.clubsWith(address)).filter((c) => !isMain(c)).length;
        out.elsewhere.push({ ...(n ? n.item : {}), novel: address, clubs, said: said(address) });
      }
    }
    return out;
  }

  // The club's list as a searchable index, kept until something changes.
  const kept = new Map();
  async function index(club) {
    const k = kept.get(club.code);
    if (k && k.changed === club.changed && now() - k.at < 60e3) return k.index;
    const lost = new Date(now().getTime() - LOST_MS).toISOString();
    const idx = new Index();
    for (const r of await store.listed(club.code, MAX_MAIN)) if (r.state === 'listed' && r.seen > lost) idx.add({ ...r.item, first_seen: r.added });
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

  return { get, owns, create, change, close, add, decide, report, overview, catalog, search, list, index, refresh, refreshStale, tidy: () => store.tidy(new Date(now().getTime() - REPORT_DAYS * 86400e3).toISOString()), hit: (k, s) => store.hit(k, s) };
}

module.exports = { createClubs, cleanCode, ADDING, REASONS };
