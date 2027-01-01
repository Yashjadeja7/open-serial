// Keeps the bridge's few facts in a Postgres database. `query(sql, params)` resolves to rows, like in clubs/lib/store-sql.js.

const TABLES = [
  `CREATE TABLE IF NOT EXISTS novels (id text PRIMARY KEY, name text NOT NULL, address text NOT NULL, state text NOT NULL, next bigint NOT NULL, doc text NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS novels_name ON novels (name) WHERE state = 'on'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS novels_address ON novels (address) WHERE state = 'on'`,
  `CREATE INDEX IF NOT EXISTS novels_next ON novels (next) WHERE state = 'on'`,
  `CREATE TABLE IF NOT EXISTS followers (novel text NOT NULL, actor text NOT NULL, host text NOT NULL, inbox text NOT NULL, PRIMARY KEY (novel, actor))`,
  `CREATE INDEX IF NOT EXISTS followers_actor ON followers (actor)`,
  `CREATE INDEX IF NOT EXISTS followers_host ON followers (host)`,
  `CREATE TABLE IF NOT EXISTS posts (novel text NOT NULL, id text NOT NULL, at text NOT NULL, doc text NOT NULL, PRIMARY KEY (novel, id))`,
  `CREATE TABLE IF NOT EXISTS queue (n bigserial PRIMARY KEY, novel text NOT NULL, host text NOT NULL, inbox text NOT NULL, body text NOT NULL, tries integer NOT NULL DEFAULT 0, due bigint NOT NULL, since bigint NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS queue_host ON queue (host, n)`,
  `CREATE TABLE IF NOT EXISTS hosts (host text PRIMARY KEY, fails integer NOT NULL, until bigint NOT NULL, since bigint NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS blocks (what text PRIMARY KEY, at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reports (n bigserial PRIMARY KEY, novel text NOT NULL, doc text NOT NULL, at text NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS hits (key text PRIMARY KEY, n integer NOT NULL, until bigint NOT NULL)`,
];

export function sqlStore(query) {
  let ready = null;
  const q = async (sql, params) => {
    if (!ready) ready = (async () => { for (const t of TABLES) await query(t); })().catch((e) => { ready = null; throw e; });
    await ready;
    return query(sql, params);
  };
  const one = async (sql, params) => (await q(sql, params))[0] || null;
  const doc = (r) => (r ? JSON.parse(r.doc) : null);
  const row = (n) => [n.id, n.name, n.address, n.state, n.next, JSON.stringify(n)];
  const queued = (r) => ({ ...r, n: Number(r.n), tries: Number(r.tries), due: Number(r.due), since: Number(r.since) });
  return {
    async add(n) { return Boolean(await one('INSERT INTO novels (id, name, address, state, next, doc) VALUES ($1,$2,$3,$4,$5::bigint,$6) ON CONFLICT DO NOTHING RETURNING id', row(n))); },
    async save(n) { await q('UPDATE novels SET name = $2, address = $3, state = $4, next = $5::bigint, doc = $6 WHERE id = $1', row(n)); },
    async swap(old, n) {
      const taken = () => one("SELECT id FROM novels WHERE state = 'on' AND id <> $1 AND (name = $2 OR address = $3) LIMIT 1", [old.id, n.name, n.address]);
      if (await taken()) return false;
      try {
        return Boolean(await one(`WITH gone AS (UPDATE novels SET state = $1, doc = $2 WHERE id = $3 AND state = 'on' RETURNING id)
          INSERT INTO novels (id, name, address, state, next, doc) SELECT $4::text, $5::text, $6::text, $7::text, $8::bigint, $9::text FROM gone RETURNING id`, [old.state, JSON.stringify(old), old.id, ...row(n)]));
      } catch (e) {
        if (await taken()) return false; // somebody was faster, and nothing has changed here
        throw e;
      }
    },
    async novel(id) { return doc(await one('SELECT doc FROM novels WHERE id = $1', [id])); },
    async named(name) { return doc(await one("SELECT doc FROM novels WHERE state = 'on' AND name = $1", [name])); },
    async at(address) { return doc(await one("SELECT doc FROM novels WHERE state = 'on' AND address = $1", [address])); },
    async due(now, limit) {
      return (await q("UPDATE novels SET next = $1::bigint + 600000 WHERE id IN (SELECT id FROM novels WHERE state = 'on' AND next <= $1::bigint ORDER BY next LIMIT $2::integer FOR UPDATE SKIP LOCKED) RETURNING doc", [now, limit])).map(doc);
    },

    async follow(id, f) { await q('INSERT INTO followers (novel, actor, host, inbox) VALUES ($1,$2,$3,$4) ON CONFLICT (novel, actor) DO UPDATE SET host = $3, inbox = $4', [id, f.actor, f.host, f.inbox]); },
    async unfollow(id, actor) { await q('DELETE FROM followers WHERE novel = $1 AND actor = $2', [id, actor]); },
    async follows(actor) { return (await q('SELECT novel FROM followers WHERE actor = $1', [actor])).map((r) => r.novel); },
    async forget(actor) { await q('DELETE FROM followers WHERE actor = $1', [actor]); },
    async forgetInbox(inbox) { await q('DELETE FROM followers WHERE inbox = $1', [inbox]); },
    async forgetHost(host) { await q('DELETE FROM followers WHERE host = $1', [host]); await q('DELETE FROM queue WHERE host = $1', [host]); },
    async followers(id) { return Number((await one('SELECT count(*) AS n FROM followers WHERE novel = $1', [id])).n); },
    async inboxes(id) { return q('SELECT DISTINCT host, inbox FROM followers WHERE novel = $1', [id]); },
    async dropFollowers(id) { await q('DELETE FROM followers WHERE novel = $1', [id]); },

    async addPost(id, p) { return Boolean(await one('INSERT INTO posts (novel, id, at, doc) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id', [id, p.id, p.at, JSON.stringify(p)])); },
    async savePost(id, p) { await q('UPDATE posts SET doc = $3 WHERE novel = $1 AND id = $2', [id, p.id, JSON.stringify(p)]); },
    async post(id, post) { return doc(await one('SELECT doc FROM posts WHERE novel = $1 AND id = $2', [id, post])); },
    async posts(id, limit) { return (await q('SELECT doc FROM posts WHERE novel = $1 ORDER BY at DESC LIMIT $2::integer', [id, limit])).map(doc); },
    async postCount(id) { return Number((await one('SELECT count(*) AS n FROM posts WHERE novel = $1', [id])).n); },
    async dropPost(id, post) { await q('DELETE FROM posts WHERE novel = $1 AND id = $2', [id, post]); },
    async dropPosts(id) { await q('DELETE FROM posts WHERE novel = $1', [id]); },

    // The same message to many places: its text is sent to the database once.
    async push(messages, now) {
      const byBody = new Map();
      for (const m of messages) byBody.set(`${m.novel} ${m.body}`, [...(byBody.get(`${m.novel} ${m.body}`) || []), m]);
      for (const same of byBody.values()) {
        await q('INSERT INTO queue (novel, host, inbox, body, due, since) SELECT $1, t.host, t.inbox, $2, $3::bigint, $3::bigint FROM jsonb_to_recordset($4::jsonb) AS t(host text, inbox text)', [same[0].novel, same[0].body, now, JSON.stringify(same.map(({ host, inbox }) => ({ host, inbox })))]);
      }
    },
    async take(now, limit) {
      const rows = await q('UPDATE queue SET due = $1::bigint + 300000 WHERE n IN (SELECT q.n FROM queue q WHERE q.due <= $1::bigint AND NOT EXISTS (SELECT 1 FROM hosts h WHERE h.host = q.host AND h.until > $1::bigint) ORDER BY q.n LIMIT $2::integer FOR UPDATE SKIP LOCKED) RETURNING *', [now, limit]);
      return rows.map(queued).sort((a, b) => a.n - b.n);
    },
    async sent(n) { await q('DELETE FROM queue WHERE n = $1::bigint', [n]); },
    async later(ns, { tried = null } = {}) { await q('UPDATE queue SET due = 0, tries = tries + CASE WHEN n = $2::bigint THEN 1 ELSE 0 END WHERE n IN (SELECT value::bigint FROM jsonb_array_elements_text($1::jsonb))', [JSON.stringify(ns), tried]); },
    async waiting(id = null) { return Number((await one('SELECT count(*) AS n FROM queue WHERE $1::text IS NULL OR novel = $1', [id])).n); },
    async host(host) { const r = await one('SELECT fails, until, since FROM hosts WHERE host = $1', [host]); return r && { fails: Number(r.fails), until: Number(r.until), since: Number(r.since) }; },
    async setHost(host, r) {
      if (r) await q('INSERT INTO hosts (host, fails, until, since) VALUES ($1,$2,$3::bigint,$4::bigint) ON CONFLICT (host) DO UPDATE SET fails = $2, until = $3::bigint, since = $4::bigint', [host, r.fails, r.until, r.since]);
      else await q('DELETE FROM hosts WHERE host = $1', [host]);
    },

    async block(what, at) { await q('INSERT INTO blocks (what, at) VALUES ($1,$2) ON CONFLICT DO NOTHING', [what, at]); },
    async unblock(what) { await q('DELETE FROM blocks WHERE what = $1', [what]); },
    async blocked(list) { return Boolean(await one('SELECT 1 AS yes FROM blocks WHERE what IN (SELECT jsonb_array_elements_text($1::jsonb)) LIMIT 1', [JSON.stringify(list)])); },
    async blocks() { return q('SELECT what, at FROM blocks ORDER BY at', []); },

    async addReport(r, keep) {
      await q('INSERT INTO reports (novel, doc, at) VALUES ($1,$2,$3)', [r.novel, JSON.stringify(r), r.at]);
      await q('DELETE FROM reports WHERE n NOT IN (SELECT n FROM reports ORDER BY n DESC LIMIT $1::integer)', [keep]);
    },
    async reports() { return (await q('SELECT doc FROM reports ORDER BY n DESC', [])).map(doc); },
    async clearReports(novel) { await q('DELETE FROM reports WHERE novel = $1', [novel]); },

    async hit(key, seconds) {
      const at = Date.now();
      return Number((await one('INSERT INTO hits (key, n, until) VALUES ($1, 1, $2::bigint) ON CONFLICT (key) DO UPDATE SET n = CASE WHEN hits.until > $3::bigint THEN hits.n + 1 ELSE 1 END, until = CASE WHEN hits.until > $3::bigint THEN hits.until ELSE $2::bigint END RETURNING n', [key, at + seconds * 1000, at])).n);
    },
    async tidy({ queueBefore, reportsBefore }) {
      await q('DELETE FROM hits WHERE until < $1::bigint', [Date.now()]);
      await q('DELETE FROM queue WHERE since < $1::bigint', [queueBefore]);
      await q('DELETE FROM reports WHERE at < $1', [reportsBefore]);
    },
  };
}
