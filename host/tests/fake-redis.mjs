// A tiny stand-in for a Redis REST service (the API of Upstash and Vercel KV), enough for the
// host's store: GET, MGET, SET (PX, NX), DEL, PTTL, HGETALL, SCAN (MATCH, COUNT) and the store's Lua
// scripts (recognised by their text; real Redis runs them). Requests need the bearer token.
import http from 'node:http';
import { CAS_SCRIPT, INCR_SCRIPT, COUNT_SCRIPT } from '../lib/store.mjs';

export async function startFakeRedis({ token = 'test-redis-token', now = () => Date.now() } = {}) {
  const data = new Map(); // key -> { v: string, or a Map for a hash, exp: ms | null }
  const log = [];
  const live = (k) => {
    const r = data.get(k);
    if (!r) return null;
    if (r.exp !== null && r.exp <= now()) {
      data.delete(k);
      return null;
    }
    return r;
  };
  const glob = (pattern) => new RegExp('^' + pattern.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');

  function run([cmd, ...a]) {
    switch (String(cmd).toUpperCase()) {
      case 'GET': {
        const r = live(a[0]);
        if (r && typeof r.v !== 'string') throw new Error('WRONGTYPE Operation against a key holding the wrong kind of value');
        return r ? r.v : null;
      }
      case 'HGETALL': {
        const r = live(a[0]);
        return r ? [...r.v].flat() : [];
      }
      case 'MGET':
        return a.map((k) => (live(k) && typeof live(k).v === 'string' ? live(k).v : null));
      case 'SET': {
        const [k, v, ...opts] = a;
        let exp = null;
        let nx = false;
        for (let i = 0; i < opts.length; i++) {
          const o = opts[i].toUpperCase();
          if (o === 'PX') exp = now() + Number(opts[++i]);
          else if (o === 'NX') nx = true;
          else throw new Error(`ERR unsupported SET option ${o}`);
        }
        if (nx && live(k)) return null;
        data.set(k, { v, exp });
        return 'OK';
      }
      case 'DEL':
        return a.reduce((n, k) => n + (data.delete(k) ? 1 : 0), 0);
      case 'PTTL': {
        const r = live(a[0]);
        return !r ? -2 : r.exp === null ? -1 : r.exp - now();
      }
      case 'SCAN': {
        const cursor = Number(a[0]);
        let match = '*';
        let count = 10;
        for (let i = 1; i < a.length; i++) {
          if (a[i].toUpperCase() === 'MATCH') match = a[++i];
          else if (a[i].toUpperCase() === 'COUNT') count = Number(a[++i]);
        }
        const keys = [...data.keys()].filter((k) => live(k));
        const page = keys.slice(cursor, cursor + count);
        const next = cursor + count >= keys.length ? 0 : cursor + count;
        return [String(next), page.filter((k) => glob(match).test(k))];
      }
      case 'EVAL': {
        const [script, numkeys, key, ...argv] = a;
        if (Number(numkeys) !== 1) throw new Error('ERR the fake runs one-key scripts only');
        if (script === CAS_SCRIPT) {
          const cur = live(key);
          if (argv[0] === '__absent__' ? cur : !cur || cur.v !== argv[0]) return 0;
          if (argv[1] === '__delete__') {
            data.delete(key);
            return 1;
          }
          let exp = null;
          if (argv[2] === 'keep') exp = cur ? cur.exp : null;
          else if (argv[2] !== '') exp = now() + Number(argv[2]);
          data.set(key, { v: argv[1], exp });
          return 1;
        }
        if (script === INCR_SCRIPT) {
          const cur = live(key);
          const v = (cur ? Number(cur.v) : 0) + Number(argv[0]);
          data.set(key, { v: String(v), exp: cur ? cur.exp : argv[1] !== '' ? now() + Number(argv[1]) : null });
          return v;
        }
        if (script === COUNT_SCRIPT) {
          const cur = live(key) || { v: new Map(), exp: null };
          for (let i = 0; i < argv.length; i += 2) cur.v.set(argv[i], String(Number(cur.v.get(argv[i]) || 0) + Number(argv[i + 1])));
          data.set(key, cur);
          return 1;
        }
        throw new Error('NOSCRIPT unknown script');
      }
      default:
        throw new Error(`ERR unknown command ${cmd}`);
    }
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const send = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: 'Unauthorized' });
      if (req.method !== 'POST') return send(405, { error: 'POST only' });
      let args;
      try {
        args = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!Array.isArray(args) || !args.every((x) => typeof x === 'string')) throw new Error('not an array of strings');
      } catch (e) {
        return send(400, { error: `ERR ${e.message}` });
      }
      log.push(args[0]);
      try {
        send(200, { result: run(args) });
      } catch (e) {
        send(400, { error: e.message });
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    token,
    data,
    log,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections?.();
        server.close(r);
      }),
  };
}
