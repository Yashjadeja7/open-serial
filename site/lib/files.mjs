// A page for every kind of file: its fields in plain words, worked out from schema/*.schema.json and from the
// field tables in the spec. Also the raw schemas, published at an address editors and tools can load.
import fs from 'node:fs';
import path from 'node:path';
import { esc, plainText, slugify } from './markdown.mjs';
import { Book } from './book.mjs';

const clean = (title) => title.replace(/^Open Serial\s+/, '').replace(/\s*\(v[\d.]+\)\s*$/, '').replace(/^./, (c) => c.toUpperCase());

// What a shared definition is called when it is only a kind of value, not a group of fields.
const WORDS = {
  specVersion: '"1.0", or any later 1.x', word: 'one word', hash: 'fingerprint, sha256-…', url: 'web address', link: 'link, may be relative',
  datetime: 'date and time with time zone', id: 'short id: letters, digits, . _ -', language: 'language code, like en or pt-BR', duration: 'length of time, like P1D or PT23H',
  rightsContact: 'https: or mailto: address',
};

export class Files {
  constructor(book, dir) {
    this.book = book;
    this.schemas = new Map(); // "novel" -> schema
    for (const f of fs.readdirSync(path.join(book.root, dir)).filter((n) => n.endsWith('.schema.json')).sort()) {
      try { this.schemas.set(f.replace('.schema.json', ''), JSON.parse(fs.readFileSync(path.join(book.root, dir, f), 'utf8'))); } catch (e) { book.errors.push(`${dir}/${f}: ${e.message}`); }
    }
    this.tables = this.fieldTables();
  }

  // Every table in the spec whose first column is "Field": { names, rows: Map(name -> { text, page, line }) }.
  fieldTables() {
    const out = [];
    for (const page of this.book.pages.values()) {
      let section = null;
      for (const b of page.blocks) {
        if (b.type === 'heading') section = b;
        if (b.type !== 'table' || !/^field/i.test(plainText(b.head[0]))) continue;
        const rows = new Map();
        for (const [i, r] of b.rows.entries()) for (const m of r[0].matchAll(/`([^`]+)`/g)) rows.set(m[1], { text: r[1], page, line: b.line + 2 + i, section });
        out.push({ rows });
      }
    }
    return out;
  }

  // The table that is about this group of fields: the one where most names match.
  tableFor(props) {
    const names = Object.keys(props);
    let best = null;
    for (const t of this.tables) {
      const hits = names.filter((n) => t.rows.has(n)).length;
      if (hits >= 3 && hits / t.rows.size > 0.6 && (!best || hits > best.hits)) best = { ...t, hits };
    }
    return best;
  }

  find(ref, from) {
    const [file, at] = ref.split('#');
    const name = file ? file.replace('.schema.json', '') : from;
    const node = (at || '/').split('/').slice(1).filter(Boolean).reduce((o, k) => o && o[k], this.schemas.get(name));
    return { name, node, def: /^\/\$defs\/([\w-]+)$/.exec(at || '')?.[1] || null };
  }

  // A schema node -> { type, notes: [], desc, sub: properties to list below, group: { file, def } }.
  read(node, file) {
    if (!node || typeof node !== 'object') return { type: '', notes: [] };
    if (node.$ref) {
      const t = this.find(node.$ref, file);
      if (!t.node) { this.book.errors.push(`schema/${file}.schema.json: "${node.$ref}" leads nowhere`); return { type: '', notes: [] }; }
      const inner = this.read(t.node, t.name);
      const word = t.def && WORDS[t.def];
      const desc = node.description || (word ? '' : inner.desc);
      if (t.def && !word && (inner.sub || inner.group)) return { type: inner.list ? 'list of' : '', list: inner.list, notes: inner.notes, desc: node.description || '', group: { file: t.name, def: t.def } };
      return { ...inner, type: word || inner.type, desc, notes: word ? [] : inner.notes };
    }
    const notes = [];
    if (node.maxLength) notes.push(`up to ${node.maxLength.toLocaleString('en')} characters`);
    if (node.maxItems) notes.push(`up to ${node.maxItems.toLocaleString('en')}`);
    if (node.minimum !== undefined && node.maximum !== undefined) notes.push(`${node.minimum} to ${node.maximum}`);
    else if (node.minimum > 0) notes.push(`${node.minimum} or more`);
    if ('const' in node) return { type: `always ${JSON.stringify(node.const)}`, notes, desc: node.description };
    if (node.enum) return { type: node.enum.map((v) => JSON.stringify(v)).join(' or '), notes, desc: node.description };
    if (node.type === 'array') {
      const item = this.read(node.items, file);
      return { type: item.group ? 'list of' : `list${item.type && item.type !== 'group of fields' ? `: ${item.type}` : ''}`, list: true, notes, desc: node.description || (item.sub ? '' : item.desc), sub: item.sub, need: item.need, group: item.group, file: item.file };
    }
    if (node.properties || (node.allOf || []).some((x) => x.$ref)) {
      const props = { ...node.properties };
      const need = [...(node.required || [])];
      let home = file; // links inside a part count from the file it is written in
      for (const part of node.allOf || []) if (part.$ref) { const t = this.find(part.$ref, file); if (!node.properties) home = t.name; Object.assign(props, t.node?.properties, node.properties); need.push(...(t.node?.required || [])); }
      if (Object.keys(props).length) return { type: 'group of fields', notes, desc: node.description, sub: props, need, file: home };
    }
    if (node.format === 'uri') return { type: 'web address', notes, desc: node.description };
    if (node.format === 'uri-reference') return { type: 'link, may be relative', notes, desc: node.description };
    if (node.format === 'date-time') return { type: 'date and time with time zone', notes, desc: node.description };
    const type = { string: 'text', integer: 'whole number', number: 'number', boolean: 'true or false', object: 'group of fields' }[node.type] || (Array.isArray(node.type) ? node.type.map((t) => ({ string: 'text', null: 'null', integer: 'whole number' })[t] || t).join(' or ') : '');
    return { type, notes, desc: node.description };
  }

  // Rows for a group of fields; small groups inside it are listed right under it as "authors[].name".
  rows(props, need, file, page, { prefix = '', depth = 0, table = null } = {}) {
    const about = table || this.tableFor(props);
    return Object.entries(props).flatMap(([name, node]) => {
      const f = this.read(node, file);
      const from = about && about.rows.get(name);
      const must = (need || []).includes(name);
      const type = f.group ? `${f.type} ${this.groupLink(f.group, page)}`.trim() : esc(f.type);
      const said = from ? this.book.text(from.text.replace(/^\*\*Required[^*]*\*\*\s*/, ''), { page: { ...from.page, url: page.url, tapTerms: false }, seenTerms: new Set(), used: new Map() }, from.line) : '';
      const fixed = said ? this.elsewhere(from.page, page, said) : f.desc ? this.linked(f.desc, page) : '';
      const row = `<tr role="row"><td role="cell"><code>${esc(prefix)}<wbr>${esc(name)}</code>${must ? ' <span class="need">required</span>' : ''}</td><td role="cell" data-label="Kind">${type}${f.notes.length ? `<span class="limit">${f.notes.join(', ')}</span>` : ''}</td><td role="cell" data-label="Meaning"${fixed ? '' : ' class="none"'}>${fixed}</td></tr>`;
      const below = f.sub && depth < 2 ? this.rows(f.sub, f.need, f.file || file, page, { prefix: `${prefix}${name}${f.list ? '[]' : ''}.`, depth: depth + 1 }) : [];
      return [row, ...below];
    });
  }

  // Words borrowed from another page keep pointing at that page.
  elsewhere(from, page, html) {
    return html.replace(/href="#/g, `href="${Book.to(page.url, from.url)}#`);
  }

  // "See spec/6-permanence.md §4." in a schema's own words becomes a link.
  linked(text, page) {
    return esc(text).replace(/spec\/([\w-]+\.md)(?:\s+§([\d.]*\d))?/g, (m, f, n) => {
      const p = this.book.pages.get(`spec/${f}`);
      if (!p) return m;
      return `<a href="${Book.to(page.url, p.url)}${n && p.rules.has(n) ? '#' + n : ''}">${esc(p.name || p.title)}${n ? ' §' + n : ''}</a>`;
    });
  }

  groupLink({ file, def }, page) {
    const id = slugify(def);
    page.wanted.add(`${file}/${def}`);
    return `<a href="${file === page.schema ? '' : Book.to(page.url, `spec/files/${file}/`)}#${id}">${esc(spaced(def))}</a>`;
  }

  page(name) {
    const schema = this.schemas.get(name);
    const page = { url: `spec/files/${name}/`, schema: name, wanted: new Set(), title: clean(schema.title || name) };
    const table = (rows) => `<div class="table"><table role="table" class="wide fields"><thead><tr role="row"><th role="columnheader" scope="col">Field</th><th role="columnheader" scope="col">Kind</th><th role="columnheader" scope="col">Meaning</th></tr></thead><tbody>${rows.join('\n')}</tbody></table></div>`;
    const root = this.read({ ...schema, description: undefined }, name);
    const groups = Object.entries(schema.$defs || {}).filter(([d, n]) => !WORDS[d] && (this.read(n, name).sub));
    let html = table(this.rows(root.sub || {}, schema.required, name, page));
    page.headings = [];
    for (const [def, node] of groups) {
      const f = this.read(node, name);
      const id = slugify(def);
      page.headings.push({ id, text: spaced(def) });
      html += `<h2 id="${id}"><span class="words">${esc(spaced(def))}</span></h2>${f.desc ? `<p>${this.linked(f.desc, page)}</p>` : ''}${table(this.rows(f.sub, f.need, name, page))}`;
    }
    page.about = this.linked(schema.description || '', page);
    page.html = html;
    page.fields = Object.keys(root.sub || {});
    return page;
  }

  // The raw files, with the real address in place of the pretend one, so $ref and editors work.
  published(name, site) {
    const s = structuredClone(this.schemas.get(name));
    if (!String(s.$id || '').startsWith(site)) s.$id = `${site}schema/${name}.schema.json`;
    return JSON.stringify(s, null, 2) + '\n';
  }
}

const spaced = (def) => def.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').toLowerCase();
export { clean as cleanTitle, spaced };
