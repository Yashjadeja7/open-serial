// Where the host keeps its records: a small key-value store with safe "read, change, write back".
//
// Every part of the host uses only these operations, so the same code runs as one long-running
// server (records in JSON files) or as serverless functions with many copies running at once
// (records in Redis, for example Vercel KV or Upstash):
//
//   get(key)                         the value, or null
//   getMany(keys)                    values in the same order (null where missing)
//   put(key, value, { ttlMs, ifAbsent })
//                                    write; with ifAbsent, only if nothing is there (returns false if
//                                    something was). ttlMs makes the record disappear after that time.
//   update(key, fn, { ttlMs })       read the value, compute fn(value) and write it back, only if nobody
//                                    changed it in between (compare-and-swap; retried if they did).
//                                    fn returns the new value, undefined to leave it, or null to delete.
//                                    fn may run more than once, so it must not have side effects.
//   del(key)
//   incr(key, by, { ttlMs })         add to a counter and return the new total (the time limit is set
//                                    when the counter is created)
//   list(prefix)                     every { key, value } whose key starts with prefix (for the author's
//                                    dashboard; slow on very large stores)
//   count(key, { name: by, … })      add to several counters kept together under one key. For numbers
//                                    where losing the last seconds in a crash is fine: the file store
//                                    writes them to disk a little later, many at once
//   counts(key)                      those counters, { name: number } ({} if there are none)
//
// Values are plain JSON. Keys are short strings like "link:ln_abc" (see host/README.md).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const SAVE_COUNTERS_AFTER = 5000; // ms
const clone = (v) => (v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)));

// ---------- JSON files (one server process) ----------
// Records live in memory and in one JSON file per key prefix ("link.json" holds every "link:…").
// Each save writes a temporary file, flushes it to disk and renames it over the old one, so a crash
// leaves the old file or the new one, never half of one. Saves of one file happen one at a time
// (a single-writer queue). Only one server process may use a data folder at a time.
export class FileStore {
  constructor(dir, { now = () => Date.now() } = {}) {
    this.dir = path.resolve(dir);
    this.now = now;
    this.shards = new Map(); // prefix -> Map(key -> { v, e })
    this.queues = new Map();
    this.soon = new Map(); // prefix -> timer: counters not written yet
    this.kind = 'file';
  }

  async open() {
    await fsp.mkdir(this.dir, { recursive: true, mode: 0o700 });
    for (const name of fs.readdirSync(this.dir)) {
      if (!name.endsWith('.json') || name.startsWith('.')) continue;
      let data;
      try {
        data = JSON.parse(fs.readFileSync(path.join(this.dir, name), 'utf8'));
      } catch (e) {
        throw new Error(`The data file ${path.join(this.dir, name)} is damaged (${e.message}). Restore it from a backup.`);
      }
      this.shards.set(name.slice(0, -5), new Map(Object.entries(data)));
    }
    return this;
  }

  shardOf(key) {
    const prefix = String(key).split(':')[0].replace(/[^A-Za-z0-9_-]/g, '_') || '_';
    if (!this.shards.has(prefix)) this.shards.set(prefix, new Map());
    return { prefix, map: this.shards.get(prefix) };
  }

  live(rec) {
    return rec && (!rec.e || rec.e > this.now()) ? rec : null;
  }

  async get(key) {
    const rec = this.live(this.shardOf(key).map.get(key));
    return rec ? clone(rec.v) : null;
  }

  async getMany(keys) {
    return Promise.all(keys.map((k) => this.get(k)));
  }

  write(key, value, ttlMs) {
    const { prefix, map } = this.shardOf(key);
    if (value === null) map.delete(key);
    else map.set(key, ttlMs ? { v: clone(value), e: this.now() + ttlMs } : { v: clone(value) });
    return this.save(prefix);
  }

  async put(key, value, { ttlMs, ifAbsent } = {}) {
    if (ifAbsent && this.live(this.shardOf(key).map.get(key))) return false;
    await this.write(key, value, ttlMs);
    return true;
  }

  async update(key, fn, { ttlMs } = {}) {
    const rec = this.live(this.shardOf(key).map.get(key));
    const cur = rec ? clone(rec.v) : null;
    const next = fn(cur);
    if (next === undefined) return cur;
    // Keep the record's existing time limit unless a new one is given.
    await this.write(key, next, ttlMs || (rec && rec.e ? rec.e - this.now() : undefined));
    return next === null ? null : clone(next);
  }

  async del(key) {
    await this.write(key, null);
  }

  async incr(key, by = 1, { ttlMs } = {}) {
    const rec = this.live(this.shardOf(key).map.get(key));
    const v = (rec ? Number(rec.v) : 0) + by;
    await this.write(key, v, rec && rec.e ? rec.e - this.now() : ttlMs);
    return v;
  }

  async count(key, adds) {
    const { prefix, map } = this.shardOf(key);
    const rec = map.get(key) || { v: {} };
    for (const [name, by] of Object.entries(adds)) rec.v[name] = (rec.v[name] || 0) + by;
    map.set(key, rec);
    if (this.soon.has(prefix)) return;
    const timer = setTimeout(() => {
      this.soon.delete(prefix);
      this.save(prefix).catch((e) => console.error('[host] counters not saved:', e.message));
    }, SAVE_COUNTERS_AFTER);
    timer.unref();
    this.soon.set(prefix, timer);
  }

  async counts(key) {
    return (await this.get(key)) || {};
  }

  async list(prefix) {
    const out = [];
    for (const map of this.shards.values()) for (const [k, rec] of map) if (k.startsWith(prefix) && this.live(rec)) out.push({ key: k, value: clone(rec.v) });
    return out;
  }

  // Forget records whose time is up (also done when they are read).
  async sweep() {
    const t = this.now();
    for (const [prefix, map] of this.shards) {
      let changed = false;
      for (const [k, rec] of map) if (rec.e && rec.e <= t) (map.delete(k), (changed = true));
      if (changed) await this.save(prefix);
    }
  }

  save(prefix) {
    const q = this.queues.get(prefix) || { waiting: null, tail: Promise.resolve() };
    this.queues.set(prefix, q);
    if (q.waiting) return q.waiting; // a save that hasn't started yet will include this change
    q.waiting = q.tail.then(() => {
      q.waiting = null;
      return this.writeFile(prefix);
    });
    q.tail = q.waiting.catch(() => {});
    return q.waiting;
  }

  async writeFile(prefix) {
    const file = path.join(this.dir, `${prefix}.json`);
    if (!this.shards.get(prefix).size) return fsp.rm(file, { force: true }); // nothing left in it
    const tmp = path.join(this.dir, `.${prefix}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
    const text = JSON.stringify(Object.fromEntries(this.shards.get(prefix)));
    const fh = await fsp.open(tmp, 'w', 0o600);
    try {
      await fh.writeFile(text, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    await fsp.rename(tmp, file);
  }

  async close() {
    for (const [prefix, timer] of this.soon) {
      clearTimeout(timer);
      this.save(prefix).catch(() => {});
    }
    this.soon.clear();
    await Promise.all([...this.queues.values()].map((q) => q.tail));
  }
}

// ---------- Redis over HTTPS (Vercel KV, Upstash) ----------
// Each command is POST <url> with a JSON array body (["GET", "key"]) and "Authorization: Bearer
// <token>"; the answer is { "result": … }. Compare-and-swap and counters with a time limit run as
// small Lua scripts, so they are atomic inside Redis even with many function copies running.

// Replace KEYS[1] with ARGV[2] only if it still holds ARGV[1] ("__absent__" = nothing there).
// ARGV[2] "__delete__" deletes it. ARGV[3] is a time limit in ms, or "" for none, or "keep" to keep the current one.
export const CAS_SCRIPT = `local cur = redis.call('GET', KEYS[1])
if ARGV[1] == '__absent__' then
  if cur then return 0 end
elseif cur ~= ARGV[1] then
  return 0
end
if ARGV[2] == '__delete__' then
  redis.call('DEL', KEYS[1])
  return 1
end
if ARGV[3] == 'keep' then
  local ttl = redis.call('PTTL', KEYS[1])
  if ttl > 0 then redis.call('SET', KEYS[1], ARGV[2], 'PX', ttl) else redis.call('SET', KEYS[1], ARGV[2]) end
elseif ARGV[3] ~= '' then
  redis.call('SET', KEYS[1], ARGV[2], 'PX', ARGV[3])
else
  redis.call('SET', KEYS[1], ARGV[2])
end
return 1`;

// Add ARGV[1] to the counter KEYS[1]; a new counter gets the time limit ARGV[2] (ms, or "" for none).
export const INCR_SCRIPT = `local v = redis.call('INCRBY', KEYS[1], ARGV[1])
if v == tonumber(ARGV[1]) and ARGV[2] ~= '' then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return v`;

// Add to several counters in the hash KEYS[1]: ARGV is name, number, name, number, …
export const COUNT_SCRIPT = `for i = 1, #ARGV, 2 do redis.call('HINCRBY', KEYS[1], ARGV[i], ARGV[i + 1]) end
return 1`;

export class RedisRestStore {
  constructor({ url, token, prefix = 'os:', fetchImpl = globalThis.fetch }) {
    if (!url || !token) throw new Error('The Redis store needs a REST address and token');
    this.url = url.replace(/\/$/, '');
    this.token = token;
    this.prefix = prefix;
    this.fetch = fetchImpl;
    this.kind = 'redis';
  }

  async open() {
    await this.cmd('GET', this.prefix + 'ping');
    return this;
  }

  async cmd(...args) {
    const res = await this.fetch(this.url, { method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args.map(String)) });
    let json;
    try {
      json = await res.json();
    } catch {
      throw new Error(`Redis store: answered ${res.status} without JSON`);
    }
    if (!res.ok || json.error) throw new Error(`Redis store: ${json.error || res.status}`);
    return json.result;
  }

  k(key) {
    return this.prefix + key;
  }

  async get(key) {
    const raw = await this.cmd('GET', this.k(key));
    return raw === null || raw === undefined ? null : JSON.parse(raw);
  }

  async getMany(keys) {
    if (!keys.length) return [];
    const out = [];
    for (let i = 0; i < keys.length; i += 200) {
      const raws = await this.cmd('MGET', ...keys.slice(i, i + 200).map((k) => this.k(k)));
      for (const raw of raws) out.push(raw === null || raw === undefined ? null : JSON.parse(raw));
    }
    return out;
  }

  async put(key, value, { ttlMs, ifAbsent } = {}) {
    const args = ['SET', this.k(key), JSON.stringify(value)];
    if (ttlMs) args.push('PX', Math.max(1, Math.ceil(ttlMs)));
    if (ifAbsent) args.push('NX');
    const r = await this.cmd(...args);
    return r === 'OK';
  }

  async update(key, fn, { ttlMs } = {}) {
    for (let attempt = 0; attempt < 25; attempt++) {
      const raw = await this.cmd('GET', this.k(key));
      const cur = raw === null || raw === undefined ? null : JSON.parse(raw);
      const next = fn(clone(cur));
      if (next === undefined) return cur;
      const ok = await this.cmd('EVAL', CAS_SCRIPT, 1, this.k(key), raw === null || raw === undefined ? '__absent__' : raw, next === null ? '__delete__' : JSON.stringify(next), ttlMs ? Math.ceil(ttlMs) : 'keep');
      if (Number(ok) === 1) return next === null ? null : clone(next);
      await new Promise((r) => setTimeout(r, Math.random() * 10 * (attempt + 1)));
    }
    throw new Error(`Redis store: ${key} kept changing; try again`);
  }

  async del(key) {
    await this.cmd('DEL', this.k(key));
  }

  async incr(key, by = 1, { ttlMs } = {}) {
    return Number(await this.cmd('EVAL', INCR_SCRIPT, 1, this.k(key), by, ttlMs ? Math.ceil(ttlMs) : ''));
  }

  async count(key, adds) {
    await this.cmd('EVAL', COUNT_SCRIPT, 1, this.k(key), ...Object.entries(adds).flat());
  }

  async counts(key) {
    const flat = (await this.cmd('HGETALL', this.k(key))) || [];
    const out = {};
    for (let i = 0; i < flat.length; i += 2) out[flat[i]] = Number(flat[i + 1]);
    return out;
  }

  async list(prefix) {
    const keys = [];
    let cursor = '0';
    do {
      const [next, batch] = await this.cmd('SCAN', cursor, 'MATCH', this.k(prefix) + '*', 'COUNT', 500);
      cursor = String(next);
      keys.push(...batch);
    } while (cursor !== '0');
    const plain = [...new Set(keys)].map((k) => k.slice(this.prefix.length));
    const values = await this.getMany(plain);
    return plain.map((key, i) => ({ key, value: values[i] })).filter((r) => r.value !== null);
  }

  async sweep() {} // Redis forgets expired records by itself

  async close() {}
}

// The store the configuration asks for. On serverless hosts (Vercel) only Redis works: their disks
// are read-only and each function copy has its own memory.
export function openStore(config, { env = process.env, now, fetchImpl } = {}) {
  const s = config.store || {};
  const url = s.url || env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env[s.token_env || ''] || env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  const type = s.type || (url && token ? 'redis' : 'file');
  if (type === 'redis') return new RedisRestStore({ url, token, prefix: s.prefix || 'os:', fetchImpl }).open();
  if (env.VERCEL) throw new Error('On Vercel the host needs a Redis store: connect Vercel KV or Upstash (KV_REST_API_URL and KV_REST_API_TOKEN).');
  return new FileStore(config.data, { now }).open();
}
