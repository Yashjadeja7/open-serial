// The store contract, run against both implementations: JSON files, and Redis REST (against a
// small fake Redis REST server, the way Vercel KV and Upstash answer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FileStore, RedisRestStore, openStore } from '../lib/store.mjs';
import { startFakeRedis } from './fake-redis.mjs';
import { tmp, Clock } from './helpers.mjs';

const kinds = {
  async file(clock) {
    const dir = tmp('os-store-');
    const store = await new FileStore(dir, { now: clock.now }).open();
    return { store, dir, done: () => store.close() };
  },
  async redis(clock) {
    const fake = await startFakeRedis({ now: clock.now });
    const store = await new RedisRestStore({ url: fake.url, token: fake.token, prefix: 't:' }).open();
    return { store, fake, done: () => fake.close() };
  },
};

for (const [kind, make] of Object.entries(kinds)) {
  describe(`${kind} store`, () => {
    test('get, put, del; values are copies', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        assert.equal(await store.get('link:a'), null);
        const v = { n: 1, list: [1, 2] };
        await store.put('link:a', v);
        v.n = 99;
        const got = await store.get('link:a');
        assert.deepEqual(got, { n: 1, list: [1, 2] });
        got.list.push(3);
        assert.deepEqual((await store.get('link:a')).list, [1, 2]);
        assert.deepEqual(await store.getMany(['link:a', 'link:none']), [{ n: 1, list: [1, 2] }, null]);
        await store.del('link:a');
        assert.equal(await store.get('link:a'), null);
      } finally {
        await done();
      }
    });

    test('counters: added to together, read together, deleted like any record', async () => {
      const { store, done } = await make(new Clock());
      try {
        assert.deepEqual(await store.counts('an-2026-11:x:n'), {});
        await Promise.all(Array.from({ length: 20 }, (_, i) => store.count('an-2026-11:x:n', i % 2 ? { a: 1 } : { a: 1, 'b:c d': 3 })));
        await store.count('an-2026-12:x:n', { a: 5 });
        assert.deepEqual(await store.counts('an-2026-11:x:n'), { a: 20, 'b:c d': 30 });
        assert.deepEqual(await store.counts('an-2026-12:x:n'), { a: 5 });
        await store.del('an-2026-11:x:n');
        assert.deepEqual(await store.counts('an-2026-11:x:n'), {});
        await store.count('an-2026-11:x:n', { a: 1 });
        assert.deepEqual(await store.counts('an-2026-11:x:n'), { a: 1 }, 'starts again from nothing');
      } finally {
        await done();
      }
    });

    test('put ifAbsent claims a key once', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        assert.equal(await store.put('email:x', 'first', { ifAbsent: true }), true);
        assert.equal(await store.put('email:x', 'second', { ifAbsent: true }), false);
        assert.equal(await store.get('email:x'), 'first');
      } finally {
        await done();
      }
    });

    test('records with a time limit disappear', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        await store.put('code:a', { x: 1 }, { ttlMs: 10 * 60 * 1000 });
        clock.advance(9 * 60 * 1000);
        assert.deepEqual(await store.get('code:a'), { x: 1 });
        clock.advance(2 * 60 * 1000);
        assert.equal(await store.get('code:a'), null);
        assert.equal(await store.put('code:a', { x: 2 }, { ifAbsent: true }), true, 'an expired key is free again');
      } finally {
        await done();
      }
    });

    test('update: create, change, leave alone, delete; keeps the time limit', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        assert.deepEqual(await store.update('flow:a', (cur) => ({ n: (cur ? cur.n : 0) + 1 }), { ttlMs: 1000 }), { n: 1 });
        assert.deepEqual(await store.update('flow:a', (cur) => ({ n: cur.n + 1 })), { n: 2 });
        assert.deepEqual(await store.update('flow:a', () => undefined), { n: 2 });
        clock.advance(1001);
        assert.equal(await store.get('flow:a'), null, 'an update without a new limit keeps the old one');
        await store.put('flow:b', { n: 1 });
        assert.equal(await store.update('flow:b', () => null), null);
        assert.equal(await store.get('flow:b'), null);
      } finally {
        await done();
      }
    });

    test('update is safe with many writers at once (compare-and-swap)', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        await Promise.all(Array.from({ length: 20 }, () => store.update('link:c', (cur) => ({ n: (cur ? cur.n : 0) + 1 }))));
        assert.deepEqual(await store.get('link:c'), { n: 20 });
      } finally {
        await done();
      }
    });

    test('counters with a time limit (rate limits, daily counts)', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        assert.equal(await store.incr('rl:x', 1, { ttlMs: 60000 }), 1);
        assert.equal(await store.incr('rl:x', 1, { ttlMs: 60000 }), 2);
        assert.equal(await store.incr('rl:x', 3, { ttlMs: 60000 }), 5);
        clock.advance(60001);
        assert.equal(await store.incr('rl:x', 1, { ttlMs: 60000 }), 1);
        assert.equal(await store.incr('cnt:y', 1), 1);
      } finally {
        await done();
      }
    });

    test('list by prefix, without expired records', async () => {
      const clock = new Clock();
      const { store, done } = await make(clock);
      try {
        await store.put('sale:1', { a: 1 });
        await store.put('sale:2', { a: 2 });
        await store.put('sale:3', { a: 3 }, { ttlMs: 10 });
        await store.put('salt:x', { a: 4 });
        await store.put('link:1', { a: 5 });
        clock.advance(11);
        const rows = await store.list('sale:');
        assert.deepEqual(rows.map((r) => r.key).sort(), ['sale:1', 'sale:2']);
        assert.deepEqual(rows.find((r) => r.key === 'sale:2').value, { a: 2 });
      } finally {
        await done();
      }
    });
  });
}

test('file store: survives a restart, writes whole files, leaves no temporary files', async () => {
  const clock = new Clock();
  const dir = tmp('os-store-');
  const a = await new FileStore(dir, { now: clock.now }).open();
  await a.put('link:x', { secret_hash: 'h' });
  await a.put('session:y', { r: 1 }, { ttlMs: 1000 });
  await a.update('sale:z', () => ({ status: 'paid' }));
  await a.close();
  const files = fs.readdirSync(dir);
  assert.ok(files.every((f) => !f.includes('.tmp')), files.join(','));
  for (const f of files.filter((f) => f.endsWith('.json'))) JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const b = await new FileStore(dir, { now: clock.now }).open();
  assert.deepEqual(await b.get('link:x'), { secret_hash: 'h' });
  assert.deepEqual(await b.get('sale:z'), { status: 'paid' });
  clock.advance(2000);
  await b.sweep();
  assert.equal(await b.get('session:y'), null);
  await b.close();
});

test('file store: counters are written a little later, and an emptied file goes away', async () => {
  const dir = tmp('os-store-');
  const store = await new FileStore(dir).open();
  const names = () => fs.readdirSync(dir).filter((n) => n.startsWith('an-'));
  await store.count('an-2026-11:x:n', { a: 2 });
  await store.count('an-2026-11:x:n', { a: 1 });
  assert.deepEqual(names(), [], 'not one write per page view');
  await store.close();
  assert.deepEqual(names(), ['an-2026-11.json']);
  const again = await new FileStore(dir).open();
  assert.deepEqual(await again.counts('an-2026-11:x:n'), { a: 3 });
  // Another record in the same file is written at once, and takes the counters along.
  await again.count('an-2026-11:x:n', { a: 1 });
  await again.put('an-2026-11:x:done', {});
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'an-2026-11.json'), 'utf8'))['an-2026-11:x:n'].v.a, 4);
  await again.del('an-2026-11:x:n');
  await again.del('an-2026-11:x:done');
  await again.close();
  assert.deepEqual(names(), []);
});

test('redis store: refuses a wrong token, keeps keys under its prefix, retries when a value changed underneath', async () => {
  const clock = new Clock();
  const fake = await startFakeRedis({ now: clock.now });
  try {
    await assert.rejects(new RedisRestStore({ url: fake.url, token: 'wrong' }).open(), /Unauthorized|401/);
    const store = await new RedisRestStore({ url: fake.url, token: fake.token, prefix: 'novels:' }).open();
    await store.put('link:a', { n: 1 });
    assert.ok(fake.data.has('novels:link:a'));
    // Someone else writes between our read and our write: the swap fails and fn runs again.
    let calls = 0;
    const out = await store.update('link:a', (cur) => {
      calls++;
      if (calls === 1) fake.data.set('novels:link:a', { v: JSON.stringify({ n: 10 }), exp: null });
      return { n: cur.n + 1 };
    });
    assert.equal(calls, 2);
    assert.deepEqual(out, { n: 11 });
    assert.ok(fake.log.includes('EVAL'));
  } finally {
    await fake.close();
  }
});

test('openStore: Redis from Vercel KV or Upstash variables, files otherwise; Vercel without Redis is refused', async () => {
  const fake = await startFakeRedis();
  try {
    const kv = await openStore({ data: tmp() }, { env: { KV_REST_API_URL: fake.url, KV_REST_API_TOKEN: fake.token } });
    assert.equal(kv.kind, 'redis');
    const up = await openStore({ data: tmp() }, { env: { UPSTASH_REDIS_REST_URL: fake.url, UPSTASH_REDIS_REST_TOKEN: fake.token } });
    assert.equal(up.kind, 'redis');
    const file = await openStore({ data: tmp() }, { env: {} });
    assert.equal(file.kind, 'file');
    await file.close();
    assert.throws(() => openStore({ data: tmp() }, { env: { VERCEL: '1' } }), /Redis/);
  } finally {
    await fake.close();
  }
});
