// The spec and the guides as one book: which page each Markdown file becomes, every heading and numbered
// rule on it, and how the links between them turn into links between pages. Everything here is worked out
// from the files, so a new part, rule or guide needs no change in this code.
import fs from 'node:fs';
import path from 'node:path';
import { parse, inline, plain, plainText, slugger, slugify, esc } from './markdown.mjs';

export const KEYWORDS = /\b(MUST NOT|MUST|SHOULD NOT|SHOULD|MAY)\b/g;
const HEAD_NUMBER = /^(\d+(?:\.\d+)*[a-z]?)\.?\s+/;
// "**3.4.2**", "**8.2 Verification.**", "**V5. Extensions.**" at the start of a list item or paragraph.
const RULE = /^\*\*((?:\d+(?:\.\d+)+[a-z]?|[A-Z]{1,2}-?\d+(?:\.\d+)*[a-z]?))\.?(?:\s+([^*]+?))?\*\*\s*/;

export class Book {
  constructor({ root, github, site, switches = {} }) {
    this.root = root;
    this.github = github; // "https://github.com/owner/repo"
    this.site = site; // the public address of the site, with its last slash
    this.switches = switches;
    this.pages = new Map(); // repo path -> page
    this.errors = []; // stop the build
    this.warnings = []; // printed, and the build goes on
  }

  // file: path in the repository. url: folder on the site ("spec/core/"). name: how text refers to the part ("core").
  add(file, { url, group, name = null, ...more }) {
    let blocks;
    const src = this.switched(fs.readFileSync(path.join(this.root, file), 'utf8'));
    const notes = [];
    try { blocks = parse(src, notes); } catch (e) { this.errors.push(`${file}: ${e.message}`); blocks = []; }
    this.warnings.push(...notes.map((n) => `${file}: ${n}`));
    const page = { file, url, group, name, ...more, blocks, ids: new Set(), rules: new Map(), headings: [], links: [] };
    const slug = slugger();
    const h1 = blocks.find((b) => b.type === 'heading' && b.level === 1);
    page.heading = h1 ? h1.text : path.basename(file, '.md');
    page.title = plainText(page.heading).replace(HEAD_NUMBER, '');
    const number = HEAD_NUMBER.exec(plainText(page.heading));
    page.number = number ? number[1] : null;

    const claim = (id, line, what) => {
      if (page.rules.has(id)) this.warnings.push(`${file}:${line}: ${what} ${id} is used twice (first on line ${page.rules.get(id).line})`);
      else { page.rules.set(id, { id, line }); page.ids.add(id); return true; }
      return false;
    };
    const walk = (list, inItem) => {
      for (const b of list) {
        if (b.type === 'heading') {
          b.slug = slug(b.text);
          page.ids.add(b.slug);
          const n = b.level > 1 ? HEAD_NUMBER.exec(plainText(b.text)) : null;
          if (n) { b.number = n[1]; b.numberId = claim(n[1], b.line, 'heading') ? n[1] : null; }
          if (b.level > 1) page.headings.push(b);
        }
        if (b.type === 'list') {
          for (const item of b.items) {
            const head = item.blocks[0];
            const m = head && (head.type === 'para') && RULE.exec(head.text);
            if (m) {
              item.rule = m[1];
              item.title = m[2] || '';
              item.ruleId = claim(m[1], item.line, 'rule') ? m[1] : null;
              head.text = head.text.slice(m[0].length);
            }
            walk(item.blocks, true);
          }
        }
        if (b.type === 'para' && !inItem) {
          const m = RULE.exec(b.text);
          if (m && b.text.length > m[0].length) {
            b.rule = m[1];
            b.title = m[2] || '';
            b.ruleId = claim(m[1], b.line, 'rule') ? m[1] : null;
            b.text = b.text.slice(m[0].length);
          }
        }
        if (b.type === 'quote') walk(b.blocks, inItem);
      }
    };
    walk(blocks, false);
    if (page.group === 'terms') this.markTerms(page);
    this.pages.set(file, page);
    return page;
  }

  // <!-- accounts:off --> what is true today <!-- accounts:on what will be true --> : one switch in site.json
  // picks which of the two is shown. On GitHub the second half stays inside a comment, so nobody reads it early.
  // Inside a table everything has to stay on one line: write {{line}} where a new row starts.
  switched(src) {
    return src.replace(/<!--\s*([a-zA-Z]+):off\s*-->([\s\S]*?)<!--\s*\1:on\b([\s\S]*?)-->/g, (all, name, off, on) => {
      if (!(name in this.switches)) { this.errors.push(`site.json has no switch called "${name}"`); return off; }
      return this.switches[name] ? on.trim().replaceAll('{{line}}', '\n') : off.trim();
    });
  }

  markTerms(page) {
    this.terms = [];
    for (const b of page.blocks) {
      if (b.type !== 'table') continue;
      for (const row of b.rows) {
        const name = plainText(row[0]);
        const id = slugify(row[0].replace(/[*`]/g, '')).replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-');
        page.ids.add(id);
        (b.rowIds = b.rowIds || []).push(id);
        const words = name.split(' / ').flatMap((n) => [n.replace(/\s*\(.*?\)\s*/g, ' ').trim(), ...(n.match(/\(([^()]*)\)/) || []).slice(1)]).filter((w) => w.length > 2 && !/[…/<>:]/.test(w) && !/^\d/.test(w));
        this.terms.push({ id, name, meaning: row[1], words });
      }
    }
  }

  // The page for the word used in the text: "core" -> spec/1-core.md.
  part(name) { return [...this.pages.values()].find((p) => p.name === name); }

  // ---------- links ----------

  // From one page's folder to another address on the site, always relative, so the site works at any address.
  static to(from, target) {
    const up = '../'.repeat(from.split('/').filter(Boolean).length);
    return (up + target) || './';
  }

  // href as written in `page`, on `line` -> { href, kind } for the finished page.
  resolve(page, href, line, label = '') {
    const where = `${page.file}:${line}`;
    const own = `${this.github}/blob/main/`;
    if (href.startsWith(own)) href = path.posix.relative(path.posix.dirname(page.file), href.slice(own.length)) || href;
    if (href.startsWith(this.site)) return { href: Book.to(page.url, href.slice(this.site.length)), kind: 'site' };
    if (/^(https?:|mailto:)/i.test(href)) return { href, kind: 'out' };
    if (/^[a-z][a-z0-9+.-]*:/i.test(href)) { this.errors.push(`${where}: a link starts with "${href.split(':')[0]}:"`); return { href: '#', kind: 'bad' }; }

    const [rawFile, anchor = ''] = href.split('#');
    let file = rawFile ? path.posix.normalize(path.posix.join(path.posix.dirname(page.file), decodeURI(rawFile))) : page.file;
    const folder = file.replace(/\/$/, '');
    if (folder === 'spec') return { href: Book.to(page.url, 'spec/'), kind: 'site' };
    if (folder === 'docs') return { href: Book.to(page.url, 'guides/'), kind: 'site' };
    if (folder === 'schema') return { href: Book.to(page.url, 'spec/files/'), kind: 'site' };
    const schema = /^schema\/([a-z-]+)\.schema\.json$/.exec(file);
    if (schema && fs.existsSync(path.join(this.root, file))) return { href: Book.to(page.url, `spec/files/${schema[1]}/`), kind: 'site' };

    const target = this.pages.get(file);
    if (target) {
      if (anchor && !target.ids.has(anchor)) {
        this.errors.push(`${where}: "${href}" points at #${anchor}, which isn't in ${file}`);
        return { href: '#', kind: 'bad' };
      }
      // "[core 5.3](1-core.md#5-long-novels)" says a rule and links to its section: go to the rule itself.
      const said = /^(?:[a-z ]+)?§?\s*(\d+(?:\.\d+)+[a-z]?)$/i.exec(label.trim());
      const to = said && target.rules.has(said[1]) ? said[1] : anchor;
      const base = target === page && rawFile === '' ? '' : target === page ? './' : Book.to(page.url, target.url);
      return { href: (base + (to ? '#' + encodeURIComponent(to) : '')) || './', kind: 'site' };
    }
    const real = path.join(this.root, file);
    if (file.startsWith('..') || !fs.existsSync(real)) {
      this.errors.push(`${where}: "${href}" points at ${file}, which doesn't exist`);
      return { href: '#', kind: 'bad' };
    }
    if (anchor && file.endsWith('.md')) {
      const slug = slugger();
      const ids = parse(fs.readFileSync(real, 'utf8')).filter((b) => b.type === 'heading').map((b) => slug(b.text));
      if (!ids.includes(anchor)) this.errors.push(`${where}: "${href}" points at #${anchor}, which isn't in ${file}`);
    }
    const kind = fs.statSync(real).isDirectory() ? 'tree' : 'blob';
    return { href: `${this.github}/${kind}/main/${folder}${anchor ? '#' + anchor : ''}`, kind: 'out' };
  }

  // ---------- turning blocks into HTML ----------

  // opts.plain: no rule layout, for places other than a page of the book.
  render(page, blocks = page.blocks, opts = {}) {
    const ctx = { page, seenTerms: new Set(), used: new Map(), opts };
    const html = this.blocks(blocks, ctx);
    page.usedTerms = ctx.used;
    return html;
  }

  // item: these blocks are inside one point of a list, or one rule.
  blocks(list, ctx, { tight = false, item = false } = {}) {
    // "An app MUST:" and then a list. The list is the rule, though its points don't say MUST again.
    const mustsOf = (i) => list.slice(item ? 0 : Math.max(0, i - 1), i).some((p) => p.type === 'para' && /\bMUST\b/.test(p.text) && (item || /:\W*$/.test(p.text)));
    return list.map((b, i) => {
      const next = list[i + 1];
      switch (b.type) {
        case 'heading': {
          if (b.level === 1) return '';
          const words = b.number ? b.text.replace(HEAD_NUMBER, '') : b.text;
          const n = b.numberId ? `<a class="num" href="#${b.numberId}" data-rule="${b.numberId}">${b.number}</a> ` : b.number ? `<span class="num">${b.number}</span> ` : '';
          const mark = b.numberId ? `<span class="spot" id="${b.numberId}"></span>` : '';
          return `<h${b.level} id="${b.slug}"${b.must ? ' data-must' : ''}>${mark}${n}<span class="words">${this.text(words, ctx, b.line, { heading: true })}</span></h${b.level}>`;
        }
        case 'para': {
          const body = this.text(b.text, ctx, b.line);
          if (b.rule) return this.rule(b, `<p>${body}</p>`);
          if (/^\*\*In short[.:]?\*\*/i.test(b.text)) return `<p class="in-short">${body}</p>`;
          return tight && list.length === 1 ? body : `<p${attr(body)}>${body}</p>`;
        }
        case 'why': return `<p class="why">${this.text(b.text, ctx, b.line)}</p>`;
        case 'quote': return `<blockquote>${this.blocks(b.blocks, ctx)}</blockquote>`;
        case 'rule-off': return next && next.type === 'heading' ? '' : '<hr>';
        case 'code':
        case 'table':
        case 'list': return this[b.type](b, ctx).replace(/^<\w+/, (tag) => (mustsOf(i) ? `${tag} data-must data-whole` : tag));
        default: return '';
      }
    }).join('\n');
  }

  rule(b, inner) {
    const id = b.ruleId;
    const n = id ? `<a class="num" href="#${id}" data-rule="${id}">${b.rule}</a>` : `<span class="num">${b.rule}</span>`;
    const title = b.title ? `<strong class="rule-title">${esc(b.title)}</strong> ` : '';
    const words = inner.replace(/^<p([^>]*)>/, `<p$1>${title}`);
    return `<div class="rule"${id ? ` id="${id}"` : ''}${level(inner)}>${n}<div class="rule-text">${words}</div></div>`;
  }

  list(b, ctx) {
    const isRules = b.items.some((it) => it.rule);
    const items = b.items.map((it) => {
      if (it.rule) return `<li>${this.rule(it, this.blocks(it.blocks, ctx, { item: true }))}</li>`;
      const inner = this.blocks(it.blocks, ctx, { tight: !b.loose, item: true });
      const todo = /^(<p[^>]*>)?\[([ x])\] /.exec(inner); // a box to tick, as GitHub writes it
      if (todo) return `<li class="todo${todo[2] === 'x' ? ' done' : ''}"${attr(inner)}>${todo[1] || ''}${todo[2] === 'x' ? '<span class="unseen">Done: </span>' : ''}${inner.slice(todo[0].length)}</li>`;
      return `<li${attr(inner)}>${inner}</li>`;
    }).join('\n');
    const tag = b.ordered ? 'ol' : 'ul';
    return `<${tag}${isRules ? ' class="rules"' : ''}${b.ordered && b.start !== 1 ? ` start="${b.start}"` : ''}>\n${items}\n</${tag}>`;
  }

  table(b, ctx) {
    const heads = b.head.map((h) => plainText(h));
    const empty = heads.every((h) => !h);
    const wide = b.head.length > 2;
    const head = empty ? '' : `<thead><tr role="row">${b.head.map((h) => `<th role="columnheader" scope="col">${this.text(h, ctx, b.line)}</th>`).join('')}</tr></thead>`;
    const rows = b.rows.map((r, i) => {
      const cells = r.map((c, k) => {
        const inner = this.text(c, ctx, b.line + 2 + i);
        const label = wide && heads[k] ? ` data-label="${esc(heads[k])}"` : '';
        return `<td role="cell"${label}${inner ? '' : ' class="none"'}>${inner}</td>`;
      });
      const id = b.rowIds ? ` id="${b.rowIds[i]}"` : '';
      return `<tr role="row"${id}${attr(cells.join(''))}>${cells.join('')}</tr>`;
    });
    return `<div class="table"><table role="table" class="${wide ? 'wide' : 'narrow'}">${head}<tbody>${rows.join('\n')}</tbody></table></div>`;
  }

  code(b) {
    return `<div class="code${b.text.trimEnd().includes('\n') ? '' : ' one'}" data-lang="${esc(b.lang)}"><pre tabindex="0"><code>${paint(b.text, b.lang)}</code></pre></div>`;
  }

  text(src, ctx, line, how = {}) {
    return this.nodes(inline(src), ctx, line, how);
  }

  nodes(list, ctx, line, how) {
    return list.map((n) => {
      switch (n.type) {
        case 'text': return this.words(n.value, ctx, line, how);
        case 'code': return `<code>${n.value.length > 16 ? esc(n.value).replace(/([/_.-])(?=[a-z{])/gi, '$1<wbr>') : esc(n.value)}</code>`; // long names may break, short ones stay whole
        case 'break': return '<br>';
        case 'strong': return `<strong>${this.nodes(n.nodes, ctx, line, how)}</strong>`;
        case 'em': return `<em>${this.nodes(n.nodes, ctx, line, how)}</em>`;
        case 'image': {
          const to = this.resolve(ctx.page, n.src, line);
          return `<img src="${esc(to.href)}" alt="${esc(n.alt)}">`;
        }
        case 'link': {
          const label = plain(n.nodes);
          const to = this.resolve(ctx.page, n.href, line, label);
          return `<a href="${esc(to.href)}">${this.nodes(n.nodes, ctx, line, { ...how, link: true })}</a>`;
        }
        default: return '';
      }
    }).join('');
  }

  // Plain words: MUST and friends marked, "core 3.2.1" and "§5" turned into links, terms made tappable.
  words(value, ctx, line, how) {
    const { page } = ctx;
    if (how.link || how.heading) return esc(value).replace(KEYWORDS, keyword);
    const names = [...this.pages.values()].filter((p) => p.name).map((p) => p.name);
    const out = [];
    let last = 0;
    const add = (from, to, html) => { out.push(this.termed(value.slice(last, from), ctx)); out.push(html); last = to; };
    const NUM = '§?\\s?\\d+(?:\\.\\d+)*[a-z]?(?![\\w%])';
    const re = new RegExp(`(?<!Connect )\\b(${names.join('|') || '-'})\\s+(${NUM}(?:\\s?(?:,|and|–|-)\\s?${NUM})*)|§(\\d+(?:\\.\\d+)*[a-z]?)|\\b(\\d+\\.\\d+\\.\\d+[a-z]?)\\b|\\((\\d+\\.\\d+[a-z]?)(?=[);,])`, 'gi');
    for (const m of value.matchAll(re)) {
      if (m[1]) {
        const target = this.part(m[1].toLowerCase());
        const at = m.index + m[1].length;
        let first = true;
        for (const n of m[2].matchAll(/\d+(?:\.\d+)*[a-z]?/g)) {
          const from = at + m[0].slice(m[1].length).indexOf(m[2]) + n.index;
          if (target.rules.has(n[0])) {
            const start = first ? m.index : from;
            const href = target === page ? '' : Book.to(page.url, target.url);
            add(start, from + n[0].length, `<a href="${href}#${n[0]}">${esc(value.slice(start, from + n[0].length))}</a>`);
          } else if (/\./.test(n[0]) || /§/.test(m[2])) {
            this.warnings.push(`${page.file}:${line}: mentions "${m[1]} ${n[0]}", but ${target.file} has no ${n[0]}`);
          }
          first = false;
        }
        continue;
      }
      const n = m[3] || m[4] || m[5];
      if (page.rules.has(n)) {
        const from = m[5] ? m.index + 1 : m.index;
        add(from, m.index + m[0].length, `<a href="#${n}">${esc(value.slice(from, m.index + m[0].length))}</a>`);
      } else if (m[3] && page.rules.size > 5) {
        this.warnings.push(`${page.file}:${line}: mentions "§${n}", which isn't on this page`);
      }
    }
    out.push(this.termed(value.slice(last), ctx));
    return out.join('');
  }

  // The first time a word from the terms list appears on a page of the spec, it can be tapped for its meaning.
  termed(value, ctx) {
    if (!this.terms || !ctx.page.tapTerms) return esc(value).replace(KEYWORDS, keyword);
    this.termRe = this.termRe || new RegExp(`(?<![\\w-])(${this.terms.flatMap((t) => t.words).sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\w-])`, 'gi');
    let out = '';
    let last = 0;
    for (const m of value.matchAll(this.termRe)) {
      const term = this.terms.find((t) => t.words.some((w) => w.toLowerCase() === m[1].toLowerCase()));
      if (!term || ctx.seenTerms.has(term.id)) continue;
      ctx.seenTerms.add(term.id);
      ctx.used.set(term.id, term);
      out += esc(value.slice(last, m.index)) + `<button type="button" class="term" popovertarget="word-${term.id}">${esc(m[1])}</button>`;
      last = m.index + m[1].length;
    }
    return (out + esc(value.slice(last))).replace(KEYWORDS, keyword);
  }

  // Which headings still have something under them when only the hard rules are shown.
  markMusts(page) {
    const stack = [];
    for (const b of page.blocks) {
      if (b.type === 'heading') {
        while (stack.length && stack[stack.length - 1].level >= b.level) stack.pop();
        stack.push(b);
      } else if (/\bMUST\b/.test(JSON.stringify(b))) for (const h of stack) h.must = true;
    }
  }
}

const keyword = (w) => `<b class="kw ${w.startsWith('MUST') ? 'must' : w.startsWith('SHOULD') ? 'should' : 'may'}">${w}</b>`;
const attr = (html) => (/class="kw must"/.test(html) ? ' data-must' : '');
const level = (html) => attr(html);

// Comments fade and JSON names stand out a little; everything else stays as typed.
export function paint(text, lang) {
  if (['json', 'js', 'javascript', 'mjs'].includes(lang)) {
    const re = /("(?:\\.|[^"\\\n])*")(\s*:)?|(^|[\s;{}])(\/\/[^\n]*)/g;
    let out = '';
    let last = 0;
    for (const m of text.matchAll(re)) {
      out += esc(text.slice(last, m.index));
      if (m[4]) out += `${m[3]}<i class="note">${esc(m[4])}</i>`;
      else out += m[2] !== undefined ? `<b class="key">${esc(m[1])}</b>${m[2]}` : `<span class="str">${esc(m[1])}</span>`;
      last = m.index + m[0].length;
    }
    return out + esc(text.slice(last));
  }
  if (['sh', 'bash', ''].includes(lang)) return esc(text).replace(/(^|\s)(#(?= )[^\n]*)/g, '$1<i class="note">$2</i>');
  if (lang === 'html') return esc(text).replace(/(&lt;!--[\s\S]*?--&gt;)/g, '<i class="note">$1</i>');
  return esc(text);
}
