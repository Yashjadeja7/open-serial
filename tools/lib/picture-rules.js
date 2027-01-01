'use strict';
// Checks for comics (a draft: spec/drafts.md D10). Kept apart from rules.js, which holds only the standard.
const { hash } = require('./integrity');
const { picturesOf } = require('./pictures');
const { homeOf } = require('./rules');

const LAYOUTS = ['strip', 'pages'];
const MAX_SIDE = 4096; // text 5.4
const MAX_BYTES = 2 * 1024 * 1024;
const problem = (level, code, message) => ({ level, code, message });
const resolve = (link, base) => { try { return new URL(link, base).href.split('#')[0]; } catch { return null; } };
const some = (names) => `${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`;

// texts: Map(address -> chapter text), archives: Map(address -> archive), lists: Map(address -> { list, bytes }),
// bytesAt(address): a picture's bytes, or null if it isn't at hand. base: the novel file's address.
function checkPictures(novel, { archives = new Map(), texts = new Map(), lists = new Map(), bytesAt = () => null, base = novel.self, signed = false } = {}) {
  const out = [];
  if (novel.layout !== undefined && !LAYOUTS.includes(novel.layout)) out.push(problem('warning', 'W_UNKNOWN_VALUE', `layout: "${novel.layout}" is not a known value, so apps show the novel as a text`));
  if (novel.page_direction !== undefined && !['ltr', 'rtl'].includes(novel.page_direction)) out.push(problem('warning', 'W_UNKNOWN_VALUE', `page_direction: "${novel.page_direction}" is not a known value, so apps turn the pages the way the text runs`));
  const all = novel.entries.map((e) => [e, base]);
  for (const [address, archive] of archives) for (const e of archive.entries) all.push([e, address]);

  for (const [e, from] of all) {
    const name = `Entry "${e.id}"`;
    const chapter = e.content && resolve(e.content, from);
    const text = chapter ? texts.get(chapter) : undefined;
    if (!e.pictures) {
      if (LAYOUTS.includes(novel.layout) && text && picturesOf(text, chapter).length) out.push(problem('warning', 'W_NO_PICTURE_LIST', `${name} has no "pictures", so the page jumps while its pictures load`));
      continue;
    }
    const address = resolve(e.pictures.url, from);
    if (homeOf(address) !== homeOf(chapter || from)) { out.push(problem('error', 'E_PICTURES_ORIGIN', `${name}: the picture list must be on the same host as the chapter`)); continue; }
    if (signed && !novel.private && !e.pictures.hash) out.push(problem('error', 'E_SIGNED_NO_HASH', `The seal doesn't cover the pictures of "${e.id}": "pictures" needs a hash`));
    const found = lists.get(address);
    if (!found) continue;
    if (e.pictures.hash && hash(found.bytes) !== e.pictures.hash) out.push(problem('error', 'E_HASH_MISMATCH', `${name}: the picture list does not match its hash (changed or corrupted copy)`));

    const items = found.list.items.map((item) => ({ ...item, address: resolve(item.url, address) }));
    const listed = new Set();
    for (const i of items) {
      if (listed.has(i.address)) out.push(problem('error', 'E_DUP_PICTURE', `${name}: the picture list has ${i.url} twice`));
      listed.add(i.address);
    }
    if (text !== undefined) {
      const lines = picturesOf(text, chapter);
      const used = new Set(lines.map((p) => p.address));
      const unlisted = [...used].filter((a) => !listed.has(a)).map((a) => a.split('/').pop());
      if (unlisted.length) out.push(problem('warning', 'W_PICTURE_UNLISTED', `${name}: ${some(unlisted)} isn't in the picture list, so its size is unknown and no seal covers it`));
      const unused = items.filter((i) => !used.has(i.address)).map((i) => i.url);
      if (unused.length) out.push(problem('warning', 'W_PICTURE_UNUSED', `${name}: the picture list has ${some(unused)}, but the chapter's text doesn't, so nobody sees it`));
    }

    let size = 0;
    for (const i of items) {
      const bytes = bytesAt(i.address);
      size += bytes ? bytes.length : NaN;
      if (bytes && i.hash && hash(bytes) !== i.hash) out.push(problem('error', 'E_HASH_MISMATCH', `${name}: picture ${i.url} does not match its hash (changed or corrupted copy)`));
      if (i.width > MAX_SIDE || i.height > MAX_SIDE || (bytes && bytes.length > MAX_BYTES)) out.push(problem('warning', 'W_PICTURE_SIZE', `${name}: ${i.url} is over ${MAX_SIDE} px or 2 MB, and some phones can't show it. ${novel.layout === 'pages' ? 'Make it smaller' : 'Cut it into slices'}`));
      if (i.page !== undefined && !['left', 'right', 'center'].includes(i.page)) out.push(problem('warning', 'W_UNKNOWN_VALUE', `${name}: page "${i.page}" of ${i.url} is not a known value, so apps work out its place`));
    }
    if (e.pictures.size !== undefined && !Number.isNaN(size) && size !== e.pictures.size) out.push(problem('warning', 'W_PICTURES_TOTAL', `${name}: its pictures are ${size} bytes together, not ${e.pictures.size}`));
    const bare = items.filter((i) => !i.hash).map((i) => i.url);
    if (signed && !novel.private && bare.length) out.push(problem('error', 'E_SIGNED_NO_HASH', `The seal doesn't cover ${some(bare)} of "${e.id}": each picture in the list needs a hash`));
    const silent = items.filter((i) => !i.transcript).length;
    if (LAYOUTS.includes(novel.layout) && silent) out.push(problem('warning', 'W_NO_TRANSCRIPT', `${name}: ${silent} of ${items.length} pictures have no transcript, so blind readers, search and translation miss what is said (an empty list means there is nothing to say)`));
  }
  return out;
}

module.exports = { checkPictures };
