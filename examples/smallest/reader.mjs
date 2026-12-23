// The smallest reader app that "Opens" (spec/3-readers.md §1.1): give it any link to a novel and it lists
// the chapters in order, then shows the first free one. No packages, no account.
//   node examples/smallest/reader.mjs https://saltlantern.example/
import md from '../../tools/lib/serial-markdown.js';

async function get(address) {
  const r = await fetch(address);
  if (!r.ok) throw new Error(r.status === 410 ? 'The author took this novel down.' : `This link isn't answering right now (${r.status}).`);
  return r.text();
}

export async function open(link) {
  let at = link.replace(/^web\+openserial:/, '').split('#')[0];
  let text = await get(at);
  if (!text.trimStart().startsWith('{')) { // a web page: it says where the novel file is
    const tag = (text.match(/<link\b[^>]*>/gi) || []).find((t) => t.includes('application/vnd.openserial+json'));
    if (!tag) throw new Error('There is no novel at this link.');
    at = new URL(tag.match(/href\s*=\s*["']([^"']+)/i)[1].replace(/&amp;/g, '&'), at).href;
    text = await get(at);
  }
  const novel = JSON.parse(text);
  if (!/^1\./.test(novel.spec)) throw new Error('This novel needs a newer version of this app.');
  if (novel.gone) throw new Error('The author took this novel down.');
  if (!Array.isArray(novel.entries)) throw new Error('There is no novel at this link.');
  const from = (entries, base) => entries.map((e) => ({ ...e, base })); // links count from the file they're in
  let entries = from(novel.entries, at);
  for (const a of novel.archives || []) {
    const base = new URL(a.url, at).href;
    entries = [...entries, ...from(JSON.parse(await get(base)).entries, base)];
  }
  const chapters = entries.filter((e) => ['chapter', 'extra'].includes(e.type || 'chapter'))
    .sort((a, b) => a.number - b.number || Date.parse(a.published) - Date.parse(b.published));
  return { title: novel.title, address: at, chapters };
}

// Safe HTML for one chapter, or null when it's locked: anything but "free" counts as locked.
export async function read(entry) {
  if (entry.access !== 'free') return null;
  return md.render(md.parse(await get(new URL(entry.content, entry.base).href)));
}

if (process.argv[2]) {
  const novel = await open(process.argv[2]);
  console.log(`${novel.title}\n`);
  for (const c of novel.chapters) console.log(`${c.label || `Chapter ${c.number}`}: ${c.title}${c.access === 'free' ? '' : ' (locked)'}`);
  const first = novel.chapters.find((c) => c.access === 'free');
  if (first) console.log(`\n${await read(first)}`);
}
