// Keeps the bridge's few facts in memory and, when given a file, on disk: for one long-lived server and for tests.
// The same methods as store-sql.mjs; both pass the same tests.
import fs from 'node:fs';
import path from 'node:path';

export function memoryStore({ file = null } = {}) {
  let db = { novels: {}, followers: {}, posts: {}, queue: [], n: 0, hosts: {}, blocks: {}, reports: [], hits: {} };
  if (file && fs.existsSync(file)) db = { ...db, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  const save = () => {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.new`, JSON.stringify(db), { mode: 0o600 }); // the accounts' keys are in it
    fs.renameSync(`${file}.new`, file);
  };
  const copy = (v) => (v ? structuredClone(v) : null);
  const on = (test) => copy(Object.values(db.novels).find((n) => n.state === 'on' && test(n)));
  const list = (id) => (db.followers[id] = db.followers[id] || {});
  const posts = (id) => (db.posts[id] = db.posts[id] || {});
  return {
    // A novel: { id, name, address, state: 'on' | 'ended', next, … }. False if the name or the novel is already here.
    async add(record) { if (on((n) => n.name === record.name || n.address === record.address)) return false; db.novels[record.id] = copy(record); save(); return true; },
    async save(record) { db.novels[record.id] = copy(record); save(); },
    // One goes and another comes, or neither: false if the new one's name or address is somebody else's.
    async swap(old, record) {
      if ((db.novels[old.id] || {}).state !== 'on' || on((n) => n.id !== old.id && (n.name === record.name || n.address === record.address))) return false;
      db.novels[old.id] = copy(old);
      db.novels[record.id] = copy(record);
      save();
      return true;
    },
    async novel(id) { return copy(db.novels[id]); },
    async named(name) { return on((n) => n.name === name); },
    async at(address) { return on((n) => n.address === address); },
    // The ones to look at now. Nobody else gets them for the next ten minutes.
    async due(now, limit) {
      const found = Object.values(db.novels).filter((n) => n.state === 'on' && n.next <= now).sort((a, b) => a.next - b.next).slice(0, limit);
      const out = copy(found);
      for (const n of found) n.next = now + 600e3;
      save();
      return out;
    },

    async follow(id, f) { list(id)[f.actor] = copy(f); save(); },
    async unfollow(id, actor) { delete list(id)[actor]; save(); },
    async follows(actor) { return Object.keys(db.followers).filter((id) => db.followers[id][actor]); },
    async forget(actor) { for (const l of Object.values(db.followers)) delete l[actor]; save(); },
    async forgetInbox(inbox) { for (const l of Object.values(db.followers)) for (const [k, f] of Object.entries(l)) if (f.inbox === inbox) delete l[k]; save(); },
    async forgetHost(host) { for (const l of Object.values(db.followers)) for (const [k, f] of Object.entries(l)) if (f.host === host) delete l[k]; db.queue = db.queue.filter((q) => q.host !== host); save(); },
    async followers(id) { return Object.keys(list(id)).length; },
    async inboxes(id) { return [...new Map(Object.values(list(id)).map((f) => [f.inbox, { host: f.host, inbox: f.inbox }])).values()]; },
    async dropFollowers(id) { delete db.followers[id]; save(); },

    async addPost(id, post) { if (posts(id)[post.id]) return false; posts(id)[post.id] = copy(post); save(); return true; },
    async savePost(id, post) { posts(id)[post.id] = copy(post); save(); },
    async post(id, post) { return copy(posts(id)[post]); },
    async posts(id, limit) { return copy(Object.values(posts(id)).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit)); },
    async postCount(id) { return Object.keys(posts(id)).length; },
    async dropPost(id, post) { delete posts(id)[post]; save(); },
    async dropPosts(id) { delete db.posts[id]; save(); },

    // Messages on their way: { novel, host, inbox, body }. Oldest first, so a server gets things in the order they happened.
    async push(messages, now) { for (const m of messages) db.queue.push({ ...copy(m), n: ++db.n, tries: 0, due: now, since: now }); save(); },
    async take(now, limit) {
      const found = db.queue.filter((q) => q.due <= now && !((db.hosts[q.host] || {}).until > now)).slice(0, limit);
      const out = copy(found);
      for (const q of found) q.due = now + 300e3;
      save();
      return out;
    },
    async sent(n) { db.queue = db.queue.filter((q) => q.n !== n); save(); },
    async later(ns, { tried = null } = {}) { for (const q of db.queue) if (ns.includes(q.n)) { q.due = 0; if (q.n === tried) q.tries += 1; } save(); },
    async waiting(id = null) { return db.queue.filter((q) => !id || q.novel === id).length; },
    async host(host) { return copy(db.hosts[host]); },
    async setHost(host, row) { if (row) db.hosts[host] = copy(row); else delete db.hosts[host]; save(); },

    async block(what, at) { db.blocks[what] = at; save(); },
    async unblock(what) { delete db.blocks[what]; save(); },
    async blocked(list_) { return list_.some((w) => db.blocks[w]); },
    async blocks() { return Object.entries(db.blocks).map(([what, at]) => ({ what, at })); },

    async addReport(r, keep) { db.reports = [...db.reports, copy(r)].slice(-keep); save(); },
    async reports() { return copy([...db.reports].reverse()); },
    async clearReports(novel) { db.reports = db.reports.filter((r) => r.novel !== novel); save(); },

    async hit(key, seconds) {
      const at = Date.now();
      const h = db.hits[key];
      db.hits[key] = h && h.until > at ? { n: h.n + 1, until: h.until } : { n: 1, until: at + seconds * 1000 };
      return db.hits[key].n;
    },
    async tidy({ queueBefore, reportsBefore }) {
      for (const [k, h] of Object.entries(db.hits)) if (h.until < Date.now()) delete db.hits[k];
      db.queue = db.queue.filter((q) => q.since >= queueBefore);
      db.reports = db.reports.filter((r) => r.at >= reportsBefore);
      save();
    },
  };
}
