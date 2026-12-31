#!/usr/bin/env node
'use strict';
// Open Serial validator.
//   node tools/validate.js <folder>          check every Open Serial file in a folder
//   node tools/validate.js <folder> --json   machine-readable output
// It never downloads anything. Absolute links are matched to local files when a local
// file's "self" address shows where it would be hosted; anything else is skipped.
const fs = require('fs');
const path = require('path');
const { validate, isSerialKind, KINDS } = require('./lib/schemas');
const rules = require('./lib/rules');
const { fieldProblems } = require('./lib/fields');
const { checkPictures } = require('./lib/picture-rules');
const { hash, verifySignatureFile } = require('./lib/integrity');
const { isRelativeLink } = require('./lib/serial-markdown');

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('.')) continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function validateFolder(root, { now } = {}) {
  const results = [];
  const report = (file, problems) => results.push({ file: path.relative(root, file).split(path.sep).join('/'), problems });
  const files = walk(root).filter((f) => f.endsWith('.json'));
  const docs = [];
  for (const file of files) {
    let data;
    try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
      report(file, [{ level: 'error', code: 'E_JSON', message: `Not valid JSON: ${e.message}` }]);
      continue;
    }
    if (!data || typeof data.kind !== 'string') continue; // not an Open Serial file (e.g. package.json)
    if (!KINDS.includes(data.kind) && !isSerialKind(data.kind)) {
      report(file, [{ level: 'warning', code: 'W_UNKNOWN_KIND', message: `Unknown kind "${data.kind}" (from a later version?); skipped` }]);
      continue;
    }
    docs.push({ file, data });
  }

  // Map hosted addresses to local folders, using each file's "self".
  const bases = [];
  for (const { file, data } of docs) if (data.self && !data.private) bases.push({ url: new URL('.', data.self).href, dir: path.dirname(file) });
  const localFile = (url, fromFile) => {
    if (!url) return null;
    for (const b of bases) if (url.startsWith(b.url)) return path.join(b.dir, decodeURIComponent(url.slice(b.url.length)));
    return null;
  };
  // A file's own base: its "self", or a made-up local base for files without one.
  const baseOf = (file, data) => (data.self && !data.private ? data.self : 'https://local.invalid/' + path.relative(root, file).split(path.sep).join('/'));
  const toLocal = (link, file, data) => {
    const url = rules.resolveUrl(link, baseOf(file, data));
    if (!url) return null;
    if (url.startsWith('https://local.invalid/')) return path.join(root, url.slice('https://local.invalid/'.length));
    return localFile(url, file);
  };
  const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
  const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };

  const novelsByUrl = new Map();
  const novelInfo = new Map();
  for (const { file, data } of docs) {
    const problems = [...validate(data).map((m) => ({ level: 'error', code: 'E_SCHEMA', message: m })), ...fieldProblems(data)];
    const valid = !problems.some((p) => p.level === 'error');
    if (isSerialKind(data.kind) && valid) {
      const archives = new Map();
      const texts = new Map();
      const lists = new Map(); // picture lists (drafts D10)
      const base = baseOf(file, data);
      const missingFiles = [];
      for (const a of data.archives || []) {
        const p = toLocal(a.url, file, data);
        const arch = p && readJson(p);
        if (arch) {
          archives.set(rules.resolveUrl(a.url, base), arch);
          if (a.hash && hash(fs.readFileSync(p)) !== a.hash) problems.push({ level: 'error', code: 'E_HASH_MISMATCH', message: `Archive ${a.url} does not match its hash` });
          const archProblems = validate(arch, 'archive');
          if (archProblems.length) problems.push(...archProblems.map((m) => ({ level: 'error', code: 'E_SCHEMA', message: `${a.url}: ${m}` })));
        }
      }
      const entryBases = [...data.entries.map((e) => [e, base])];
      for (const [url, arch] of archives) for (const e of arch.entries) entryBases.push([e, url]);
      const onDisk = (url) => url && (url.startsWith('https://local.invalid/') ? path.join(root, url.slice(22)) : localFile(url));
      const bytesAt = (url) => { const p = onDisk(url); return p && fs.existsSync(p) ? fs.readFileSync(p) : null; };
      for (const [e, b] of entryBases) {
        if (e.pictures) {
          const url = rules.resolveUrl(e.pictures.url, b);
          const p = onDisk(url);
          const list = p && readJson(p);
          if (p && !fs.existsSync(p)) missingFiles.push(e.pictures.url);
          // A list with mistakes in it is reported as a file of its own.
          else if (list && !validate(list, 'pictures').length) lists.set(url, { list, bytes: fs.readFileSync(p) });
        }
        if (!e.content) continue;
        const url = rules.resolveUrl(e.content, b);
        const p = onDisk(url);
        if (!p) continue;
        const text = readText(p);
        if (text === null) missingFiles.push(e.content);
        else texts.set(url, text);
        // Same-host pictures inside the chapter must exist next to it. (Off-host picture links are
        // already rejected by the text rules, so they aren't looked for as local files.)
        if (text) for (const m of text.matchAll(/^ {0,3}!\[[^\]]*\]\(([^()\s]+)\)/gm)) {
          if (!isRelativeLink(m[1])) continue;
          const ip = path.join(path.dirname(p), m[1]);
          if (!fs.existsSync(ip)) missingFiles.push(`${m[1]} (image in ${e.content})`);
        }
      }
      const res = rules.checkNovel(data, { archives, texts, now, requireArchives: false, signed: fs.existsSync(file + '.sig') });
      problems.push(...res.problems, ...checkPictures(data, { archives, texts, lists, bytesAt, base, signed: fs.existsSync(file + '.sig') }));
      for (const f of missingFiles) problems.push({ level: 'error', code: 'E_MISSING_FILE', message: `Linked file not found: ${f}` });
      if (data.glossary) {
        const g = readJson(toLocal(data.glossary, file, data) || '');
        if (g) problems.push(...rules.checkGlossary(g, res.ids, { novel: data, now }));
      }
      if (data.cover) {
        const c = toLocal(data.cover, file, data);
        if (c && !fs.existsSync(c)) problems.push({ level: 'error', code: 'E_MISSING_FILE', message: `Cover not found: ${data.cover}` });
      }
      novelInfo.set(file, { data, ids: res.ids });
      if (!data.private) novelsByUrl.set(data.self, data);
    }
    if (data.kind === 'library' && valid) problems.push(...rules.checkLibrary(data));
    if (data.kind === 'stats' && valid) problems.push(...rules.checkStats(data));
    if (data.kind === 'account-provider' && valid) problems.push(...rules.checkProvider(data));
    if (data.kind === 'site' && valid) problems.push(...rules.checkSite(data));
    if (data.kind === 'analytics' && valid) problems.push(...rules.checkAnalytics(data));
    report(file, problems);
  }

  // Cross-file checks: private copies vs public copies, author profiles vs novels.
  for (const [file, info] of novelInfo) {
    if (!info.data.private) continue;
    const pub = [...novelInfo.values()].find((x) => !x.data.private && x.data.self === info.data.public);
    if (pub) results.find((r) => r.file === path.relative(root, file).split(path.sep).join('/')).problems.push(...rules.checkPrivateCopy(pub.data, pub.ids, info.data, info.data.entries));
  }
  const verified = [];
  for (const { file, data } of docs) {
    if (data.kind !== 'author' || validate(data).length) continue;
    const res = rules.checkAuthorLinks(data, novelsByUrl);
    results.find((r) => r.file === path.relative(root, file).split(path.sep).join('/')).problems.push(...res.problems);
    verified.push(...res.verified.map((u) => ({ author: data.self, novel: u })));
  }

  // Signatures: <file>.sig next to a novel file, checked against the author profile's keys.
  const signed = [];
  const authors = new Map(docs.filter((d) => d.data.kind === 'author').map((d) => [d.data.self, d.data]));
  for (const [file, info] of novelInfo) {
    const sigPath = file + '.sig';
    if (!fs.existsSync(sigPath)) continue;
    const r = results.find((x) => x.file === path.relative(root, file).split(path.sep).join('/'));
    const sig = readJson(sigPath);
    const schemaErrors = sig ? validate(sig, 'signature') : ['not valid JSON'];
    if (schemaErrors.length) { r.problems.push({ level: 'error', code: 'E_SIGNATURE', message: `Signature file: ${schemaErrors.join('; ')}` }); continue; }
    const author = authors.get(sig.key.split('#')[0]);
    if (!author) { r.problems.push({ level: 'warning', code: 'W_SIGNATURE_UNCHECKED', message: `Signer profile ${sig.key} not found locally` }); continue; }
    if (!(info.data.authors || []).some((a) => a.profile === author.self)) r.problems.push({ level: 'error', code: 'E_SIGNATURE', message: 'Signed by a profile that is not one of the novel\'s authors' });
    if (!info.data.updated) r.problems.push({ level: 'error', code: 'E_SIGNED_NO_UPDATED', message: 'A signed novel file needs "updated", so apps can refuse older copies' });
    const res = verifySignatureFile(fs.readFileSync(file), sig, author);
    if (res.ok) signed.push({ novel: info.data.self, key: sig.key });
    else r.problems.push({ level: res.unknown ? 'warning' : 'error', code: res.unknown ? 'W_SIGNATURE_UNCHECKED' : 'E_SIGNATURE', message: res.reason });
  }
  return { results, verified, signed };
}

if (require.main === module) {
  const root = path.resolve(process.argv[2] || '.');
  if (process.argv.includes('--help') || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.log('Usage: node tools/validate.js <folder>   checks every Open Serial file in it (add --json for programs)\nFor a novel that is online: node tools/check-address.js https://…');
    process.exit(process.argv.includes('--help') ? 0 : 1);
  }
  const { results, verified, signed } = validateFolder(root, { now: new Date().toISOString() });
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ results, verified, signed }, null, 2));
  } else {
    let errors = 0;
    let warnings = 0;
    for (const r of results) {
      const e = r.problems.filter((p) => p.level === 'error');
      const w = r.problems.filter((p) => p.level === 'warning');
      errors += e.length;
      warnings += w.length;
      console.log(`${e.length ? 'FAIL' : 'PASS'}  ${r.file}${w.length ? `  (${w.length} warning${w.length > 1 ? 's' : ''})` : ''}`);
      for (const p of [...e, ...w]) console.log(`      ${p.level === 'error' ? 'x' : '!'} [${p.code}] ${p.message}`);
    }
    for (const v of verified) console.log(`VERIFIED  ${v.novel} belongs to ${v.author}`);
    for (const s of signed) console.log(`SIGNED    ${s.novel} by ${s.key}`);
    console.log(`\n${results.length} files, ${errors} errors, ${warnings} warnings`);
    process.exit(errors ? 1 : 0);
  }
}

module.exports = { validateFolder };
