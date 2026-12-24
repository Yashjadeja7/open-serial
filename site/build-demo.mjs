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
import { unlockPage, contactPage, deadLinks } from './lib/demo-pages.mjs';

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

const LIBRARY = path.join(AUTHOR_APP, 'examples', 'library');
// Whole books (make-books.mjs), kept here because they're too big to ship inside the writing desk. A
// folder with the name of one of the desk's example authors adds its books to that author.
const BOOKS = path.join(HERE, 'books');
const names = [...new Set([...fs.readdirSync(LIBRARY), ...fs.readdirSync(BOOKS)])];
const sources = [[path.join(AUTHOR_APP, 'examples', 'workspace')], ...names.map((d) => [path.join(LIBRARY, d), path.join(BOOKS, d)].filter((p) => fs.existsSync(p)))];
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
  for (const folder of src) fs.cpSync(folder, ws, { recursive: true });
  const store = new Store(ws);
  const { author, projects } = store.load();
  const aslug = slugify(author.name);
  const oldAuthor = new URL('.', author.address).href;
  moves.push([oldAuthor, `${DEMO}${aslug}/`]);
  if (author.page && !author.page.startsWith(oldAuthor)) moves.push([author.page, `${DEMO}${aslug}/`]);
  for (const { project } of projects) {
    moves.push([project.novel.address, `${DEMO}${project.slug}/`]);
    const { connect } = project.novel;
    if (connect) { // the demo's checkout is a page that says it's a demo (unlockPage)
      moves.push([connect.token, `${DEMO}${project.slug}/unlock/token`], [connect.page, `${DEMO}${project.slug}/unlock.html`]);
    }
    // Pages the examples only name: they all lead to the author's one "Contact and rights" page.
    for (const l of project.novel.links || []) if (l.type === 'community') moves.push([l.url, `${DEMO}${aslug}/contact.html#club`]);
  }
  if (author.rights_contact) moves.push([author.rights_contact, `${DEMO}${aslug}/contact.html#rights`]);
  for (const l of author.links || []) if (l.url.startsWith(oldAuthor)) moves.push([l.url, `${DEMO}${aslug}/contact.html#${l.type === 'newsletter' ? 'letters' : 'support'}`]);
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
  const res = await publish(store, { now, keysDir: path.join(tmp, 'keys'), outDir });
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
  description: 'Example novels published with the Open Serial author app. The classics are public domain: some whole, some only the first chapters.',
  by: 'Open Serial',
  updated: now,
  items: novels.map((n) => ({ novel: n.novel, title: n.title, note: `by ${n.author}` })),
}, null, 2) + '\n');
fs.writeFileSync(path.join(HERE, 'demo-novels.json'), JSON.stringify(novels, null, 2) + '\n');

// A signed catalog of every demo novel (spec/8-discovery.md §2), like an app-store repository:
// reader apps can add it and search it on the device. Signed with the clearly marked public example key.
const { summarize, Index, toCatalog, catalogLink } = require(path.join(SPEC, 'tools', 'lib', 'directory.js'));
const { exampleKey, sign } = require(path.join(SPEC, 'tools', 'lib', 'integrity.js'));
const key = exampleKey();
const maintainerUrl = `${DEMO}catalog-maintainer.json`;
fs.writeFileSync(path.join(OUT, 'catalog-maintainer.json'), JSON.stringify({
  spec: '1.0', kind: 'author', self: maintainerUrl, name: 'Open Serial demo catalog',
  bio: 'Maintains the demo catalog of example novels. Signed with the public example key: for demonstration only.',
  novels: novels.map((n) => n.novel),
  keys: [{ id: 'main', type: 'ed25519', public_key: key.publicKeyB64, created: '2026-11-29T00:00:00Z' }],
}, null, 2) + '\n');
const idx = new Index();
for (const n of novels) {
  const file = path.join(OUT, new URL(n.novel).pathname.split('/').slice(3).join(path.sep));
  idx.add(summarize(JSON.parse(fs.readFileSync(file, 'utf8')), { signed: true }));
}
const catalog = toCatalog(idx, {
  self: `${DEMO}catalog.json`, name: 'Open Serial demo catalog',
  description: 'Every example novel published with the Open Serial author app.',
  maintainer: { name: 'Open Serial', profile: maintainerUrl }, languages: ['en'], updated: now,
});
catalog.signature = 'catalog.json.sig';
const catalogBytes = Buffer.from(JSON.stringify(catalog, null, 2) + '\n');
fs.writeFileSync(path.join(OUT, 'catalog.json'), catalogBytes);
fs.writeFileSync(path.join(OUT, 'catalog.json.sig'), JSON.stringify({ spec: '1.0', kind: 'signature', key: `${maintainerUrl}#main`, algorithm: 'ed25519', signature: sign(catalogBytes, key.privateKey), signed: now.replace(/\.\d+Z$/, 'Z') }, null, 2) + '\n');

// The pages those addresses lead to, then a check that nothing in the demo leads nowhere.
const tokens = [];
for (const n of novels) {
  const dir = path.join(OUT, new URL(n.page).pathname.slice(SITE_PATH.length + 'demo/'.length));
  const novel = JSON.parse(fs.readFileSync(path.join(dir, 'novel.json'), 'utf8'));
  if (novel.connect) {
    fs.writeFileSync(path.join(dir, 'unlock.html'), unlockPage(novel, { author: n.author }));
    tokens.push(novel.connect.token); // a server's address: a website of plain files has none, and the demo page never sends anyone there
  }
}
for (const [, to] of moves) {
  const m = /demo\/([\w-]+)\/contact\.html/.exec(to);
  if (m) fs.writeFileSync(path.join(OUT, m[1], 'contact.html'), contactPage(JSON.parse(fs.readFileSync(path.join(OUT, m[1], 'author.json'), 'utf8')).name));
}
const dead = deadLinks(OUT, DEMO, { skip: tokens });
if (dead.length) throw new Error('Links in the demo that lead nowhere:\n' + dead.join('\n'));

const { results, signed, verified } = validateFolder(OUT, { now });
const errors = results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: ${p.message}`));
if (errors.length) throw new Error('Demo files have errors:\n' + errors.join('\n'));
console.log(`Demo built: ${novels.length} novels, ${signed.length} signed, ${verified.length} verified, 0 errors -> ${path.relative(SPEC, OUT)}`);
console.log(`Catalog link (add it in a reader app): ${catalogLink(catalog.self, key.publicKeyB64)}`);
