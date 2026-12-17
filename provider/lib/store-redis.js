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
  // KEYS: key. Read it and delete it at once (works on Redis versions without GETDEL).
  take: `local v = redis.call('GET', KEYS[1])
if v then redis.call('DEL', KEYS[1]) end
return v`,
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
  async close() {}
}

module.exports = { RedisRestStore, SCRIPTS };
