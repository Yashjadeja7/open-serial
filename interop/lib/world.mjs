// A "world" for end-to-end tests: the real author app publishing into a pretend web host,
// and the real reader app's code reading from it. Nothing is mocked except the network location.
//
// Folders (override with env): AUTHOR_APP (default ../../open-serial-author), READER_APP (../../open-serial-reader)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { startHostServer } from './host-server.mjs';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SPEC = path.resolve(HERE, '..', '..');
export const AUTHOR_APP = path.resolve(process.env.AUTHOR_APP || path.join(SPEC, '..', 'open-serial-author'));
export const READER_APP = path.resolve(process.env.READER_APP || path.join(SPEC, '..', 'open-serial-reader'));

const { Store } = require(path.join(AUTHOR_APP, 'lib', 'store.js'));
const { publish, prepare } = require(path.join(AUTHOR_APP, 'lib', 'publish.js'));
const keys = require(path.join(AUTHOR_APP, 'lib', 'keys.js'));
const { newId } = require(path.join(AUTHOR_APP, 'lib', 'ids.js'));
const { validateFolder } = require(path.join(SPEC, 'tools', 'validate.js'));

const readerModule = (name) => import(pathToFileURL(path.join(READER_APP, 'app', 'js', name)).href);
export const reader = {
  net: await readerModule('net.js'),
  openLink: (await readerModule('open-link.js')).openLink,
  novel: await readerModule('novel.js'),
  library: await readerModule('library.js'),
  service: await readerModule('service.js'),
  store: await readerModule('store.js'),
  copies: await readerModule('copies.js'),
  zip: await readerModule('zip.js'),
  money: await readerModule('money.js'),
  textView: await readerModule('text-view.js'),
  offers: await readerModule('lib/offers.js'),
  share: await readerModule('lib/share.js'),
};
export const fakeDom = await import(pathToFileURL(path.join(READER_APP, 'tests', 'fake-dom.js')).href);

export const at = (base, { days = 0, hours = 0, minutes = 0 } = {}) =>
  new Date(Date.parse(base) + ((days * 24 + hours) * 60 + minutes) * 60000).toISOString();

export async function makeWorld({ authorName = 'Test Author', authorHost = 'author.example', sign = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os-e2e-'));
  const wsDir = path.join(root, 'workspace');
  const keysDir = path.join(root, 'keys');
  const outDir = path.join(root, 'export');
  const store = new Store(wsDir);
  const author = { name: authorName, address: `https://${authorHost}/author.json`, page: `https://${authorHost}/`, bio: 'An end-to-end test author.', keys: [], otherNovels: [] };
  if (sign) {
    const k = keys.createKey(keysDir, wsDir);
    author.keys.push({ id: 'main', public_key: k.publicKey, created: '2026-01-01T00:00:00Z' });
    author.signingKey = 'main';
  }
  store.saveAuthor(author);
  fs.mkdirSync(outDir, { recursive: true });
  const server = await startHostServer({ exportDir: outDir });
  const local = reader.store.loadLocal();
  let lib = reader.library.emptyLibrary();
  const seen = {}; // the chapters this reader has seen, per novel

  const w = {
    root, store, outDir, server, local, keysDir,
    get lib() { return lib; },
    set lib(v) { lib = v; },
    author: () => store.load().author,
    saveAuthor: (a) => store.saveAuthor(a),

    // ---------- author side ----------
    createNovel(fields) {
      const p = store.createProject(fields);
      Object.assign(p.novel, { rating: 'teen', rights: 'All rights reserved.', ...fields.novel });
      if (fields.copies) Object.assign(p.copies, fields.copies);
      store.saveProject(p);
      return p.slug;
    },
    project: (slug) => store.getProject(slug),
    update(slug, fn) {
      const p = w.project(slug);
      fn(p);
      store.saveProject(p);
      return p;
    },
    addEntry(slug, { title, text = `The text of ${title}.\n`, ...rest }) {
      let id;
      w.update(slug, (p) => {
        id = newId(title, [...p.entries.map((e) => e.id), ...(p.retiredIds || [])], rest.type === 'notice' ? 'notice' : 'chapter');
        p.entries.push({ id, type: 'chapter', title, access: 'free', ...rest });
      });
      store.saveText(slug, id, text);
      return id;
    },
    editText(slug, id, text, pending) {
      store.saveText(slug, id, text);
      if (pending) w.update(slug, (p) => { p.entries.find((e) => e.id === id).pending = pending; });
    },
    // Same as the author app's server: a deleted entry's id is retired forever (core 3.2.1).
    deleteEntry(slug, id) {
      w.update(slug, (p) => {
        p.entries = p.entries.filter((e) => e.id !== id);
        p.retiredIds = [...new Set([...(p.retiredIds || []), id])];
      });
    },
    check: (now) => prepare(store, { now, keysDir }), // a promise in newer author app versions
    // The author app's publish step is asynchronous (it also runs in the browser).
    async publish(now) {
      const res = await publish(store, { now, keysDir, outDir });
      reader.net.setTestHosts(server.hosts(), server.base);
      return res;
    },
    exportFile: (address) => {
      const u = new URL(address);
      const f = path.join(outDir, u.host, ...u.pathname.split('/'));
      return fs.existsSync(f) ? fs.readFileSync(f) : null;
    },
    exportSnapshot() {
      const out = new Map();
      const walk = (d) => { for (const n of fs.readdirSync(d)) { const f = path.join(d, n); if (fs.statSync(f).isDirectory()) walk(f); else out.set(path.relative(outDir, f), crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')); } };
      walk(outDir);
      return out;
    },
    validate(now) {
      const { results, verified, signed } = validateFolder(outDir, { now });
      const errors = results.flatMap((r) => r.problems.filter((p) => p.level === 'error').map((p) => `${r.file}: [${p.code}] ${p.message}`));
      const warnings = results.flatMap((r) => r.problems.filter((p) => p.level === 'warning').map((p) => `${r.file}: [${p.code}] ${p.message}`));
      return { errors, warnings, verified, signed };
    },

    // ---------- reader side ----------
    open: (link) => reader.openLink(link, { fetchFile: reader.net.fetchFile }),
    // loaded.entries = every entry (chapters in reading order, then notices); loaded.groups = { chapters, notices }.
    async load(address, opts = {}) {
      const r = await reader.service.loadNovel(address, { local, follow: reader.library.findFollow(lib, address), withArchives: true, ...opts });
      if (r && r.entries && !Array.isArray(r.entries)) { r.groups = r.entries; r.entries = r.entries.all; }
      return r;
    },
    chapters: (loaded) => loaded.groups.chapters,
    follow(address, title, now) { lib = reader.library.follow(lib, address, { title, now }); },
    see(address, entries) { seen[address] = reader.library.updateSeen(seen[address], entries); },
    newFor(address, entries) { return reader.library.newEntries(reader.library.findFollow(lib, address), entries, seen[address]); },
    unlockedFor(address, entries) { return reader.library.unlockedEntries(reader.library.findFollow(lib, address), entries, seen[address]); },
    // The reader's real chapter-drawing code, on a stand-in document. Returns { html, nodes }.
    renderText(text, chapterAddress = 'https://test.example/chapters/1.md') {
      const nodes = reader.textView.buildText(fakeDom.fakeDocument, text, { chapterAddress, imageSrc: (a) => a });
      return { nodes, html: fakeDom.toHtml(nodes), all: [...fakeDom.walk(nodes)] };
    },

    close: () => server.close(),
  };
  return w;
}
