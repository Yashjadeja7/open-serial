// The frame around every page: head, header, side menu, footer. Plain HTML, no scripts needed to read it.
import { esc } from './markdown.mjs';

export const ICON = '<svg class="mark" viewBox="0 0 64 64" width="28" height="28" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#111"/><path d="M15 20h34" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="M15 32h34" stroke="#ffe02e" stroke-width="9" stroke-linecap="round"/><path d="M15 44h20" stroke="#fff" stroke-width="5" stroke-linecap="round"/></svg>';
const LENS = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>';

export function shell({ config, url, title, description, body, active = '', bodyClass = '', head = '' }) {
  const up = '../'.repeat(url.split('/').filter(Boolean).length) || './';
  const nav = [['spec', 'Spec', `${up}spec/`], ['guides', 'Guides', `${up}guides/`]];
  const full = title === 'Open Serial' ? title : `${title} | Open Serial`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description || '')}">
<meta name="color-scheme" content="light dark">
<link rel="canonical" href="${esc(config.site + url)}">
<meta property="og:site_name" content="Open Serial">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description || '')}">
<meta property="og:image" content="${esc(config.site)}assets/share.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${up}assets/icon.svg" type="image/svg+xml">
<link rel="preload" href="${up}assets/fonts/figtree.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${up}assets/site.css">
<script src="${up}assets/site.js" data-root="${up}" defer></script>
${head}</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
<a class="skip" href="#main">Skip to the text</a>
<header class="top">
<a class="brand" href="${up}" aria-label="Open Serial, home">${ICON}<span>Open Serial</span></a>
<nav aria-label="Main">
<a href="${esc(config.reader)}">Read</a>
<a href="${esc(config.desk)}">Write</a>
${nav.map(([id, label, href]) => `<a href="${href}"${active === id ? ' aria-current="true"' : ''}>${label}</a>`).join('\n')}
</nav>
<button type="button" class="find needs-js" data-search>${LENS}<span>Search</span><kbd>/</kbd></button>
</header>
${body}
<footer class="foot">
<div>
<p><strong>Open Serial</strong> is free to use and free to build on. The spec is under CC BY 4.0, the code under Apache 2.0. Your stories stay yours.</p>
<ul>
<li><a href="${up}guides/status/">What works today</a></li>
<li><a href="${up}check/">Check my novel</a></li>
<li><a href="${up}guides/faq/">Questions</a></li>
<li><a href="${esc(config.github)}">Code of the standard</a></li>
<li><a href="${esc(config.readerCode)}">Code of Serial Reader</a></li>
<li><a href="${esc(config.deskCode)}">Code of the writing desk</a></li>
<li><a href="${esc(config.github)}/issues">Report a mistake</a></li>
</ul>
</div>
</footer>
</body>
</html>
`;
}

// Menu for one page: every page of its group, with the sections of the open page under it.
export function menu({ groups, page, sections, up }) {
  const inner = sections.length ? `<ol class="sections">${sections.map((s) => `<li><a href="#${esc(s.id)}">${s.number ? `<span class="n">${s.number}</span>` : ''}${esc(s.text)}</a></li>`).join('')}</ol>` : '';
  return groups.map((g) => `${g.title ? `<p class="menu-title">${esc(g.title)}</p>` : ''}<ul>${g.pages.map((p) => {
    const here = p.url === page.url;
    return `<li${here ? ' class="here"' : ''}><a href="${up}${p.url}"${here ? ' aria-current="page"' : ''}>${p.number ? `<span class="n">${p.number}</span>` : ''}${esc(p.short || p.title)}</a>${here ? inner : ''}</li>`;
  }).join('')}</ul>`).join('\n');
}

export function docBody({ side, crumbs, title, lead, tools = '', html, prev, next, source, words = '', kind = '' }) {
  const step = (p, label, cls) => (p ? `<a class="${cls}" href="${p.href}" rel="${cls}"><span>${label}</span>${esc(p.title)}</a>` : '<span></span>');
  return `<div class="doc">
<nav class="side" aria-label="Pages and contents">${side}</nav>
<main id="main" tabindex="-1">
<details class="side-phone"><summary>Contents</summary><nav aria-label="Contents">${side}</nav></details>
<article class="prose${kind ? ` ${kind}` : ''}">
${crumbs ? `<p class="crumbs">${crumbs}</p>` : ''}
<h1>${title}</h1>
${lead ? `<p class="lead">${lead}</p>` : ''}
${tools}
${html}
</article>
<nav class="steps-nav" aria-label="Previous and next">${step(prev, 'Previous', 'prev')}${step(next, 'Next', 'next')}</nav>
${source ? `<p class="source">Made from <a href="${esc(source.href)}">${esc(source.file)}</a>. Something wrong or unclear? <a href="${esc(source.issue)}">Tell us</a>.</p>` : ''}
</main>
</div>
${words}`;
}
