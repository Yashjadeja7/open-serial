// End-to-end in a real browser: a person uses the author app's screens to write and publish, and another
// person uses the reader app's screens to follow and read. Nothing is called directly: only clicks and typing.
// Needs Microsoft Edge (or set E2E_BROWSER=chrome, or E2E_BROWSER_PATH=/path/to/chromium). Run: npm run test:ui
import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startHostServer } from '../lib/host-server.mjs';
import { AUTHOR_APP, READER_APP, SPEC } from '../lib/world.mjs';
import { createRequire } from 'node:module';

const { validateFolder } = createRequire(import.meta.url)(path.join(SPEC, 'tools', 'validate.js'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-ui-'));
const WS = path.join(root, 'ws');
const AUTHOR_PORT = 5300 + Math.floor(Math.random() * 400);
const NOVEL_PAGE = 'https://lanterns-of-vell.example/';

const authorServer = spawn(process.execPath, ['server.js'], {
  cwd: AUTHOR_APP,
  env: { ...process.env, PORT: String(AUTHOR_PORT), AUTHOR_WORKSPACE: WS, AUTHOR_KEYS: path.join(root, 'keys') },
  stdio: 'pipe',
});
await new Promise((r) => setTimeout(r, 1500));
fs.mkdirSync(path.join(WS, 'export'), { recursive: true });
const host = await startHostServer({ exportDir: path.join(WS, 'export'), appDir: path.join(READER_APP, 'app') });
// E2E_BROWSER_PATH runs any Chromium build instead (for example on a Linux server with no Edge or Chrome).
const browser = await chromium.launch({
  ...(process.env.E2E_BROWSER_PATH ? { executablePath: process.env.E2E_BROWSER_PATH } : { channel: process.env.E2E_BROWSER || 'msedge' }),
  headless: !process.env.E2E_HEADED,
});
const author = await (await browser.newContext()).newPage();
const readerCtx = await browser.newContext({ acceptDownloads: true });
const reader = await readerCtx.newPage();
const AUTHOR = `http://127.0.0.1:${AUTHOR_PORT}/`;
const dialogs = [];
const pageErrors = [];
const network = [];
for (const [name, p] of [['author', author], ['reader', reader]]) {
  // "Are you sure?" questions from the apps are answered yes; anything else (like an alert from hostile text) is recorded.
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
  await host.close();
  authorServer.kill();
});

// On failure, print what the screen showed, so problems are easy to understand.
async function step(page, label, fn) {
  try {
    await fn();
  } catch (e) {
    const snap = await page.locator('body').ariaSnapshot().catch(() => '(no snapshot)');
    const net = network.filter((n) => !/featured\.json/.test(n)).slice(-8).join('\n');
    throw new Error(`${label} failed: ${e.message}\n--- network ---\n${net}\n--- screen ---\n${snap.replace(/\n\s*- \/url:[^\n]*/g, '').slice(0, 3000)}`);
  }
}
const button = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' });
const linkOrButton = (p, name) => p.getByRole('button', { name }).or(p.getByRole('link', { name })).first();
const saved = (p) => p.getByText('All changes saved ✓').first().waitFor({ timeout: 10000 });
const novelHeading = (p) => p.getByRole('heading', { name: 'Lanterns of Vell', level: 1 });

async function openNovelInAuthor() {
  await author.goto(AUTHOR + '#/novel/lanterns-of-vell');
  await button(author, 'New chapter').waitFor();
}

// The button in the editor's top bar says where the chapter stands, and opens when and for whom it comes out.
const release = () => author.locator('.editor-top button.state').click();
// "Publish now" saves the chapter as out; without an account the desk then shows the Publish page.
async function publishNow() {
  await release();
  await author.getByRole('radio', { name: 'Now', exact: true }).check();
  await button(author, 'Publish now').click();
  await author.getByRole('heading', { name: 'Publish', level: 1 }).waitFor();
}

// first: the chapter a new novel opens with. edit: the chapter already on the screen, keeping its title.
async function writeChapter(title, text, { major, edit, first } = {}) {
  if (!edit && !first) {
    await openNovelInAuthor();
    await button(author, 'New chapter').click();
  }
  if (!edit) await author.getByLabel('Chapter title').fill(title);
  await author.getByLabel('Chapter text').fill(text);
  await saved(author);
  if (!edit) return publishNow();
  await release();
  if (major) await author.getByRole('checkbox', { name: /changes the story/ }).check();
  await saved(author);
}

let publishCount = 0;
async function publish() {
  await author.goto(AUTHOR + '#/publish');
  // Wait for the result of THIS publish: the screen starts without one, and shows it once the files are written.
  const ready = author.getByRole('heading', { name: 'Your files are ready' });
  if (await ready.count()) await author.reload(); // already on the publish screen, with the last result
  await ready.waitFor({ state: 'detached' });
  await button(author, 'Publish').click();
  publishCount++;
  await ready.waitFor({ timeout: 30000 });
  await author.waitForTimeout(300);
  const novelFile = path.join(WS, 'export', 'lanterns-of-vell.example', 'novel.json');
  assert.ok(fs.existsSync(novelFile), 'the novel file was published');
  const { results } = validateFolder(path.join(WS, 'export'), { now: new Date().toISOString() });
  assert.ok(results.some((r) => r.file.endsWith('lanterns-of-vell.example/novel.json')) && results.some((r) => r.file.endsWith('author.json')), 'validator checked the novel and the profile');
  const errors = results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: ${p.message}`));
  assert.deepEqual(errors, [], 'what the author app published passes the spec validator');
}

async function readerOpen(link) {
  await reader.goto(host.base + '/#/open');
  await reader.getByRole('textbox', { name: 'Link', exact: true }).fill(link);
  await button(reader, 'Open').click();
}

test('author: sets up a profile and seal, writes a novel with two chapters, and publishes', async () => {
  await step(author, 'profile', async () => {
    await author.goto(AUTHOR + '#/profile');
    await author.getByLabel('Name').first().fill('Ana Vell');
    await button(author, 'Make my seal').click();
    await button(author, 'I’ve put it somewhere safe').click();
    await saved(author);
  });
  await step(author, 'create novel', async () => {
    await linkOrButton(author, 'My novels').click();
    // The first novel is asked for right on the page; later ones after "New novel".
    const box = author.getByLabel('Title of your new novel').or(author.getByPlaceholder('What’s your story called?')).first();
    await box.or(button(author, 'New novel')).first().waitFor();
    if (!(await box.isVisible())) await button(author, 'New novel').click();
    await box.fill('Lanterns of Vell');
    await author.getByRole('button', { name: /^(Create|Start writing)$/ }).first().click();
    await author.getByLabel('Chapter text').waitFor();
  });
  // A new novel opens on its first chapter: the page is there to write on.
  await step(author, 'chapter 1', () => writeChapter('The Lamplighter', 'The *first* lamp was lit at dusk.\n\n* * *\n\nThen the second.', { first: true }));
  await step(author, 'about the story', async () => {
    await author.goto(AUTHOR + '#/novel/lanterns-of-vell/details');
    await author.getByLabel('Age rating').selectOption({ label: 'Everyone' });
    // "Your rights": a licence reader apps understand, and the author's own words.
    await author.getByRole('radio', { name: /^Yes, ask me first/ }).check();
    await author.getByText('Write the copyright line myself').click();
    await author.getByPlaceholder(/All rights reserved/).fill('© 2026 Ana Vell. All rights reserved.');
    await author.getByLabel('Blurb').fill('A lamplighter, a bridge, and a city that forgets its lights.');
    await saved(author);
  });
  await step(author, 'chapter 2', () => writeChapter('The Bridge', 'The bridge was older than the city.'));
  await step(author, 'publish', publish);
});

test('reader: opens the author page link, follows, reads chapter 1 (formatting shown), and the Library remembers', async () => {
  await step(reader, 'open link', async () => {
    await readerOpen(NOVEL_PAGE);
    await novelHeading(reader).waitFor();
  });
  await step(reader, 'follow', async () => {
    await linkOrButton(reader, /^Follow/).click();
    await reader.getByRole('button', { name: /Following|Unfollow/ }).first().waitFor();
  });
  await step(reader, 'read', async () => {
    await linkOrButton(reader, /Start reading|Read chapter 1|The Lamplighter/).click();
    await reader.locator('em', { hasText: 'first' }).first().waitFor();
    assert.equal(await reader.locator('hr').count() >= 1, true, 'scene break shown');
  });
  await step(reader, 'library', async () => {
    // The reading screen has no main menu: back to the novel, then to the Library.
    await reader.getByRole('link', { name: 'Back to Lanterns of Vell' }).first().click();
    await novelHeading(reader).waitFor();
    await reader.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Library', exact: true }).click();
    await reader.getByRole('heading', { name: 'Your stories' }).waitFor();
    await reader.getByRole('link', { name: /Lanterns of Vell/ }).first().waitFor();
  });
});

test('author adds chapter 3 → reader sees it under New chapters', async () => {
  await step(author, 'chapter 3', () => writeChapter('The Ferry', 'A ferry crossed in the fog.'));
  await step(author, 'publish', publish);
  await step(reader, 'new chapters', async () => {
    await reader.goto(host.base + '/#/library');
    await reader.reload();
    // Automatic checks wait 15 minutes (core 12.3.1); a reader who wants news now presses the button.
    await button(reader, 'Check for new chapters').click();
    await reader.getByRole('heading', { name: 'New chapters' }).waitFor({ timeout: 15000 });
    // Listed as a new chapter: "Chapter 3 The Ferry · Lanterns of Vell".
    await reader.getByRole('link', { name: /The Ferry.*Lanterns of Vell/ }).first().waitFor({ timeout: 15000 });
  });
});

test('author makes a story-changing edit → reader sees "Revised"', async () => {
  await step(author, 'edit chapter 2', async () => {
    await openNovelInAuthor();
    await author.getByRole('link', { name: /The Bridge/ }).first().click();
    await writeChapter(null, 'The bridge was older than the city, and it remembered everything.', { major: true, edit: true });
  });
  await step(author, 'publish', publish);
  await step(reader, 'revised', async () => {
    await readerOpen(NOVEL_PAGE);
    // The chapter itself is marked, in the novel's chapter list.
    await reader.getByRole('link', { name: /The Bridge.*Revised/ }).first().waitFor({ timeout: 15000 });
  });
});

test('hostile chapter text is shown as plain text in the reader; nothing runs', async () => {
  await step(author, 'hostile chapter', () => writeChapter('Strange Signs', '<script>alert("x")</script>\n\n<img src=x onerror=alert(1)>\n\n[click me](https://evil.example)'));
  await step(author, 'publish', publish);
  await step(reader, 'read hostile', async () => {
    await readerOpen(NOVEL_PAGE);
    await reader.getByRole('link', { name: /Strange Signs/ }).first().click();
    await reader.getByText('<script>alert("x")</script>').first().waitFor({ timeout: 15000 });
    assert.equal(await reader.locator('main script, main img[src="x"], main a[href="https://evil.example"]').count(), 0);
  });
  assert.deepEqual(dialogs, [], 'no alert ever appeared');
});

async function readerNovelPage() {
  await readerOpen(NOVEL_PAGE);
  await novelHeading(reader).waitFor();
}

test('early access: author sets a price → reader sees the chapter locked with its price, and no text', async () => {
  await step(author, 'payment addresses', async () => {
    await author.goto(AUTHOR + '#/novel/lanterns-of-vell/money');
    if (!(await button(author, 'Use test addresses for now').isVisible())) await author.getByText('Payment host addresses').first().click();
    await button(author, 'Use test addresses for now').click();
    await saved(author);
    assert.equal(await author.getByLabel('Payment page').inputValue(), 'https://lanterns-of-vell.example/unlock');
  });
  await step(author, 'locked chapter', async () => {
    await openNovelInAuthor();
    await button(author, 'New chapter').click();
    await author.getByLabel('Chapter title').fill('The Locked Door');
    await author.getByLabel('Chapter text').fill('SECRET-UI-PAID-TEXT behind the door.');
    await release();
    // "Who can read it?" is in plain sight now that this novel has a payment page.
    await author.getByRole('radio', { name: /Only paying readers/ }).click();
    await button(author, '+ Add a price').click();
    await author.getByLabel('Price', { exact: true }).fill('10');
    await author.getByText(/Readers can:/).first().waitFor();
    await saved(author);
    await button(author, 'Publish now').click();
    await author.getByRole('heading', { name: 'Publish', level: 1 }).waitFor();
  });
  await step(author, 'publish', publish);
  const exported = fs.readFileSync(path.join(WS, 'export', 'lanterns-of-vell.example', 'novel.json'), 'utf8');
  assert.ok(!exported.includes('SECRET-UI-PAID-TEXT'));
  assert.ok(!fs.readdirSync(path.join(WS, 'export', 'lanterns-of-vell.example', 'chapters')).some((f) => fs.readFileSync(path.join(WS, 'export', 'lanterns-of-vell.example', 'chapters', f), 'utf8').includes('SECRET-UI-PAID-TEXT')), 'paid text is not in any public chapter file');
  await step(reader, 'locked in reader', async () => {
    await readerNovelPage();
    await reader.getByRole('link', { name: /The Locked Door.*Locked/ }).first().waitFor({ timeout: 15000 });
    await reader.getByRole('link', { name: /The Locked Door/ }).first().click();
    await reader.getByRole('heading', { name: /This chapter is locked/ }).waitFor({ timeout: 15000 });
    await reader.getByText(/[₹$]\s?10\b/).first().waitFor({ timeout: 15000 });
    assert.equal(await reader.getByText('SECRET-UI-PAID-TEXT').count(), 0);
  });
});

test('scheduled chapter: invisible to readers until its time, and its text is not published', async () => {
  await step(author, 'later chapter', async () => {
    await openNovelInAuthor();
    await button(author, 'New chapter').click();
    await author.getByLabel('Chapter title').fill('Tomorrow Night');
    await author.getByLabel('Chapter text').fill('SECRET-UI-SCHEDULED-TEXT');
    await release();
    await author.getByRole('radio', { name: 'On a day I choose' }).check();
    await button(author, 'Plan it').click(); // the day it suggests: tomorrow, 6 pm
    await author.getByText(/^Comes out /).first().waitFor();
    await saved(author);
  });
  await step(author, 'publish', publish);
  const dir = path.join(WS, 'export', 'lanterns-of-vell.example');
  const all = fs.readFileSync(path.join(dir, 'novel.json'), 'utf8') + fs.readdirSync(path.join(dir, 'chapters')).map((f) => fs.readFileSync(path.join(dir, 'chapters', f), 'utf8')).join('');
  assert.ok(!all.includes('Tomorrow Night') && !all.includes('SECRET-UI-SCHEDULED-TEXT'), 'scheduled chapter not published early');
  await step(reader, 'not in reader', async () => {
    await readerNovelPage();
    await reader.getByRole('link', { name: /The Locked Door/ }).first().waitFor({ timeout: 15000 });
    assert.equal(await reader.getByText('Tomorrow Night').count(), 0);
  });
});

test('side story and news: reader shows the side story label and the news', async () => {
  await step(author, 'side story', async () => {
    await openNovelInAuthor();
    await button(author, 'Add something else').click();
    await button(author, /^Side story/).click();
    await author.getByLabel('Chapter title').fill('Before the Lamps');
    await author.getByLabel('Chapter text').fill('A short side story.');
    await publishNow();
  });
  await step(author, 'news', async () => {
    await openNovelInAuthor();
    await button(author, 'Add something else').click();
    await button(author, /^News for readers/).click();
    await author.getByLabel('Headline').fill('New chapters every Monday');
    await author.getByLabel('News text').fill('Thank you for reading! New chapters every Monday.');
    await publishNow();
  });
  await step(author, 'publish', publish);
  await step(reader, 'side story and news in reader', async () => {
    await readerNovelPage();
    // Labelled a side story in the chapter list, and the news shown with its headline.
    await reader.getByRole('link', { name: /Side story.*Before the Lamps/i }).first().waitFor({ timeout: 15000 });
    await reader.getByRole('heading', { name: 'New chapters every Monday' }).first().waitFor();
    await reader.getByText('Thank you for reading! New chapters every Monday.').first().waitFor();
  });
});

test('deleting a chapter: it disappears for readers', async () => {
  await step(author, 'delete', async () => {
    await openNovelInAuthor();
    await author.getByRole('link', { name: /The Ferry/ }).first().click();
    await release();
    await button(author, 'Delete this chapter').click();
    // Back on the chapter list, with the chapter gone.
    await button(author, 'New chapter').waitFor();
    await author.getByRole('link', { name: /The Ferry/ }).waitFor({ state: 'detached' });
  });
  await step(author, 'publish', publish);
  await step(reader, 'gone in reader', async () => {
    await readerNovelPage();
    await reader.getByRole('link', { name: /The Locked Door/ }).first().waitFor({ timeout: 15000 });
    // (The list the app already had may show for a moment first.)
    await reader.getByRole('link', { name: /The Ferry/ }).first().waitFor({ state: 'detached', timeout: 15000 });
  });
});

test('reader saves the Library to a file and adds it back: nothing lost or doubled', async () => {
  await step(reader, 'export/import', async () => {
    await reader.goto(host.base + '/#/settings?s=backup');
    const [download] = await Promise.all([reader.waitForEvent('download'), button(reader, 'Save a backup').click()]);
    const file = path.join(root, 'library.json');
    await download.saveAs(file);
    const lib = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(lib.kind, 'library');
    assert.equal(lib.follows.filter((f) => !f.unfollowed).length, 1);
    await reader.getByLabel('Add a backup').setInputFiles(file);
    await reader.getByText('Everything in that file was already here.').first().waitFor({ timeout: 10000 });
    const again = await reader.evaluate(() => JSON.parse(localStorage.getItem('osr.library')));
    assert.equal(again.follows.length, 1, 'no duplicate follow after importing');
  });
});

test('no page errors in either app during the whole run', () => {
  assert.deepEqual(pageErrors, []);
});
