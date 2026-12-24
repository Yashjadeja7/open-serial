// Builds the website into site/dist/, from the Markdown of the spec (spec/), the guides (docs/), the schemas
// (schema/) and the demo novels (site/demo/, made by build-demo.mjs). Plain Node, no packages:
//
//   node site/build.mjs                      build, and stop with an error on any broken link
//   node site/build.mjs --serve [port]       build, then show it at http://localhost:4173/open-serial/
//   node site/build.mjs --tests tests.txt    also say how many tests passed (the output of "npm test")
//
// Nothing here lists the rules, sections or parts: a new file in spec/ or docs/ gets a page by itself. Only the
// one-line descriptions and the order of the guides are written down, in site/parts.json.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { esc, plainText, plain, inline } from './lib/markdown.mjs';
import { Book, paint } from './lib/book.mjs';
import { Files, cleanTitle } from './lib/files.mjs';
import { shell, menu, docBody } from './lib/layout.mjs';
import { checkLinks } from './lib/check-links.mjs';
import { searchIndex } from './lib/search-index.mjs';
import { checkBundle } from './lib/check-bundle.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export async function build({ root = path.join(HERE, '..'), out = path.join(HERE, 'dist'), site = HERE, tests = null, log = console.log } = {}) {
  const json = (f) => JSON.parse(fs.readFileSync(path.join(site, f), 'utf8'));
  const config = json('site.json');
  const parts = json('parts.json');
  const book = new Book({ root, github: config.github, site: config.site, switches: config.switches });
  const write = (file, data) => {
    const to = path.join(out, file);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
  };
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });

  // ---------- which file becomes which page ----------
  const md = (dir) => fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.md'));
  const numbered = md('spec').filter((f) => /^\d+-/.test(f)).sort((a, b) => parseInt(a, 10) - parseInt(b, 10));
  const around = ['README.md', 'terms.md', 'drafts.md', 'CHANGES.md'];
  const others = md('spec').filter((f) => !numbered.includes(f) && !around.includes(f)).sort();
  const specUrl = (f) => `spec/${{ 'README.md': 'overview', 'CHANGES.md': 'changes' }[f] || f.replace(/^\d+-/, '').replace(/\.md$/, '').toLowerCase()}/`;
  // The terms first, so their words can be tapped on every other page.
  for (const f of ['terms.md', ...numbered, ...around, ...others]) {
    if (book.pages.has(`spec/${f}`) || !md('spec').includes(f)) continue;
    const isPart = numbered.includes(f);
    book.add(`spec/${f}`, { url: specUrl(f), group: f === 'terms.md' ? 'terms' : isPart ? 'part' : 'around', name: isPart ? partName(f) : null, tapTerms: isPart });
  }
  for (const f of md('docs').sort()) book.add(`docs/${f}`, { url: `guides/${f.replace(/\.md$/, '')}/`, group: 'guide' });
  const files = fs.existsSync(path.join(root, 'schema')) ? new Files(book, 'schema') : null;

  const page = (dir, f) => book.pages.get(`${dir}/${f}`);
  const specParts = numbered.map((f) => page('spec', f));
  const specAround = [...around, ...others].map((f) => page('spec', f)).filter(Boolean);
  const guideGroups = parts.guides.map((g) => ({ title: g.title, pages: Object.keys(g.guides).map((f) => page('docs', f)).filter(Boolean) }));
  const listed = new Set(guideGroups.flatMap((g) => g.pages));
  const rest = [...book.pages.values()].filter((p) => p.group === 'guide' && !listed.has(p));
  if (rest.length) guideGroups.push({ title: 'More', pages: rest });
  const guides = guideGroups.flatMap((g) => g.pages);

  // One line about each page: parts.json, else what the spec's README says it covers, else its first sentence.
  const covers = readmeCovers(page('spec', 'README.md'));
  const guideWords = Object.assign({}, ...parts.guides.map((g) => g.guides));
  for (const p of book.pages.values()) {
    const f = path.basename(p.file);
    if (p.file.startsWith('spec/') && parts.short[f]) p.short = parts.short[f];
    p.about = (p.file.startsWith('docs/') ? guideWords[f] : parts.spec[f]) || covers.get(f) || firstWords(p);
  }

  // ---------- the pages made from Markdown ----------
  const issue = (file) => `${config.github}/issues/new?title=${encodeURIComponent(`About ${file}: `)}`;
  const up = (url) => '../'.repeat(url.split('/').filter(Boolean).length);
  const filesPage = files && { url: 'spec/files/', title: 'File formats' };
  const specMenu = [{ title: '', pages: [{ url: 'spec/', title: 'Start here' }] }, { title: 'The rules', pages: specParts }, { title: 'Around the rules', pages: [...specAround, ...(filesPage ? [filesPage] : [])] }];
  const guideMenu = [{ title: '', pages: [{ url: 'guides/', title: 'All guides' }] }, ...guideGroups];
  const flow = (list, p) => {
    const i = list.indexOf(p);
    const step = (q) => q && { title: q.number ? `${q.number}. ${q.title}` : q.title, href: Book.to(p.url, q.url) };
    return { prev: step(list[i - 1]), next: step(list[i + 1]) };
  };

  for (const p of book.pages.values()) {
    book.markMusts(p);
    const isSpec = p.file.startsWith('spec/');
    p.html = book.render(p);
    p.sections = p.headings.filter((h) => h.level === 2).map((h) => ({ id: h.slug, number: h.numberId ? h.number : '', text: plainText(h.text).replace(/^\d+(?:\.\d+)*[a-z]?\.?\s+/, '') }));
    const musts = (p.html.match(/class="kw must"/g) || []).length;
    const tools = p.group === 'part' && musts > 4 ? `<div class="tools"><label class="toggle"><input type="checkbox" id="musts"> Show only the hard rules (MUST)</label><p class="key"><b class="kw must">MUST</b> hard rule <b class="kw should">SHOULD</b> do it unless you have a good reason <b class="kw may">MAY</b> your choice</p></div>` : '';
    const words = p.usedTerms.size ? `<div class="words-shown">${[...p.usedTerms.values()].map((t) => `<div popover id="word-${t.id}" class="word"><p><strong>${esc(t.name)}</strong></p><p>${book.text(t.meaning, { page: { ...p, tapTerms: false, file: 'spec/terms.md' }, seenTerms: new Set(), used: new Map() }, 0)}</p><p><a href="${Book.to(p.url, `${specUrl('terms.md')}#${t.id}`)}">All words</a></p></div>`).join('\n')}</div>` : '';
    const body = docBody({
      side: menu({ groups: isSpec ? specMenu : guideMenu, page: p, sections: p.sections, up: up(p.url) }),
      title: `${p.number ? `<span class="part-no">${p.number}</span> ` : ''}${esc(p.title)}`,
      lead: isSpec ? esc(p.about) : '', // a guide opens with its own words
      tools, html: p.html, words, kind: isSpec ? 'spec' : 'guide',
      ...flow(isSpec ? [...specParts, ...specAround] : guides, p),
      source: { file: p.file, href: `${config.github}/blob/main/${p.file}`, issue: issue(p.file) },
    });
    write(`${p.url}index.html`, shell({ config, url: p.url, title: p.title, description: p.about, active: isSpec ? 'spec' : 'guides', body }));
  }

  // ---------- file formats, from the schemas ----------
  const schemaPages = [];
  if (files) {
    const kinds = [...files.schemas.keys()].map((n) => files.page(n));
    for (const p of kinds) {
      schemaPages.push(p);
      write(`schema/${p.schema}.schema.json`, files.published(p.schema, config.site));
      const body = docBody({
        side: menu({ groups: specMenu, page: filesPage, sections: [], up: up(p.url) }),
        crumbs: `<a href="../">File formats</a>`,
        title: esc(p.title), lead: p.about,
        tools: `<p class="also">For editors and tools: <a href="${up(p.url)}schema/${p.schema}.schema.json">${p.schema}.schema.json</a></p>`,
        html: p.html, ...flow(kinds, p),
        source: { file: `schema/${p.schema}.schema.json`, href: `${config.github}/blob/main/schema/${p.schema}.schema.json`, issue: issue(`schema/${p.schema}.schema.json`) },
      });
      write(`${p.url}index.html`, shell({ config, url: p.url, title: p.title, description: plainText(files.schemas.get(p.schema).description || ''), active: 'spec', body }));
    }
    const first = ['novel', 'author', 'glossary', 'archive', 'signature'];
    const order = [...first.map((n) => kinds.find((k) => k.schema === n)).filter(Boolean), ...kinds.filter((k) => !first.includes(k.schema))];
    const html = `<dl class="index">${order.map((k) => `<div><dt><a href="${k.schema}/">${esc(k.title)}</a></dt><dd>${files.linked(sentence(files.schemas.get(k.schema).description || ''), filesPage)}</dd></div>`).join('\n')}</dl>`;
    write('spec/files/index.html', shell({
      config, url: 'spec/files/', title: 'File formats', active: 'spec', description: 'Every kind of file in the standard, field by field.',
      body: docBody({ side: menu({ groups: specMenu, page: filesPage, sections: [], up: '../../' }), title: 'File formats', lead: 'Every kind of file, field by field. An author only ever needs the first one.', html }),
    }));
  }

  // ---------- the guides' front page ----------
  write('guides/index.html', shell({
    config, url: 'guides/', title: 'Guides', active: 'guides', description: 'Plain-language guides for writers, builders and the curious.',
    body: docBody({
      side: menu({ groups: guideMenu, page: { url: 'guides/' }, sections: [], up: '../' }), title: 'Guides', lead: 'Plain answers, no rule numbers needed.',
      html: guideGroups.map((g) => `<h2>${esc(g.title)}</h2><dl class="index">${g.pages.map((p) => `<div><dt><a href="${p.url.replace('guides/', '')}">${esc(p.title)}</a></dt><dd>${esc(p.about)}</dd></div>`).join('')}</dl>`).join('\n'),
    }),
  }));

  // ---------- small real things the pages lead to ----------
  const smallest = publishSmallest({ root, config, write, book });
  publishMiniReader({ root, config, write, book });
  write('check/checker.js', checkBundle(root));

  // ---------- pages with their own design: site/pages/*.html ----------
  const novels = fs.existsSync(path.join(site, 'demo-novels.json')) ? json('demo-novels.json') : [];
  const passed = countTests(tests);
  const version = statusOf(root);
  const ctx = { book, config, novels, site, root, specParts, specAround, guideGroups, guides, files, smallest, passed, version, log };
  for (const f of fs.readdirSync(path.join(site, 'pages')).filter((n) => n.endsWith('.html')).sort()) {
    const url = f === 'home.html' ? '' : `${f.replace('.html', '')}/`;
    const src = book.switched(fs.readFileSync(path.join(site, 'pages', f), 'utf8'));
    const meta = Object.fromEntries([...src.matchAll(/^<!--\s*(\w+):\s*(.*?)\s*-->$/gm)].map((m) => [m[1], m[2]]));
    const { slots } = await import(pathToFileURL(path.join(HERE, 'lib', 'slots.mjs')));
    const body = fill(src.replace(/^<!--\s*\w+:.*-->\n?/gm, ''), slots(ctx, url), book, { url, file: `site/pages/${f}` });
    write(`${url}index.html`, shell({ config, url, title: meta.title || 'Open Serial', description: meta.description, active: url.replace(/\/$/, ''), body, bodyClass: meta.class || '', head: meta.head ? meta.head.replaceAll('{{root}}', up(url)) + '\n' : '' }));
  }

  // ---------- files copied as they are ----------
  fs.cpSync(path.join(site, 'assets'), path.join(out, 'assets'), { recursive: true });
  // The WordPress plugin: put there by its own repository (pack.mjs), one version at a time.
  fs.cpSync(path.join(site, 'downloads'), out, { recursive: true });
  if (fs.existsSync(path.join(site, 'demo'))) fs.cpSync(path.join(site, 'demo'), path.join(out, 'demo'), { recursive: true });
  if (novels.length) write('demo-novels.json', JSON.stringify(novels, null, 2) + '\n');
  write('.nojekyll', '');
  write('search.json', JSON.stringify(searchIndex({ book, files, schemaPages, specParts, specAround, guides })));

  // ---------- checks ----------
  book.errors.push(...checkLinks(out, config.site));
  for (const w of [...new Set(book.warnings)]) log(`note: ${w}`);
  const errors = [...new Set(book.errors)];
  const count = walk(out).filter((f) => f.endsWith('.html')).length;
  return { errors, warnings: [...new Set(book.warnings)], out, pages: count, book, config };
}

const partName = (f) => f.replace(/^\d+-/, '').replace(/\.md$/, '').split('-')[0];
const sentence = (s) => s.split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));

// "| 1 | [Core](1-core.md) | The novel file, chapters… |" in spec/README.md.
function readmeCovers(readme) {
  const out = new Map();
  for (const b of readme ? readme.blocks : []) {
    if (b.type !== 'table') continue;
    for (const r of b.rows) for (const n of r.flatMap((c) => inline(c))) if (n.type === 'link' && /^[\w-]+\.md$/.test(n.href) && r[r.length - 1] && !out.has(n.href)) out.set(n.href, plainText(r[r.length - 1]));
  }
  return out;
}
const firstWords = (p) => { const b = p.blocks.find((x) => x.type === 'para'); return b ? sentence(plainText(b.text)) : ''; };

// "Release Candidate 2, 2026-12-17" from the spec's README, so the site never says something else.
function statusOf(root) {
  const text = fs.existsSync(path.join(root, 'spec/README.md')) ? fs.readFileSync(path.join(root, 'spec/README.md'), 'utf8') : '';
  const m = /Release Candidate (\d+)[^\d]*?,?\s*(\d{4}-\d{2}-\d{2})/i.exec(text);
  const final = /Status:\*\*\s*(1\.\d+)(?: final)?[^\d]*(\d{4}-\d{2}-\d{2})/i.exec(text);
  const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  if (m) return { name: `1.0, release candidate ${m[1]}`, date: day(m[2]), final: false };
  if (final) return { name: final[1], date: day(final[2]), final: true };
  return { name: '1.0', date: '', final: false };
}

// The number of tests that passed, from the output of "npm test". Nothing is said if any failed.
function countTests(file) {
  if (!file || !fs.existsSync(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const n = (word) => { const m = [...text.matchAll(new RegExp(`^(?:#|ℹ)\\s+${word}\\s+(\\d+)`, 'gm'))]; return m.length ? m.reduce((s, x) => s + +x[1], 0) : null; };
  return n('fail') === 0 && n('pass') ? n('pass') : null;
}

// The smallest novel that works (examples/smallest/), online for real, so "try it" opens it in a reading app.
// Only its address changes; the rest stays as written, because the page shows it.
function publishSmallest({ root, config, write, book }) {
  const from = path.join(root, 'examples/smallest');
  if (!fs.existsSync(path.join(from, 'novel.json'))) { book.errors.push('examples/smallest/novel.json is missing: the start page of the spec shows it'); return null; }
  const raw = fs.readFileSync(path.join(from, 'novel.json'), 'utf8');
  const text = raw.replaceAll(JSON.parse(raw).self, `${config.site}smallest/novel.json`);
  const novel = JSON.parse(text);
  write('smallest/novel.json', text);
  const chapters = novel.entries.filter((e) => e.content).map((e) => ({ name: e.content, text: fs.readFileSync(path.join(from, e.content), 'utf8') }));
  for (const c of chapters) write(`smallest/${c.name}`, c.text);
  write('smallest/index.html', smallestPage(novel));
  return { novel, text, chapters, page: `${config.site}smallest/` };
}
const smallestPage = (n) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(n.title)}</title>
<link rel="alternate" type="application/vnd.openserial+json" href="novel.json" title="${esc(n.title)}">
<link rel="stylesheet" href="../assets/plain.css">
</head>
<body>
<h1>${esc(n.title)}</h1>
<p>The smallest novel in the Open Serial standard. This page is what the author's own website could look like: it only needs the one line in its code that points at <a href="novel.json">novel.json</a>.</p>
<p><a href="web+openserial:${esc(n.self)}">Follow it in your reading app</a></p>
<p><a href="../spec/#smallest">How it works</a></p>
</body>
</html>
`;

// The reading app from docs/build-a-reader.md, cut out of the guide and put online, so the code people copy is
// the code that runs. Next to it, the reference text reader as a module browsers can load.
function publishMiniReader({ root, config, write, book }) {
  const guide = path.join(root, 'docs/build-a-reader.md');
  if (!fs.existsSync(guide)) return;
  const m = /^```html mini-reader\s*\n([\s\S]*?)^```/m.exec(fs.readFileSync(guide, 'utf8'));
  if (!m) { book.errors.push('docs/build-a-reader.md: the code sample marked "html mini-reader" is missing'); return; }
  write('mini-reader/index.html', m[1]);
  write('mini-reader/serial-markdown.js', asModule(root, `${config.github}/blob/main/tools/lib/serial-markdown.js`));
}
export function asModule(root, from) {
  const file = path.join(root, 'tools/lib/serial-markdown.js');
  const src = fs.readFileSync(file, 'utf8');
  if (/\brequire\(/.test(src.replace(/^\s*\/\/.*$/gm, ''))) throw new Error('tools/lib/serial-markdown.js now needs another file: site/build.mjs can no longer turn it into one module');
  const names = Object.keys(createRequire(import.meta.url)(file)).filter((n) => /^[a-z]\w*$/i.test(n));
  return `// Serial Markdown: turns a chapter's text into safe HTML. No other files needed. Apache 2.0.\n// Made from ${from}\nconst module = { exports: {} };\n(function (module, exports) {\n${src}\n})(module, module.exports);\nexport const { ${names.join(', ')} } = module.exports;\n`;
}

// {{name}} and {{name words}} in a page of site/pages, and links written as "repo:spec/1-core.md#3.4.2".
function fill(src, slots, book, page) {
  const fake = { url: page.url, file: page.file, ids: new Set(), rules: new Map() };
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  return src
    .replace(/\{\{(\w+)(?:\s+([^{}]*?))?\}\}/g, (m, name, arg, i) => {
      if (!(name in slots)) { book.errors.push(`${page.file}:${lineOf(i)}: nothing is called {{${name}}}`); return ''; }
      return typeof slots[name] === 'function' ? slots[name](arg || '') : slots[name];
    })
    .replace(/href="repo:([^"]+)"/g, (m, href, i) => `href="${esc(book.resolve({ ...fake, file: 'root' }, href, 0).href)}"`);
}

export function serve(out, base, port) {
  const types = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', md: 'text/markdown; charset=utf-8', txt: 'text/plain; charset=utf-8' };
  return new Promise((done) => {
    const server = http.createServer((req, res) => {
      const at = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (!at.startsWith(base)) { res.writeHead(302, { location: base }); return res.end(); }
      let f = path.join(out, at.slice(base.length));
      if (!f.startsWith(out)) { res.writeHead(403); return res.end(); }
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
        if (!at.endsWith('/')) { res.writeHead(301, { location: `${at}/` }); return res.end(); }
        f = path.join(f, 'index.html');
      } else if (!fs.existsSync(f) && fs.existsSync(`${f}.html`)) f += '.html'; // as GitHub Pages does
      if (!fs.existsSync(f)) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Not found'); }
      res.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream', 'access-control-allow-origin': '*' });
      fs.createReadStream(f).pipe(res);
    });
    server.listen(port, () => done(server));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] || '' : null; };
  const r = await build({ tests: arg('--tests'), out: arg('--out') ? path.resolve(arg('--out')) : undefined });
  if (r.errors.length) {
    console.error(`\nThe website was not finished: ${r.errors.length} problem${r.errors.length === 1 ? '' : 's'}.\n` + r.errors.map((e) => `  - ${e}`).join('\n'));
    process.exitCode = 1;
  } else console.log(`Website built: ${r.pages} pages, every link inside it works -> ${path.relative(process.cwd(), r.out)}`);
  if (arg('--serve') !== null) {
    const base = new URL(r.config.site).pathname;
    const port = +arg('--serve') || 4173;
    await serve(r.out, base, port);
    console.log(`http://localhost:${port}${base}`);
  }
}
