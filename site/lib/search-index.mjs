// The search file: one line per section, rule, term and field, loaded only when someone searches.
//   [address, title, page, words]  with the address counted from the site's root.
import { plainText } from './markdown.mjs';
import { spaced } from './files.mjs';

const LIMIT = 700; // characters of text kept per entry

export function searchIndex({ book, schemaPages, specParts, specAround, guides }) {
  const out = [];
  const text = (b) => (b.type === 'para' || b.type === 'why' ? plainText(b.text) : b.type === 'code' ? '' : b.type === 'table' ? b.rows.map((r) => r.map((c) => plainText(c)).join(' ')).join('. ') : b.type === 'list' ? b.items.map(item).join(' ') : b.type === 'quote' ? b.blocks.map(text).join(' ') : '');
  const item = (it) => it.blocks.map(text).join(' ').replace(/^\[[ x]\] /, '');
  const add = (url, title, page, words) => out.push([url, title, page, words.replace(/\s+/g, ' ').trim().slice(0, LIMIT)]);

  for (const p of [...specParts, ...specAround, ...guides]) {
    if (p.group === 'terms') {
      for (const t of book.terms) add(`${p.url}#${t.id}`, t.name, p.title, plainText(t.meaning));
      continue;
    }
    let here = { url: p.url, title: p.title, words: [p.about] };
    const flush = () => { if (here) add(here.url, here.title, p.title, here.words.join(' ')); };
    const rule = (b, title) => add(`${p.url}#${b.ruleId}`, `${b.rule}${b.title ? ` ${b.title}` : title ? ` ${title}` : ''}`, p.title, (b.blocks || [b]).map(text).join(' '));
    let section = '';
    for (const b of p.blocks) {
      if (b.type === 'heading') {
        if (b.level === 1) continue;
        flush();
        section = plainText(b.text).replace(/^\d+(?:\.\d+)*[a-z]?\.?\s+/, '');
        here = { url: `${p.url}#${b.numberId || b.slug}`, title: plainText(b.text), words: [] };
        continue;
      }
      if (b.type === 'list') {
        const loose = [];
        for (const it of b.items) if (it.ruleId) rule(it, section); else loose.push(it);
        here.words.push(...loose.map(item));
      } else if (b.ruleId) rule(b, section);
      else here.words.push(text(b));
    }
    flush();
  }
  for (const p of schemaPages) {
    add(p.url, p.title, 'File formats', `${plainText(p.about.replace(/<[^>]+>/g, ''))} ${p.fields.join(' ')} ${p.headings.map((h) => spaced(h.text)).join(' ')}`);
  }
  return out;
}
