// The pieces that pages in site/pages/ ask for with {{name}}: everything that comes from the files of the
// standard or the demo novels, so those pages never repeat a fact that can change.
import fs from 'node:fs';
import path from 'node:path';
import { esc, plainText } from './markdown.mjs';
import { Book, paint } from './book.mjs';

export function slots(ctx, url) {
  const { book, config, novels, site, root, specParts, specAround, guideGroups, files, smallest, passed, version } = ctx;
  const up = '../'.repeat(url.split('/').filter(Boolean).length);
  const open = (page) => esc(`${config.reader}#/open?link=${encodeURIComponent(page)}`);
  const local = (address) => up + address.slice(config.site.length);
  const line = (p) => `<div><dt><a href="${Book.to(url, p.url)}">${p.number ? `<span class="n">${p.number}</span>` : ''}${esc(p.title)}</a></dt><dd>${esc(p.about)}</dd></div>`;
  const sample = (lang, text) => `<div class="code${text.trimEnd().includes('\n') ? '' : ' one'}" data-lang="${lang}"><pre tabindex="0"><code>${paint(text.trimEnd(), lang)}</code></pre></div>`;

  return {
    root: up,
    reader: esc(config.reader), desk: esc(config.desk), github: esc(config.github), readerCode: esc(config.readerCode), deskCode: esc(config.deskCode),
    version: esc(version.name), versionDate: esc(version.date),
    // {{covers}}: every demo novel, opening in the reading app.
    covers: () => `<ul class="covers">${novels.map((n) => {
      const file = path.join(site, n.novel.slice(config.site.length));
      const novel = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
      const cover = novel.cover ? `<img src="${esc(local(new URL(novel.cover, n.novel).href))}" alt="" width="200" height="300" loading="lazy">` : '';
      return `<li><a href="${open(n.page)}">${cover}<strong>${esc(n.title)}</strong><span>${esc(n.author)}</span></a></li>`;
    }).join('')}</ul>`,
    picture: PICTURE,
    // {{standing}}: the first table of docs/status.md, so there is one place that says what works.
    standing: () => {
      const status = book.pages.get('docs/status.md');
      const table = status && status.blocks.find((b) => b.type === 'table');
      if (!table) { book.errors.push('docs/status.md has no table: the start page of the spec shows its first one'); return ''; }
      return book.render({ ...status, url, tapTerms: false }, [table]).replace(/href="#/g, `href="${Book.to(url, status.url)}#`);
    },
    // {{count novels}}, or {{count Novels}} at the start of a sentence: small numbers in words.
    count: (what) => inWords(what, { novels: novels.length, files: files ? files.schemas.size : 0, rules: specParts.reduce((s, p) => s + [...p.rules.keys()].filter((r) => /\d+\.\d+/.test(r)).length, 0) }),
    // {{tests <text with # in it>}}: said only when the build was given the results and nothing failed.
    tests: (words) => (passed ? words.replace('#', passed.toLocaleString('en')) : ''),
    parts: () => `<dl class="index">${specParts.map(line).join('')}</dl>`,
    around: () => `<dl class="index">${specAround.map(line).join('')}<div><dt><a href="${Book.to(url, 'spec/files/')}">File formats</a></dt><dd>Every kind of file, field by field, made from the schemas.</dd></div></dl>`,
    guides: (title) => {
      const g = guideGroups.find((x) => x.title === title);
      if (!g) { book.errors.push(`site/pages: no group of guides is called "${title}"`); return ''; }
      return `<dl class="index">${g.pages.map(line).join('')}</dl>`;
    },
    smallestJson: () => (smallest ? sample('json', smallest.text) : ''),
    smallestChapter: () => (smallest ? sample('text', smallest.chapters[0].text) : ''),
    smallestChapterName: () => (smallest ? esc(smallest.chapters[0].name) : ''),
    openSmallest: () => (smallest ? open(smallest.page) : '#'),
    annotated: () => annotated(ctx, url, open),
    // {{sample sh the text itself}}
    sample: (arg) => { const [, lang, text] = /^(\S+)\s+([\s\S]*)$/.exec(arg); return sample(lang, text); },
    code: (arg) => { // {{code html path/to/file}}
      const [lang, file] = arg.split(' ');
      return sample(lang, fs.readFileSync(path.join(root, file), 'utf8'));
    },
  };
}

const ARROW = '<svg viewBox="0 0 58 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h50M44 3l10 9-10 9"/></svg>';
const PICTURE = `<div class="picture">
<ol>
<li class="place" style="--at: var(--mint)"><strong>The writer’s website</strong><span>One file that lists the chapters, and the chapters themselves</span></li>
<li class="way" aria-hidden="true">${ARROW}</li>
<li class="place" style="--at: var(--yellow)"><strong>Any reading app</strong><span>Opens the link, shows the story, looks for new chapters</span></li>
<li class="way" aria-hidden="true">${ARROW}</li>
<li class="place" style="--at: var(--ink)"><strong>The reader’s Library</strong><span>Novels, places and notes, which move to another app whenever the reader likes</span></li>
</ol>
<p class="back">${ARROW.replace('<path d="M3 12h50M44 3l10 9-10 9"/>', '<path d="M55 12H5M14 3 4 12l10 9"/>')}<span>When a chapter costs money, the reader pays on the writer’s own page. The app never touches it.</span></p>
</div>`;

// A real novel file next to what each part of it means. The words come from the field tables of the spec.
function annotated({ book, files, novels, site, config }, url, open) {
  const n = novels.find((x) => /cartographers-fox/.test(x.novel)) || novels[0];
  const file = n && path.join(site, n.novel.slice(config.site.length));
  const core = book.part('core');
  const table = core && files && files.tables.find((t) => t.rows.has('self') && t.rows.has('entries'));
  if (!file || !fs.existsSync(file) || !table) return '';
  const novel = JSON.parse(fs.readFileSync(file, 'utf8'));
  const groups = [];
  for (const [key, value] of Object.entries(novel)) {
    const about = table.rows.get(key) || null;
    const last = groups[groups.length - 1];
    if (last && about && last.about && last.about.text === about.text) last.keys.push([key, value]);
    else groups.push({ about, keys: [[key, value]] });
  }
  const rows = groups.map((g) => {
    const code = g.keys.map(([k, v]) => `${JSON.stringify(k)}: ${short(k, v)},`).join('\n').replace(/,$/, '');
    const words = g.about ? book.text(g.about.text, { page: { ...core, url, tapTerms: false }, seenTerms: new Set(), used: new Map() }, g.about.line).replace(/href="#/g, `href="${Book.to(url, core.url)}#`) : '';
    return `<div class="pair"><pre tabindex="0"><code>${paint(code, 'json')}</code></pre><div>${words}</div></div>`;
  });
  return `<div class="pairs">${rows.join('\n')}</div>
<p>This is <cite>${esc(novel.title)}</cite>, a real file on this website. <a href="${open(n.page)}">Read the novel in Serial Reader</a> or see <a href="${Book.to(url, n.novel.slice(config.site.length))}">the whole file</a>.</p>`;
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
function inWords(what, counts) {
  const word = WORDS[counts[what.toLowerCase()]] || String(counts[what.toLowerCase()]);
  return /^[A-Z]/.test(what) ? word[0].toUpperCase() + word.slice(1) : word;
}

function short(key, value) {
  let v = value;
  let more = '';
  if (Array.isArray(value) && value.length > 1 && typeof value[0] === 'object') {
    v = [value.find((x) => x.type !== 'notice' && x.type !== 'other') || value[0]];
    more = value.length - 1;
  }
  let text = JSON.stringify(v, null, 2);
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) text = `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
  return more ? text.replace(/\n\]$/, `,\n  // and ${more} more\n]`) : text;
}
export { plainText };
