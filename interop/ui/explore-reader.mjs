import { chromium } from 'playwright-core';
import path from 'node:path';
import { startHostServer } from '../lib/host-server.mjs';
import { READER_APP, SPEC } from '../lib/world.mjs';
const srv = await startHostServer({ exportDir: process.env.EXPORT || path.join(SPEC, 'examples'), appDir: path.join(READER_APP, 'app') });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text())); page.on('requestfailed', (r) => console.log('REQFAIL', r.url(), r.failure().errorText)); page.on('response', (r) => r.status() >= 400 && console.log('HTTP', r.status(), r.url()));
const show = async (l) => { console.log(`\n===== ${l} (${page.url()})`); console.log((await page.locator('body').ariaSnapshot()).replace(/\n\s*- \/url:[^\n]*/g, '').slice(0, 3500)); };
await page.goto(srv.base + '/'); await page.waitForTimeout(1000); await show('home');
for (const step of (process.argv[2] || '').split('|').filter(Boolean)) {
  const [kind, ...rest] = step.split(':'); const arg = rest.join(':');
  if (kind === 'click') await page.getByRole('button', { name: arg, exact: true }).or(page.getByRole('link', { name: arg, exact: true })).first().click();
  if (kind === 'goto') await page.goto(srv.base + '/' + arg);
  if (kind === 'fill') { const i = arg.indexOf('='); await page.getByLabel(arg.slice(0, i)).first().fill(arg.slice(i + 1)); }
  await page.waitForTimeout(4000); await show(step);
}
await browser.close(); await srv.close();
