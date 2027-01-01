'use strict';
// The default store: JSON files in one folder, for a provider that runs as one long-lived process
// (a server, a VPS, a Docker container with a volume).
//
//   shards/<xx>.json      small records (accounts, sessions, tokens, reviews, indexes), spread over
//                         64 files by key, so one change never rewrites everything
//   lib/<hash>.json       each reader's Library (can be several MB), in its own file
//   reading/<hash>.json   each reader's reading summary for popularity totals
//   desk/, site/, sitelist/, files/   an author's writing desk, what's online, and which files they sent
//   an/<hash>.json        the numbers for authors: one file per novel and month
//   blobs/<account>/      the files themselves (encrypted before they get here)
//
// Everything is kept in memory and written back through one queue (a single writer). Each file is
// written atomically: a temporary file, flushed to disk, then renamed over the old one. Changes that
// arrive while a write is running are saved together by the next write. Rate-limit counters live in
// memory only, and the numbers for authors are saved a few seconds late, many together (a crash can lose
// those seconds). Only one process may use a folder at a time (a lock file says which).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OWN_FILE = ['lib:', 'reading:', 'desk:', 'site:', 'sitelist:', 'files:', 'an:']; // big values: one file each
const MEMORY_ONLY = ['rl:']; // rate-limit counters: no need to survive a restart

const SAVE_COUNTS_AFTER = 5000; // ms

const SHARDS = 64;
const now = () => Date.now();
const fileSafe = (key) => crypto.createHash('sha256').update(key).digest('base64url');
const shardOf = (key) => (crypto.createHash('sha256').update(key).digest()[0] % SHARDS).toString(16).padStart(2, '0');

async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const fh = await fs.promises.open(tmp, 'wx', 0o600);
  try {
    await fh.writeFile(text);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.promises.rename(tmp, file);
  try { // make the rename itself durable (not possible on every system)
    const dir = await fs.promises.open(path.dirname(file), 'r');
    try { await dir.sync(); } finally { await dir.close(); }
  } catch { /* ignore */ }
}

function takeLock(dir) {
  const lock = path.join(dir, '.lock');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
      return lock;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const pid = Number(fs.readFileSync(lock, 'utf8'));
      let alive = false;
      try { if (pid && pid !== process.pid) { process.kill(pid, 0); alive = true; } } catch (e) { alive = e.code === 'EPERM'; }
      if (alive) throw new Error(`Another provider (process ${pid}) is using ${dir}. Stop it first.`);
      fs.rmSync(lock, { force: true }); // left behind by a process that has stopped
    }
  }
  throw new Error(`Could not lock ${dir}`);
}

class FileStore {
  constructor(dir) {
    this.dir = path.resolve(dir);
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    for (const sub of [...OWN_FILE.map((p) => p.slice(0, -1)), 'shards', 'blobs']) fs.mkdirSync(path.join(this.dir, sub), { recursive: true, mode: 0o700 });
    this.lock = takeLock(this.dir);
    this.items = new Map(); // key -> { v, ver, exp } (null: known to be absent)
    this.queue = Promise.resolve(); // the single writer: every disk write runs here, one after another
    this.pending = new Map(); // file -> promise of its next write
    this.arriving = new Map(); // account -> bytes being written right now, counted before they land
    this.counting = new Map(); // key -> the timer that saves its counters
    this.shardDir = path.join(this.dir, 'shards');
    for (const f of fs.readdirSync(this.shardDir).filter((n) => /^[0-9a-f]{2}\.json$/.test(n))) {
      const saved = JSON.parse(fs.readFileSync(path.join(this.shardDir, f), 'utf8'));
      for (const [k, item] of saved.items || []) this.items.set(k, item);
    }
    this.sweeper = setInterval(() => this.sweep(), 60000);
    this.sweeper.unref();
  }

  fileFor(key) {
    const prefix = OWN_FILE.find((p) => key.startsWith(p));
    if (prefix) return path.join(this.dir, prefix.slice(0, -1), `${fileSafe(key)}.json`);
    if (MEMORY_ONLY.some((p) => key.startsWith(p))) return null;
    return path.join(this.shardDir, `${shardOf(key)}.json`);
  }
  isShard(file) { return file && path.dirname(file) === this.shardDir; }

  // Big values are read from their own file the first time they're needed.
  item(key) {
    let it = this.items.get(key);
    if (it === undefined && OWN_FILE.some((p) => key.startsWith(p))) {
      const file = this.fileFor(key);
      if (!fs.existsSync(file)) return null; // not remembered: anyone can ask for names that don't exist
      it = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.items.set(key, it);
    }
    if (!it) return null;
    if (it.exp && it.exp <= now()) { this.items.set(key, null); return null; }
    return it;
  }

  set(key, it) {
    this.items.set(key, it);
    return this.save(key);
  }

  // Queue a write of the file that holds `key`. Changes made before the write starts are included.
  save(key) {
    const file = this.fileFor(key);
    if (!file) return Promise.resolve();
    if (this.pending.has(file)) return this.pending.get(file);
    const p = (this.queue = this.queue.catch(() => {}).then(async () => {
      this.pending.delete(file);
      if (this.isShard(file)) {
        const items = [...this.items].filter(([k, it]) => it && !(it.exp && it.exp <= now()) && this.fileFor(k) === file);
        await writeAtomic(file, JSON.stringify({ format: 1, items }));
      } else {
        const it = this.items.get(key);
        if (it) await writeAtomic(file, JSON.stringify(it));
        else {
          await fs.promises.rm(file, { force: true });
          if (this.items.get(key) === null) this.items.delete(key);
        }
      }
    }));
    this.pending.set(file, p);
    return p;
  }

  sweep() {
    const changed = new Set();
    for (const [k, it] of this.items) {
      if (it && it.exp && it.exp <= now()) {
        this.items.delete(k);
        if (this.isShard(this.fileFor(k))) changed.add(k);
      }
    }
    const files = new Map([...changed].map((k) => [this.fileFor(k), k]));
    for (const k of files.values()) this.save(k).catch(() => {});
  }

  async get(key) { const it = this.item(key); return it ? it.v : null; }
  async getMany(keys) { return keys.map((k) => { const it = this.item(k); return it ? it.v : null; }); }
  async put(key, value, { ttl } = {}) { await this.set(key, { v: value, ...(ttl ? { exp: now() + ttl * 1000 } : {}) }); }
  async add(key, value, { ttl } = {}) {
    if (this.item(key)) return false;
    await this.put(key, value, { ttl }); // checked and set with no wait in between: one process, one thread
    return true;
  }
  async del(key) { if (this.item(key) !== null) await this.set(key, null); }
  async delVersioned(key) { await this.del(key); }
  async take(key) {
    const it = this.item(key);
    if (!it) return null;
    await this.set(key, null);
    return it.v;
  }
  async incr(key, ttl) {
    const it = this.item(key);
    const n = it ? it.v + 1 : 1;
    await this.set(key, { v: n, exp: it ? it.exp : now() + ttl * 1000 });
    return n;
  }
  // A busy novel adds one every few milliseconds, so its file is written at most every few seconds.
  async count(key, adds) {
    const it = this.item(key) || { v: {} };
    let fresh = false;
    for (const [name, by] of Object.entries(adds)) {
      if (!Object.hasOwn(it.v, name)) { it.v[name] = 0; fresh = true; }
      it.v[name] += by;
    }
    this.items.set(key, it);
    if (!this.counting.has(key)) {
      const timer = setTimeout(() => this.saveCounts(key).catch(() => {}), SAVE_COUNTS_AFTER);
      timer.unref();
      this.counting.set(key, timer);
    }
    return fresh;
  }
  saveCounts(key) {
    clearTimeout(this.counting.get(key));
    this.counting.delete(key);
    return this.save(key);
  }
  async counts(key) { const it = this.item(key); return it ? { ...it.v } : {}; }
  async getVersioned(key) {
    const it = this.item(key);
    return it ? { value: it.v, version: it.ver } : { value: null, version: null };
  }
  async putIfVersion(key, expected, value, version) {
    const it = this.item(key);
    if ((it ? it.ver : null) !== expected) return false;
    await this.set(key, { v: value, ver: version });
    return true;
  }
  async setAdd(key, ...members) {
    const it = this.item(key);
    const set = new Set(it ? it.v : []);
    const before = set.size;
    for (const m of members) set.add(m);
    if (set.size !== before) await this.set(key, { v: [...set] });
  }
  async setRemove(key, ...members) {
    const it = this.item(key);
    if (!it) return;
    const left = it.v.filter((m) => !members.includes(m));
    if (left.length !== it.v.length) await this.set(key, left.length ? { v: left } : null);
  }
  async setMembers(key) { const it = this.item(key); return it ? [...it.v] : []; }

  // Many changes at once: applied in memory together, then each touched file written once.
  async batch(ops) {
    const keys = new Set();
    for (const [op, key, ...args] of ops) {
      keys.add(key);
      if (op === 'setAdd' || op === 'setRemove') {
        const it = this.item(key);
        const set = new Set(it ? it.v : []);
        for (const m of args) if (op === 'setAdd') set.add(m); else set.delete(m);
        this.items.set(key, set.size ? { v: [...set] } : null);
      } else if (op === 'put') this.items.set(key, { v: args[0] });
      else if (op === 'del') this.items.set(key, null);
      else throw new Error(`Unknown batch operation ${op}`);
    }
    const byFile = new Map();
    for (const k of keys) { const f = this.fileFor(k); if (f && !byFile.has(f)) byFile.set(f, k); }
    await Promise.all([...byFile.values()].map((k) => this.save(k)));
  }

  // ---------- files (see store.js) ----------
  // `files:<account>` says what's there: { <name>: [size, last held, file name on disk] }. Checking and
  // changing it never waits in between, so nothing else can happen halfway.

  held(owner) {
    const key = `files:${owner}`;
    const it = this.item(key);
    if (it) return it.v;
    this.items.set(key, { v: {} });
    return this.items.get(key).v;
  }
  blobFile(owner, file) { return path.join(this.dir, 'blobs', fileSafe(owner), file); }

  async putBlob(owner, name, bytes, { size, at, max }) {
    const files = this.held(owner);
    if (!files[name]) {
      const coming = this.arriving.get(owner) || 0;
      if (this.space(owner) + coming + size > max) return 'full';
      const file = crypto.randomBytes(12).toString('hex'); // never reused, so an old delete can't hit a new file
      this.arriving.set(owner, coming + size);
      try {
        await fs.promises.mkdir(path.dirname(this.blobFile(owner, file)), { recursive: true, mode: 0o700 });
        await writeAtomic(this.blobFile(owner, file), bytes);
      } finally {
        this.arriving.set(owner, this.arriving.get(owner) - size);
        if (!this.arriving.get(owner)) this.arriving.delete(owner);
      }
      if (!files[name]) {
        files[name] = [size, at, file];
        await this.set(`files:${owner}`, { v: files });
        return 'new';
      }
      await fs.promises.rm(this.blobFile(owner, file), { force: true }); // sent twice at the same moment
    }
    if (files[name]) files[name][1] = Math.max(files[name][1], at);
    await this.set(`files:${owner}`, { v: files });
    return 'kept';
  }
  async getBlob(owner, name) {
    const it = this.item(`files:${owner}`);
    if (!it || !it.v[name]) return null;
    try { return await fs.promises.readFile(this.blobFile(owner, it.v[name][2])); } catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  }
  async holdBlobs(owner, names, { at, stale }) {
    const it = this.item(`files:${owner}`);
    const out = new Map();
    let changed = false;
    for (const n of it ? names : []) {
      const f = it.v[n];
      if (!f) continue;
      out.set(n, f[0]);
      if (f[1] < stale) { f[1] = at; changed = true; }
    }
    if (changed) await this.set(`files:${owner}`, it);
    return out;
  }
  async delBlobs(owner, { before = Infinity, keep = [], small = 0 } = {}) {
    const it = this.item(`files:${owner}`);
    if (!it) return [];
    const keeping = new Set(keep);
    const gone = Object.entries(it.v).filter(([n, [, at]]) => at < before && !keeping.has(n));
    if (!gone.length) return [];
    const answer = [];
    for (const [, [, , file]] of small ? gone : []) {
      const at = this.blobFile(owner, file);
      const st = await fs.promises.stat(at).catch(() => null);
      if (st && st.size <= small) answer.push(await fs.promises.readFile(at));
    }
    for (const [n] of gone) delete it.v[n];
    await this.set(`files:${owner}`, Object.keys(it.v).length ? it : null); // forgotten first, then removed
    await Promise.all(gone.map(([, [, , file]]) => fs.promises.rm(this.blobFile(owner, file), { force: true })));
    return answer;
  }
  space(owner) {
    const it = this.item(`files:${owner}`);
    return it ? Object.values(it.v).reduce((n, [size]) => n + size, 0) : 0;
  }
  async blobSpace(owner) { return this.space(owner); }

  async close() {
    clearInterval(this.sweeper);
    for (const key of [...this.counting.keys()]) this.saveCounts(key).catch(() => {});
    await this.queue.catch(() => {});
    fs.rmSync(this.lock, { force: true });
  }
}

module.exports = { FileStore, writeAtomic };
