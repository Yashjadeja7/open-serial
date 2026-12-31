'use strict';
// Reads a novel from its author's own address and turns it into the short summary a club lists
// (spec 8-discovery.md 4.1: nothing in a request is trusted except the address).
const { guardedGet } = require('../../provider/lib/net-guard');
const { summarize, fold } = require('../../tools/lib/directory');
const { hash, verifySignatureFile, newKeysAccepted, exampleKey } = require('../../tools/lib/integrity');

const NOVEL_KINDS = new Set(['novel', 'book']);
const MAX_NOVEL = 6 * 1024 * 1024;
const MAX_ARCHIVES = 12;
// For a service that has to know every chapter (`every`): more of them, within limits that a hostile file can't stretch.
const EVERY = { archives: 100, each: 2 * 1024 * 1024, together: 40 * 1024 * 1024, ms: 40e3, kept: 32 * 1024 * 1024 };

class ClubError extends Error {
  constructor(status, code, message, extra = {}) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

const parse = (text) => { try { const v = JSON.parse(text.replace(/^\uFEFF/, '')); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
const webAddress = (value, base) => { try { const u = new URL(value, base); return ['https:', 'http:'].includes(u.protocol) ? u.href : null; } catch { return null; } };

// Only fields we know, only the types and sizes the standard allows: what an app gets from a club
// can't carry anything else, whatever the novel file says.
function clean(item) {
  const words = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const list = (v, n, max) => (Array.isArray(v) ? v.map((x) => words(x, max)).filter(Boolean).slice(0, n) : undefined);
  const count = (v) => (Number.isInteger(v) && v >= 0 ? v : undefined);
  const out = {
    novel: item.novel, id: /^urn:uuid:[0-9a-f-]{36}$/i.test(item.id || '') ? item.id : undefined, title: words(item.title, 300), authors: list(item.authors, 10, 200),
    summary: words(item.summary, 1500), cover: item.cover && webAddress(item.cover) ? item.cover : undefined, language: /^[A-Za-z0-9-]{2,35}$/.test(item.language || '') ? item.language : undefined,
    tags: list(item.tags, 30, 50), status: words(item.status, 30), rating: words(item.rating, 30), warnings: list(item.warnings, 30, 50),
    chapters: count(item.chapters), words: count(item.words), started: item.started, updated: item.updated, free_chapters: count(item.free_chapters),
    has_early_access: Boolean(item.has_early_access), signed: item.signed,
  };
  return JSON.parse(JSON.stringify(out));
}

// every: read all of a long novel's archives, and never one that fits its fingerprint twice (core 12.3.1c).
function novelReader({ allowLoopback = false, get = guardedGet, agent = 'OpenSerial-Clubs/1.0', every = false } = {}) {
  const ask = (address, maxBytes, headers) => get(address, { headers, maxBytes, timeoutMs: 7000, allowLoopback, accept: 'application/json, text/plain, */*', agent });

  async function file(address, maxBytes, headers) {
    let res;
    try {
      res = await ask(address, maxBytes, headers);
    } catch (err) {
      throw new ClubError(422, 'not-reachable', /private network|only https|not a web address|passwords/.test(err.message) ? 'That isn’t a public web address.' : 'Nothing answered at that address yet. Are the files online?');
    }
    if (res.status === 410) throw new ClubError(422, 'gone', 'The author has taken this novel down.', { drop: true });
    if (res.status === 304 && headers) return res;
    if (res.status !== 200) throw new ClubError(422, 'not-reachable', 'There’s no novel at that address yet. Are the files online?');
    return res;
  }

  const kept = new Map(); // fingerprint -> { value, size }: archives read before, the latest last
  async function archive({ at, print }) {
    const had = every && print && kept.get(print);
    if (had) { kept.delete(print); kept.set(print, had); return had; }
    const { body, bytes } = await file(at, every ? EVERY.each : MAX_NOVEL);
    const got = { value: parse(body), size: body.length };
    if (!every) return got;
    if (print && hash(bytes || Buffer.from(body)) !== print) return { value: null, size: got.size }; // changing just now
    if (print && got.value) {
      kept.set(print, got);
      let room = EVERY.kept;
      for (const [k, { size }] of [...kept].reverse()) if ((room -= size) < 0) kept.delete(k);
    }
    return got;
  }

  // Long novels keep older chapters in separate files. Several are loaded side by side.
  //   archives: what is in them, {} for one that couldn't be loaded just now. missing: how many of those there are.
  //   skipped:  the ones that are left out on purpose: on another host, or too many.
  async function archivesOf(novel, address) {
    const skipped = [];
    const wanted = [];
    for (const a of Array.isArray(novel.archives) ? novel.archives : []) {
      const at = a && webAddress(a.url, address);
      if (at && new URL(at).origin === new URL(address).origin && wanted.length < (every ? EVERY.archives : MAX_ARCHIVES)) wanted.push({ a, at, print: typeof a.hash === 'string' ? a.hash : null });
      else skipped.push(a);
    }
    const until = Date.now() + EVERY.ms;
    let together = 0;
    let next = 0;
    const archives = wanted.map(() => ({}));
    let missing = 0;
    await Promise.all([1, 2, 3, 4].map(async () => {
      while (next < wanted.length) {
        const i = next++;
        if (together > EVERY.together) { skipped.push(wanted[i].a); continue; }
        const got = Date.now() < until ? await archive(wanted[i]).catch(() => null) : null;
        if (got) together += got.size;
        if (got && got.value) archives[i] = got.value;
        if (!Array.isArray(archives[i].entries)) missing++;
      }
    }));
    return { archives, missing, skipped };
  }

  // Signed by a key in the author's own profile? Resolves to the public key, or null.
  async function signedWith(address, novel, bytes) {
    try {
      const at = webAddress(typeof novel.signature === 'string' ? novel.signature : `${address}.sig`, address);
      const sig = parse((await file(at, 32 * 1024)).body);
      if (!sig || typeof sig.key !== 'string' || typeof sig.signature !== 'string') return null;
      const profileAddress = sig.key.split('#')[0];
      if (!(novel.authors || []).some((a) => a && a.profile && webAddress(a.profile, address) === profileAddress)) return null;
      const author = parse((await file(profileAddress, 1024 * 1024)).body);
      const check = verifySignatureFile(bytes, sig, author);
      return check.ok ? check.publicKey : null;
    } catch {
      return null;
    }
  }

  // Did the old seal itself say that the new one is the same author's (permanence 4.3)?
  async function handover(n, oldKey) {
    try {
      const novel = parse((await file(n.address, MAX_NOVEL)).body);
      for (const a of (novel.authors || []).slice(0, 5)) {
        const at = a && a.profile && webAddress(a.profile, n.address);
        if (!at) continue;
        const res = await file(at, 1024 * 1024);
        const sig = await file(`${at}.sig`, 32 * 1024).then((r) => parse(r.body), () => null);
        if (!sig || typeof sig.key !== 'string' || typeof sig.signature !== 'string') continue;
        const next = newKeysAccepted(res.bytes, sig, parse(res.body), { pinned: [oldKey] });
        if (next.ok && next.keys.includes(n.key)) return true;
      }
    } catch {
      /* it couldn't be checked, so it isn't a handover */
    }
    return false;
  }

  // What to add when someone gives an address: a copy or an old address leads to the novel's own one,
  // so the same novel is never added twice under different addresses.
  async function find(given) {
    let id;
    let address = given;
    for (let hops = 0; ; hops++) {
      try {
        const n = await read(address);
        if (id && n.id !== id) throw new ClubError(422, 'a-copy', 'That’s a copy, and the novel isn’t at its own address any more.');
        return n;
      } catch (err) {
        const next = err.extra && (err.extra.moved_to || err.extra.novel);
        if (!next || !err.extra.id || (id && err.extra.id !== id) || hops >= 3) throw err;
        id = err.extra.id;
        address = next;
      }
    }
  }

  // Resolves to { address, id, key, print, item, novel, archives, missing, skipped, tag } or rejects with a ClubError in
  // plain words. Where the file itself says no (gone, unlisted, private), extra.seal() tells whose seal is on that file.
  // unless: the { etag, modified } of the last answer. Nothing new since then: { unchanged: true }.
  async function read(given, { unless = null } = {}) {
    let address = webAddress(String(given || '').trim());
    if (!address || String(given).length > 2000) throw new ClubError(400, 'not-a-link', 'That isn’t a web address.');
    const u = new URL(address);
    u.hash = '';
    if (u.pathname.endsWith('/')) u.pathname += 'novel.json'; // the author's page was given
    address = u.href;
    const ask = unless && unless.etag ? { 'If-None-Match': unless.etag } : unless && unless.modified ? { 'If-Modified-Since': unless.modified } : undefined;
    const res = await file(address, MAX_NOVEL, ask);
    if (res.status === 304) return { unchanged: true };
    const novel = parse(res.body);
    if (!novel || !NOVEL_KINDS.has(novel.kind) || !Array.isArray(novel.entries) || typeof novel.title !== 'string') throw new ClubError(422, 'not-a-novel', 'There’s no novel at that address.');
    if (!/^1\./.test(novel.spec || '')) throw new ClubError(422, 'needs-update', 'This novel uses a newer version of the standard.');
    const seal = () => signedWith(address, novel, res.bytes);
    if (novel.private) throw new ClubError(422, 'private', 'That is someone’s private copy. Use the novel’s public address.', { seal });
    if (novel.gone) throw new ClubError(422, 'gone', 'The author has taken this novel down.', { drop: true, seal });
    if (novel.unlisted) throw new ClubError(422, 'unlisted', 'The author has asked for this novel not to be listed.', { drop: true, seal });
    if (novel.moved_to) throw new ClubError(422, 'moved', 'This novel has moved to a new address.', { moved_to: webAddress(novel.moved_to, address), id: novel.id });
    if (novel.self && novel.self !== address) throw new ClubError(422, 'a-copy', `This is a copy. The novel’s own address is ${String(novel.self).slice(0, 200)}`, { novel: webAddress(novel.self), id: novel.id });
    const { archives, missing, skipped } = await archivesOf(novel, address); // needed for when it started and how long it is
    const stories = novel.entries.filter((e) => e && typeof e === 'object');
    const key = await seal();
    let item;
    try {
      item = clean({ ...summarize({ ...novel, entries: stories }, { archives, signed: Boolean(key) }), novel: address });
    } catch {
      throw new ClubError(422, 'not-a-novel', 'That novel file can’t be read.');
    }
    if (!item.title) throw new ClubError(422, 'not-a-novel', 'That novel has no title.');
    // The first chapter's own hash: the same text under another title or name is recognised by it.
    const first = [...archives.flatMap((a) => (Array.isArray(a.entries) ? a.entries : [])), ...stories].filter((e) => e && (e.type || 'chapter') === 'chapter' && e.access === 'free').sort((a, b) => a.number - b.number)[0];
    const print = first && typeof first.content_hash === 'string' ? first.content_hash.slice(0, 200) : null;
    return { address, id: item.id || null, key, print, practice: key === exampleKey().publicKeyB64, item, novel, archives, missing, skipped, tag: { etag: (res.headers || {}).etag || null, modified: (res.headers || {})['last-modified'] || null } };
  }

  return { read, find, handover };
}

// The same title by the same name in the same language, however it's typed.
const sameWork = (a, b) => fold(a.title) === fold(b.title) && fold((a.authors || [])[0] || '') === fold((b.authors || [])[0] || '') && (a.language || '').split('-')[0] === (b.language || '').split('-')[0];

module.exports = { novelReader, ClubError, clean, sameWork };
