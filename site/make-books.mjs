// Turns complete public-domain books (plain-text transcriptions) into workspaces for the demo website:
// site/books/<author>/novels/<book>/. build-demo.mjs publishes them next to the desk's own examples.
//
//   node site/make-books.mjs <folder with 2852.txt and 345.txt>
//
// The words are the books' own. Added: typographic dashes, italics and set-apart blocks for letters and
// signs, written as Serial Markdown (spec 2-chapter-text). Everything around the book itself is left out.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.argv[2];
if (!SRC) { console.error('Usage: node site/make-books.mjs <folder with the texts>'); process.exit(1); }

const BOOKS = [
  {
    file: '2852.txt', author: 'arthur-conan-doyle', slug: 'the-hound-of-the-baskervilles', indent: 6,
    id: 'urn:uuid:7a0f3a52-6c1e-4d0b-9a55-2f0c6f1b2852', chapter: /^Chapter (\d+)\.$/,
    titles: ['Mr. Sherlock Holmes', 'The Curse of the Baskervilles', 'The Problem', 'Sir Henry Baskerville', 'Three Broken Threads', 'Baskerville Hall', 'The Stapletons of Merripit House', 'First Report of Dr. Watson', 'The Light upon the Moor', 'Extract from the Diary of Dr. Watson', 'The Man on the Tor', 'Death on the Moor', 'Fixing the Nets', 'The Hound of the Baskervilles', 'A Retrospection'],
    novel: {
      title: 'The Hound of the Baskervilles',
      summary: 'Sir Charles Baskerville is found dead on his own path, his face twisted with fear. Beside him are the footprints of a gigantic hound. Sherlock Holmes doesn’t believe in family curses. Dr Watson, alone on the moor at night, isn’t so sure.',
      cover_alt: 'A huge black hound with bared teeth on a hill in front of a yellow moon, above a tiny lit manor house on the moor.',
      tags: ['classic', 'mystery', 'detective', 'gothic'], rating: 'teen', warnings: ['death', 'violence'], rights: 'Public domain (first published 1902). The complete text.',
    },
  },
  {
    file: '345.txt', author: 'bram-stoker', slug: 'dracula', indent: 0,
    id: 'urn:uuid:5f1a9d0c-3b7e-4c2f-8e41-9b6a7d120345', chapter: /^CHAPTER [IVXL]+$/, end: /^ +THE END$/,
    titles: ['Jonathan Harker’s Journal', 'Jonathan Harker’s Journal', 'Jonathan Harker’s Journal', 'Jonathan Harker’s Journal', 'Letters: Lucy and Mina', 'Mina Murray’s Journal', 'Cutting from “The Dailygraph,” 8 August', 'Mina Murray’s Journal', 'Mina Murray’s Journal', 'Mina Murray’s Journal', 'Lucy Westenra’s Diary', 'Dr. Seward’s Diary', 'Dr. Seward’s Diary', 'Mina Harker’s Journal', 'Dr. Seward’s Diary', 'Dr. Seward’s Diary', 'Dr. Seward’s Diary', 'Dr. Seward’s Diary', 'Jonathan Harker’s Journal', 'Jonathan Harker’s Journal', 'Dr. Seward’s Diary', 'Jonathan Harker’s Journal', 'Dr. Seward’s Diary', 'Dr. Seward’s Phonograph Diary, Spoken by Van Helsing', 'Dr. Seward’s Diary', 'Dr. Seward’s Diary', 'Mina Harker’s Journal'],
    before: 'How these papers have been placed in sequence',
    profile: { name: 'Bram Stoker', address: 'https://bramstoker.example/author.json', page: 'https://bramstoker.example/', bio: 'Irish writer and theatre manager (1847–1912). Example profile made from public-domain works, for testing Open Serial apps; not connected to any estate or organisation.', location: 'Dublin, Ireland' },
    novel: {
      title: 'Dracula',
      summary: 'Jonathan Harker goes to Transylvania to sell a house in London to a count. The doors of the castle lock behind him. Told in the diaries, letters and telegrams of the people who find out, too late, what has followed him home.',
      cover_alt: 'A black castle on a crag in front of a huge pale moon in a red sky, with two bats and one lit window.',
      tags: ['classic', 'horror', 'gothic', 'vampires'], rating: 'teen', warnings: ['death', 'violence', 'blood'], rights: 'Public domain (first published 1897). The complete text.',
    },
  },
];

const plain = (s) => s.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase();
// Italics that run over several lines or paragraphs are closed and opened again in each.
function balanceItalics(paragraphs) {
  let open = 0;
  return paragraphs.map((p) => {
    const verse = isVerse(p);
    const fix = (s) => {
      const t = open ? s.replace(/^(\s*)/, '$1_') : s;
      const odd = (t.match(/_/g) || []).length % 2;
      open = odd ? open + 1 : 0;
      if (open > 12) throw new Error(`Italics never close: ${s.slice(0, 80)}`);
      return odd ? `${t}_` : t;
    };
    return verse ? p.map(fix) : fix(p.join('\n')).split('\n');
  });
}
// One paragraph's lines -> one line of Serial Markdown.
function inline(lines) {
  let s = lines.map((l) => l.trim()).join(' ').replace(/ {2,}/g, ' ');
  s = s.replace(/([\\*+])/g, '\\$1').replace(/--/g, '—');
  return s.replace(/_([^_]+)_/g, (_, x) => `*${x}*`).replace(/^([#>!-])/, '\\$1');
}
const isVerse = (lines) => lines.length > 1 && lines.every((l) => l.trim().length < 50);

function toMarkdown(lines, book, title) {
  const paragraphs = [];
  let cur = [];
  for (const l of [...lines, '']) { if (l.trim()) cur.push(l); else if (cur.length) { paragraphs.push(cur); cur = []; } }
  const out = [];
  let quote = [];
  const flush = () => { if (quote.length) out.push(quote.join('\n>\n')); quote = []; };
  balanceItalics(paragraphs).forEach((p, i) => {
    const deep = Math.min(...p.map((l) => /^ */.exec(l)[0].length)) - book.indent;
    if (/^[ *]+$/.test(p.join(''))) { flush(); return out.push('* * *'); }
    // The chapter's own title, already shown by the app.
    if (i < 2 && plain(title).startsWith(plain(p.join(' ')).replace(/ continued$/, ''))) return;
    if (i < 2 && plain(p.join(' ')).startsWith(plain(title)) && p.join('').length < 100) return out.push(`*${/\[(.*)\]/.exec(p.join(' '))[1]}*`);
    if (deep >= 12 || (book.indent === 0 && deep >= 9)) { flush(); return out.push(`### ${inline(p).replace(/^\*(.*)\*$/, '$1')}`); } // a centred headline
    if (deep >= 2) return quote.push(isVerse(p) ? p.map((l) => `> ${inline([l])}`).join('\\\n') : `> ${inline(p)}`);
    flush();
    out.push(inline(p));
  });
  flush();
  return `${out.join('\n\n')}\n`;
}

for (const book of BOOKS) {
  const all = fs.readFileSync(path.join(SRC, book.file), 'utf8').replace(/\r/g, '').replace(/_\{(\d)\}/g, (_, d) => '₀₁₂₃₄₅₆₇₈₉'[d]).split('\n');
  const from = all.findIndex((l) => l.startsWith('*** START')) + 1;
  let to = all.findIndex((l) => l.startsWith('*** END'));
  if (book.end) to = Math.min(to, all.findIndex((l, i) => i > from && book.end.test(l)));
  const lines = all.slice(from, to);
  const starts = lines.flatMap((l, i) => (book.chapter.test(l) ? [i] : []));
  if (starts.length !== book.titles.length) throw new Error(`${book.slug}: ${starts.length} chapters, expected ${book.titles.length}`);
  const dir = path.join(HERE, 'books', book.author, 'novels', book.slug);
  fs.mkdirSync(path.join(dir, 'texts'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
  const entries = book.titles.map((title, i) => {
    let md = toMarkdown(lines.slice(starts[i] + 1, starts[i + 1]), book, title);
    if (i === 0 && book.before) {
      const at = lines.findIndex((l) => l.startsWith(book.before));
      const note = lines.slice(at, lines.indexOf('', at));
      md = `> ${inline(note)}\n\n* * *\n\n${md}`;
    }
    const id = `chapter-${i + 1}`;
    fs.writeFileSync(path.join(dir, 'texts', `${id}.md`), md);
    return { type: 'chapter', access: 'free', id, number: i + 1, title, published: new Date(Date.UTC(2026, 11, 20, 18, i)).toISOString().replace('.000', '') };
  });
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({
    format: 1, slug: book.slug, created: '2026-12-20T18:00:00Z',
    novel: { id: book.id, kind: 'novel', address: `https://${book.slug}.example/`, language: 'en', cover: 'cover.svg', status: 'completed', ...book.novel, links: [], volumes: [], offers: [], credits: [] },
    copies: { allowed: true, bundle: true, mirrors: [], p2p: [] }, entries, retiredIds: [], publishing: { mainLimit: 200 },
  }, null, 2) + '\n');
  if (book.profile) fs.writeFileSync(path.join(HERE, 'books', book.author, 'profile.json'), JSON.stringify({ ...book.profile, languages: ['en'], links: [], otherNovels: [], keys: [{ id: 'main', public_key: 'icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8', created: '2026-08-01T00:00:00Z', example: true }], signingKey: 'main' }, null, 2) + '\n');
  console.log(`${book.slug}: ${entries.length} chapters`);
}
