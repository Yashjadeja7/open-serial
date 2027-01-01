// The web version of the writing desk with a comic in it, in a real browser: 40 pictures of half a megabyte.
//
//   1. The pictures are kept in the browser's database, not in its memory, also in a desk saved by an earlier version.
//   2. Publishing, the preview and the copy of the desk still have every picture.
//   3. Two tabs see each other's pictures.
//   4. With an account (the reference provider, with its big files in pretend file storage), another device gets them all, and one that is taken out as unused goes
//      there too.
//   5. Switching Mastodon on is a change that has to go online: the Publish page says so.
//   6. When the browser's room runs out, the desk says so and goes on. A copy of the desk comes back through the page.
//
// Needs Microsoft Edge (or E2E_BROWSER=chrome, or E2E_BROWSER_PATH=/path/to/chromium). Run: npm run test:ui
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AUTHOR_APP, SPEC } from '../lib/world.mjs';

const { startFakeBucket } = createRequire(import.meta.url)(path.join(SPEC, 'provider', 'test-support.js'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-web-desk-'));
const freePort = () => new Promise((ok, bad) => { const s = net.createServer(); s.on('error', bad); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const [deskPort, accountPort] = [await freePort(), await freePort()];
const DESK = `http://localhost:${deskPort}/`;
const ACCOUNTS = `http://localhost:${accountPort}/`;
const bucket = await startFakeBucket();
const env = {
  ...process.env, APP_URL: DESK, ACCOUNTS_URL: ACCOUNTS, BRIDGE_URL: 'https://bridge.example.net/',
  OPENSERIAL_BUCKET_URL: bucket.settings.url, OPENSERIAL_BUCKET_KEY_ID: bucket.settings.key_id, OPENSERIAL_BUCKET_SECRET: bucket.settings.secret,
};
execFileSync(process.execPath, ['bin/build-web.js', '--out', path.join(root, 'web')], { cwd: AUTHOR_APP, env, stdio: 'ignore' });

let printed = '';
const children = [
  [['bin/serve-web.js', '--port', String(deskPort), '--host', 'localhost', '--dir', path.join(root, 'web')], AUTHOR_APP],
  [['provider/server.mjs', '--port', String(accountPort), '--data', path.join(root, 'accounts')], SPEC],
].map(([args, cwd]) => {
  const child = spawn(process.execPath, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (printed = (printed + d).slice(-4000)));
  return child;
});
process.on('exit', () => children.forEach((c) => c.kill()));
for (const address of [DESK, ACCOUNTS]) {
  for (const end = Date.now() + 20000; ; ) {
    if (await fetch(address).then((r) => r.status < 500, () => false)) break;
    if (Date.now() > end) throw new Error(`nothing answers at ${address}:\n${printed}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

const browser = await chromium.launch(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : { channel: process.env.E2E_BROWSER || 'msedge' });
const errors = [];
async function openDesk(context) {
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${DESK}#/help`);
  await page.waitForSelector('.help');
  return page;
}
test.after(async () => {
  await browser.close();
  await Promise.all(children.map((c) => (c.exitCode === null ? new Promise((ok) => { c.once('exit', ok); c.kill(); }) : null)));
  await bucket.close();
  fs.rmSync(root, { recursive: true, force: true });
});

// A request to the desk's engine in the page. A file is answered as { size, hash, type }.
const ask = (page, method, url, body) => page.evaluate(async ([method, url, body]) => {
  const r = await window.osaLocal.request(method, url, body);
  if (!r.file) return r.json;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', r.file.bytes));
  return { size: r.file.bytes.length, type: r.file.type, hash: [...hash].map((b) => b.toString(16).padStart(2, '0')).join('') };
}, [method, url, body]);
// Megabytes of raw data the page holds, after everything it no longer needs is gone.
async function held(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('HeapProfiler.collectGarbage');
  const { backingStorageSize } = await cdp.send('Runtime.getHeapUsage');
  await cdp.detach();
  return backingStorageSize / 1e6;
}

const COUNT = 40;
// A picture of noise, so it stays as big as it is: a PNG with one stored block of random bytes.
const SIZE = 500000;
const picture = () => {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body)); return Buffer.concat([len, body, crc]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(800, 0); head.writeUInt32BE(1200, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', crypto.randomBytes(SIZE)), chunk('IEND', Buffer.alloc(0))]);
};
function crc32(buf) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}

const home = await browser.newContext();
let page;
let slug;
const names = [];
const hashes = new Map();
const wantAll = async (p) => { for (const n of names) assert.equal((await ask(p, 'GET', `api/novels/${slug}/files/${n}`)).hash, hashes.get(n), n); };

test('pictures wait in the database, not in memory, and every use of them still works', { timeout: 100000 }, async () => {
  page = await openDesk(home);
  ({ slug } = await ask(page, 'POST', 'api/novels', { title: 'Many Pictures', layout: 'pages', address: 'https://many.example/' }));
  const { id } = await ask(page, 'POST', `api/novels/${slug}/entries`, { type: 'chapter' });
  const before = await held(page);
  for (let i = 1; i <= COUNT; i++) names.push((await ask(page, 'POST', `api/novels/${slug}/files`, { name: `page-${i}.png`, data: picture().toString('base64') })).name);
  await ask(page, 'PUT', `api/novels/${slug}/texts/${id}`, { text: names.map((n, i) => `![Page ${i + 1}](${n})`).join('\n\n') });
  assert.equal(new Set(names).size, COUNT);
  for (const n of names) { const f = await ask(page, 'GET', `api/novels/${slug}/files/${n}`); assert.equal(f.type, 'image/png'); assert.ok(f.size >= SIZE); hashes.set(n, f.hash); }
  assert.equal(new Set(hashes.values()).size, COUNT);
  const after = await held(page);
  assert.ok(after - before < 5, `${Math.round(after - before)} MB of ${COUNT / 2} stay in memory`);

  const { project } = await ask(page, 'GET', `api/novels/${slug}`);
  Object.assign(project.novel, { summary: 'Pages.', rating: 'all' });
  Object.assign(project.entries[0], { published: '2026-01-01T10:00:00Z' });
  await ask(page, 'PUT', `api/novels/${slug}`, project);
  const made = await ask(page, 'POST', 'api/export', {});
  assert.deepEqual([made.ok, made.problems.filter((p) => p.level === 'error')], [true, []]);
  assert.ok((await ask(page, 'GET', 'api/export.zip')).size > COUNT * SIZE);
  assert.ok((await ask(page, 'GET', 'api/desk-copy')).size > COUNT * SIZE);
  assert.ok((await ask(page, 'GET', `api/novels/${slug}/ebook/everything`)).size > COUNT * SIZE);
  const folder = made.reports[0].folder;
  const [preview] = await Promise.all([home.waitForEvent('page'), page.evaluate(async (f) => { window.open(await window.osaLocal.preview(f), '_blank'); }, folder)]);
  await preview.getByRole('heading', { name: 'Many Pictures' }).waitFor(); // the novel's page, from the database
  await preview.close();
  const published = await held(page);
  assert.ok(published - before < 8, `${Math.round(published - before)} MB stay in memory after publishing`);
});

test('a desk saved by an earlier version opens with its pictures, and nothing is lost', { timeout: 60000 }, async () => {
  await page.evaluate(() => new Promise((ok, bad) => {
    const open = indexedDB.open('open-serial-author');
    open.onsuccess = () => {
      const t = open.result.transaction('kv', 'readwrite');
      t.objectStore('kv').delete(IDBKeyRange.bound('about/', 'about0')); // what earlier versions didn't write
      t.oncomplete = () => { open.result.close(); ok(); };
      t.onerror = () => bad(t.error);
    };
  }));
  await page.close();
  page = await openDesk(home);
  assert.ok((await held(page)) < 8, 'and they aren’t in memory');
  await wantAll(page);
});

test('another tab sees a new picture, and one that is taken out', { timeout: 60000 }, async () => {
  const other = await openDesk(home);
  const { name } = await ask(page, 'POST', `api/novels/${slug}/files`, { name: 'extra.png', data: picture().toString('base64') });
  const mine = await ask(page, 'GET', `api/novels/${slug}/files/${name}`);
  assert.deepEqual(await ask(other, 'GET', `api/novels/${slug}/files/${name}`), mine);
  assert.deepEqual(await ask(other, 'GET', `api/novels/${slug}/unused-pictures`), { count: 1, bytes: mine.size, inHistory: 0 });

  // The same through the screen.
  await other.goto(`${DESK}#/novel/${slug}/details`);
  await other.getByText('More options').click();
  await other.getByText(/1 picture \(500 KB\) isn’t in any chapter/).waitFor();
  await other.getByRole('button', { name: 'Take them out' }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Take them out' }).click();
  await other.getByText('Took out 1 picture.').waitFor();
  assert.equal((await ask(page, 'GET', `api/novels/${slug}/unused-pictures`)).count, 0);
  await wantAll(page);
  await other.close();
});

test('with an account: another device gets every picture, and unused ones go there too', { timeout: 120000 }, async () => {
  async function signIn(p, first) {
    const address = await p.evaluate(() => window.osaLocal.account.signInAddress());
    await p.goto(address);
    if (first) {
      await p.getByRole('link', { name: /create/i }).first().click();
      await p.getByLabel('Name').fill('Pim');
      await p.getByLabel('Email').fill('pim@example.org');
      await p.locator('input[type=password]').first().fill('a long enough phrase');
      await p.getByRole('button', { name: 'Create account' }).click();
      await p.getByRole('button', { name: /kept it/ }).click();
    } else {
      await p.getByLabel('Email').fill('pim@example.org');
      await p.locator('input[type=password]').first().fill('a long enough phrase');
      await p.getByRole('button', { name: 'Sign in' }).click();
    }
    await p.getByRole('button', { name: 'Allow' }).click();
    await p.waitForURL(`${DESK}**`);
    await p.waitForFunction(() => window.osaLocal && window.osaLocal.account.signedIn());
  }
  const saved = async (p) => {
    await p.evaluate(() => window.osaLocal.account.sync());
    const s = await p.evaluate(() => window.osaLocal.account.status());
    assert.deepEqual([s.signedIn, s.trouble, s.saved], [true, null, true]);
  };
  await signIn(page, true);
  await saved(page);
  assert.ok((await held(page)) < 10, 'sending them doesn’t leave them in memory');
  assert.equal(bucket.objects.size, COUNT, 'every picture is in file storage, and no text');

  const elsewhere = await browser.newContext();
  const second = await openDesk(elsewhere);
  await signIn(second, false);
  await saved(second);
  await wantAll(second);
  assert.ok((await held(second)) < 10);

  // Taken out on one device, gone on the other.
  const { name } = await ask(second, 'POST', `api/novels/${slug}/files`, { name: 'extra.png', data: picture().toString('base64') });
  await saved(second);
  await saved(page);
  assert.equal((await ask(page, 'GET', `api/novels/${slug}/files/${name}`)).type, 'image/png');
  assert.equal((await ask(second, 'DELETE', `api/novels/${slug}/unused-pictures`)).count, 1);
  await saved(second);
  await saved(page);
  assert.equal((await ask(page, 'GET', `api/novels/${slug}`)).images.includes(name), false);
  await wantAll(page);

  // And online, at the author's address there.
  const { author } = await ask(page, 'GET', 'api/workspace');
  await ask(page, 'PUT', 'api/author', { ...author, name: 'Pim' });
  const live = await page.evaluate(async () => { await window.osaLocal.account.takeName('pim'); return window.osaLocal.account.goLive(); });
  assert.deepEqual([live.ok, live.problems.filter((p) => p.level === 'error')], [true, []]);
  const at = `${live.address}${slug}/`;
  const novel = await (await fetch(`${at}novel.json`)).json();
  assert.equal(novel.layout, 'pages');
  for (const n of names) {
    const r = await fetch(`${at}chapters/${n}`);
    assert.equal(r.status, 200, `${n} at ${at}`);
    assert.equal(crypto.createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex'), hashes.get(n), n);
  }
  assert.ok((await held(page)) < 10);

  // Mastodon on, and off again: each time there is something to publish. (The switch itself needs a public address: bridge.test.mjs.)
  await page.goto(`${DESK}#/publish`);
  await page.getByText('Your page, with everything').waitFor();
  const update = page.getByRole('button', { name: 'Update' });
  assert.equal(await update.count(), 0);
  const change = (bridge) => page.evaluate(async ([slug, bridge]) => { const n = ws.novels.find((x) => x.slug === slug); await saveBridge(n, bridge); await afterSwitch(n); }, [slug, bridge]); // eslint-disable-line no-undef
  await change({ service: 'https://bridge.example.net/', name: 'many-pictures', state: 'waiting' });
  await update.click();
  await page.getByText('You’re online!').waitFor();
  assert.deepEqual(Object.values((await (await fetch(`${at}novel.json`)).json()).extensions), [{ service: 'https://bridge.example.net/', name: 'many-pictures' }]);
  await change({ service: 'https://bridge.example.net/', name: 'many-pictures', state: 'waiting', off: true });
  await update.click();
  await page.getByText('You’re online!').waitFor();
  assert.equal((await (await fetch(`${at}novel.json`)).json()).extensions, undefined);
  assert.deepEqual(errors, []);
});

test('the browser’s room runs out: the desk says so, keeps the words, and goes on. Its copy comes back', { timeout: 60000 }, async () => {
  const p = await openDesk(await browser.newContext());
  const cdp = await p.context().newCDPSession(p);
  const again = async () => { await p.reload(); await p.waitForSelector('.help'); };
  const room = async (quotaSize) => { await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(DESK).origin, quotaSize }); await again(); }; // the browser looks when the page opens
  await room(5e6);
  const { slug: small } = await ask(p, 'POST', 'api/novels', { title: 'No Room', layout: 'pages', address: 'https://room.example/' });
  const { id } = await ask(p, 'POST', `api/novels/${small}/entries`, { type: 'chapter' });
  const added = [];
  let r;
  while (!(r = await ask(p, 'POST', `api/novels/${small}/files`, { name: 'page.png', data: picture().toString('base64') })).error && added.length < 20) added.push(r.name);
  assert.match(r.error, /no more room in this browser’s storage, so this wasn’t saved/);
  assert.ok(added.length > 1 && added.length < 12, `${added.length} fitted`);
  assert.deepEqual((await ask(p, 'GET', `api/novels/${small}`)).images.sort(), added.sort());

  // By now the browser may refuse the smallest thing. The words wait in the desk, and go along when a picture is taken out.
  const text = async () => (await ask(p, 'GET', `api/novels/${small}/texts/${id}`)).text.trim();
  const said = await ask(p, 'PUT', `api/novels/${small}/texts/${id}`, { text: `![One](${added[0]})\n\nStill writing.` });
  if (said.error) assert.match(said.error, /aren’t saved yet/);
  assert.match(await text(), /Still writing/);
  const taken = await ask(p, 'DELETE', `api/novels/${small}/unused-pictures`);
  assert.equal(taken.count, added.length - 1, taken.error);
  await again();
  assert.match(await text(), /Still writing/);
  assert.deepEqual((await ask(p, 'GET', `api/novels/${small}`)).images, [added[0]]);
  await room(undefined);

  // The desk with 40 pictures, saved and brought back here through the page.
  await page.goto(`${DESK}#/profile`);
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download a copy' }).click()]);
  await p.goto(`${DESK}#/profile`);
  await p.setInputFiles('#desk-copy', await download.path());
  await p.getByText(/Brought back .*Many Pictures/).waitFor();
  await wantAll(p);
  assert.deepEqual(errors, []);
});
