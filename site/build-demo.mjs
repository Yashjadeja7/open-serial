// Build the live demo novels for the website, using the real author app.
// Each of the author app's example workspaces is copied, its addresses are moved to the website's real
// address, and it is published with the author app's own publish step (signed with the clearly marked,
// public example key). The reader app's live demo then reads these files.
//
//   node site/build-demo.mjs            (needs ../open-serial-author next to this repo, or AUTHOR_APP=…)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SPEC = path.resolve(HERE, '..');
const AUTHOR_APP = path.resolve(process.env.AUTHOR_APP || path.join(SPEC, '..', 'open-serial-author'));
const SITE_ORIGIN = 'https://yashjadeja7.github.io';
const SITE_PATH = '/open-serial/';
const DEMO = `${SITE_ORIGIN}${SITE_PATH}demo/`;
const OUT = path.join(HERE, 'demo');

const { Store } = require(path.join(AUTHOR_APP, 'lib', 'store.js'));
const { publish } = require(path.join(AUTHOR_APP, 'lib', 'publish.js'));
const { slugify } = require(path.join(AUTHOR_APP, 'lib', 'ids.js'));
const { validateFolder } = require(path.join(SPEC, 'tools', 'validate.js'));

const sources = [path.join(AUTHOR_APP, 'examples', 'workspace'), ...fs.readdirSync(path.join(AUTHOR_APP, 'examples', 'library')).map((d) => path.join(AUTHOR_APP, 'examples', 'library', d))];
const now = process.env.DEMO_NOW || new Date().toISOString();
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

// Old address prefix -> new address prefix, for every author and novel across all examples
// (so links between novels, like series and sequels, keep working).
const moves = [];
const work = [];
for (const src of sources) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'os-demo-'));
  const ws = path.join(tmp, 'workspace');
  fs.cpSync(src, ws, { recursive: true });
  const store = new Store(ws);
  const { author, projects } = store.load();
  const aslug = slugify(author.name);
  const oldAuthor = new URL('.', author.address).href;
  moves.push([oldAuthor, `${DEMO}${aslug}/`]);
  if (author.page && !author.page.startsWith(oldAuthor)) moves.push([author.page, `${DEMO}${aslug}/`]);
  for (const { project } of projects) moves.push([project.novel.address, `${DEMO}${project.slug}/`]);
  work.push({ tmp, ws, store });
}
moves.sort((a, b) => b[0].length - a[0].length); // longest first, so nested addresses move correctly

const rewrite = (file) => {
  let s = fs.readFileSync(file, 'utf8');
  for (const [from, to] of moves) s = s.split(from).join(to);
  fs.writeFileSync(file, s);
};

const novels = [];
for (const { tmp, ws, store } of work) {
  rewrite(path.join(ws, 'profile.json'));
  for (const slug of store.slugs()) rewrite(path.join(ws, 'novels', slug, 'project.json'));
  const outDir = path.join(tmp, 'export');
  const res = publish(store, { now, keysDir: path.join(tmp, 'keys'), outDir });
  if (!res.written) throw new Error(`Publishing ${ws} failed: ${JSON.stringify(res.problems.filter((p) => p.level === 'error'))}`);
  const published = path.join(outDir, new URL(SITE_ORIGIN).host, ...SITE_PATH.split('/').filter(Boolean), 'demo');
  fs.cpSync(published, OUT, { recursive: true });
  for (const { project } of store.load().projects) novels.push({ novel: `${DEMO}${project.slug}/novel.json`, page: `${DEMO}${project.slug}/`, title: project.novel.title, author: store.load().author.name, summary: project.novel.summary || '' });
  fs.rmSync(tmp, { recursive: true, force: true });
}

// The "Stories to try" reading list for the live reader app.
fs.writeFileSync(path.join(OUT, 'featured.json'), JSON.stringify({
  spec: '1.0', kind: 'list', self: `${DEMO}featured.json`,
  title: 'Stories to try',
  description: 'Example novels published with the Open Serial author app. The classics are public domain and hold only the opening of each chapter.',
  by: 'Open Serial',
  updated: now,
  items: novels.map((n) => ({ novel: n.novel, title: n.title, note: `by ${n.author}` })),
}, null, 2) + '\n');
fs.writeFileSync(path.join(HERE, 'demo-novels.json'), JSON.stringify(novels, null, 2) + '\n');

const { results, signed, verified } = validateFolder(OUT, { now });
const errors = results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: ${p.message}`));
if (errors.length) throw new Error('Demo files have errors:\n' + errors.join('\n'));
console.log(`Demo built: ${novels.length} novels, ${signed.length} signed, ${verified.length} verified, 0 errors -> ${path.relative(SPEC, OUT)}`);
