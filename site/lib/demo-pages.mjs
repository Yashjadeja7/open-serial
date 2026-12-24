// Two real pages for the demo author, so nothing in the demo leads to a "404 not found":
//   unlock.html   where the demo's pay buttons lead. It says plainly that nothing is sold and has a way back.
//   contact.html  the author's one page for copyright questions and everything else.
// And a check that no address in the demo leads nowhere.
import fs from 'node:fs';
import path from 'node:path';
import { esc } from './markdown.mjs';

const page = (title, css, body) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="stylesheet" href="${css}">
</head>
<body>
${body}
</body>
</html>
`;

export function unlockPage(novel, { author }) {
  const day = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const locked = Object.fromEntries((novel.entries || []).filter((e) => e.access === 'locked').map((e) => [e.id, { title: e.title, free: e.free_on ? day(e.free_on) : '' }]));
  const offers = Object.fromEntries((novel.offers || []).map((o) => [o.id, o.title]));
  return page('This is where you’d pay', '../../assets/plain.css', `<h1>This is where you’d pay</h1>
<p><strong>It’s only a demo. Nothing is sold here, there is no card form, and no money moves.</strong></p>
<p id="what"><cite>${esc(novel.title)}</cite> is an example novel by ${esc(author)}, who is made up.</p>
<p>On a real author’s website this page belongs to the author. It shows the price, the fee, and how much of it the author gets. After paying you would go back to your app and the chapter would open.</p>
<p id="back"><a class="go" href="./">See the novel’s page</a></p>
<p class="muted">To see the whole thing work with a test card, a developer can <a href="https://github.com/Yashjadeja7/open-serial/blob/main/host/README.md">run the example shop</a>. More about <a href="../../guides/earning/">how money works</a>.</p>
<script>
const locked = ${JSON.stringify(locked).replace(/</g, '\\u003c')}, offers = ${JSON.stringify(offers).replace(/</g, '\\u003c')};
const ask = new URLSearchParams(location.search);
const el = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
const entry = locked[ask.get('entry')], offer = offers[ask.get('offer')];
if (entry) document.getElementById('what').append(' You asked for ', el('strong', entry.title), entry.free ? '. It opens for everyone, free, on ' + entry.free + '.' : '.');
else if (offer) document.getElementById('what').append(' You asked for ', el('strong', offer), '.');
const back = document.getElementById('back');
const put = (words, go) => { const b = Object.assign(el('a', words), { className: 'go', href: '#' }); b.onclick = (e) => { e.preventDefault(); go(); }; back.prepend(b); back.lastElementChild.className = ''; };
// Back to the app only if the app itself lists this address (spec/5-monetization.md 7.10); otherwise just a step back.
(async () => {
  const to = ask.get('return_to');
  try {
    if (!to) throw 0;
    const app = await (await fetch(ask.get('client_id'), { redirect: 'error' })).json();
    if (app.kind !== 'client' || !app.return_to.includes(to) || !/^https:|^http:\\/\\/localhost[:/]/.test(to)) throw 0;
    const url = new URL(to);
    url.searchParams.set('state', ask.get('state') || '');
    url.searchParams.set('error', 'cancelled');
    put('Go back to ' + app.name, () => location.assign(url));
  } catch { if (history.length > 1) put('Go back', () => history.back()); }
})();
</script>`);
}

export function contactPage(author) {
  return page(`Contact and rights: ${author}`, '../../assets/plain.css', `<h1>Contact and rights</h1>
<p>${esc(author)} is a made-up author who shows how Open Serial works. The people who run this website answer for her.</p>
<h2 id="rights">Copyright</h2>
<p><cite>The Cartographer’s Fox</cite> may be copied, translated and changed by anyone who names its author (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>).</p>
<p>If something on this demo site is yours and shouldn’t be here, <a href="https://github.com/Yashjadeja7/open-serial/issues/new?title=Copyright%20question%20about%20the%20demo">write to us</a>. Say which story, and where yours can be seen. That page is public, so leave out your address and phone number.</p>
<h2 id="letters">Letters, support and the readers’ club</h2>
<p><span id="support"></span><span id="club"></span>A real author’s newsletter, tip page and club would be linked from here. Rhea has none, because there is no Rhea.</p>
<p><a class="go" href="./">Back to ${esc(author)}</a></p>
<p class="muted">Writing your own? Here is <a href="../../guides/copyright/">what is yours, and what to do when someone copies it</a>.</p>`);
}

// Every address in the demo that belongs to the demo must be a file in it, and no made-up address may be left.
export function deadLinks(dir, base, { skip = [] } = {}) {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const bad = [];
  const unesc = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  for (const file of walk(dir)) {
    if (!/\.(html|json|md)$/.test(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(dir, file);
    const found = new Set();
    if (file.endsWith('.json')) {
      const look = (v) => { if (typeof v === 'string') for (const m of v.matchAll(/https?:\/\/[^\s)"'<>\]]+/g)) found.add(m[0]); else if (v && typeof v === 'object') Object.values(v).forEach(look); };
      look(JSON.parse(text));
    } else {
      for (const m of text.replace(/<script>[\s\S]*?<\/script>/g, '').matchAll(/(?:href|src)="([^"]+)"|\]\(([^)\s]+)\)/g)) found.add(unesc(m[1] || m[2]).replace(/^web\+openserial:/, ''));
    }
    for (const link of found) {
      let url;
      try { url = new URL(link, new URL(rel.split(path.sep).join('/'), base)); } catch { bad.push(`${rel}: "${link}" is not an address`); continue; }
      if (/\.example$/.test(url.hostname)) { bad.push(`${rel}: ${link} is a made-up address`); continue; }
      if (!url.href.startsWith(base) || skip.includes(url.href.split('#')[0])) continue;
      const at = path.join(dir, decodeURIComponent(url.pathname.slice(new URL(base).pathname.length)));
      const target = [at, path.join(at, 'index.html'), `${at}.html`].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (!target) bad.push(`${rel}: ${link} leads nowhere`);
      else if (url.hash.length > 1 && target.endsWith('.html') && !fs.readFileSync(target, 'utf8').includes(`id="${decodeURIComponent(url.hash.slice(1))}"`)) bad.push(`${rel}: ${link}: there is no ${url.hash} on that page`);
    }
  }
  return bad;
}
