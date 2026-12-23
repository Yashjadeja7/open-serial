#!/usr/bin/env node
'use strict';
// Is this novel really readable by reader apps? Checks a live address the way an app in a browser sees it.
//
//   node tools/check-address.js https://you.example/            a novel's page, novel.json or author.json
//   node tools/check-address.js https://you.example/ --all      every chapter (normally the first and the newest)
//   node tools/check-address.js https://you.example/ --json     for other tools
//
// tools/validate.js checks files in a folder. This one finds what only shows once they're online: the host
// doesn't let web apps in, sends the wrong kind of file, moved the file, or serves an older chapter than the
// one that was sealed. It downloads nothing but the novel's own public files, and changes nothing.
const { validate, isSerialKind } = require('./lib/schemas');
const { fieldProblems } = require('./lib/fields');
const { hash, verifySignatureFile } = require('./lib/integrity');
const rules = require('./lib/rules');
const md = require('./lib/serial-markdown');

const APP = 'https://reader-app.example'; // who a browser would say is asking
const MB = 1024 * 1024;
const CHAPTERS = 10;
const isLocal = (u) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(u).hostname);

async function checkAddress(link, { all = false, now = new Date().toISOString(), fetch: get = fetch, timeout = 15000 } = {}) {
  const checks = [];
  const say = (level, code, message, fix) => checks.push({ level, code, message, ...(fix ? { fix } : {}) });
  const good = (message) => say('ok', 'OK', message);
  const done = (more = {}) => ({ checks, ok: !checks.some((c) => c.level === 'error'), ...more });

  // One request, following redirects by hand because a browser needs permission at every step.
  async function load(address, what, { headers = {}, quiet = false } = {}) {
    let at = address;
    for (let hop = 0; hop <= 5; hop++) {
      if (!/^https:/.test(at) && !(/^http:/.test(at) && isLocal(at))) {
        say('error', 'E_HTTPS', `${what} is not at an https address: ${at}`, 'Turn on HTTPS at your host. Most do it for free.');
        return null;
      }
      let r;
      try {
        r = await get(at, { redirect: 'manual', headers: { Origin: APP, ...headers }, signal: AbortSignal.timeout(timeout) });
      } catch (err) {
        if (!quiet) say('error', 'E_UNREACHABLE', `${what} can't be reached at ${at} (${(err.cause && err.cause.code) || err.name})`);
        return null;
      }
      const allowed = ['*', APP].includes(r.headers.get('access-control-allow-origin'));
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const to = r.headers.get('location');
        if (!to) { say('error', 'E_UNREACHABLE', `${what} redirects without saying where`); return null; }
        if (!allowed && !quiet) say('error', 'E_NO_CORS', `${what} redirects from ${at}, and that step doesn't let web apps through`, 'Add the header Access-Control-Allow-Origin: * to redirects too, or use the final address.');
        await r.arrayBuffer().catch(() => {});
        at = new URL(to, at).href;
        continue;
      }
      const bytes = Buffer.from(await r.arrayBuffer());
      return { status: r.status, address: at, redirected: at !== address, headers: r.headers, bytes, allowed, type: (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), charset: /charset="?([^;"]+)/i.exec(r.headers.get('content-type') || '')?.[1]?.toLowerCase() };
    }
    say('error', 'E_UNREACHABLE', `${what} redirects more than 5 times`);
    return null;
  }
  function parse(bytes) { try { return JSON.parse(bytes.toString('utf8')); } catch { return null; } }
  // What every public file needs (core 13.1.1-13.1.2).
  function served(r, what, types) {
    if (!r) return false;
    if (r.status !== 200) {
      say('error', 'E_UNREACHABLE', `${what} answers ${r.status} at ${r.address}`, r.status === 404 ? 'Was it uploaded? Capital letters in file names matter on most hosts.' : undefined);
      return false;
    }
    if (!r.allowed) say('error', 'E_NO_CORS', `${what} can't be opened by reader apps that run in a browser`, 'Send the header Access-Control-Allow-Origin: * with every file (core 13.1.1).');
    if (types && !types.includes(r.type)) say('warning', 'W_TYPE', `${what} is sent as "${r.type || 'nothing'}", not "${types[0]}"`, `Set the content type to ${types[0]}; charset=utf-8.`);
    else if (types && r.charset && r.charset !== 'utf-8') say('warning', 'W_TYPE', `${what} is sent as ${r.charset}, so letters like é may break`, 'Set charset=utf-8.');
    return true;
  }

  // ---------- find the novel file, from whatever link we were given ----------

  let address;
  try { address = new URL(link.replace(/^web\+openserial:/, '')); address.hash = ''; address = address.href; } catch { say('error', 'E_ADDRESS', `"${link}" is not a web address`); return done(); }
  let file = await load(address, 'This address');
  if (!file) return done();
  let data = file.status === 200 ? parse(file.bytes) : null;
  if (!data && file.status === 200 && !/^\s*[{[]/.test(file.bytes.toString('utf8').replace(/^\ufeff/, ''))) { // a web page
    const tag = (file.bytes.toString('utf8').match(/<link\b[^>]*>/gi) || []).find((t) => t.includes('application/vnd.openserial+json'));
    const href = tag && /href\s*=\s*["']([^"']+)/i.exec(tag);
    if (!href) { say('error', 'E_PAGE_NO_LINK', 'This page doesn\'t say where the novel file is, so apps given this link find nothing', 'Put <link rel="alternate" type="application/vnd.openserial+json" href="novel.json"> in the page\'s <head> (core 12.1).'); return done(); }
    if (!file.allowed) say('error', 'E_NO_CORS', 'Apps that run in a browser can\'t open this page to look for the novel', 'Send the header Access-Control-Allow-Origin: * with the page too.');
    good('The page leads to the novel');
    address = new URL(href[1].replace(/&amp;/g, '&'), file.address).href;
    file = await load(address, 'The novel file');
    data = file && file.status === 200 ? parse(file.bytes) : null;
  }
  if (!served(file, 'The novel file', ['application/json', 'application/vnd.openserial+json'])) return done();
  if (!data || typeof data !== 'object') { say('error', 'E_JSON', 'The novel file is not valid JSON, so no app can read it'); return done(); }

  if (data.kind === 'author') {
    for (const m of validate(data)) say('error', 'E_SCHEMA', m);
    for (const p of fieldProblems(data)) say(p.level, p.code, p.message);
    if (data.self !== file.address) say('error', 'E_SELF', `The profile says its address is ${data.self}, but it was found at ${file.address}`, 'Make "self" the address people really reach.');
    if (!checks.some((c) => c.level === 'error')) good(`Author profile of ${data.name}, with ${data.novels.length} novel${data.novels.length === 1 ? '' : 's'}. Check each novel's address too`);
    return done({ kind: 'author', address: file.address, title: data.name });
  }
  if (!isSerialKind(data.kind)) { say('error', 'E_NOT_NOVEL', `This is a "${data.kind}" file, not a novel`); return done(); }
  const errors = validate(data);
  for (const m of errors) say('error', 'E_SCHEMA', m);
  for (const p of fieldProblems(data)) say(p.level, p.code, p.message);
  if (errors.length) return done({ kind: 'novel', address: file.address, title: data.title });
  if (data.private) { say('error', 'E_PRIVATE', 'This is a reader\'s personal link. It works like a password: check the novel\'s public address instead'); return done(); }
  if (data.self !== file.address) say('error', 'E_SELF', `The file says its address is ${data.self}, but it was found at ${file.address}`, 'Make "self" the address people really reach. If you moved, see core 13.2.');
  else good(`"${data.title}" opens at its own address`);
  if (data.gone) { good('It says it was taken down, and apps will show that'); return done({ kind: 'novel', address: file.address, title: data.title }); }
  if (file.bytes.length > MB) say('warning', 'W_MAIN_TOO_BIG', `The novel file is ${(file.bytes.length / MB).toFixed(1)} MB, and every app downloads it to look for news`, 'Move older chapters into archives (core §5).');

  // ---------- "has it changed?" (core 12.3.1a) ----------

  const etag = file.headers.get('etag');
  const modified = file.headers.get('last-modified');
  if (!etag && !modified) say('warning', 'W_NO_ETAG', 'The host sends no ETag or Last-Modified, so apps download the whole file at every check');
  else {
    const again = await load(file.address, 'The novel file', { headers: etag ? { 'If-None-Match': etag } : { 'If-Modified-Since': modified }, quiet: true });
    if (again && again.status === 304) {
      if (again.allowed) good('Checking for news costs almost nothing');
      else say('warning', 'W_NO_CORS_304', 'When nothing has changed, the answer (304) leaves out Access-Control-Allow-Origin, and some browsers then block it', 'Send it with every answer, not only with 200.');
    } else say('warning', 'W_NO_ETAG', 'The host doesn\'t answer "nothing changed" (304), so apps download the whole file at every check');
  }
  const exposed = (file.headers.get('access-control-expose-headers') || '').toLowerCase();
  if (exposed !== '*' && !exposed.includes('retry-after')) say('warning', 'W_NO_EXPOSE', 'Web apps can\'t see Retry-After, so they can\'t tell how long to wait when your host is busy', 'Send Access-Control-Expose-Headers: ETag, Last-Modified, Retry-After (core 13.1.1).');

  // ---------- archives and chapters, with their fingerprints ----------

  const archives = new Map();
  for (const a of data.archives || []) {
    const url = rules.resolveUrl(a.url, file.address);
    const r = await load(url, `Archive ${a.url}`);
    if (!served(r, `Archive ${a.url}`, ['application/json', 'application/vnd.openserial+json'])) continue;
    if (a.hash && hash(r.bytes) !== a.hash) say('error', 'E_HASH_MISMATCH', `Archive ${a.url} isn't the one the novel file describes`, 'Upload the novel file and its archives together, or seal the novel again.');
    const d = parse(r.bytes);
    const bad = d ? validate(d, 'archive') : ['not valid JSON'];
    if (bad.length) say('error', 'E_SCHEMA', `Archive ${a.url}: ${bad[0]}`);
    else archives.set(url, d);
  }
  const entries = [...[...archives].flatMap(([base, d]) => d.entries.map((e) => ({ e, base }))), ...data.entries.map((e) => ({ e, base: file.address }))]
    .filter(({ e }) => e.content).sort((x, y) => Date.parse(x.e.published) - Date.parse(y.e.published));
  const chosen = all || entries.length <= CHAPTERS ? entries : [entries[0], ...entries.slice(1 - CHAPTERS)];
  const texts = new Map();
  const pictures = new Set();
  let fine = 0;
  for (const { e, base } of chosen) {
    const url = rules.resolveUrl(e.content, base);
    const before = checks.length;
    const r = await load(url, `"${e.title}"`);
    if (served(r, `"${e.title}"`, ['text/markdown', 'text/plain'])) {
      const text = r.bytes.toString('utf8');
      if (/^\s*<(!doctype|html)/i.test(text)) say('error', 'E_NOT_TEXT', `"${e.title}" is a web page, not a chapter`, 'Some hosts answer every missing file with a page. Check the file name.');
      else if (e.content_hash && hash(r.bytes) !== e.content_hash) say('error', 'E_HASH_MISMATCH', `"${e.title}" isn't the text the novel file describes, so apps that check will refuse it`, 'Seal the novel again after the last edit, and upload everything. Some hosts and editors also change line endings.');
      else { texts.set(url, text); for (const m of text.matchAll(/^ {0,3}!\[[^\]]*\]\(([^()\s]+)\)/gm)) if (md.isRelativeLink(m[1])) pictures.add(rules.resolveUrl(m[1], url)); }
    }
    if (checks.length === before) fine++;
  }
  if (fine) good(`${fine} of ${entries.length} open chapters checked${chosen.length < entries.length ? ' (use --all for the rest)' : ''}: the text is there and unchanged`);
  for (const p of rules.checkNovel(data, { archives, texts, now }).problems) if (p.code !== 'E_HASH_MISMATCH') say(p.level, p.code, p.message);

  if (data.cover) pictures.add(rules.resolveUrl(data.cover, file.address));
  for (const url of [...pictures].slice(0, all ? undefined : CHAPTERS)) {
    const r = await load(url, `Picture ${url}`);
    if (r && r.status !== 200) say('error', 'E_MISSING_FILE', `Picture not found: ${url}`);
    else if (r && !r.type.startsWith('image/')) say('warning', 'W_TYPE', `Picture ${url} is sent as "${r.type}"`);
  }

  // ---------- who published it (core 8.2) and the seal (permanence §4) ----------

  const profileUrl = ((data.authors || []).find((a) => a.profile) || {}).profile;
  let author = null;
  if (profileUrl) {
    const r = await load(profileUrl, 'The author profile');
    if (served(r, 'The author profile', ['application/json', 'application/vnd.openserial+json'])) {
      author = parse(r.bytes);
      const bad = author ? validate(author, 'author') : ['not valid JSON'];
      if (bad.length) { say('error', 'E_SCHEMA', `Author profile: ${bad[0]}`); author = null; }
      else if (author.novels.includes(data.self)) good(`The novel and ${author.name}'s profile point at each other`);
      else say('warning', 'W_NOT_LISTED', `${author.name}'s profile doesn't list this novel, so apps won't show who it's by`, 'Add this address to "novels" in author.json.');
    }
  }
  let sealed = false;
  const s = await load(`${file.address}.sig`, 'The seal', { quiet: !data.signature });
  const sig = s && s.status === 200 ? parse(s.bytes) : null;
  if (!sig || validate(sig, 'signature').length) {
    if (data.signature) say('error', 'E_SIGNATURE', 'The novel says it has a seal, but there is none next to it', 'Upload novel.json.sig together with novel.json.');
  } else if (!author) say('warning', 'W_SIGNATURE_UNCHECKED', 'There is a seal, but without the author profile nobody can check it');
  else {
    if (!s.allowed) say('error', 'E_NO_CORS', 'The seal can\'t be opened by reader apps that run in a browser', 'Send Access-Control-Allow-Origin: * with it too.');
    const res = verifySignatureFile(file.bytes, sig, author);
    if (res.ok && data.updated) { sealed = !checks.some((c) => c.level === 'error'); good('The seal fits: apps that remember it will notice any change'); }
    else say(res.unknown ? 'warning' : 'error', res.unknown ? 'W_SIGNATURE_UNCHECKED' : 'E_SIGNATURE', res.ok ? 'A sealed novel file needs "updated"' : `The seal doesn't fit: ${res.reason}`, 'Upload novel.json and novel.json.sig together, straight after sealing.');
  }
  return done({ kind: 'novel', address: file.address, title: data.title, level: checks.some((c) => c.level === 'error') ? null : sealed ? 'Sealed' : 'Files' });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const link = args.find((a) => !a.startsWith('--'));
  if (!link) { console.log('Usage: node tools/check-address.js https://you.example/ [--all] [--json]'); process.exit(2); }
  checkAddress(link, { all: args.includes('--all') }).then((r) => {
    if (args.includes('--json')) console.log(JSON.stringify(r, null, 2));
    else {
      const mark = { ok: 'ok', warning: '! ', error: 'x ' };
      for (const c of r.checks) console.log(`${mark[c.level]}  ${c.message}${c.level === 'ok' ? '' : `  [${c.code}]`}${c.fix ? `\n      ${c.fix}` : ''}`);
      const n = (l) => r.checks.filter((c) => c.level === l).length;
      console.log(r.ok ? `\nReader apps can open this.${r.level ? ` Level: ${r.level}.` : ''}${n('warning') ? ` ${n('warning')} thing${n('warning') > 1 ? 's' : ''} to improve.` : ''}` : `\n${n('error')} problem${n('error') > 1 ? 's' : ''} to fix before reader apps can open this properly.`);
    }
    process.exit(r.ok ? 0 : 1);
  });
}

module.exports = { checkAddress };
