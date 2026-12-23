// Goes through the finished site and lists every link, picture, script, style or anchor that leads nowhere.
import fs from 'node:fs';
import path from 'node:path';

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const unesc = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

export function checkLinks(out, site = '') {
  const errors = [];
  const ids = new Map();
  const idsOf = (file) => {
    if (!ids.has(file)) ids.set(file, new Set([...fs.readFileSync(file, 'utf8').matchAll(/\s(?:id|name)="([^"]+)"/g)].map((m) => unesc(m[1]))));
    return ids.get(file);
  };
  for (const file of walk(out).filter((f) => f.endsWith('.html'))) {
    const rel = path.relative(out, file).split(path.sep).join('/');
    const html = fs.readFileSync(file, 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, (m) => m.slice(0, m.indexOf('>') + 1));
    const seen = new Set();
    for (const m of html.matchAll(/<(?:a|link|img|script|source|iframe|form)\b[^>]*?\s(?:href|src|action)="([^"]*)"/g)) {
      let href = unesc(m[1]);
      if (site && href.startsWith(site)) href = `/${href.slice(site.length)}`; // our own full address
      else if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) {
        if (/^web\+openserial:/.test(href) && site && href.includes(site)) href = `/${href.slice(href.indexOf(site) + site.length)}`;
        else continue;
      } else if (href.startsWith('/')) { errors.push(`${rel}: "${href}" starts with / and would leave the site's folder`); continue; }
      if (seen.has(href)) continue;
      seen.add(href);
      const [where, anchor] = href.split('#');
      const clean = decodeURIComponent(where.split('?')[0]);
      let to = clean === '' ? file : clean.startsWith('/') ? path.join(out, clean) : path.join(path.dirname(file), clean);
      if (!to.startsWith(out)) { errors.push(`${rel}: "${href}" leaves the site`); continue; }
      if (fs.existsSync(to) && fs.statSync(to).isDirectory()) {
        if (clean !== '' && !clean.endsWith('/') && !/(^|\/)\.\.?$/.test(clean)) errors.push(`${rel}: "${href}" is a folder: end it with /`);
        to = path.join(to, 'index.html');
      } else if (!fs.existsSync(to) && fs.existsSync(`${to}.html`)) to += '.html';
      if (!fs.existsSync(to)) { errors.push(`${rel}: "${href}" leads nowhere`); continue; }
      if (anchor && to.endsWith('.html') && !idsOf(to).has(decodeURIComponent(anchor))) errors.push(`${rel}: "${href}": there is no #${decodeURIComponent(anchor)} on that page`);
    }
  }
  return errors;
}
