'use strict';
// A store on Redis over its REST interface (Upstash, Vercel KV), for providers that run as many
// short-lived functions (Vercel, Netlify) where nothing can be kept in memory between requests.
//
// Each command is one HTTPS request: POST <url> with a JSON array (["SET","key","value"]) and
// "Authorization: Bearer <token>"; the answer is { "result": … } or { "error": "…" }.
// Steps that must happen together (compare-and-swap, counters that expire) are small Lua scripts
// run with EVAL, so they're atomic on the Redis server. Many independent changes go as one
// pipeline (POST <url>/pipeline with a list of commands).

const SCRIPTS = {
  // KEYS: value key, version key. ARGV: expected version ('' = must not exist), new value, new version.
  putIfVersion: `local cur = redis.call('GET', KEYS[2])
if (cur == false and ARGV[1] == '') or cur == ARGV[1] then
  redis.call('SET', KEYS[1], ARGV[2])
  redis.call('SET', KEYS[2], ARGV[3])
  return 1
end
return 0`,
  // KEYS: counter. ARGV: seconds until it resets. Returns the new count.
  incr: `local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n`,
  // KEYS: a hash of counters. ARGV: name, how much to add, name, how much… Returns 1 if one of them is new.
  count: `local fresh = 0
for i = 1, #ARGV, 2 do
  if redis.call('HINCRBY', KEYS[1], ARGV[i], ARGV[i + 1]) == tonumber(ARGV[i + 1]) then fresh = 1 end
end
return fresh`,
  // KEYS: key. Read it and delete it at once (works on Redis versions without GETDEL).
  take: `local v = redis.call('GET', KEYS[1])
if v then redis.call('DEL', KEYS[1]) end
return v`,
  // Files. KEYS: what's there (a hash of name -> "size when"), bytes in use, the file itself.
  // ARGV: name, size, now, most bytes allowed, the bytes (base64).
  putBlob: `local there = redis.call('HGET', KEYS[1], ARGV[1])
if there then
  redis.call('HSET', KEYS[1], ARGV[1], string.match(there, '^%d+')..' '..ARGV[3])
  return 'kept'
end
if tonumber(redis.call('GET', KEYS[2]) or '0') + tonumber(ARGV[2]) > tonumber(ARGV[4]) then return 'full' end
redis.call('SET', KEYS[3], ARGV[5])
redis.call('HSET', KEYS[1], ARGV[1], ARGV[2]..' '..ARGV[3])
redis.call('INCRBY', KEYS[2], ARGV[2])
return 'new'`,
  // KEYS: what's there. ARGV: now, held before this counts as stale, names… Returns name, size, name, size…
  holdBlobs: `local out = {}
for i = 3, #ARGV do
  local there = redis.call('HGET', KEYS[1], ARGV[i])
  if there then
    local size, at = string.match(there, '^(%d+) (%d+)$')
    if tonumber(at) < tonumber(ARGV[2]) then redis.call('HSET', KEYS[1], ARGV[i], size..' '..ARGV[1]) end
    out[#out + 1] = ARGV[i]
    out[#out + 1] = size
  end
end
return out`,
  // KEYS: what's there, bytes in use. ARGV: held before, start of the files' keys, the longest to answer with, names to
  // keep… Returns the removed files that are no longer than that (base64).
  delBlobs: `local keep = {}
local out = {}
for i = 4, #ARGV do keep[ARGV[i]] = true end
local all = redis.call('HGETALL', KEYS[1])
for i = 1, #all, 2 do
  local size, at = string.match(all[i + 1], '^(%d+) (%d+)$')
  if not keep[all[i]] and (ARGV[1] == '' or tonumber(at) < tonumber(ARGV[1])) then
    redis.call('HDEL', KEYS[1], all[i])
    if redis.call('STRLEN', ARGV[2]..all[i]) <= tonumber(ARGV[3]) then out[#out + 1] = redis.call('GET', ARGV[2]..all[i]) end
    redis.call('DEL', ARGV[2]..all[i])
    redis.call('DECRBY', KEYS[2], size)
  end
end
if redis.call('EXISTS', KEYS[1]) == 0 then redis.call('DEL', KEYS[2]) end
return out`,
};

class RedisRestStore {
  // url, token: from KV_REST_API_URL / KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN.
  // prefix keeps this provider's keys apart if the database is shared.
  constructor({ url, token, prefix = 'osp:', fetch: fetchFn = globalThis.fetch, timeoutMs = 10000 }) {
    if (!url || !token) throw new Error('The Redis REST store needs a URL and a token');
    const u = new URL(url);
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) throw new Error('The Redis REST URL must use https');
    this.url = url.replace(/\/+$/, '');
    this.token = token;
    this.prefix = prefix;
    this.fetch = fetchFn;
    this.timeoutMs = timeoutMs;
  }

  async cmd(...args) {
    const res = await this.fetch(this.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args.map((a) => (typeof a === 'number' ? String(a) : a))),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    let data;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok || !data || data.error) throw new Error(`Redis REST ${args[0]} failed: ${(data && data.error) || res.status}`);
    return data.result;
  }

  k(key) { return this.prefix + key; }
  parse(raw) { return raw === null || raw === undefined ? null : JSON.parse(raw); }

  async get(key) { return this.parse(await this.cmd('GET', this.k(key))); }
  async getMany(keys) {
    const out = [];
    for (let i = 0; i < keys.length; i += 500) {
      const part = await this.cmd('MGET', ...keys.slice(i, i + 500).map((k) => this.k(k)));
      out.push(...part.map((r) => this.parse(r)));
    }
    return out;
  }
  async put(key, value, { ttl } = {}) {
    await this.cmd('SET', this.k(key), JSON.stringify(value), ...(ttl ? ['EX', Math.ceil(ttl)] : []));
  }
  async add(key, value, { ttl } = {}) {
    return (await this.cmd('SET', this.k(key), JSON.stringify(value), 'NX', ...(ttl ? ['EX', Math.ceil(ttl)] : []))) === 'OK';
  }
  async del(key) { await this.cmd('DEL', this.k(key)); }
  async take(key) { return this.parse(await this.cmd('EVAL', SCRIPTS.take, 1, this.k(key))); }
  async incr(key, ttl) { return Number(await this.cmd('EVAL', SCRIPTS.incr, 1, this.k(key), Math.ceil(ttl))); }
  async count(key, adds) { return Number(await this.cmd('EVAL', SCRIPTS.count, 1, this.k(key), ...Object.entries(adds).flat())) === 1; }
  async counts(key) {
    const flat = (await this.cmd('HGETALL', this.k(key))) || [];
    return Object.fromEntries(Array.from({ length: flat.length / 2 }, (_, i) => [flat[2 * i], Number(flat[2 * i + 1])]));
  }
  async getVersioned(key) {
    const [value, version] = await this.cmd('MGET', this.k(key), this.k(`${key}#version`));
    return { value: this.parse(value), version: version ?? null };
  }
  async putIfVersion(key, expected, value, version) {
    const ok = await this.cmd('EVAL', SCRIPTS.putIfVersion, 2, this.k(key), this.k(`${key}#version`), expected ?? '', JSON.stringify(value), version);
    return Number(ok) === 1;
  }
  async delVersioned(key) { await this.cmd('DEL', this.k(key), this.k(`${key}#version`)); }
  async setAdd(key, ...members) { if (members.length) await this.cmd('SADD', this.k(key), ...members); }
  async setRemove(key, ...members) { if (members.length) await this.cmd('SREM', this.k(key), ...members); }
  async setMembers(key) { return (await this.cmd('SMEMBERS', this.k(key))) || []; }

  // Many changes at once, sent as pipelines (POST <url>/pipeline with a list of commands).
  async batch(ops) {
    const commands = ops.map(([op, key, ...args]) => {
      if (op === 'setAdd') return ['SADD', this.k(key), ...args];
      if (op === 'setRemove') return ['SREM', this.k(key), ...args];
      if (op === 'put') return ['SET', this.k(key), JSON.stringify(args[0])];
      if (op === 'del') return ['DEL', this.k(key)];
      throw new Error(`Unknown batch operation ${op}`);
    });
    for (let i = 0; i < commands.length; i += 500) {
      const res = await this.fetch(`${this.url}/pipeline`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands.slice(i, i + 500)),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      let data;
      try { data = await res.json(); } catch { data = null; }
      const failed = !res.ok || !Array.isArray(data) ? (data && data.error) || res.status : (data.find((d) => d && d.error) || {}).error;
      if (failed) throw new Error(`Redis REST pipeline failed: ${failed}`);
    }
  }

  // ---------- files (see store.js) ----------

  blobKeys(owner) { return [this.k(`files:${owner}`), this.k(`space:${owner}`), this.k(`file:${owner}:`)]; }
  async putBlob(owner, name, bytes, { size, at, max }) {
    const [there, used, file] = this.blobKeys(owner);
    return this.cmd('EVAL', SCRIPTS.putBlob, 3, there, used, file + name, name, size, at, max, Buffer.from(bytes).toString('base64'));
  }
  async getBlob(owner, name) {
    const text = await this.cmd('GET', this.blobKeys(owner)[2] + name);
    return text === null || text === undefined ? null : Buffer.from(text, 'base64');
  }
  async holdBlobs(owner, names, { at, stale }) {
    const flat = names.length ? await this.cmd('EVAL', SCRIPTS.holdBlobs, 1, this.blobKeys(owner)[0], at, stale, ...names) : [];
    const out = new Map();
    for (let i = 0; i < flat.length; i += 2) out.set(flat[i], Number(flat[i + 1]));
    return out;
  }
  async delBlobs(owner, { before = '', keep = [], small = 0 } = {}) {
    const [there, used, file] = this.blobKeys(owner);
    const answer = await this.cmd('EVAL', SCRIPTS.delBlobs, 2, there, used, before, file, Math.ceil(small / 3) * 4, ...keep);
    return answer.filter(Boolean).map((b) => Buffer.from(b, 'base64'));
  }
  async blobSpace(owner) { return Number((await this.cmd('GET', this.blobKeys(owner)[1])) || 0); }

  async close() {}
}

module.exports = { RedisRestStore, SCRIPTS };
