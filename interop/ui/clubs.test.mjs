// Clubs in a real browser: a reader starts one, a friend joins with the code, an author puts a novel in
// with the same code, and a copy of that novel waits for the owner. Only clicks and typing.
// Run: npm run test:ui (settings as in two-apps.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startHostServer } from '../lib/host-server.mjs';
import { AUTHOR_APP, READER_APP, SPEC } from '../lib/world.mjs';

const require = createRequire(import.meta.url);
const { createApp } = require(path.join(SPEC, 'clubs/lib/app.js'));
const { memoryStore } = require(path.join(SPEC, 'clubs/lib/store-memory.js'));
const { novelReader } = require(path.join(SPEC, 'clubs/lib/read-novel.js'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-clubs-'));
const SITES = path.join(root, 'sites');
fs.cpSync(path.join(READER_APP, 'test-sites'), SITES, { recursive: true });
const host = await startHostServer({ exportDir: SITES, appDir: path.join(READER_APP, 'app') });

// The club service, reading novels from the pretend sites. Real https names never leave this computer.
const SERVICE = 'https://clubs.example.net/';
const FOX = 'https://fox.example.net/';
const onDisk = async (address) => {
  const u = new URL(address);
  const file = path.join(SITES, u.hostname, ...u.pathname.split('/'));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { status: 404, body: '' };
  const bytes = fs.readFileSync(file);
  return { status: 200, bytes, body: bytes.toString('utf8') };
};
const app = createApp({ config: { url: SERVICE, reader: `${host.base}/` }, store: memoryStore(), reader: novelReader({ get: onDisk }), main: { code: '100000', name: 'Open Serial', about: '', ownerKey: 'owner-of-the-main-club' }, log: (e) => { throw e; } });
const service = http.createServer(app.handle);
await new Promise((r) => service.listen(0, '127.0.0.1', r));

const PORT = 5700 + Math.floor(Math.random() * 200);
const desk = spawn(process.execPath, ['server.js'], { cwd: AUTHOR_APP, env: { ...process.env, PORT: String(PORT), AUTHOR_WORKSPACE: path.join(root, 'ws'), AUTHOR_KEYS: path.join(root, 'keys'), CLUBS_URL: SERVICE, READER_APP_URL: `${host.base}/` }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1200));

const browser = await chromium.launch({ ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : { channel: process.env.E2E_BROWSER || 'msedge' }), headless: !process.env.E2E_HEADED });
const errors = [];
async function person() {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await context.route(`${SERVICE}**`, async (route) => {
    const q = route.request();
    const u = new URL(q.url());
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE' } });
    const { authorization, 'content-type': type } = q.headers();
    const res = await fetch(`http://127.0.0.1:${service.address().port}${u.pathname}${u.search}`, { method: q.method(), headers: { ...(authorization ? { authorization } : {}), ...(type ? { 'content-type': type } : {}) }, body: q.postData() || undefined });
    return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
  });
  await context.route(/yashjadeja7\.github\.io|vercel\.app/, (route) => route.abort());
  await context.route('**/config.json', (route) => (route.request().url().startsWith(host.base) ? route.fulfill({ json: { featured: null, catalogs: ['https://library.example/catalog.json', `${SERVICE}c/100000/catalog.json`], clubs: SERVICE, authorApp: null, authorApps: [] } }) : route.continue()));
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror', (e) => errors.push(e.message));
  return page;
}
const [mia, sam, ana] = await Promise.all([person(), person(), person()]);
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const shot = (p, name) => (process.env.E2E_SHOTS ? p.waitForTimeout(500).then(() => p.screenshot({ path: path.join(process.env.E2E_SHOTS, `${name}.png`) })) : null);
const fits = async (p) => assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing is wider than the screen');

test.after(async () => {
  await browser.close();
  await host.close();
  service.close();
  service.closeAllConnections();
  desk.kill();
});

let code;
test('someone who has read here for months gets the main club too, without losing what they had', async () => {
  const old = await person();
  await old.goto(`${host.base}/#/clubs`);
  await old.getByRole('link', { name: /Open Serial/ }).waitFor();
  // As an earlier version of the app left it: the first default list only.
  await old.evaluate((main) => { const l = JSON.parse(localStorage.getItem('osr.local')); delete l.seeded; delete l.clubs; delete l.catalogs[main]; l.catalogsSeeded = true; localStorage.setItem('osr.local', JSON.stringify(l)); }, `${SERVICE}c/100000/catalog.json`);
  await old.reload();
  await old.getByRole('link', { name: /Open Serial/ }).click();
  await button(old, 'Invite').click();
  await old.getByText('100 000').first().waitFor();
  assert.equal(await old.locator('.code').textContent(), '100 000');
});

test('Mia starts a club with one name and gets a code, a link and a QR code', async () => {
  await mia.goto(`${host.base}/#/clubs`);
  await shot(mia, 'clubs');
  await button(mia, 'Start one').click();
  await mia.getByLabel('Name').fill('Night Readers');
  await shot(mia, 'start');
  await button(mia, 'Start club').click();
  await mia.getByRole('dialog', { name: 'Invite to Night Readers' }).waitFor();
  code = (await mia.locator('.code').textContent()).trim();
  assert.match(code, /^\d{3} \d{3}$/);
  await mia.waitForFunction(() => document.querySelector('.qr').naturalWidth > 0);
  await shot(mia, 'invite');
  await fits(mia);
  await button(mia, 'Close').click();
});

test('Mia adds a story she likes, from the story’s own page; twice changes nothing', async () => {
  await mia.goto(`${host.base}/#/novel?a=${encodeURIComponent('https://austen.example/pride-and-prejudice/novel.json')}`);
  await button(mia, 'More').click();
  await button(mia, 'Add to a club').click();
  await button(mia, 'Night Readers').click();
  await mia.getByText('Added to Night Readers.').waitFor();
  await button(mia, 'Night Readers').click();
  await mia.getByText('It’s already in Night Readers.').waitFor();
});

test('Sam opens the link, sees what the club is, and joins with one tap', async () => {
  await sam.goto(SERVICE + code.replace(' ', ''));
  await sam.getByRole('heading', { name: 'Night Readers' }).waitFor();
  await sam.getByText('1 story', { exact: true }).waitFor();
  await sam.waitForURL(/#\/join/);
  await shot(sam, 'join');
  await fits(sam);
  await button(sam, 'Join').click();
  await sam.getByText('Pride and Prejudice').first().waitFor();
  assert.equal(await sam.getByRole('button', { name: 'Club settings' }).count(), 0, 'only the owner has settings');
  await sam.goto(`${host.base}/#/discover`);
  await sam.getByRole('heading', { name: 'Night Readers' }).waitFor();
  await shot(sam, 'discover');
  // Typing the code of a club you're in just opens it; a wrong one says so.
  await sam.goto(`${host.base}/#/clubs`);
  await sam.getByLabel('Club code or link').fill('000000');
  await button(sam, 'Join').click();
  await sam.getByText('No club has that code.').waitFor();
  await sam.getByLabel('Club code or link').fill(code);
  await button(sam, 'Join').click();
  await sam.waitForURL(/#\/club\?/);
});

test('Ana publishes and says once where her novel should be found; it goes in when her files are online', async () => {
  const DESK = `http://127.0.0.1:${PORT}/`;
  await ana.goto(DESK);
  await ana.getByLabel(/called|title/i).first().fill('The Paper Fox');
  await button(ana, 'Start writing').click();
  await ana.getByLabel('Chapter text').fill('The fox was made of paper, and it was starting to rain.');
  await ana.getByText('All changes saved ✓').first().waitFor();
  const slug = await ana.evaluate(() => location.hash.split('/')[2]);
  await button(ana, 'Publish').click();
  await button(ana, 'Publish now').click();
  await ana.getByRole('heading', { name: 'Publish', level: 1 }).waitFor();
  await ana.goto(`${DESK}#/profile`);
  await button(ana, /Make my( own)? seal/).click();
  await ana.getByText(/Keep a copy of your seal/).waitFor();
  // Her author page and the novel's own web address, as anyone does before publishing for real.
  await ana.evaluate(async ([s, fox]) => {
    const send = (m, u, b) => fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) }).then((r) => r.json());
    const ws = await send('GET', 'api/workspace');
    await send('PUT', 'api/author', { ...ws.author, name: 'Ana Reyes', address: `${fox}author.json` });
    const { project } = await send('GET', `api/novels/${s}`);
    project.novel.address = fox; project.novel.rating = 'teen';
    await send('PUT', `api/novels/${s}`, project);
  }, [slug, FOX]);
  await ana.goto(`${DESK}#/publish`);
  await ana.reload();
  await ana.locator('#app').getByRole('button', { name: 'Publish', exact: true }).click();
  await ana.getByRole('heading', { name: 'Your files are ready' }).waitFor({ timeout: 30000 });
  await ana.getByRole('switch', { name: /Show it in Discover/ }).check();
  await ana.getByText('Goes in by itself once your files are online.').first().waitFor();
  await ana.getByLabel(/Club code or link/).fill(code);
  await button(ana, 'Add').click();
  await ana.getByText('Night Readers').waitFor();
  await shot(ana, 'desk-found');
  await fits(ana);
  // Uploaded. Next time the desk is open, both places are asked again without a tap.
  for (const h of fs.readdirSync(path.join(root, 'ws', 'export'))) if (fs.statSync(path.join(root, 'ws', 'export', h)).isDirectory()) fs.cpSync(path.join(root, 'ws', 'export', h), path.join(SITES, h), { recursive: true });
  await ana.clock.install({ time: Date.now() + 15 * 60e3 });
  await ana.goto(`${DESK}#/`);
  await ana.reload();
  await ana.waitForTimeout(1500);
  await ana.goto(`${DESK}#/publish`);
  await ana.getByText('It’s in.').nth(1).waitFor().catch(async (e) => { throw new Error(`${e.message}\n${await ana.locator('.found').innerText()}`); });
  await shot(ana, 'desk-in');
});

test('the novel is in Discover and in the club for everyone, once, and opens', async () => {
  await sam.evaluate(() => { const l = JSON.parse(localStorage.getItem('osr.local')); for (const c of Object.values(l.catalogs)) c.checked = '2020-01-01T00:00:00Z'; localStorage.setItem('osr.local', JSON.stringify(l)); });
  await sam.goto(`${host.base}/#/discover?q=paper+fox`);
  await sam.reload();
  await sam.locator('.card-grid .book', { hasText: 'The Paper Fox' }).waitFor();
  assert.equal(await sam.locator('.card-grid .book').count(), 1, 'in two clubs, shown once');
  await sam.locator('.card-grid .book').click();
  await sam.getByRole('heading', { name: 'The Paper Fox', level: 1 }).waitFor();
});

test('somebody else’s copy waits; Mia sees both and says no; it stays out', async () => {
  const copy = JSON.parse(fs.readFileSync(path.join(SITES, 'fox.example.net', 'novel.json'), 'utf8'));
  copy.id = 'urn:uuid:11111111-1111-4111-8111-111111111111'; copy.self = 'https://copycat.example.net/novel.json'; copy.title = 'Origami Fox'; copy.authors = [{ name: 'Someone' }]; delete copy.signature;
  fs.mkdirSync(path.join(SITES, 'copycat.example.net'));
  fs.writeFileSync(path.join(SITES, 'copycat.example.net', 'novel.json'), JSON.stringify(copy));
  const send = () => fetch(`http://127.0.0.1:${service.address().port}/c/${code.replace(' ', '')}/add`, { method: 'POST', body: JSON.stringify({ novel: copy.self }) }).then((r) => r.json());
  assert.equal((await send()).why, 'same-text');
  await mia.goto(`${host.base}/#/clubs`);
  await mia.getByRole('link', { name: /Night Readers/ }).click();
  await mia.getByRole('heading', { name: 'Needs a look' }).waitFor();
  await mia.getByText('Starts exactly like').waitFor();
  await shot(mia, 'club-owner');
  await fits(mia);
  await button(mia, 'Remove').click();
  await mia.getByRole('heading', { name: 'Needs a look' }).waitFor({ state: 'detached' });
  assert.equal((await send()).error, 'removed');
});

test('Mia runs her club from another device, renames it, and closes it', async () => {
  await button(mia, 'Club settings').click();
  await mia.evaluate(() => { navigator.clipboard.writeText = async (t) => { window.copied = t; }; });
  await button(mia, 'Copy my owner link').click();
  const link = await mia.evaluate(() => window.copied);
  const tablet = await person();
  await tablet.goto(link);
  await button(tablet, 'Club settings').click();
  assert.ok(!tablet.url().includes('k='), 'the key leaves the address bar');
  await tablet.getByLabel('Name').fill('Dawn Readers');
  await shot(tablet, 'settings');
  await button(tablet, 'Save').click();
  await tablet.getByRole('heading', { name: 'Dawn Readers' }).waitFor();
  await button(tablet, 'Club settings').click();
  await button(tablet, 'Close club').click();
  await button(tablet, /Tap again/).click();
  await tablet.waitForURL(/#\/clubs/);
  await tablet.getByLabel('Club code or link').fill(code);
  await button(tablet, 'Join').click();
  await tablet.getByText('No club has that code.').waitFor();
  assert.deepEqual(errors, []);
});
