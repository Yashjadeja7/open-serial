// What the bridge does: it looks after the novels whose authors switched it on, tells their followers about new
// chapters, and gets each message to where it belongs. Web addresses and pages are in app.mjs.
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { PUBLIC, actorOf, addresses, handleOf, message, noteOf, profileOf, withContext } from './words.mjs';
import { newKeys, problemWith, readSignature, sign } from './signatures.mjs';

const { ClubError } = createRequire(import.meta.url)('../../clubs/lib/read-novel.js');

export const EXTENSION = 'https://openserial.example/ext/bridge/1'; // spec/drafts.md D11
export const NAME = /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])$/;
const MINUTE = 60e3;
const DAY = 24 * 3600e3;
const OLD = 14 * DAY; // a chapter that is only now in the file, but came out longer ago, is no news
const AT_ONCE = 3; // more new chapters than this at the same moment become one post
const TRIES = 8; // over about two days
const QUEUE_DAYS = 7;
const DEAD_DAYS = 30; // a server that hasn't answered for this long has no followers any more
const STOP = new Set(['gone', 'unlisted', 'private', 'switched-off']);
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 20);
const hostOf = (address) => { try { const u = new URL(address); return u.username || u.password ? null : u.host; } catch { return null; } };
const idOf = (o) => (typeof o === 'string' ? o : o && typeof o.id === 'string' ? o.id : null);

// send(address, { method, headers, send }): a request that can't reach private networks (provider/lib/net-guard.js).
export function createBridge({ config, store, reader, send, log = () => {}, now = () => Date.now() }) {
  const base = config.url;
  const iso = (t = now()) => new Date(t).toISOString();

  // ---------- novels ----------

  // What the author wrote in the novel file for this bridge: a name, or null when it isn't switched on here.
  function wish(novel) {
    const e = novel.extensions && novel.extensions[EXTENSION];
    if (!e || typeof e !== 'object' || typeof e.service !== 'string') return null;
    try { if (new URL(e.service).href.replace(/\/*$/, '/') !== base) return null; } catch { return null; }
    if (typeof e.name !== 'string' || !NAME.test(e.name)) throw new ClubError(422, 'bad-name', 'The name can have small letters, numbers and dashes, 2 to 30 of them.');
    return e.name;
  }

  // Everything that is out, newest last. whole: false if a part of the novel couldn't be loaded just now.
  function chapters({ novel, archives }) {
    const listed = (novel.archives || []).length;
    const whole = archives.length === listed && archives.every((a) => Array.isArray(a.entries));
    const all = [...archives.flatMap((a) => (Array.isArray(a.entries) ? a.entries : [])), ...novel.entries]
      .filter((e) => e && typeof e === 'object' && typeof e.id === 'string' && ['chapter', 'extra'].includes(e.type || 'chapter'));
    const out = all.filter((e) => !(Date.parse(e.published) > now()));
    const later = [...all, ...(Array.isArray(novel.upcoming) ? novel.upcoming : [])].map((e) => Date.parse(e && e.published)).filter((t) => t > now());
    return { out, whole, ids: new Set(all.map((e) => e.id)), next: later.length ? Math.min(...later) : null, waiting: out.length < all.length };
  }

  // The usual pace (core 12.3.1): a 24th of the time since it last changed, at least 15 minutes, at most a day.
  const paced = (changed, promised) => {
    const t = now() + Math.min(DAY, Math.max(15 * MINUTE, (now() - changed) / 24));
    return Math.round(promised ? Math.max(now() + MINUTE, Math.min(t, promised + MINUTE)) : t);
  };

  const everyone = async (record, body) => store.push((await store.inboxes(record.id)).map(({ host, inbox }) => ({ novel: record.id, host, inbox, body: JSON.stringify(body) })), now());

  // A chapter that waits for its date comes out without a change to the file, so then the whole file is read each time.
  const tagOf = (n, found) => (found.waiting || !found.whole ? null : n.tag);

  async function start(n, name) {
    if (!n.item.rating) throw new ClubError(422, 'no-rating', 'Say first who the novel is for. Its posts need to know.');
    const found = chapters(n);
    const { out, next } = found;
    const at = now();
    const record = {
      id: crypto.randomBytes(8).toString('hex'), name, address: n.address, novel: n.id, key: n.key, state: 'on', since: iso(at), changed: at, next: paced(at, next), fails: 0, version: hash(JSON.stringify(n.novel)), promised: next,
      // What came out before the switch is no news: nobody gets a flood of old chapters.
      known: out.map((e) => e.id), tag: tagOf(n, found), profile: profileOf(n), keys: await newKeys(),
    };
    if (await store.add(record)) return record;
    if (await store.named(name)) throw new ClubError(409, 'name-taken', `“${name}” is taken here. Please choose another name.`);
    return store.at(n.address); // somebody asked twice at the same moment
  }

  // The author switched it off, or took the novel down. Everybody who follows is asked to delete the account and its posts.
  async function end(record, why) {
    const me = addresses(base, record);
    await everyone(record, message(base, record, 'Delete', me.actor, { id: `${me.actor}#delete`, cc: [] }));
    await store.save({ ...record, state: 'ended', why, ended: iso(), known: [], profile: null });
    await store.dropFollowers(record.id);
    await store.dropPosts(record.id);
  }

  async function post(record, entries) {
    const id = hash(entries.map((e) => e.id).join('\n'));
    const at = iso();
    const note = noteOf(base, record, { id, entries, reader: config.reader, at });
    // The note's address comes from the chapter, so two checks at the same moment can't announce it twice.
    if (!(await store.addPost(record.id, { id, at, entries: entries.map((e) => e.id), note }))) return;
    await everyone(record, message(base, record, 'Create', note, { id: `${note.id}#create`, at }));
  }

  const print = (note) => JSON.stringify([note.content, note.summary, note.url]);

  // A corrected title, a warning added later, a chapter taken down: the last posts follow.
  async function follow(record, { out, whole, ids }) {
    for (const p of await store.posts(record.id, 20)) {
      const entries = p.entries.map((id) => out.find((e) => e.id === id)).filter(Boolean);
      const me = addresses(base, record);
      if (whole && !p.entries.some((id) => ids.has(id))) {
        await store.dropPost(record.id, p.id);
        await everyone(record, message(base, record, 'Delete', { id: p.note.id, type: 'Tombstone' }, { id: `${p.note.id}#delete` }));
      } else if (entries.length === p.entries.length) {
        const note = noteOf(base, record, { id: p.id, entries, reader: config.reader, at: p.at });
        if (print(note) === print(p.note)) continue;
        note.updated = iso();
        await store.savePost(record.id, { ...p, note });
        await everyone(record, message(base, record, 'Update', note, { id: `${me.post(p.id)}#update-${now()}`, at: note.updated }));
      }
    }
  }

  // Not there, or not readable: again later, ever more slowly (core 12.3.2).
  async function trouble(record, more = {}) {
    const fails = record.fails + 1;
    const same = { ...record, held: undefined, ...more, fails, next: now() + Math.min(DAY, 15 * MINUTE * 2 ** Math.min(fails - 1, 7)) };
    await store.save(same);
    return same;
  }

  // Reads one novel again and does what follows from it. Answers the record, or null if it isn't here any more.
  async function look(record) {
    let n;
    let name;
    try {
      n = await reader.read(record.address, { unless: record.tag });
      if (n.unchanged) { const same = { ...record, fails: 0, next: paced(record.changed, record.promised) }; await store.save(same); return same; }
    } catch (err) {
      if (err.code === 'moved' && err.extra.id && err.extra.id === record.novel) {
        // The same novel at a new address, if whoever is there says so too.
        n = await reader.find(record.address).catch(() => null);
        if (n && await store.at(n.address)) { await end(record, 'moved'); return null; }
      } else if (STOP.has(err.code)) { await end(record, err.code); return null; }
      if (!n) return trouble(record);
    }
    if (record.key && !n.key) return trouble(record, { held: true }); // the seal is missing, or can't be checked just now
    // Another novel at this address, or another author's seal: nothing goes out in the old one's name.
    const other = (record.novel && n.id !== record.novel) || (record.key && n.key !== record.key && !(await reader.handover({ address: n.address, key: n.key }, record.key)));
    if (other) { const held = { ...record, held: true, next: now() + DAY }; await store.save(held); return held; }
    try { name = wish(n.novel); } catch { name = record.name; }
    if (!name) { await end(record, 'switched-off'); return null; }
    if (name !== record.name) {
      // Other servers can't rename an account. The old one goes and the new one starts with no followers.
      if (await store.named(name)) name = record.name;
      else { await end(record, 'renamed'); return start(n, name); }
    }
    const found = chapters(n);
    const profile = profileOf(n);
    const known = new Set(record.known);
    const fresh = found.out.filter((e) => !known.has(e.id));
    const news = fresh.filter((e) => now() - (Date.parse(e.published) || 0) < OLD);
    const version = hash(JSON.stringify(n.novel));
    const changed = version === record.version ? record.changed : now();
    const next = {
      ...record, address: n.address, key: n.key || record.key, held: undefined, profile, fails: 0,
      known: found.whole ? found.out.map((e) => e.id) : [...record.known, ...fresh.map((e) => e.id)],
      version, changed, promised: found.next, next: paced(changed, found.next),
      tag: tagOf(n, found),
    };
    if (JSON.stringify(profile) !== JSON.stringify(record.profile)) await everyone(next, message(base, next, 'Update', actorOf(base, next), { id: `${addresses(base, next).actor}#update-${now()}`, at: iso() }));
    await follow(next, found);
    if (news.length > AT_ONCE) await post(next, news);
    else for (const e of news) await post(next, [e]);
    await store.save(next);
    return next;
  }

  // One look at a time per novel: the author's tap and the clock can come together.
  const busy = new Map();
  function check(record) {
    if (!busy.has(record.id)) busy.set(record.id, look(record).finally(() => busy.delete(record.id)));
    return busy.get(record.id);
  }

  // An author's app asks: is it on, and what is it called? Only the novel file can switch it on, so anybody may ask.
  async function ask(address) {
    const given = String(address || '');
    const here = await store.at(given);
    if (here) {
      const record = await check({ ...here, tag: null });
      if (record && record.held) throw new ClubError(409, 'other-seal', 'The novel’s seal is missing or somebody else’s, so nothing is posted until it fits again.');
      if (record && record.fails) throw new ClubError(422, 'not-reachable', 'There’s no novel at that address just now.');
      if (record) return state(record);
    }
    const n = await reader.find(given);
    const name = wish(n.novel);
    if (!name) throw new ClubError(422, 'switched-off', 'It isn’t switched on in the novel’s file yet.');
    const known = await store.at(n.address);
    return state(known || await start(n, name));
  }
  const state = async (record) => ({ state: 'on', handle: handleOf(base, record.name), name: record.name, page: addresses(base, record).page, followers: await store.followers(record.id) });

  async function refreshDue({ limit = 10 } = {}) {
    const rows = await store.due(now(), limit);
    await Promise.all(rows.map((r) => check(r).catch(log)));
    return rows.length;
  }

  // ---------- people who follow ----------

  const people = new Map(); // profiles read in the last few minutes: { doc, until }
  async function person(actor, record) {
    const kept = people.get(actor);
    if (kept && kept.until > now()) return kept;
    const headers = record ? sign({ method: 'GET', address: actor, keyId: addresses(base, record).key, privateKey: record.keys.privateKey, now: now() }) : { Accept: 'application/activity+json' };
    const res = await send(actor, { headers, maxBytes: 256 * 1024 });
    let doc = null;
    if (res.status === 200) { try { doc = JSON.parse(res.body); } catch { /* not a profile */ } }
    const out = { status: res.status, doc: doc && doc.id === actor ? doc : null, until: now() + 5 * MINUTE };
    if (people.size > 500) people.clear();
    if (out.doc) people.set(actor, out);
    return out;
  }

  const refuse = (message_, status = 401) => { throw new ClubError(status, status === 401 ? 'not-signed' : 'bad-request', message_); };

  // A message from another server. record: the novel it was sent to, or null for the inbox they all share.
  // fair(host): stops a server that sends too much, before it makes us read profiles all day.
  async function receive(record, { method = 'POST', url, headers, body, fair = async () => {} }) {
    let a;
    try { a = JSON.parse(body.toString('utf8')); } catch { refuse('That isn’t a message.', 400); }
    const actor = a && idOf(a.actor);
    if (!actor || typeof a.type !== 'string' || !/^https?:\/\//.test(actor) || actor.length > 1000) refuse('That isn’t a message.', 400);
    const host = hostOf(actor);
    if (!host || host === hostOf(base)) refuse('That isn’t a message.', 400);
    const undone = a.type === 'Undo' && a.object && typeof a.object === 'object' ? a.object : null;
    const about = a.type === 'Follow' ? idOf(a.object) : a.type === 'Block' ? idOf(a.object) : undone ? idOf(undone.object) : null;

    // Someone's account is gone. Its profile says so better than a signature that nobody can check any more.
    if (a.type === 'Delete' && idOf(a.object) === actor) {
      if (!(await store.follows(actor)).length) return 'nothing';
      await fair(host);
      const p = await person(actor, record).catch(() => null);
      if (p && [404, 410].includes(p.status)) { await store.forget(actor); return 'forgotten'; }
      return 'nothing';
    }
    const wanted = a.type === 'Follow' || a.type === 'Block' || a.type === 'Flag' || (undone ? undone.type === 'Follow' : a.type === 'Undo' && record);
    if (!wanted) return 'nothing'; // likes, boosts, replies: nobody reads them here, and nothing is kept

    if (!record && about) record = await store.novel((/^novels\/([0-9a-f]{16})$/.exec(about.startsWith(base) ? about.slice(base.length) : '') || [])[1] || '');
    if (a.type !== 'Flag' && (!record || record.state !== 'on' || (about && about !== addresses(base, record).actor))) refuse('That account isn’t here.', 404);
    if (await store.blocked([host, actor])) refuse('This server doesn’t take messages from there.', 403);

    await fair(host);
    const signature = readSignature(headers.signature);
    if (!signature) refuse('The message isn’t signed.');
    if (hostOf(signature.keyId) !== host) refuse('The signature is somebody else’s.');
    const judge = (doc) => {
      const key = doc && [].concat(doc.publicKey || []).find((k) => k && k.id === signature.keyId && k.owner === actor);
      if (!key || typeof key.publicKeyPem !== 'string') return 'there’s no such key';
      return problemWith({ method, url, headers, body, signature, publicKey: key.publicKeyPem, host: new URL(base).host, now: now() });
    };
    let p = await person(actor, record).catch(() => null);
    if (p && p.doc && judge(p.doc)) { people.delete(actor); p = await person(actor, record).catch(() => null); } // they may have a new key
    const wrong = !p || !p.doc ? 'the sender’s profile can’t be read' : judge(p.doc);
    if (wrong) refuse(`Not accepted: ${wrong}.`);

    if (a.type === 'Flag') return report(a, host);
    if (a.type !== 'Follow') { await store.unfollow(record.id, actor); return 'unfollowed'; }

    // Messages go to the sender's own server only. Otherwise a made-up profile could make us knock on somebody else's door.
    const own = (address) => (typeof address === 'string' && address.length < 1000 && hostOf(address) === host && new URL(address).protocol === new URL(actor).protocol ? address : null);
    const inbox = own(p.doc.inbox);
    if (!inbox) refuse('The sender’s profile has no inbox.', 400);
    await store.follow(record.id, { actor, host, inbox: own((p.doc.endpoints || {}).sharedInbox) || inbox });
    const me = addresses(base, record);
    const accept = message(base, record, 'Accept', { id: idOf(a), type: 'Follow', actor, object: me.actor }, { id: `${me.actor}#accept-${hash(`${actor}${idOf(a)}${now()}`)}`, to: [actor], cc: [] });
    await store.push([{ novel: record.id, host, inbox, body: JSON.stringify(accept) }], now());
    return 'following';
  }

  // Somebody told their own server that something is wrong here, and it passed that on, without saying who.
  async function report(a, host) {
    const about = [].concat(a.object || []).map(idOf).filter((o) => o && o.startsWith(`${base}novels/`));
    const record = about.length && await store.novel(about[0].slice(base.length).split('/')[1]);
    if (!record) return 'nothing';
    await store.addReport({ novel: record.address, name: record.name, from: host, posts: about.filter((o) => o.includes('/posts/')).slice(0, 10), words: String(a.content || '').slice(0, 2000), at: iso() }, 1000);
    return 'reported';
  }

  // ---------- sending ----------

  // One message. Answers 'sent', 'refused' (never again) or 'trouble' (later), and how long the server asked us to wait.
  async function deliver(m, record) {
    const body = Buffer.from(m.body);
    try {
      const headers = sign({ method: 'POST', address: m.inbox, body, keyId: addresses(base, record).key, privateKey: record.keys.privateKey, now: now() });
      const res = await send(m.inbox, { method: 'POST', headers, send: body, maxBytes: 64 * 1024 });
      if (res.status >= 200 && res.status < 300) return { is: 'sent' };
      if (res.status === 410) await store.forgetInbox(m.inbox);
      if (res.status >= 400 && res.status < 500 && ![408, 429].includes(res.status)) return { is: 'refused' };
      const wait = String((res.headers || {})['retry-after'] || '');
      return { is: 'trouble', wait: /^\d+$/.test(wait) ? Number(wait) * 1000 : Math.max(0, Date.parse(wait) - now()) || 0 };
    } catch {
      return { is: 'trouble' };
    }
  }

  // Everything for one server, in order. The first trouble stops the rest: they all wait for that server together.
  async function server(host, messages, records) {
    for (const [i, m] of messages.entries()) {
      const record = records.get(m.novel);
      const r = !record || !record.keys || m.tries >= TRIES ? { is: 'refused' } : await deliver(m, record);
      if (r.is !== 'trouble') {
        await store.sent(m.n);
        if (r.is === 'sent') await store.setHost(host, null);
        continue;
      }
      const before = (await store.host(host)) || { fails: 0, since: now() };
      if (now() - before.since > DEAD_DAYS * DAY) { await store.forgetHost(host); await store.setHost(host, null); return; }
      const wait = Math.min(DAY, Math.max(r.wait || 0, Math.min(12 * 60 * MINUTE, MINUTE * 4 ** before.fails)));
      await store.setHost(host, { fails: before.fails + 1, since: before.since, until: now() + wait });
      await store.later(messages.slice(i).map((x) => x.n), { tried: m.n });
      return;
    }
  }

  // Sends what is due, many servers at a time. Safe to call as often as you like.
  let sending = null;
  function deliverDue({ until = Infinity, atOnce = 20 } = {}) {
    if (!sending) sending = work({ until, atOnce }).finally(() => { sending = null; });
    return sending;
  }
  async function work({ until, atOnce }) {
    let handled = 0;
    while (Date.now() < until) {
      const messages = await store.take(now(), 200);
      if (!messages.length) break;
      handled += messages.length;
      const records = new Map(await Promise.all([...new Set(messages.map((m) => m.novel))].map(async (id) => [id, await store.novel(id)])));
      const byHost = [...messages.reduce((map, m) => map.set(m.host, [...(map.get(m.host) || []), m]), new Map())];
      let i = 0;
      await Promise.all(Array.from({ length: Math.min(atOnce, byHost.length) }, async () => {
        while (i < byHost.length) { const [host, list] = byHost[i++]; await server(host, list, records).catch(log); }
      }));
    }
    return handled;
  }

  // ---------- what others can ask ----------

  const actor = (record) => actorOf(base, record);
  const find = (resource) => {
    const m = /^(?:acct:)?@?([^@]+)@([^@]+)$/i.exec(resource) || (resource.startsWith(`${base}@`) ? [0, resource.slice(base.length + 1), new URL(base).host] : null);
    if (m) return m[2].toLowerCase() === new URL(base).host ? store.named(m[1].toLowerCase()) : null;
    const id = (/^novels\/([0-9a-f]{16})$/.exec(resource.startsWith(base) ? resource.slice(base.length) : '') || [])[1];
    return id ? store.novel(id).then((r) => (r && r.state === 'on' ? r : null)) : null;
  };
  async function outbox(record) {
    const me = addresses(base, record);
    const posts = await store.posts(record.id, 20);
    return withContext({ id: me.outbox, type: 'OrderedCollection', totalItems: await store.postCount(record.id), orderedItems: posts.map((p) => ({ id: `${p.note.id}#create`, type: 'Create', actor: me.actor, published: p.at, to: [PUBLIC], cc: [me.followers], object: p.note })) });
  }
  // How many, never who.
  const followers = async (record) => withContext({ id: addresses(base, record).followers, type: 'OrderedCollection', totalItems: await store.followers(record.id) });

  // Nothing comes from a blocked server or person any more, and nothing goes there.
  async function block(what) {
    const text = String(what || '').trim();
    const server_ = /^[a-z0-9.-]+(:\d+)?$/i.test(text) && text.includes('.') ? text.toLowerCase() : null;
    if (!server_ && !/^https?:\/\/[^\s/]+\/\S+$/.test(text)) throw new ClubError(400, 'bad-request', 'Give a server, like “spam.example”, or the web address of a profile.');
    await store.block(server_ || text, iso());
    if (server_) await store.forgetHost(server_);
    else await store.forget(text);
  }

  const tidy = () => store.tidy({ queueBefore: now() - QUEUE_DAYS * DAY, reportsBefore: iso(now() - 365 * DAY) });

  return { ask, refreshDue, deliverDue, receive, find, actor, outbox, followers, block, tidy, novel: store.novel, store };
}
