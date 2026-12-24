// End-to-end, randomized: an author does random things over simulated weeks (add, edit, delete, schedule,
// lock with early access, unlock, publish). After every publish, the spec validator and the reader app must
// agree with what the author intended. Several seeds, so each run covers different combinations.
// Set E2E_SEEDS=10 E2E_STEPS=60 for a longer run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, reader, at } from '../lib/world.mjs';

const SEEDS = Number(process.env.E2E_SEEDS || 4);
const STEPS = Number(process.env.E2E_STEPS || 30);

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const TEXTS = [
  'Plain words.\n',
  'Some *italic* and **bold** and ++underline++.\n\n* * *\n\nA new scene.\n',
  '> A letter from far away.\n>\n> Signed, a friend.\n',
  '# A heading\n\nThen text with an escaped \\* star.\n',
  'Ünïcödé, 日本語, عربى, emoji 🔔.\n',
  '<b>not html</b> and [not a link](https://x.example)\n',
  'Poem line one\\\nPoem line two\n',
];

for (let seed = 1; seed <= SEEDS; seed++) {
  test(`random author life, seed ${seed}: reader and validator agree after every publish`, async () => {
    const r = rng(seed * 7919);
    const pick = (arr) => arr[Math.floor(r() * arr.length)];
    const T0 = '2027-01-01T00:00:00.000Z';
    const w = await makeWorld({ authorName: `Seed ${seed}`, authorHost: `seed${seed}.example` });
    const NOVEL = `https://novel${seed}.example/novel.json`;
    try {
      const slug = w.createNovel({ title: `Random Novel ${seed}`, address: `https://novel${seed}.example/` });
      w.update(slug, (p) => {
        p.novel.connect = { page: `https://novel${seed}.example/unlock`, token: `https://novel${seed}.example/token` };
        p.novel.offers = [{ id: 'club', type: 'subscription', title: 'Club', period: 'month', price: [{ amount: 9900, currency: 'INR' }] }];
      });
      let now = T0;
      let nextNumber = 1;
      const everUsed = new Set();
      let lastUpdated = null;
      let followed = false;

      for (let step = 0; step < STEPS; step++) {
        now = at(now, { hours: 1 + Math.floor(r() * 30) });
        const p = w.project(slug);
        const live = p.entries.filter((e) => e.type !== 'notice');
        const action = live.length < 2 ? 'add' : pick(['add', 'add', 'add', 'edit', 'edit', 'delete', 'schedule', 'lock', 'notice']);
        if (action === 'add' || action === 'schedule' || action === 'lock') {
          const published = action === 'schedule' ? at(now, { days: 1 + Math.floor(r() * 5) }) : at(now, { minutes: -1 });
          const extra = action === 'lock' ? { access: 'locked', price: [{ amount: 500 + Math.floor(r() * 2000), currency: 'INR' }], free_on: at(now, { days: 1 + Math.floor(r() * 10) }) } : {};
          const id = w.addEntry(slug, { title: `Ch ${nextNumber} ${pick(['Dawn', 'Rain', 'Ash', 'Moon'])}`, number: nextNumber++, published, text: pick(TEXTS), ...extra });
          assert.ok(!everUsed.has(id), `id ${id} reused`);
          everUsed.add(id);
        } else if (action === 'edit') {
          const e = pick(live);
          w.editText(slug, e.id, pick(TEXTS) + `Edit at ${now}.\n`, { note: 'random edit', major: r() < 0.3 });
        } else if (action === 'delete') {
          w.deleteEntry(slug, pick(live).id);
        } else if (action === 'notice') {
          const id = w.addEntry(slug, { title: `News ${step}`, type: 'notice', published: at(now, { minutes: -1 }) });
          everUsed.add(id);
        }

        const res = await w.publish(now);
        assert.equal(res.written, true, `step ${step} (${action}): ${JSON.stringify(res.problems.filter((x) => x.level === 'error'))}`);
        const v = w.validate(now);
        assert.deepEqual(v.errors, [], `step ${step} (${action})`);

        // What the author intends readers to see right now.
        const proj = w.project(slug);
        const expected = proj.entries.filter((e) => e.published && Date.parse(e.published) <= Date.parse(now));
        const loaded = await w.load(NOVEL);
        assert.equal(loaded.error, undefined, `step ${step}: ${JSON.stringify(loaded)}`);
        assert.deepEqual(loaded.entries.map((e) => e.id).sort(), expected.map((e) => e.id).sort(), `step ${step} (${action}): reader sees exactly the released entries`);
        for (const e of loaded.entries) {
          const intended = expected.find((x) => x.id === e.id);
          const shouldBeFree = intended.type === 'notice' || intended.access !== 'locked' || (intended.free_on && Date.parse(intended.free_on) <= Date.parse(now));
          assert.equal(e.access, shouldBeFree ? 'free' : 'locked', `step ${step}: ${e.id} access`);
          if (e.access === 'locked') assert.ok(!e.contentAddress, `step ${step}: locked ${e.id} has a text link`);
          else {
            const t = await reader.service.loadChapterText(e);
            assert.equal(t.error, undefined, `step ${step}: ${e.id} text ${t.error}`);
            assert.equal(t.text.replace(/\r\n/g, '\n'), w.store.getText(slug, e.id).replace(/\r\n/g, '\n'), `step ${step}: ${e.id} text matches what the author wrote`);
            // The reader must draw any of it without scripts or outside pictures.
            const drawn = w.renderText(t.text, e.contentAddress);
            assert.ok(!drawn.all.some((n) => n.tagName === 'SCRIPT' || n.tagName === 'IFRAME'));
          }
        }
        // Chapters in reading order.
        const nums = w.chapters(loaded).map((e) => e.number);
        assert.deepEqual(nums, [...nums].sort((a, b) => a - b), `step ${step}: order`);
        // updated never goes backwards; signature always checks out.
        if (loaded.data.updated && lastUpdated) assert.ok(Date.parse(loaded.data.updated) >= Date.parse(lastUpdated), `step ${step}: updated went backwards`);
        lastUpdated = loaded.data.updated || lastUpdated;
        assert.ok(['first', 'same'].includes(loaded.signature.state), `step ${step}: signature ${JSON.stringify(loaded.signature)}`);
        assert.ok(!loaded.problems.includes('older-copy'), `step ${step}: reader thinks the new file is older`);

        if (!followed) { w.follow(NOVEL, loaded.data.title, now); followed = true; }
        w.see(NOVEL, loaded.entries);
      }
    } finally {
      await w.close();
    }
  });
}
