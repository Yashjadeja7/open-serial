'use strict';
// Keeps clubs in a Postgres database. `query(sql, params)` resolves to rows, so the same code runs on
// Neon's HTTP endpoint (neonQuery, for function hosts) and on a Postgres inside the tests.

const TABLES = [
  `CREATE TABLE IF NOT EXISTS clubs (code text PRIMARY KEY, name text NOT NULL, about text NOT NULL DEFAULT '', adding text NOT NULL, owner text NOT NULL, created text NOT NULL, changed text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS novels (address text PRIMARY KEY, id text, key text, print text, item text NOT NULL, checked text NOT NULL, seen text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS listings (code text NOT NULL REFERENCES clubs(code) ON DELETE CASCADE, address text NOT NULL REFERENCES novels(address) ON DELETE CASCADE, state text NOT NULL, added text NOT NULL, why text, reports integer NOT NULL DEFAULT 0, PRIMARY KEY (code, address))`,
  `CREATE INDEX IF NOT EXISTS listings_address ON listings (address)`,
  `CREATE INDEX IF NOT EXISTS novels_checked ON novels (checked)`,
  `CREATE TABLE IF NOT EXISTS hits (key text PRIMARY KEY, n integer NOT NULL, until bigint NOT NULL)`,
  // Later additions are tables of their own, so a database from before them keeps working as it is.
  `CREATE TABLE IF NOT EXISTS reports (n bigserial PRIMARY KEY, box text NOT NULL, address text NOT NULL, reason text NOT NULL, note text, original text, contact text, at text NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS reports_box ON reports (box, address)`,
  `CREATE TABLE IF NOT EXISTS seals (address text PRIMARY KEY, key text, item text NOT NULL)`,
];

// One statement per request over HTTPS, the way Neon's own serverless driver sends them.
function neonQuery(databaseUrl, { fetch = globalThis.fetch } = {}) {
  const host = new URL(databaseUrl).hostname.replace(/^[^.]+\./, 'api.');
  return async (sql, params = []) => {
    const res = await fetch(`https://${host}/sql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': databaseUrl },
      body: JSON.stringify({ query: sql, params }),
      signal: AbortSignal.timeout(9000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) throw new Error(`database: ${(data && data.message) || `status ${res.status}`}`); // never the address: it holds the password
    return data.rows;
  };
}

function sqlStore(query) {
  let ready = null;
  const q = async (sql, params) => {
    if (!ready) ready = (async () => { for (const t of TABLES) await query(t); })().catch((e) => { ready = null; throw e; });
    await ready;
    return query(sql, params);
  };
  const one = async (sql, params) => (await q(sql, params))[0] || null;
  const novel = (r) => (r ? { ...r, item: JSON.parse(r.item) } : null);
  const COLUMNS = new Set(['name', 'about', 'adding', 'changed', 'owner']);
  return {
    async createClub(c) { return Boolean(await one('INSERT INTO clubs (code, name, about, adding, owner, created, changed) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING code', [c.code, c.name, c.about, c.adding, c.owner, c.created, c.changed])); },
    async club(code) { return one('SELECT * FROM clubs WHERE code = $1', [code]); },
    async updateClub(code, patch) {
      const keys = Object.keys(patch).filter((k) => COLUMNS.has(k));
      return one(`UPDATE clubs SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE code = $1 RETURNING *`, [code, ...keys.map((k) => patch[k])]);
    },
    async deleteClub(code) { await q('DELETE FROM clubs WHERE code = $1', [code]); await q('DELETE FROM reports WHERE box = $1', [code]); },
    async novel(address) { return novel(await one('SELECT * FROM novels WHERE address = $1', [address])); },
    async saveNovel(n) { await q('INSERT INTO novels (address, id, key, print, item, checked, seen) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (address) DO UPDATE SET id = $2, key = $3, print = $4, item = $5, checked = $6, seen = $7', [n.address, n.id, n.key, n.print, JSON.stringify(n.item), n.checked, n.seen]); },
    async failed(address, at = new Date().toISOString()) { await q('UPDATE novels SET checked = $2 WHERE address = $1', [address, at]); },
    async dropNovel(address) { await q('DELETE FROM novels WHERE address = $1', [address]); await q('DELETE FROM seals WHERE address = $1', [address]); },
    async clubsWith(address) { return (await q('SELECT code FROM listings WHERE address = $1', [address])).map((r) => r.code); },
    async listing(code, address) { return one('SELECT state, added, why, reports FROM listings WHERE code = $1 AND address = $2', [code, address]); },
    async setListing(code, address, state, added, why = null) { await q('INSERT INTO listings (code, address, state, added, why) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (code, address) DO UPDATE SET state = $3, why = $5, reports = 0', [code, address, state, added, why]); },
    async report(code, address) { await q('UPDATE listings SET reports = reports + 1 WHERE code = $1 AND address = $2', [code, address]); },
    // What people wrote. box: a club's code, or '' for whoever runs the service.
    async addReport(box, r, keep) {
      await q('INSERT INTO reports (box, address, reason, note, original, contact, at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [box, r.address, r.reason, r.note, r.original, r.contact, r.at]);
      await q('DELETE FROM reports WHERE box = $1 AND address = $2 AND n NOT IN (SELECT n FROM reports WHERE box = $1 AND address = $2 ORDER BY n DESC LIMIT $3::integer)', [box, r.address, keep]);
    },
    async reports(box, limit = 1000) { return q('SELECT address, reason, note, original, contact, at FROM reports WHERE box = $1 ORDER BY n DESC LIMIT $2::integer', [box, limit]); },
    async clearReports(box, address) { await q('DELETE FROM reports WHERE box = $1 AND address = $2', [box, address]); },
    // The seal now at an address, when it isn't the one we know: { key, item }.
    async newSeal(address) { return novel(await one('SELECT key, item FROM seals WHERE address = $1', [address])); },
    async setNewSeal(address, seal) {
      if (seal) await q('INSERT INTO seals (address, key, item) VALUES ($1,$2,$3) ON CONFLICT (address) DO UPDATE SET key = $2, item = $3', [address, seal.key, JSON.stringify(seal.item)]);
      else await q('DELETE FROM seals WHERE address = $1', [address]);
    },
    async removeListing(code, address) { await q('DELETE FROM listings WHERE code = $1 AND address = $2', [code, address]); },
    async listed(code, limit = 5000) {
      return (await q(`SELECT n.*, l.state, l.added, l.why, l.reports FROM listings l JOIN novels n ON n.address = l.address WHERE l.code = $1 ORDER BY (n.item::jsonb ->> 'updated') DESC NULLS LAST, n.address LIMIT $2::integer`, [code, limit])).map(novel);
    },
    async stale(before, limit, code = null) {
      const rows = code
        ? await q('SELECT n.address FROM novels n JOIN listings l ON l.address = n.address WHERE l.code = $1 AND n.checked < $2 ORDER BY n.checked LIMIT $3::integer', [code, before, limit])
        : await q('SELECT n.address FROM novels n WHERE n.checked < $1 AND EXISTS (SELECT 1 FROM listings l WHERE l.address = n.address) ORDER BY n.checked LIMIT $2::integer', [before, limit]);
      return rows.map((r) => r.address);
    },
    async hit(key, seconds) {
      const at = Date.now();
      return Number((await one('INSERT INTO hits (key, n, until) VALUES ($1, 1, $2::bigint) ON CONFLICT (key) DO UPDATE SET n = CASE WHEN hits.until > $3::bigint THEN hits.n + 1 ELSE 1 END, until = CASE WHEN hits.until > $3::bigint THEN hits.until ELSE $2::bigint END RETURNING n', [key, at + seconds * 1000, at])).n);
    },
    async tidy(reportsBefore = '') {
      await q('DELETE FROM hits WHERE until < $1::bigint', [Date.now()]);
      await q('DELETE FROM reports WHERE at < $1', [reportsBefore]);
      await q('DELETE FROM novels n WHERE NOT EXISTS (SELECT 1 FROM listings l WHERE l.address = n.address)');
    },
  };
}

module.exports = { sqlStore, neonQuery };
