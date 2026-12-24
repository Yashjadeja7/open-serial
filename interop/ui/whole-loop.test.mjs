// The whole loop, in a real browser, across both apps and both reference servers:
//
//   1. The author writes a novel in the writing desk, with a free chapter and a paid early-access
//      chapter, gives it a host (Readers & money) and publishes.
//   2. The reference author host (host/) serves what the desk published. In the reader app, a reader
//      opens the novel, presses Buy, makes an account and pays with the host's test card on the host's
//      own connect pages, and comes back to the chapter, unlocked.
//   3. The reader writes a comment, signs in on the author's site from the app, posts it and sees it.
//   4. The reader signs up at the reference account provider (provider/) and syncs the Library.
//   5. A second browser (a fresh context: nothing in common with the first) signs in to the same
//      account, gets the same Library, and reads the bought chapter there too.
//
// Every server is started the way its README says, on free ports on this computer:
//   - the writing desk:      node server.js                          (AUTHOR_APP)
//   - the author host:       node host/server.mjs --config …         with "dev": {} (test addresses
//                            /sites/<host>/…, test payments) and "outbound" to read the app's client info
//   - the account provider:  node provider/server.mjs --port …       with OPENSERIAL_ISSUER and
//                            OPENSERIAL_DEV_LOCALHOST=1
//   - the reader app:        node server/dev-server.js               (READER_APP) with DEV_HOSTS, which
//                            passes /sites/<host>/… on to the author host, and DEV_PROVIDERS
// The reader app, the host's connect pages and its API are then all on the reader app's own address,
// exactly as the app's test mode expects; the provider is on its own address.
//
// Needs Microsoft Edge (or E2E_BROWSER=chrome, or E2E_BROWSER_PATH=/path/to/chromium). Run: npm run test:ui
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AUTHOR_APP, READER_APP, SPEC } from '../lib/world.mjs';

const { validateFolder } = createRequire(import.meta.url)(path.join(SPEC, 'tools', 'validate.js'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-loop-'));
const WS = path.join(root, 'ws');
const NOVEL_HOST = 'lanterns-of-vell.example';
const NOVEL_PAGE = `https://${NOVEL_HOST}/`;
const NOVEL = `https://${NOVEL_HOST}/novel.json`;
const AUTHOR_HOST = 'anavell.example'; // the desk's address for the author's profile, from her name
const PAID = 'SECRET-LOOP-PAID-TEXT behind the door.';
const COMMENT = 'Two knocks! I *knew* it.';
const HOST_ACCOUNT = { name: 'Mara', email: 'mara@example.com', password: 'correct horse battery' };
const PROVIDER_ACCOUNT = { name: 'Mara', email: 'mara@example.com', password: 'lanterns over the bay' };

// ---------- servers ----------

const freePort = () =>
  new Promise((resolve, reject) => {
    const s = net.createServer();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const children = [];
const output = {}; // what each server printed, shown when a step fails
function startServer(name, args, { cwd, env }) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  output[name] = '';
  const keep = (d) => (output[name] = (output[name] + d).slice(-4000));
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  child.on('exit', (code, signal) => keep(`\n[${name} stopped: ${signal || code}]\n`));
  children.push(child);
  return child;
}
// Stop every server even if the test run itself crashes.
process.on('exit', () => children.forEach((c) => c.kill()));

async function waitUntilUp(name, address) {
  for (const end = Date.now() + 20000; Date.now() < end; ) {
    try {
      const res = await fetch(address);
      if (res.status < 500) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`${name} didn't start at ${address}:\n${output[name]}`);
}

const AUTHOR_PORT = await freePort();
const AUTHOR = `http://127.0.0.1:${AUTHOR_PORT}/`;
startServer('writing desk', ['server.js'], { cwd: AUTHOR_APP, env: { PORT: String(AUTHOR_PORT), AUTHOR_WORKSPACE: WS, AUTHOR_KEYS: path.join(root, 'keys') } });
await waitUntilUp('writing desk', AUTHOR);

// Started after the author's first publish (step 2), since the host serves the folders it writes.
const ports = { host: await freePort(), provider: await freePort(), reader: await freePort() };
const READER = `http://127.0.0.1:${ports.reader}/`;
const PROVIDER = `http://127.0.0.1:${ports.provider}`;
const HOST = `http://127.0.0.1:${ports.host}`;

async function startHostProviderAndReader() {
  const config = {
    data: path.join(root, 'host-data'),
    scrypt_cost: 1024, // fast password hashing: a test, not a real host
    payments: { adapter: 'test' },
    // Test mode: every site also at /sites/<host>/…; the reader app's client info is fetched from this computer.
    dev: { outbound: { [`127.0.0.1:${ports.reader}`]: `http://127.0.0.1:${ports.reader}` } },
    sites: [
      { origin: `https://${NOVEL_HOST}`, public: path.join(WS, 'export', NOVEL_HOST), private: path.join(WS, 'private', NOVEL_HOST) },
      { origin: `https://${AUTHOR_HOST}`, public: path.join(WS, 'export', AUTHOR_HOST) },
    ],
  };
  fs.writeFileSync(path.join(root, 'host.config.json'), JSON.stringify(config, null, 2));
  startServer('author host', [path.join(SPEC, 'host', 'server.mjs'), '--config', path.join(root, 'host.config.json'), '--port', String(ports.host)], { cwd: root, env: {} });
  startServer('account provider', [path.join(SPEC, 'provider', 'server.mjs'), '--port', String(ports.provider)], {
    cwd: root,
    env: { OPENSERIAL_ISSUER: PROVIDER, OPENSERIAL_DEV_LOCALHOST: '1', OPENSERIAL_DATA_DIR: path.join(root, 'provider-data'), OPENSERIAL_NAME: 'Open Readers' },
  });
  startServer('reader app', ['server/dev-server.js'], {
    cwd: READER_APP,
    env: { PORT: String(ports.reader), SPEC_REPO: SPEC, DEV_HOSTS: [NOVEL_HOST, AUTHOR_HOST].map((h) => `${h}=${HOST}`).join(','), DEV_PROVIDERS: PROVIDER, ACCOUNTS_URL: PROVIDER },
  });
  await waitUntilUp('author host', `${HOST}/healthz`);
  await waitUntilUp('account provider', `${PROVIDER}/.well-known/openid-configuration`);
  await waitUntilUp('reader app', READER);
}

// ---------- browsers ----------

// E2E_BROWSER_PATH runs any Chromium build instead (for example on a Linux server with no Edge or Chrome).
const browser = await chromium.launch({
  ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : { channel: process.env.E2E_BROWSER || 'msedge' }),
  headless: !process.env.E2E_HEADED,
});
const author = await (await browser.newContext()).newPage();
const reader = await (await browser.newContext()).newPage();
const secondDevice = await (await browser.newContext()).newPage();
const pageErrors = [];
const dialogs = [];
const network = [];
for (const [name, p] of [['author', author], ['reader', reader], ['second device', secondDevice]]) {
  p.on('dialog', (d) => {
    if (d.type() === 'confirm') return d.accept();
    dialogs.push(`${name}: ${d.message()}`);
    d.dismiss();
  });
  p.on('pageerror', (e) => pageErrors.push(`${name}: ${e.message}`));
  p.on('requestfailed', (r) => network.push(`${name} FAILED ${r.url()} ${r.failure() && r.failure().errorText}`));
  p.on('response', (r) => r.status() >= 400 && network.push(`${name} HTTP ${r.status()} ${r.url()}`));
}

test.after(async () => {
  await browser.close();
  for (const c of children) c.kill();
  await Promise.all(children.filter((c) => c.exitCode === null && c.signalCode === null).map((c) => new Promise((r) => c.once('exit', r))));
});

// On failure, show what the screen showed, the last network problems and what the servers printed.
async function step(page, label, fn) {
  try {
    await fn();
  } catch (e) {
    const snap = await page.locator('body').ariaSnapshot().catch(() => '(no snapshot)');
    const servers = Object.entries(output).map(([n, o]) => `[${n}] ${o.trim().split('\n').slice(-6).join('\n')}`).join('\n');
    throw new Error(`${label} failed: ${e.message}\n--- page ---\n${page.url()}\n--- network ---\n${network.slice(-8).join('\n')}\n--- servers ---\n${servers}\n--- screen ---\n${snap.replace(/\n\s*- \/url:[^\n]*/g, '').slice(0, 3000)}`);
  }
}
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const saved = (p) => p.getByText('All changes saved ✓').first().waitFor({ timeout: 10000 });
const onReaderApp = (p) => p.waitForURL((u) => u.origin === new URL(READER).origin && !u.pathname.startsWith('/sites/'), { timeout: 20000 });
const onAuthorSite = (p) => p.waitForURL((u) => u.pathname.startsWith(`/sites/${NOVEL_HOST}/unlock`), { timeout: 20000 });
const onProvider = (p) => p.waitForURL((u) => u.origin === PROVIDER, { timeout: 20000 });
const follows = async (p) => (await p.evaluate(() => JSON.parse(localStorage.getItem('osr.library') || '{"follows":[]}'))).follows.filter((f) => !f.unfollowed);
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])) : []);

// "Publish now" in the panel the top button opens; without an account the desk then shows the Publish page.
async function publishNow() {
  await button(author, 'Publish now').click();
  await author.getByRole('heading', { name: 'Publish', level: 1 }).waitFor();
}

// first: the chapter a new novel opens with. Leaves the publish panel open.
async function writeChapter(title, text, { first } = {}) {
  if (!first) {
    await author.goto(AUTHOR + '#/novel/lanterns-of-vell');
    await button(author, 'New chapter').click();
  }
  await author.getByLabel('Chapter title').fill(title);
  await author.getByLabel('Chapter text').fill(text);
  await saved(author);
  await button(author, 'Publish').click(); // when, and for whom
}

// The reader app's account page, through to the provider: "Make a free account" or "I have one".
async function toAccount(p, choice) {
  await p.goto(READER + '#/settings?s=account');
  await p.getByText('Saved on this').first().waitFor();
  await button(p, choice).click();
  await onProvider(p);
}

// The provider's consent page, then back in the app, saved.
async function allow(p) {
  await p.getByRole('heading', { name: 'Serial Reader wants to use your Open Readers account' }).waitFor();
  assert.equal(await p.getByRole('checkbox', { name: /Also sync personal links/ }).count(), 0, 'bought chapters are asked about separately');
  await button(p, 'Allow').click();
  await isSaved(p);
}
async function isSaved(p) {
  await onReaderApp(p);
  await p.getByText(/^Saved to your account/).first().waitFor({ timeout: 20000 });
}

// The other site's pages don't stay behind the Back button. Looks, and goes forward again.
async function backLeadsTo(p, hash) {
  await p.goBack();
  await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
  const at = new URL(p.url());
  assert.equal(at.origin, new URL(READER).origin);
  assert.ok(!at.pathname.startsWith('/sites/'), at.href);
  assert.match(at.hash, hash);
  await p.goForward();
}

// Bought chapters are kept on the device until the reader asks the account to keep them too.
async function keepBoughtChapters(p) {
  await p.getByText('Chapters you bought').click();
  await button(p, 'Keep them in my account').click();
  await onProvider(p);
  await p.getByRole('heading', { name: 'Serial Reader wants to use your Open Readers account' }).waitFor();
  assert.equal(await p.getByRole('checkbox', { name: /Also sync personal links/ }).isChecked(), true, 'the provider asks about personal links, as the app asked');
  await button(p, 'Allow').click();
  await isSaved(p);
}

test('the whole loop: write and publish with a paid chapter, buy it on the host, comment, sync the Library, read on a second device', { timeout: 300000 }, async () => {
  // ---------- 1. the author writes and publishes ----------
  await step(author, '1. profile and seal', async () => {
    await author.goto(AUTHOR + '#/profile');
    await author.getByLabel('Name').first().fill('Ana Vell');
    await button(author, 'Make my seal').click();
    await button(author, 'I’ve put it somewhere safe').click();
    await saved(author);
  });
  await step(author, '1. novel', async () => {
    await author.getByRole('link', { name: 'My novels' }).click();
    await author.getByLabel('Title of your new novel').fill('Lanterns of Vell');
    await button(author, 'Create').click();
  });
  await step(author, '1. free chapter', async () => {
    await writeChapter('The Lamplighter', 'The first lamp was lit at dusk.\n\nThen the second.', { first: true });
    await publishNow();
  });
  await step(author, '1. about the story', async () => {
    await author.goto(AUTHOR + '#/novel/lanterns-of-vell/details');
    await author.getByLabel('Age rating').selectOption({ label: 'Everyone' });
    await author.getByRole('radio', { name: /^Yes, ask me first/ }).check();
    await author.getByLabel('Blurb').fill('A lamplighter, a bridge, and a city that forgets its lights.');
    await saved(author);
  });
  await step(author, '1. paid early-access chapter', async () => {
    await writeChapter('The Locked Door', `${PAID}\n\nThe lamplighter knocked twice.`);
    // Nothing is for sale in this novel yet, so the choice is folded away.
    await author.getByText('More options').click();
    await author.getByText('Sell it early').click();
    await author.getByRole('radio', { name: /Only paying readers/ }).click();
    await button(author, '+ Add a price').click();
    await author.getByLabel('Currency').selectOption('USD');
    await author.getByLabel('Price', { exact: true }).fill('2');
    await author.getByText(/Readers can:/).first().waitFor();
    await author.getByText(/buy it for \$2\.00/).first().waitFor();
    await saved(author);
    await publishNow();
  });
  await step(author, '1. the novel’s host', async () => {
    await author.goto(AUTHOR + '#/novel/lanterns-of-vell/readers');
    await button(author, 'Use my novel’s site').click();
    await saved(author);
    assert.equal(await author.getByLabel('Your host’s address').inputValue(), NOVEL_PAGE);
  });
  await step(author, '1. publish', async () => {
    await author.goto(AUTHOR + '#/publish');
    await author.locator('#app').getByRole('button', { name: 'Publish', exact: true }).click();
    await author.getByRole('heading', { name: 'Your files are ready' }).waitFor({ timeout: 30000 });
    // The locked chapter is set aside for the host, not with the public files.
    await author.getByRole('heading', { name: /For your host only/ }).waitFor();
  });
  const novelFile = JSON.parse(fs.readFileSync(path.join(WS, 'export', NOVEL_HOST, 'novel.json'), 'utf8'));
  assert.deepEqual(novelFile.connect, { page: `${NOVEL_PAGE}unlock`, token: `${NOVEL_PAGE}unlock/token` }, 'the desk wrote the host’s connect addresses');
  assert.deepEqual(novelFile.comments, { api: `${NOVEL_PAGE}api/comments` }, 'and its comments address');
  const locked = novelFile.entries.find((e) => e.title === 'The Locked Door');
  assert.equal(locked.access, 'locked');
  assert.deepEqual(locked.price, [{ currency: 'USD', amount: 200 }]);
  for (const f of walk(path.join(WS, 'export'))) assert.ok(!fs.readFileSync(f, 'utf8').includes('SECRET-LOOP'), `paid text is not in the public file ${f}`);
  assert.match(fs.readFileSync(path.join(WS, 'private', NOVEL_HOST, 'texts', `${locked.id}.md`), 'utf8'), /^SECRET-LOOP-PAID-TEXT/, 'paid text is in the host’s private folder');
  const { results } = validateFolder(path.join(WS, 'export'), { now: new Date().toISOString() });
  assert.deepEqual(results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: ${p.message}`)), [], 'what the desk published passes the spec validator');

  // ---------- 2. the reader buys the chapter on the author's host ----------
  await startHostProviderAndReader();
  await step(reader, '2. open and follow', async () => {
    await reader.goto(READER + '#/open');
    await reader.getByRole('textbox', { name: 'Link', exact: true }).fill(NOVEL_PAGE);
    await button(reader, 'Open').click();
    await reader.getByRole('heading', { name: 'Lanterns of Vell', level: 1 }).waitFor({ timeout: 20000 });
    await reader.getByRole('tab', { name: 'About' }).click();
    await reader.getByText('Sealed by its publisher').first().waitFor(); // the seal checks out, through the host
    await reader.getByRole('tab', { name: 'Chapters' }).click();
    await button(reader, 'Follow').click();
    await reader.getByRole('button', { name: /Following|Unfollow/ }).first().waitFor();
  });
  await step(reader, '2. locked chapter', async () => {
    await reader.getByRole('link', { name: /The Locked Door/ }).first().click();
    await reader.getByRole('heading', { name: /This chapter is locked/ }).waitFor({ timeout: 20000 });
    await reader.getByText(/\$2\.00/).first().waitFor();
    assert.equal(await reader.getByText(PAID).count(), 0);
  });
  await step(reader, '2. buy on the author’s site', async () => {
    await button(reader, 'Buy this one').click();
    await onAuthorSite(reader);
    await reader.getByRole('heading', { name: /Unlock .*The Locked Door/ }).waitFor();
    await reader.getByText(/Test mode: no real money/).first().waitFor();
    await reader.getByText(/wants to unlock this for you/).first().waitFor();
    // An account on the author's site keeps purchases together and is needed to comment.
    await reader.getByText('Sign in (optional)').click();
    const signUp = reader.getByRole('form', { name: 'Create account' });
    await signUp.getByLabel('Name shown next to your comments').fill(HOST_ACCOUNT.name);
    await signUp.getByLabel('Email').fill(HOST_ACCOUNT.email);
    await signUp.getByLabel(/^Password/).fill(HOST_ACCOUNT.password);
    await signUp.getByRole('button', { name: 'Create account' }).click();
    await reader.getByText('Signed in as').first().waitFor();
    await button(reader, 'Pay $2.00').click();
    // The host's test payments: a plain page with a test card.
    await reader.getByRole('heading', { name: 'Pay (test mode)' }).waitFor();
    await reader.getByLabel('Test card number').fill('4242 4242 4242 4242');
    await reader.getByRole('button', { name: /^Pay \$2\.00 \(test\)$/ }).click();
  });
  await step(reader, '2. back in the app, unlocked', async () => {
    await onReaderApp(reader);
    await reader.getByText(PAID).first().waitFor({ timeout: 20000 });
    await reader.getByText('The lamplighter knocked twice.').first().waitFor();
    const [f] = await follows(reader);
    assert.equal(f.novel, NOVEL);
    assert.match(f.private, new RegExp(`^https://${NOVEL_HOST.replace(/\./g, '\\.')}/r/[A-Za-z0-9_-]+/novel\\.json$`), 'the personal link is kept in the Library');
  });

  await step(reader, '2. Back leads to the novel, not to paying again', () => backLeadsTo(reader, /^#\/novel\?/));

  // ---------- 3. the reader comments ----------
  const comments = reader.getByRole('region', { name: 'Comments' });
  await step(reader, '3. write, then sign in on the author’s site', async () => {
    await comments.getByRole('textbox', { name: 'Your comment' }).fill(COMMENT);
    await comments.getByRole('button', { name: 'Sign in and post' }).click();
    await onAuthorSite(reader);
    await reader.getByRole('heading', { name: /Sign in to comment on/ }).waitFor();
    await reader.getByText('Signed in as').first().waitFor(); // still signed in from buying
    await button(reader, 'Allow Serial Reader').click();
  });
  await step(reader, '3. post and see it', async () => {
    await onReaderApp(reader);
    // Signed in now ("Post", not "Sign in and post"), and the words written before signing in are still there.
    const post = button(comments, 'Post');
    await post.waitFor({ timeout: 20000 });
    assert.equal(await comments.getByRole('textbox', { name: 'Your comment' }).inputValue(), COMMENT);
    await post.click();
    const mine = comments.getByRole('article').filter({ hasText: 'Two knocks!' });
    await mine.waitFor({ timeout: 20000 });
    await mine.getByText(HOST_ACCOUNT.name).first().waitFor();
    await mine.getByText('Supporter').first().waitFor(); // the host's level for paying readers
    assert.equal(await mine.locator('em', { hasText: 'knew' }).count(), 1, 'comment formatting shown');
    // After a reload the comment comes from the host, not from the app's memory.
    await reader.reload();
    await comments.getByRole('article').filter({ hasText: 'Two knocks!' }).waitFor({ timeout: 20000 });
  });
  const fromHost = await (await fetch(`${HOST}/sites/${NOVEL_HOST}/api/comments?entry=${locked.id}`)).json();
  assert.deepEqual(fromHost.items.map((c) => [c.text, c.author.name, c.author.label]), [[COMMENT, HOST_ACCOUNT.name, 'Supporter']], 'the host has the comment');

  // ---------- 4. the reader signs up at the account provider and syncs ----------
  await step(reader, '4. sign up and sync', async () => {
    await toAccount(reader, 'Make a free account');
    await reader.getByRole('heading', { name: 'Create your account to continue to Serial Reader' }).waitFor();
    await reader.getByLabel('Name').fill(PROVIDER_ACCOUNT.name);
    await reader.getByLabel('Email').fill(PROVIDER_ACCOUNT.email);
    await reader.getByLabel('Password').fill(PROVIDER_ACCOUNT.password);
    await button(reader, 'Create account').click();
    await button(reader, "I've kept it").click();
    await allow(reader);
  });
  await step(reader, '4. keep the bought chapter in the account', () => keepBoughtChapters(reader));
  await step(reader, '4. Back leads to the chapter, not to the account service', () => backLeadsTo(reader, /^#\/read\?/));

  // ---------- 5. a second device signs in and sees the same Library ----------
  await step(secondDevice, '5. empty to start with', async () => {
    await secondDevice.goto(READER + '#/library');
    await secondDevice.getByRole('heading', { name: 'Library', level: 1 }).waitFor();
    assert.deepEqual(await follows(secondDevice), []);
  });
  await step(secondDevice, '5. sign in and sync', async () => {
    await toAccount(secondDevice, 'I have one');
    await secondDevice.getByLabel('Email').fill(PROVIDER_ACCOUNT.email);
    await secondDevice.getByLabel('Password').fill(PROVIDER_ACCOUNT.password);
    await button(secondDevice, 'Sign in').click();
    await allow(secondDevice);
    await keepBoughtChapters(secondDevice);
  });
  await step(secondDevice, '5. the same Library', async () => {
    await secondDevice.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Library', exact: true }).click();
    await secondDevice.getByRole('heading', { name: 'Your stories' }).waitFor({ timeout: 20000 });
    await secondDevice.getByRole('link', { name: /Lanterns of Vell/ }).first().waitFor();
    const pick = (list) => list.map((f) => ({ novel: f.novel, private: f.private }));
    assert.deepEqual(pick(await follows(secondDevice)), pick(await follows(reader)), 'the same follows, with the personal link');
  });
  await step(secondDevice, '5. the bought chapter, and the comment, on the second device', async () => {
    await secondDevice.goto(READER + '#/open');
    await secondDevice.getByRole('textbox', { name: 'Link', exact: true }).fill(NOVEL_PAGE);
    await button(secondDevice, 'Open').click();
    await secondDevice.getByRole('heading', { name: 'Lanterns of Vell', level: 1 }).waitFor({ timeout: 20000 });
    await secondDevice.getByRole('button', { name: /Following|Unfollow/ }).first().waitFor();
    await secondDevice.getByRole('link', { name: /The Locked Door/ }).first().click();
    await secondDevice.getByText(PAID).first().waitFor({ timeout: 20000 });
    await secondDevice.getByRole('region', { name: 'Comments' }).getByRole('article').filter({ hasText: 'Two knocks!' }).waitFor({ timeout: 20000 });
  });

  assert.deepEqual(dialogs, [], 'no unexpected alerts');
  assert.deepEqual(pageErrors, [], 'no page errors in either app or on the servers’ pages');
});
