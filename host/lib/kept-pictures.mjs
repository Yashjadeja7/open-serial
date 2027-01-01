// Pictures of locked chapters that somebody bought. When the author deletes a chapter, its pictures leave the private
// folder on the next publish. A buyer keeps the chapter (monetization 6.9), and in a comic the pictures are the chapter,
// so the host has its own copy of them, next to its records:
//
//   <data>/pictures/<novel key>/<entry id>/<hash of the address in the text>.<ext>
//
// Copying goes on behind the scenes, one chapter after the other: a bundle can be hundreds of chapters, and nobody
// should wait for that. If the host stops halfway, it goes on when the buyer next opens their link. Files that are
// already there are skipped.
//
// Only for a host that keeps its records in files. With Redis there is no disk to put them on, so pictures open for as
// long as the private folder has them.
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from './secure.mjs';
import { resolveInside } from './static.mjs';

export class KeptPictures {
  constructor(dir) {
    this.dir = dir ? path.resolve(dir) : null;
    this.done = new Map(); // "<novel key>/<entry id>" -> what this process has already copied
    this.queue = Promise.resolve();
  }

  folder(nk, entryId) {
    return path.join(this.dir, nk, entryId);
  }

  nameOf(url) {
    const ext = path.extname(url).toLowerCase();
    return sha256(url).slice(0, 32) + (/^\.[a-z0-9]{1,5}$/.test(ext) ? ext : '');
  }

  // Copies what a chapter shows. `version` changes whenever its text or its pictures do.
  keep(nk, entryId, { from, urls, version }) {
    const key = `${nk}/${entryId}`;
    if (!this.dir || !from || this.done.get(key) === version) return;
    if (this.done.size > 50000) this.done.clear();
    this.done.set(key, version);
    this.queue = this.queue
      .then(() => this.copy(this.folder(nk, entryId), from, urls))
      .then((all) => all, (e) => {
        process.stderr.write(`The pictures of a sold chapter (${entryId}) couldn't be kept: ${e.message}\n`);
        return false;
      })
      .then((all) => {
        if (!all && this.done.get(key) === version) this.done.delete(key); // tried again when a buyer next comes
      });
  }

  async copy(folder, from, urls) {
    if (!urls.size) return true;
    await fsp.mkdir(folder, { recursive: true, mode: 0o700 });
    let all = true;
    for (const url of urls) {
      const found = resolveInside(from, '/' + url);
      if (!found || found.missing) { // still being copied by the author, or never there
        all = false;
        continue;
      }
      const st = await fsp.stat(found.file);
      const to = path.join(folder, this.nameOf(url));
      const has = await fsp.stat(to).catch(() => null);
      if (has && has.size === st.size && Math.abs(has.mtimeMs - st.mtimeMs) < 2) continue;
      // Under another name first, so a crash never leaves half a picture.
      const part = `${to}.part`;
      await fsp.copyFile(found.file, part, fs.constants.COPYFILE_FICLONE);
      await fsp.utimes(part, st.atime, st.mtime);
      await fsp.rename(part, to);
    }
    if (all) { // the author changed the chapter: what it no longer shows can go
      const wanted = new Set([...urls].map((u) => this.nameOf(u)));
      for (const name of await fsp.readdir(folder)) if (!wanted.has(name)) await fsp.rm(path.join(folder, name), { force: true });
    }
    return all;
  }

  // The kept file for a picture in a chapter's text, or null.
  find(nk, entryId, url) {
    if (!this.dir) return null;
    const file = path.join(this.folder(nk, entryId), this.nameOf(url));
    return fs.existsSync(file) ? file : null;
  }

  // Resolves once everything asked for so far is copied.
  idle() {
    return this.queue;
  }
}
