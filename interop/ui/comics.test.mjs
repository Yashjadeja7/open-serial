// Comics from end to end, in a real browser: made in the writing desk, sold on the author's host, read in
// the reader app. One that scrolls and one with pages, each with a free chapter and a locked one.
//
//   1. "Sixty Slices" scrolls. Twelve long drawings are dropped into the desk, which cuts them into 60
//      slices. A buyer scrolls through them on a phone: no gap, no jump, whatever hasn't loaded yet.
//   2. "Right to Left" has pages. They come out of a CBZ file that says it's a manga. On a wide screen the
//      cover stands alone, two pages face each other with the first on the right, and a drawing over two
//      pages stays whole. On a phone there is one page at a time, turned with a swipe to the right.
//   In both, nothing from the locked chapter is in the public files, and only the buyer gets it.
//
// The servers are started as in whole-loop.test.mjs. Needs Microsoft Edge (or E2E_BROWSER=chrome, or
// E2E_BROWSER_PATH=/path/to/chromium). Run: npm run test:ui
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium, devices } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AUTHOR_APP, READER_APP, SPEC } from '../lib/world.mjs';

const require = createRequire(import.meta.url);
const { validateFolder } = require(path.join(SPEC, 'tools', 'validate.js'));
const { writeZip } = require(path.join(AUTHOR_APP, 'lib', 'zip.js'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-comics-'));
const WS = path.join(root, 'ws');
const SECRET = 'SECRET-COMIC-WORDS, towards the end';

const freePort = () => new Promise((ok, bad) => { const s = net.createServer(); s.on('error', bad); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const children = [];
let printed = '';
function startServer(args, cwd, env) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (printed = (printed + d).slice(-4000)));
  children.push(child);
}
process.on('exit', () => children.forEach((c) => c.kill()));
async function up(address) {
  for (const end = Date.now() + 20000; Date.now() < end; ) {
    try { if ((await fetch(address)).status < 500) return; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`nothing answers at ${address}:\n${printed}`);
}
const [deskPort, hostPort, readerPort] = [await freePort(), await freePort(), await freePort()];
const [DESK, HOST, READER] = [deskPort, hostPort, readerPort].map((p) => `http://127.0.0.1:${p}/`);
startServer(['server.js'], AUTHOR_APP, { PORT: String(deskPort), AUTHOR_WORKSPACE: WS, AUTHOR_KEYS: path.join(root, 'keys') });
await up(DESK);

const browser = await chromium.launch(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : { channel: process.env.E2E_BROWSER || 'msedge' });
const errors = [];
async function openPage(options = {}) {
  const page = await (await browser.newContext({ serviceWorkers: 'block', ...options })).newPage();
  page.setDefaultTimeout(20000);
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
test.after(async () => {
  await browser.close();
  await Promise.all(children.map((c) => (c.exitCode === null ? new Promise((ok) => { c.once('exit', ok); c.kill(); }) : null)));
  fs.rmSync(root, { recursive: true, force: true });
});

const desk = await openPage();
await desk.goto(`${DESK}#/help`);
await desk.waitForSelector('.help');
const api = (method, url, body) => desk.evaluate(async ([method, url, body]) => (await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json(), [method, url, body]);

// A drawing that shows its own number, so a wrong order would be seen.
const drawing = async (label, width, height) => Buffer.from(await desk.evaluate(([label, width, height]) => {
  const c = Object.assign(document.createElement('canvas'), { width, height });
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, `hsl(${label.length * 40 + (parseInt(label.slice(1), 10) || 0) * 29} 60% 60%)`);
  sky.addColorStop(1, '#223');
  g.fillStyle = sky;
  g.fillRect(0, 0, width, height);
  g.font = '80px sans-serif';
  for (let y = 200; y < height; y += 700) { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(width / 2, y, 200, 90, 0, 0, 7); g.fill(); g.fillStyle = '#000'; g.fillText(label, width / 2 - 60, y + 28); }
  return c.toDataURL('image/png').split(',')[1];
}, [label, width, height]), 'base64');

// A comic with a free chapter and a locked one, made on the desk's own screens. Answers its slug and entry ids.
async function makeComic({ title, site, choose, chapters }) {
  const { slug } = await api('POST', 'api/novels', { title, layout: 'strip', address: `https://${site}/` });
  const ids = [];
  for (const { files, pictures, words } of chapters) {
    const { id } = await api('POST', `api/novels/${slug}/entries`, { type: 'chapter' });
    ids.push(id);
    await desk.goto(`${DESK}#/novel/${slug}/entry/${id}`);
    await desk.waitForSelector('.comic-drop');
    if (ids.length === 1 && choose) await desk.getByRole('button', { name: choose }).click();
    await desk.setInputFiles('.comic-board input[type=file]', files);
    await desk.waitForFunction((n) => document.querySelector('.comic-status').textContent.startsWith(`${n} pictures`), pictures);
    await desk.getByRole('button', { name: 'What’s said' }).click();
    await desk.locator('.said textarea').first().fill(words);
    await desk.waitForTimeout(700); // saving starts by itself a moment after typing
    await desk.waitForFunction(() => /saved/i.test(document.querySelector('.save-status').textContent));
  }
  const { project } = await api('GET', `api/novels/${slug}`);
  Object.assign(project.novel, { summary: 'A test comic.', rating: 'all' });
  project.host = { address: `https://${site}/` };
  project.entries.forEach((e, i) => { e.published = `2026-01-0${i + 1}T10:00:00Z`; e.title = ['The Free One', 'The Locked One'][i]; });
  Object.assign(project.entries[1], { access: 'locked', price: [{ currency: 'USD', amount: 200 }] });
  await api('PUT', `api/novels/${slug}`, project);
  return { slug, ids, site };
}

const walk = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath, f.name));
const readJson = (...at) => JSON.parse(fs.readFileSync(path.join(...at), 'utf8'));
const chapterAddress = ({ site, ids }, n) => `${READER}#/read?a=${encodeURIComponent(`https://${site}/novel.json`)}&e=${ids[n]}`;

// Buys the locked chapter on the author's host, as a reader without an account does.
async function buy(page, comic) {
  await page.goto(chapterAddress(comic, 1));
  await page.getByRole('heading', { name: /This chapter is locked/ }).waitFor();
  assert.equal(await page.locator('.chapter-text img').count(), 0);
  await page.getByRole('button', { name: 'Buy this one' }).click();
  await page.getByRole('button', { name: 'Pay $2.00' }).click();
  await page.getByLabel('Test card number').fill('4242 4242 4242 4242');
  await page.getByRole('button', { name: /^Pay \$2\.00 \(test\)$/ }).click();
  await page.getByText(/^I saved it/).click();
}

const comics = {};
test('the desk makes both comics, and publishes nothing of the locked chapters', { timeout: 120000 }, async () => {
  const long = [];
  for (let i = 1; i <= 12; i++) long.push({ name: `long-${i}.png`, mimeType: 'image/png', buffer: await drawing(`s${i}`, 800, 12000) });
  comics.strip = await makeComic({
    title: 'Sixty Slices',
    site: 'strip.example',
    chapters: [{ files: long.slice(0, 1), pictures: 5, words: 'Pim: Hello' }, { files: long.reverse(), pictures: 60, words: `Pim: ${SECRET}` }],
  });

  const shapes = [[800, 1200], [800, 1200], [800, 1200], [1600, 1200], [800, 1200], [800, 1200]];
  const cbz = async (label) => {
    const files = [['ComicInfo.xml', Buffer.from('<ComicInfo><Manga>YesAndRightToLeft</Manga></ComicInfo>')], ['notes.txt', Buffer.from('not a page')]];
    for (const [i, [w, h]] of shapes.entries()) files.push([`${label}/page-${i + 8}.png`, await drawing(`${label}${i + 1}`, w, h)]); // 8, 9, 10…: numbers, not letters
    return { name: `${label}.cbz`, mimeType: 'application/vnd.comicbook+zip', buffer: Buffer.from(writeZip(files)) };
  };
  comics.pages = await makeComic({
    title: 'Right to Left',
    site: 'pages.example',
    chapters: [{ files: await cbz('f'), pictures: 6, words: 'Pim: Hello' }, { files: await cbz('p'), pictures: 6, words: `Pim: ${SECRET}` }],
  });

  // A copy of this desk goes out and comes back through the page.
  await desk.goto(`${DESK}#/profile`);
  const [copy] = await Promise.all([desk.waitForEvent('download'), desk.getByRole('button', { name: 'Download a copy' }).click()]);
  await desk.setInputFiles('#desk-copy', await copy.path());
  await desk.getByText('Everything in that copy is already here.').waitFor();

  const { ok, problems } = await api('POST', 'api/export', {});
  assert.deepEqual([ok, problems.filter((p) => p.level === 'error')], [true, []]);
  const { results } = validateFolder(path.join(WS, 'export'), { now: new Date().toISOString() });
  assert.deepEqual(results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: ${p.message}`)), []);

  for (const [layout, comic] of Object.entries(comics)) {
    const novel = readJson(WS, 'export', comic.site, 'novel.json');
    assert.equal(novel.layout, layout);
    assert.equal(novel.page_direction, layout === 'pages' ? 'rtl' : undefined, 'the CBZ said so');
    const [free, locked] = novel.entries;
    assert.ok(free.pictures.hash && free.pictures.size > 0);
    assert.deepEqual([locked.access, locked.pictures, locked.content], ['locked', undefined, undefined]);
    for (const f of walk(path.join(WS, 'export', comic.site))) assert.ok(!f.includes(comic.ids[1]) && !fs.readFileSync(f).includes('SECRET-COMIC'), `${f} gives nothing away`);
    const list = readJson(WS, 'private', comic.site, 'texts', `${comic.ids[1]}.pictures.json`);
    assert.equal(list.items.length, layout === 'pages' ? 6 : 60);
  }

  fs.writeFileSync(path.join(root, 'host.json'), JSON.stringify({
    data: path.join(root, 'data'), scrypt_cost: 1024, payments: { adapter: 'test' },
    dev: { outbound: { [`127.0.0.1:${readerPort}`]: `http://127.0.0.1:${readerPort}` } },
    sites: Object.values(comics).map(({ site }) => ({ origin: `https://${site}`, public: path.join(WS, 'export', site), private: path.join(WS, 'private', site) })),
  }));
  startServer([path.join(SPEC, 'host', 'server.mjs'), '--config', path.join(root, 'host.json'), '--port', String(hostPort)], root, {});
  startServer(['server/dev-server.js'], READER_APP, { PORT: String(readerPort), SPEC_REPO: SPEC, DEV_HOSTS: Object.values(comics).map(({ site }) => `${site}=${HOST.slice(0, -1)}`).join(',') });
  await Promise.all([up(`${HOST}healthz`), up(READER)]);
});

test('a comic that scrolls: bought on a phone, 60 slices without a gap or a jump', { timeout: 90000 }, async () => {
  const page = await openPage({ ...devices['Pixel 7'] });
  await buy(page, comics.strip);
  await page.waitForSelector('.strip img[data-loaded]');
  await page.goto(`${READER}#/library`);
  await page.route('**/images/**', async (r) => { await new Promise((ok) => setTimeout(ok, 200)); r.continue(); }); // a slow line
  await page.goto(chapterAddress(comics.strip, 1));
  await page.waitForSelector('.strip img');
  const slices = page.locator('.strip img');
  assert.equal(await slices.count(), 60);
  assert.equal(await slices.first().getAttribute('alt'), `Pim: ${SECRET}`);
  const height = () => page.evaluate(() => document.querySelector('.chapter-text').getBoundingClientRect().height);
  const before = await height();
  await page.waitForTimeout(700);
  await page.evaluate(() => { window.shifts = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => window.shifts.push(e.value))).observe({ type: 'layout-shift' }); });
  for (let i = 0; i < 45; i++) { await page.mouse.wheel(0, 1000); await page.waitForTimeout(60); }
  await page.waitForTimeout(700);
  assert.ok((await page.locator('.strip img[data-loaded]').count()) > 25, 'many were passed');
  assert.equal(await height(), before);
  assert.deepEqual(await page.evaluate(() => window.shifts), []);
  assert.ok((await slices.evaluateAll((all) => Math.max(...all.slice(1).map((img, i) => Math.abs(img.getBoundingClientRect().top - all[i].getBoundingClientRect().bottom))))) < 0.6);
  await page.context().close();
});

test('a comic with pages: right to left, two side by side, a drawing over two pages whole, and one by one on a phone', { timeout: 90000 }, async () => {
  // Which pages are on screen, from left to right.
  const seen = (page) => page.evaluate(() => {
    const box = document.querySelector('.comic-pages').getBoundingClientRect();
    return [...document.querySelectorAll('.chapter-text img')].map((img, i) => ({ n: i + 1, r: img.getBoundingClientRect(), there: img.hasAttribute('data-loaded') }))
      .filter(({ r }) => r.left < box.right - 2 && r.right > box.left + 2)
      .sort((a, b) => a.r.left - b.r.left).map(({ n, there }) => (there ? n : `${n} is missing`)).join(' ');
  });
  const wide = await openPage({ viewport: { width: 1280, height: 800 } });
  await buy(wide, comics.pages);
  await wide.waitForSelector('.spread img[data-loaded]');
  await wide.waitForTimeout(600);
  const shown = [await seen(wide)];
  for (let i = 0; i < 4; i++) { await wide.keyboard.press('ArrowLeft'); await wide.waitForTimeout(700); shown.push(await seen(wide)); }
  assert.deepEqual(shown, ['1', '3 2', '4', '6 5', ''], 'the left arrow goes on, and the first of two is on the right');
  await wide.getByText('You finished').or(wide.getByText(/done$/)).first().waitFor();
  assert.equal(await wide.locator('.chapter-text img').first().getAttribute('alt'), `Pim: ${SECRET}`);
  await wide.context().close();

  const phone = await openPage({ ...devices['Pixel 7'] });
  await phone.goto(chapterAddress(comics.pages, 0));
  await phone.waitForSelector('.spread img[data-loaded]');
  await phone.waitForTimeout(500);
  const cdp = await phone.context().newCDPSession(phone);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  const swipe = async (from, to) => {
    await touch('touchStart', [{ x: from, y: 400 }]);
    for (let i = 1; i <= 6; i++) { await touch('touchMove', [{ x: from + ((to - from) * i) / 6, y: 400 }]); await phone.waitForTimeout(16); }
    await touch('touchEnd', []);
    await phone.waitForTimeout(700);
  };
  const turned = [await seen(phone)];
  await swipe(80, 330); turned.push(await seen(phone));
  await swipe(80, 330); turned.push(await seen(phone));
  await swipe(330, 80); turned.push(await seen(phone));
  assert.deepEqual(turned, ['1', '2', '3', '2'], 'to the right goes on, to the left goes back');
  await phone.touchscreen.tap(206, 300);
  await phone.waitForTimeout(90);
  await phone.touchscreen.tap(206, 300);
  await phone.waitForTimeout(400);
  assert.equal(await phone.locator('.comic-pages.zoomed').count(), 1, 'two taps zoom in');
  await phone.reload();
  await phone.waitForSelector('.spread img[data-loaded]');
  await phone.waitForTimeout(500);
  assert.equal(await seen(phone), '2', 'the place is kept');
  await phone.context().close();
});

test('nobody else gets the locked chapter, and no page had an error', async () => {
  for (const { site, ids } of Object.values(comics)) {
    for (const file of [`texts/${ids[1]}.md`, `texts/${ids[1]}.pictures.json`, `r/guess/${ids[1]}.pictures.json`]) {
      assert.ok((await fetch(`${HOST}sites/${site}/${file}`)).status >= 400, file);
    }
  }
  assert.deepEqual(errors, []);
});
