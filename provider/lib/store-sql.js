'use strict';
// A store in a Postgres database (Neon, over HTTPS), for providers that run as many short-lived
// functions (Vercel, Netlify) where nothing can be kept in memory between requests.
//
// `query(sql, params)` resolves to rows, so the same code runs on Neon's HTTPS address (neonQuery)
// and on a Postgres inside the tests. Every method is one statement where it has to be all-or-nothing.
//
//   osp_items     small records and Libraries; `version` for compare-and-swap, `until` for expiry
//   osp_members   small sets of strings (indexes)
//   osp_counts    counters, many under one key
//   osp_files     each account's files (already encrypted); `at` is when it was last sent or mentioned
//   osp_space     how much each account keeps; the CHECK makes going over the limit impossible

const TABLES = [
  'CREATE TABLE IF NOT EXISTS osp_items (key text PRIMARY KEY, value text NOT NULL, version text, until bigint)',
  'CREATE INDEX IF NOT EXISTS osp_items_until ON osp_items (until) WHERE until IS NOT NULL',
  'CREATE TABLE IF NOT EXISTS osp_members (key text NOT NULL, member text NOT NULL, PRIMARY KEY (key, member))',
  'CREATE TABLE IF NOT EXISTS osp_counts (key text NOT NULL, name text NOT NULL, n bigint NOT NULL, PRIMARY KEY (key, name))',
  'CREATE TABLE IF NOT EXISTS osp_files (owner text NOT NULL, name text NOT NULL, size bigint NOT NULL, at bigint NOT NULL, bytes bytea NOT NULL, PRIMARY KEY (owner, name))',
  'CREATE TABLE IF NOT EXISTS osp_space (owner text PRIMARY KEY, used bigint NOT NULL, cap bigint NOT NULL, CONSTRAINT osp_space_room CHECK (used <= cap))',
];

// One statement per request over HTTPS, the way Neon's own serverless driver sends them.
function neonQuery(databaseUrl, { fetch = globalThis.fetch, timeoutMs = 15000 } = {}) {
  const host = new URL(databaseUrl).hostname.replace(/^[^.]+\./, 'api.');
  return async (sql, params = []) => {
    const res = await fetch(`https://${host}/sql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': databaseUrl },
      body: JSON.stringify({ query: sql, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => null);
    // Never put the address in an error: it holds the password.
    if (!res.ok || !data) throw Object.assign(new Error(`database: ${(data && data.message) || `status ${res.status}`}`), { code: data && data.code });
    return data.rows;
  };
}

const now = () => Date.now();
const until = (ttl) => (ttl ? now() + Math.ceil(ttl * 1000) : null);
const list = (values) => JSON.stringify([...values]);
const FROM_LIST = 'SELECT jsonb_array_elements_text($LIST::text::jsonb)'; // a list sent as one value
const inList = (n) => FROM_LIST.replace('LIST', String(n));

class SqlStore {
  constructor(query) { this.run = query; }

  // The tables are made the first time something is missing, so a warm database costs nothing extra.
  async q(sql, params) {
    try {
      return await this.run(sql, params);
    } catch (err) {
      if (err.code === '40P01') return this.run(sql, params); // two statements waited for each other: the database undid this one
      if (err.code !== '42P01') throw err; // "that table doesn't exist"
      this.making ||= this.makeTables().finally(() => { this.making = null; });
      await this.making;
      return this.run(sql, params);
    }
  }
  async makeTables() {
    for (const t of TABLES) {
      try { await this.run(t); } catch (err) {
        if (!['23505', '42P07', '42710'].includes(err.code)) throw err; // another function made it at the same moment
      }
    }
  }

  // ---------- records ----------

  async get(key) { return (await this.getVersioned(key)).value; }
  async getVersioned(key) {
    const [row] = await this.q('SELECT value, version FROM osp_items WHERE key = $1 AND (until IS NULL OR until > $2::bigint)', [key, now()]);
    return row ? { value: JSON.parse(row.value), version: row.version ?? null } : { value: null, version: null };
  }
  async getMany(keys) {
    if (!keys.length) return [];
    const rows = await this.q(`SELECT key, value FROM osp_items WHERE key IN (${inList(1)}) AND (until IS NULL OR until > $2::bigint)`, [list(new Set(keys)), now()]);
    const found = new Map(rows.map((r) => [r.key, r.value]));
    return keys.map((k) => (found.has(k) ? JSON.parse(found.get(k)) : null));
  }
  async put(key, value, { ttl } = {}) {
    await this.q('INSERT INTO osp_items (key, value, until) VALUES ($1, $2, $3::bigint) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = NULL, until = EXCLUDED.until', [key, JSON.stringify(value), until(ttl)]);
  }
  async add(key, value, { ttl } = {}) {
    const rows = await this.q(`INSERT INTO osp_items (key, value, until) VALUES ($1, $2, $3::bigint)
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = NULL, until = EXCLUDED.until WHERE osp_items.until <= $4::bigint RETURNING key`, [key, JSON.stringify(value), until(ttl), now()]);
    return rows.length === 1;
  }
  async del(key) {
    await this.q('WITH m AS (DELETE FROM osp_members WHERE key = $1), c AS (DELETE FROM osp_counts WHERE key = $1) DELETE FROM osp_items WHERE key = $1', [key]);
  }
  async delVersioned(key) { await this.del(key); }
  async take(key) {
    const [row] = await this.q('DELETE FROM osp_items WHERE key = $1 RETURNING value, until', [key]);
    return row && (row.until === null || Number(row.until) > now()) ? JSON.parse(row.value) : null;
  }
  async incr(key, ttl) {
    const [row] = await this.q(`INSERT INTO osp_items (key, value, until) VALUES ($1, '1', $2::bigint)
      ON CONFLICT (key) DO UPDATE SET value = CASE WHEN osp_items.until > $3::bigint THEN (osp_items.value::bigint + 1)::text ELSE '1' END,
        until = CASE WHEN osp_items.until > $3::bigint THEN osp_items.until ELSE EXCLUDED.until END RETURNING value`, [key, until(ttl), now()]);
    if (Math.random() < 0.01) await this.q('DELETE FROM osp_items WHERE until < $1::bigint', [now()]); // now and then, clear out what has expired
    return Number(row.value);
  }
  async count(key, adds) {
    const sorted = Object.entries(adds).sort(([a], [b]) => (a < b ? -1 : 1)); // always the same order, so two never wait for each other
    const rows = await this.q(`INSERT INTO osp_counts (key, name, n) SELECT $1, x->>0, (x->>1)::bigint FROM jsonb_array_elements($2::text::jsonb) x
      ON CONFLICT (key, name) DO UPDATE SET n = osp_counts.n + EXCLUDED.n RETURNING (xmax = 0) AS fresh`, [key, JSON.stringify(sorted)]);
    return rows.some((r) => r.fresh);
  }
  async counts(key) {
    return Object.fromEntries((await this.q('SELECT name, n FROM osp_counts WHERE key = $1', [key])).map((r) => [r.name, Number(r.n)]));
  }
  async putIfVersion(key, expected, value, version) {
    const rows = expected === null
      ? await this.q('INSERT INTO osp_items (key, value, version) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING key', [key, JSON.stringify(value), version])
      : await this.q('UPDATE osp_items SET value = $2, version = $3 WHERE key = $1 AND version = $4 RETURNING key', [key, JSON.stringify(value), version, expected]);
    return rows.length === 1;
  }

  // ---------- sets ----------

  async setAdd(key, ...members) { if (members.length) await this.batch([['setAdd', key, ...members]]); }
  async setRemove(key, ...members) { if (members.length) await this.batch([['setRemove', key, ...members]]); }
  async setMembers(key) { return (await this.q('SELECT member FROM osp_members WHERE key = $1', [key])).map((r) => r.member); }

  // Many changes at once: changes of the same kind next to each other go as one statement.
  async batch(ops) {
    for (let i = 0; i < ops.length;) {
      const op = ops[i][0];
      const same = [];
      while (i < ops.length && ops[i][0] === op) same.push(ops[i++].slice(1));
      const pairs = JSON.stringify(same.flatMap(([key, ...args]) => args.map((m) => [key, m])));
      if (op === 'setAdd') await this.q('INSERT INTO osp_members (key, member) SELECT DISTINCT x->>0, x->>1 FROM jsonb_array_elements($1::text::jsonb) x ON CONFLICT DO NOTHING', [pairs]);
      else if (op === 'setRemove') await this.q('DELETE FROM osp_members WHERE (key, member) IN (SELECT x->>0, x->>1 FROM jsonb_array_elements($1::text::jsonb) x)', [pairs]);
      else if (op === 'del') await this.q(`WITH m AS (DELETE FROM osp_members WHERE key IN (${inList(1)})), c AS (DELETE FROM osp_counts WHERE key IN (${inList(1)}))
        DELETE FROM osp_items WHERE key IN (${inList(1)})`, [list(same.map(([key]) => key))]);
      else if (op === 'put') {
        const last = new Map(same.map(([key, value]) => [key, JSON.stringify(value)]));
        await this.q('INSERT INTO osp_items (key, value) SELECT x->>0, x->>1 FROM jsonb_array_elements($1::text::jsonb) x ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = NULL, until = NULL', [list(last)]);
      } else throw new Error(`Unknown batch operation ${op}`);
    }
  }

  // ---------- files (see store.js) ----------

  async putBlob(owner, name, bytes, { size, at, max }) {
    try {
      // The file and the space it takes are counted in one statement: both happen, or neither.
      const [row] = await this.q(`WITH sent AS (
          INSERT INTO osp_files (owner, name, size, at, bytes) VALUES ($1, $2, $3::bigint, $4::bigint, decode($5, 'base64'))
          ON CONFLICT (owner, name) DO UPDATE SET at = GREATEST(osp_files.at, EXCLUDED.at) RETURNING size, (xmax = 0) AS fresh),
        room AS (
          INSERT INTO osp_space (owner, used, cap) SELECT $1, size, $6::bigint FROM sent WHERE fresh
          ON CONFLICT (owner) DO UPDATE SET used = osp_space.used + EXCLUDED.used, cap = EXCLUDED.cap)
        SELECT CASE WHEN fresh THEN 'new' ELSE 'kept' END AS answer FROM sent`, [owner, name, size, at, Buffer.from(bytes).toString('base64'), max]);
      return row.answer;
    } catch (err) {
      if (err.code === '23514') return 'full'; // the CHECK on osp_space
      throw err;
    }
  }
  async getBlob(owner, name) {
    const [row] = await this.q("SELECT encode(bytes, 'base64') AS bytes FROM osp_files WHERE owner = $1 AND name = $2", [owner, name]);
    return row ? Buffer.from(row.bytes, 'base64') : null;
  }
  async holdBlobs(owner, names, { at, stale }) {
    if (!names.length) return new Map();
    const wanted = list(names);
    // Two statements on purpose: the second only sees files that survived until the first was done.
    await this.q(`UPDATE osp_files SET at = $3::bigint WHERE owner = $1 AND at < $4::bigint AND name IN (${inList(2)})`, [owner, wanted, at, stale]);
    const rows = await this.q(`SELECT name, size FROM osp_files WHERE owner = $1 AND name IN (${inList(2)})`, [owner, wanted]);
    return new Map(rows.map((r) => [r.name, Number(r.size)]));
  }
  async delBlobs(owner, { before = null, keep = [], small = 0 } = {}) {
    const rows = await this.q(`WITH gone AS (
        DELETE FROM osp_files WHERE owner = $1 AND ($2::bigint IS NULL OR at < $2::bigint) AND name NOT IN (${inList(3)}) RETURNING size, bytes),
        room AS (UPDATE osp_space SET used = used - (SELECT coalesce(sum(size), 0) FROM gone) WHERE owner = $1)
      SELECT encode(bytes, 'base64') AS bytes FROM gone WHERE length(bytes) <= $4::int`, [owner, before, list(keep), small]);
    if (before === null) await this.q('DELETE FROM osp_space WHERE owner = $1 AND used = 0', [owner]);
    return rows.map((r) => Buffer.from(r.bytes, 'base64'));
  }
  async blobSpace(owner) {
    const [row] = await this.q('SELECT used FROM osp_space WHERE owner = $1', [owner]);
    return row ? Number(row.used) : 0;
  }

  async close() {}
}

module.exports = { SqlStore, neonQuery };
