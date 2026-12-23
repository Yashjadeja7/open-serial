// The page "Check my novel". The checking itself is tools/check-address.js, unchanged (site/lib/check-bundle.mjs).
// Here: asking a website from inside a browser, and saying the answers in plain words.
const root = document.querySelector('script[data-root]')?.dataset.root || '../';
const form = document.getElementById('ask');
const answer = document.getElementById('answer');
const guide = `${root}guides/publish-from-your-site/`;
const el = (tag, text = '', more = {}) => Object.assign(document.createElement(tag), { textContent: text }, more);
const CAN_NOT_SEE = new Set(['W_NO_ETAG', 'W_NO_EXPOSE', 'W_NO_CORS_304']); // a browser hides these from a page

// fetch() as the checker expects it. A browser never says why it refused, so we ask again without wanting to
// read the answer: if that works, the site is there and only keeps web apps out.
function browserFetch(seen) {
  const waiting = new Map(); // answers already here, for an address we were sent on to
  return async (address, { headers = {}, signal } = {}) => {
    if (headers['If-None-Match'] || headers['If-Modified-Since']) return reply(304, address, new ArrayBuffer(0));
    let r = waiting.get(address);
    waiting.delete(address);
    if (!r) {
      try { r = await fetch(address, { signal, cache: 'no-store', credentials: 'omit' }); } catch (e) {
        if (signal?.aborted) throw Object.assign(new Error(), { name: 'TOO_SLOW' });
        const there = await fetch(address, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal }).then(() => true, () => false);
        throw Object.assign(new Error(), { name: there ? 'KEPT_OUT' : 'NOT_THERE' });
      }
      if (r.redirected) { waiting.set(r.url, r); return reply(302, address, new ArrayBuffer(0), { location: r.url }); }
    }
    const bytes = await r.arrayBuffer();
    seen.set(address, bytes);
    return reply(r.status, address, bytes, { 'content-type': r.headers.get('content-type'), etag: r.headers.get('etag') || 'x' });
  };
}
const reply = (status, url, bytes, more = {}) => ({
  status, url, arrayBuffer: async () => bytes,
  headers: new Headers(Object.entries({ 'access-control-allow-origin': '*', 'access-control-expose-headers': '*', ...more }).filter(([, v]) => v)),
});

// ---------- plain words ----------

const ordinal = (n) => `number ${n + 1}`;
function place(at) { // "/entries/3/title" -> 'entry number 4, "title"'
  const steps = at.split('/').filter(Boolean);
  if (!steps.length) return 'The novel file';
  if (/^\d+$/.test(steps[1] || '')) return `${{ entries: 'Chapter', archives: 'Archive', authors: 'Author', offers: 'Offer', volumes: 'Volume' }[steps[0]] || `"${steps[0]}",`} ${ordinal(+steps[1])}${steps.length > 2 ? `, "${steps.slice(2).join('.')}"` : ''}`;
  return `"${steps.join('.')}"`;
}
function plain(c, seen) {
  let m;
  if (c.code === 'E_UNREACHABLE' && (m = /^(.*) can't be reached at (\S+) \((\w+)\)$/.exec(c.message))) {
    if (m[3] === 'KEPT_OUT') return { text: `${m[1]} answers, but your website keeps reading apps out: ${m[2]}`, fix: 'Your website has to send one extra line with these files.', more: ['How to add it', `${guide}#let-apps-in`] };
    if (m[3] === 'TOO_SLOW') return { text: `${m[1]} took too long to answer: ${m[2]}`, fix: 'Try again in a minute.' };
    return { text: `Nothing answers at ${m[2]}`, fix: 'Look for a typing mistake. If the address opens in your browser, ask your web host whether it blocks other sites.' };
  }
  if (c.code === 'E_JSON') {
    for (const bytes of seen.values()) {
      const text = new TextDecoder().decode(bytes);
      if (!/^\s*[{[]/.test(text)) continue;
      try { JSON.parse(text); } catch (e) { return { text: 'The novel file has a mistake in its punctuation, so no app can read it.', fix: `${/[“”„]/.test(text) ? 'It has curly quotation marks (“ ”). They must be straight (").' : 'Usually a comma or a quotation mark is missing or left over.'} The browser says: ${e.message}` }; }
    }
  }
  if (c.code === 'E_SCHEMA' && (m = /^(?:(Archive [^:]+|Author profile): )?(\/\S*) (.+)$/.exec(c.message))) {
    const where = m[1] ? `${m[1]}, ${place(m[2]).replace(/^The novel file$/, 'at the top')}` : place(m[2]);
    const missing = /must have required property '(.+)'/.exec(m[3]);
    if (missing) return { text: `${where}: "${missing[1]}" is missing.` };
    if (/allowed values/.test(m[3])) return { text: `${where} must be one of: ${m[3].replace(/^.*?\[/, '').replace(/[\]"]/g, '').replace(/,/g, ', ')}.` };
    return { text: `${where} ${m[3].replace(/must match pattern.*/, 'isn’t written the way it has to be').replace('must match format "date-time"', 'must be a date and time, like 2026-11-01T18:00:00Z').replace('must match format "uri"', 'must be a web address')}.` };
  }
  const more = { E_NO_CORS: ['How to add it', `${guide}#let-apps-in`], E_PAGE_NO_LINK: ['Where it goes', `${guide}#tell-apps-where-to-look`], E_SELF: ['What to check', `${guide}#check-it`] }[c.code];
  return { text: c.message, fix: c.fix, more };
}

// ---------- the page ----------

function list(title, checks, kind, seen) {
  if (!checks.length) return [];
  const ul = el('ul', '', { className: `found ${kind}` });
  for (const c of checks) {
    const { text, fix, more } = plain(c, seen);
    const li = el('li');
    li.append(el('p', text));
    if (fix) li.append(el('p', fix, { className: 'fix' }));
    if (more) { const p = el('p', '', { className: 'fix' }); p.append(el('a', more[0], { href: more[1] })); li.append(p); }
    ul.append(li);
  }
  return title ? [el('h3', title), ul] : [ul];
}

async function check(address) {
  const typed = address.trim();
  if (!typed) { form.address.focus(); return; }
  const link = /^[a-z+]+:/i.test(typed) ? typed : `https://${typed}`;
  form.address.value = link;
  history.replaceState(null, '', `#${encodeURIComponent(link)}`);
  const button = form.querySelector('button');
  button.disabled = true;
  answer.replaceChildren(el('p', 'Reading your files…'));
  const seen = new Map();
  try {
    const { checkAddress } = await import(`${new URL(root, document.baseURI)}check/checker.js`);
    const r = await checkAddress(link, { fetch: browserFetch(seen) });
    const checks = r.checks.filter((c) => !CAN_NOT_SEE.has(c.code) && c.message !== 'Checking for news costs almost nothing');
    const of = (level) => checks.filter((c) => c.level === level);
    const errors = of('error');
    const parts = [el('h2', r.ok ? 'Reading apps can open this' : errors.length === 1 ? 'One thing to fix' : `${errors.length} things to fix`)];
    parts.push(...list('', errors, 'errors', seen), ...list('Could be better', of('warning'), 'warnings', seen), ...list('Works', of('ok'), 'fine', seen));
    if (r.ok) {
      const p = el('p');
      p.append(el('a', 'Open it in Serial Reader', { className: 'go', href: `${document.querySelector('.top nav a').href}#/open?link=${encodeURIComponent(link)}` }));
      parts.push(p);
    }
    answer.replaceChildren(...parts);
  } catch (e) {
    answer.replaceChildren(el('h2', 'The check itself broke'), el('p', `That is our mistake, not yours. (${e.message})`));
  }
  button.disabled = false;
  answer.focus({ preventScroll: true });
}

form.addEventListener('submit', (e) => { e.preventDefault(); check(form.address.value); });
if (location.hash.length > 1 && !document.getElementById(location.hash.slice(1))) { try { check(decodeURIComponent(location.hash.slice(1))); } catch { /* not an address */ } }
