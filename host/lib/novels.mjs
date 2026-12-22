// The public novels on a site, read from the author's export folder, plus where their locked
// chapter text lives (a private folder that is never served publicly).
//
// A novel is identified by the path of its novel file on the site ("/novel.json", "/lamp/novel.json")
// and by its public address (its `self`). Files are re-read only when they change on disk.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveInside } from './static.mjs';

import md from '../../tools/lib/serial-markdown.js';

const ID = /^[A-Za-z0-9._-]{1,64}$/;
export const isId = (s) => typeof s === 'string' && ID.test(s) && s !== '.' && s !== '..';

function readJsonCached(cache, file) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    cache.delete(file);
    return null;
  }
  const key = `${st.ino}:${st.size}:${st.mtimeMs}`;
  const known = cache.get(file);
  if (known && known.key === key) return known.value;
  let value = null;
  try {
    value = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    value = null;
  }
  cache.set(file, { key, value });
  return value;
}

export class Catalog {
  constructor(site) {
    this.site = site;
    this.cache = new Map();
    this.texts = new Map();
  }

  // The novel whose novel file is at `novelPath` on this site, with every entry (main file and
  // archives). Returns null if there is no novel there.
  novelAt(novelPath) {
    if (!/^\/(?:[^/]+\/)*novel\.json$/.test(novelPath)) return null;
    const found = resolveInside(this.site.public, novelPath);
    if (!found || found.missing) return null;
    const data = readJsonCached(this.cache, found.file);
    if (!data || !['novel', 'book', 'articles', 'documents'].includes(data.kind) || data.private === true || !Array.isArray(data.entries)) return null;
    const self = this.site.origin + novelPath;
    const entries = [];
    const seen = new Set();
    const add = (e) => {
      if (e && isId(e.id) && !seen.has(e.id)) {
        seen.add(e.id);
        entries.push(e);
      }
    };
    data.entries.forEach(add);
    for (const a of data.archives || []) {
      let url;
      try {
        url = new URL(a.url, self);
      } catch {
        continue;
      }
      if (url.origin !== this.site.origin) continue;
      const af = resolveInside(this.site.public, url.pathname);
      const archive = af && !af.missing ? readJsonCached(this.cache, af.file) : null;
      if (archive && archive.kind === 'archive' && Array.isArray(archive.entries)) archive.entries.forEach(add);
    }
    const settings = this.site.settingsFor ? this.site.settingsFor(novelPath) : this.site.novels[novelPath] || {};
    return {
      path: novelPath,
      self,
      declaredSelf: data.self,
      dir: novelPath.replace(/novel\.json$/, ''),
      data,
      entries,
      byId: new Map(entries.map((e) => [e.id, e])),
      settings,
      authorName: (data.authors || []).find((a) => !a.role || a.role === 'author')?.name || (data.authors || [])[0]?.name || 'the author',
    };
  }

  // The novel with this public address, if it is on this site.
  novelBySelf(address) {
    let u;
    try {
      u = new URL(address);
    } catch {
      return null;
    }
    if (u.origin !== this.site.origin || u.search || u.hash) return null;
    return this.novelAt(u.pathname);
  }

  // Author-wide offers (monetization 2.4) that apply to this novel: from an author profile on this
  // same site that the novel is verified to (both point at each other, core 8.2).
  authorOffers(novel) {
    const out = [];
    for (const a of novel.data.authors || []) {
      if (!a.profile) continue;
      let u;
      try {
        u = new URL(a.profile);
      } catch {
        continue;
      }
      if (u.origin !== this.site.origin) continue;
      const f = resolveInside(this.site.public, u.pathname);
      const prof = f && !f.missing ? readJsonCached(this.cache, f.file) : null;
      if (!prof || prof.kind !== 'author' || prof.self !== a.profile || !(prof.novels || []).includes(novel.self)) continue;
      for (const o of prof.offers || []) if (o && isId(o.id) && !o.entries && !o.volume) out.push({ ...o, author: prof.self });
    }
    return out;
  }

  // Every novel on this site that a profile is verified to (for author-wide memberships).
  novelPathsFor(profile) {
    const f = resolveInside(this.site.public, new URL(profile).pathname);
    const prof = f && !f.missing ? readJsonCached(this.cache, f.file) : null;
    if (!prof) return [];
    return (prof.novels || []).map((n) => this.novelBySelf(n)).filter((n) => n && (n.data.authors || []).some((a) => a.profile === profile));
  }

  // The text of a locked entry, from the novel's private folder (`locked` in the configuration,
  // for example the author app's workspace/novels/<slug>/texts/). Files are named <entry id>.md.
  lockedText(novel, entryId) {
    const t = this.lockedTextInfo(novel, entryId);
    return t ? t.text : null;
  }

  // The same, with a fingerprint of the text: { text, hash }. Re-read only when the file changes.
  lockedTextInfo(novel, entryId) {
    const dir = novel.settings.locked;
    if (!dir || !isId(entryId)) return null;
    const file = path.join(dir, `${entryId}.md`);
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      this.texts.delete(file);
      return null;
    }
    const key = `${st.ino}:${st.size}:${st.mtimeMs}`;
    const known = this.texts.get(file);
    if (known && known.key === key) return known.value;
    let value = null;
    try {
      const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      value = { text, hash: crypto.createHash('sha256').update(text).digest('base64url') };
    } catch {
      value = null;
    }
    if (this.texts.size > 2000) this.texts.clear();
    this.texts.set(file, { key, value });
    return value;
  }

  hasLockedText(novel, entryId) {
    const dir = novel.settings.locked;
    return Boolean(dir && isId(entryId) && fs.existsSync(path.join(dir, `${entryId}.md`)));
  }

  // Pictures a chapter text uses ("images/map.png"), for serving them to readers who can open it (text 5.6).
  static picturesIn(text) {
    const out = new Set();
    for (const block of md.parse(text || '')) if (block.type === 'image' && md.isRelativeLink(block.src)) out.add(block.src.replace(/^\.\//, ''));
    return out;
  }

  // A paid audio file for an entry: <audio folder>/<entry id>.<mp3|m4a|ogg|opus>.
  lockedAudio(novel, entryId) {
    const dir = novel.settings.audio;
    if (!dir || !isId(entryId)) return null;
    for (const ext of ['.mp3', '.m4a', '.ogg', '.opus']) {
      const f = path.join(dir, entryId + ext);
      if (fs.existsSync(f)) return { file: f, name: entryId + ext };
    }
    return null;
  }
}
