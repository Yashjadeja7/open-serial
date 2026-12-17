'use strict';
// The default store: JSON files in one folder, for a provider that runs as one long-lived process
// (a server, a VPS, a Docker container with a volume).
//
//   state.json            small records (accounts, sessions, tokens, reviews, indexes)
//   lib/<hash>.json       each reader's Library (can be several MB), in its own file
//   reading/<hash>.json   each reader's reading summary for popularity totals
//
// Everything is kept in memory and written back through one queue (a single writer). Each file is
// written atomically: a temporary file, flushed to disk, then renamed over the old one. Changes that
// arrive while a write is running are saved together by the next write. Rate-limit counters live in
// memory only. Only one process may use a folder at a time (a lock file says which).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OWN_FILE = ['lib:', 'reading:']; // big values: one file each
const MEMORY_ONLY = ['rl:']; // rate-limit counters: no need to survive a restart

const now = () => Date.now();
const fileSafe = (key) => crypto.createHash('sha256').update(key).digest('base64url');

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
    for (const sub of ['lib', 'reading']) fs.mkdirSync(path.join(this.dir, sub), { recursive: true, mode: 0o700 });
    this.lock = takeLock(this.dir);
    this.items = new Map(); // key -> { v, ver, exp } (null: known to be absent)
    this.queue = Promise.resolve(); // the single writer: every disk write runs here, one after another
    this.pending = new Map(); // file -> promise of its next write
    this.statePath = path.join(this.dir, 'state.json');
    if (fs.existsSync(this.statePath)) {
      const saved = JSON.parse(fs.readFileSync(this.statePath, 'utf8'));
      for (const [k, item] of saved.items || []) this.items.set(k, item);
    }
    this.sweeper = setInterval(() => this.sweep(), 60000);
    this.sweeper.unref();
  }

  fileFor(key) {
    const prefix = OWN_FILE.find((p) => key.startsWith(p));
    if (prefix) return path.join(this.dir, prefix.slice(0, -1), `${fileSafe(key)}.json`);
    if (MEMORY_ONLY.some((p) => key.startsWith(p))) return null;
    return this.statePath;
  }

  // Big values are read from their own file the first time they're needed.
  item(key) {
    let it = this.items.get(key);
    if (it === undefined && OWN_FILE.some((p) => key.startsWith(p))) {
      const file = this.fileFor(key);
      it = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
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
      if (file === this.statePath) {
        const items = [...this.items].filter(([k, it]) => it && this.fileFor(k) === this.statePath && !(it.exp && it.exp <= now()));
        await writeAtomic(file, JSON.stringify({ format: 1, items }));
      } else {
        const it = this.items.get(key);
        if (it) await writeAtomic(file, JSON.stringify(it));
        else await fs.promises.rm(file, { force: true });
      }
    }));
    this.pending.set(file, p);
    return p;
  }

  sweep() {
    let changed = false;
    for (const [k, it] of this.items) {
      if (it && it.exp && it.exp <= now()) {
        this.items.delete(k);
        if (this.fileFor(k) === this.statePath) changed = true;
      }
    }
    if (changed) this.save('state').catch(() => {});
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

  async close() {
    clearInterval(this.sweeper);
    await this.queue.catch(() => {});
    fs.rmSync(this.lock, { force: true });
  }
}

module.exports = { FileStore, writeAtomic };
