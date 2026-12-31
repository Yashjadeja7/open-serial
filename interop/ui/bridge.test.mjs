// Following a novel from Mastodon, in a real browser: an author switches it on in the desk and uploads her files,
// somebody on a pretend Mastodon follows it, gets the next chapter, and it all goes when she switches it off again.
// Run: npm run test:ui (settings as in two-apps.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { AUTHOR_APP, SPEC } from '../lib/world.mjs';
import { createApp } from '../../bridge/lib/app.mjs';
import { memoryStore } from '../../bridge/lib/store-memory.mjs';
import { newKeys, problemWith, readSignature, sign } from '../../bridge/lib/signatures.mjs';

const require = createRequire(import.meta.url);
const { novelReader } = require(path.join(SPEC, 'clubs/lib/read-novel.js'));
const { validate } = require(path.join(SPEC, 'tools/lib/schemas.js'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-bridge-ui-'));
const EXPORT = path.join(root, 'ws', 'export');
const SITES = path.join(root, 'sites');
const BRIDGE = 'https://bridge.example.net/';
const FOX = 'https://fox.example.net/';
const onDisk = async (address) => {
  const u = new URL(address);
  const file = path.join(SITES, u.hostname, ...u.pathname.split('/'));
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return { status: 404, body: '' };
  const bytes = fs.readFileSync(file);
  return { status: 200, bytes, body: bytes.toString('utf8') };
};

// Mia, on a Mastodon that exists only here. It checks every signature.
const MIA = 'https://social.example.net/users/mia';
const keys = await newKeys();
const profile = { id: MIA, type: 'Person', inbox: `${MIA}/inbox`, publicKey: { id: `${MIA}#main-key`, owner: MIA, publicKeyPem: keys.publicKey } };
const timeline = [];
let account = null;
async function mastodon(address, { method = 'GET', headers, send } = {}) {
  if (method === 'GET') return { status: address === MIA ? 200 : 404, body: JSON.stringify(profile), headers: {} };
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  assert.equal(problemWith({ method, url: '/users/mia/inbox', headers: lower, body: send, signature: readSignature(lower.signature), publicKey: account.publicKey.publicKeyPem, host: 'social.example.net' }), null);
  timeline.push(JSON.parse(send));
  return { status: 202, body: '', headers: {} };
}

const app = createApp({ config: { url: BRIDGE, reader: 'https://reader.example.net/' }, store: memoryStore(), reader: novelReader({ get: onDisk }), send: mastodon, log: (e) => { throw e; } });
const service = http.createServer(app.handle);
await new Promise((r) => service.listen(0, '127.0.0.1', r));
const LOCAL = `http://127.0.0.1:${service.address().port}`;

const PORT = await new Promise((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const DESK = `http://127.0.0.1:${PORT}/`;
const desk = spawn(process.execPath, ['server.js'], { cwd: AUTHOR_APP, env: { ...process.env, PORT: String(PORT), AUTHOR_WORKSPACE: path.join(root, 'ws'), AUTHOR_KEYS: path.join(root, 'keys'), BRIDGE_URL: BRIDGE }, stdio: 'ignore' });
for (let i = 0; i < 100 && !(await fetch(DESK).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));

const browser = await chromium.launch({ ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : { channel: process.env.E2E_BROWSER || 'msedge' }), headless: !process.env.E2E_HEADED });
const errors = [];
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: 'block' });
await context.route(/^https:/, async (route) => {
  const q = route.request();
  if (!q.url().startsWith(BRIDGE)) return route.abort();
  const u = new URL(q.url());
  const res = await fetch(LOCAL + u.pathname, { method: q.method(), headers: q.method() === 'POST' ? { 'content-type': 'application/json' } : {}, body: q.postData() || undefined });
  return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
});
const ana = await context.newPage();
ana.setDefaultTimeout(10000);
ana.on('pageerror', (e) => errors.push(e.message));
const button = (name) => ana.getByRole('button', { name, exact: typeof name === 'string' });
const shot = (name) => (process.env.E2E_SHOTS ? ana.waitForTimeout(400).then(() => ana.screenshot({ path: path.join(process.env.E2E_SHOTS, `${name}.png`), fullPage: true })) : null);
const fits = async () => assert.equal(await ana.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing is wider than the screen');
const theSwitch = ana.getByRole('switch', { name: /follow it from Mastodon/ });

test.after(async () => { await browser.close(); service.close(); service.closeAllConnections(); desk.kill(); });

let slug;
const send = (method, address, body) => ana.evaluate(([m, u, b]) => fetch(u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }).then((r) => r.json()), [method, address, body]);
const novelFile = () => JSON.parse(fs.readFileSync(path.join(EXPORT, 'fox.example.net', 'novel.json'), 'utf8'));
// Makes the files, and uploads them. The desk is opened again a while later, as it would be.
let hours = 0;
async function publish() {
  await ana.goto(`${DESK}#/publish`);
  await ana.reload();
  await ana.locator('#app').getByRole('button', { name: 'Publish', exact: true }).click();
  await ana.getByRole('heading', { name: 'Your files are ready' }).waitFor().catch(async (e) => { throw new Error(`${e.message}\n${await ana.locator('#app').innerText()}`); });
  fs.rmSync(SITES, { recursive: true, force: true });
  fs.cpSync(EXPORT, SITES, { recursive: true });
}
async function openAgain() {
  await ana.clock.setFixedTime(Date.now() + ++hours * 3600e3);
  await ana.goto(`${DESK}#/publish`);
  await ana.reload();
}

test('Ana switches it on: she is told what can’t be taken back, and it starts with her next publish', async () => {
  await ana.goto(DESK);
  await ana.getByLabel(/called|title/i).first().fill('The Paper Fox');
  await button('Start writing').click();
  await ana.getByLabel('Chapter text').fill('The fox was made of paper, and it was starting to rain.');
  await ana.getByText('All changes saved ✓').first().waitFor();
  slug = await ana.evaluate(() => location.hash.split('/')[2]);
  await button('Publish').click();
  await button('Publish now').click();
  await ana.getByRole('heading', { name: 'Publish', level: 1 }).waitFor();
  await ana.goto(`${DESK}#/profile`);
  await button(/Make my( own)? seal/).click();
  await ana.getByText(/Keep a copy of your seal/).waitFor();
  const ws = await send('GET', 'api/workspace');
  await send('PUT', 'api/author', { ...ws.author, name: 'Ana Reyes', address: `${FOX}author.json` });
  const { project } = await send('GET', `api/novels/${slug}`);
  Object.assign(project.novel, { address: FOX, summary: 'A fox that must not get wet.' });
  await send('PUT', `api/novels/${slug}`, project);
  await publish();
  await ana.getByText('Say first who the novel is for.').waitFor();
  assert.equal(await theSwitch.isDisabled(), true);
  assert.equal(novelFile().extensions, undefined, 'off until she says so');
  project.novel.rating = 'teen';
  await send('PUT', `api/novels/${slug}`, project);

  await publish();
  await theSwitch.click();
  await ana.getByText('Posts can’t always be taken back.').waitFor();
  assert.equal(await ana.getByLabel('Its name there').inputValue(), 'the-paper-fox');
  await ana.getByLabel('Its name there').fill('Paper Fox');
  await button('Switch it on').click();
  await ana.getByText('Use small letters, numbers and dashes, at least two.').waitFor();
  await ana.getByLabel('Its name there').fill('paper-fox');
  await ana.getByText('@paper-fox@bridge.example.net').waitFor();
  await shot('mastodon-ask');
  await fits();
  await button('Switch it on').click();
  await ana.getByText('Publish once more to switch it on.').waitFor();
  assert.equal(await theSwitch.isChecked(), true);

  await publish();
  assert.deepEqual(novelFile().extensions, { 'https://openserial.example/ext/bridge/1': { service: BRIDGE, name: 'paper-fox' } });
  assert.deepEqual(validate(novelFile()), []);
  await openAgain();
  await button('Copy the address').waitFor();
  assert.match(await ana.locator('.found').innerText(), /@paper-fox@bridge\.example\.net/);
  await shot('mastodon-on');
  await fits();
});

test('Mia follows it, and the next chapter arrives; the first one was there before and doesn’t', async () => {
  const found = await (await fetch(`${LOCAL}/.well-known/webfinger?resource=acct:paper-fox@bridge.example.net`)).json();
  const address = found.links.find((l) => l.rel === 'self').href;
  account = await (await fetch(LOCAL + new URL(address).pathname, { headers: { Accept: 'application/activity+json' } })).json();
  assert.deepEqual([account.name, account.preferredUsername], ['The Paper Fox', 'paper-fox']);
  const body = Buffer.from(JSON.stringify({ id: `${MIA}/follow/1`, type: 'Follow', actor: MIA, object: account.id }));
  const { Host: _, ...headers } = sign({ method: 'POST', address: `${BRIDGE}inbox`, body, keyId: profile.publicKey.id, privateKey: keys.privateKey });
  assert.equal((await fetch(`${LOCAL}/inbox`, { method: 'POST', headers, body })).status, 202);
  await app.bridge.deliverDue();
  assert.deepEqual(timeline.map((a) => a.type), ['Accept']);

  const { id } = await send('POST', `api/novels/${slug}/entries`, { type: 'chapter' });
  const { project } = await send('GET', `api/novels/${slug}`);
  const e = project.entries.find((x) => x.id === id);
  Object.assign(e, { title: 'Rain', summary: 'It starts to drip.', published: new Date().toISOString() });
  await send('PUT', `api/novels/${slug}`, project);
  await send('PUT', `api/novels/${slug}/texts/${id}`, { text: 'A SECRET LINE of the chapter.' });
  await publish();
  await openAgain(); // opening the desk is enough: nothing else to tap
  await ana.getByText('1 follower').waitFor();
  await app.bridge.deliverDue();
  const note = timeline.at(-1).object;
  assert.match(note.content, /Chapter 2: Rain<\/p><p>It starts to drip\./);
  assert.equal(note.url, `${FOX}#entry=${id}`);
  assert.equal(JSON.stringify(timeline).includes('SECRET'), false);
  assert.equal(timeline.filter((a) => a.type === 'Create').length, 1);
});

test('Ana switches it off: Mia’s server is asked to delete everything, and the name is gone', async () => {
  await theSwitch.click();
  await ana.getByText('is deleted, and 1 follower with it.').waitFor();
  await shot('mastodon-off');
  await button('Keep it').click();
  await ana.locator('input[role=switch]:checked').waitFor(); // changing her mind changes nothing
  await theSwitch.click();
  await button('Switch it off').click();
  await ana.getByText('Publish once more to switch it off.').waitFor();
  await publish();
  assert.equal(novelFile().extensions, undefined);
  await openAgain();
  await ana.getByText('They get a short post when a chapter comes out.').waitFor();
  assert.equal(await theSwitch.isChecked(), false);
  await app.bridge.deliverDue();
  assert.deepEqual([timeline.at(-1).type, timeline.at(-1).object], ['Delete', account.id]);
  assert.equal((await fetch(`${LOCAL}/.well-known/webfinger?resource=acct:paper-fox@bridge.example.net`)).status, 404);
  assert.deepEqual(errors, []);
});
