// Print what's on the author app's screens (accessibility tree), to write UI tests against.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AUTHOR_APP } from '../lib/world.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-ui-'));
const port = 5191;
const srv = spawn(process.execPath, ['server.js'], { cwd: AUTHOR_APP, env: { ...process.env, PORT: String(port), AUTHOR_WORKSPACE: path.join(root, 'ws'), AUTHOR_KEYS: path.join(root, 'keys') }, stdio: 'pipe' });
await new Promise((r) => setTimeout(r, 1500));
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const show = async (label) => { console.log(`\n===== ${label} (${page.url()})`); console.log((await page.locator('body').ariaSnapshot()).slice(0, 4000)); };
try {
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForTimeout(800);
  await show('home');
  for (const step of (process.argv[2] || '').split('|').filter(Boolean)) {
    const [kind, ...rest] = step.split(':');
    const arg = rest.join(':');
    if (kind === 'click') await page.getByRole('button', { name: arg }).or(page.getByRole('link', { name: arg })).first().click();
    if (kind === 'goto') await page.goto(`http://127.0.0.1:${port}/${arg}`);
    if (kind === 'fill') { const [label, value] = arg.split('='); await page.getByLabel(label).first().fill(value); }
    await page.waitForTimeout(800);
    await show(step);
  }
} finally {
  await browser.close();
  srv.kill();
}
