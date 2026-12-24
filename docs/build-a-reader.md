# Build a reader in one page of code

By the end of this page you have a reading app that opens any free novel in the standard, from any link. It is one HTML file. You need a text editor and a browser: no account, no key, no packages.

**[Try the finished app](https://yashjadeja7.github.io/open-serial/mini-reader/)** first, if you like. It is exactly the code below.

## 1. Two files

Make a folder, and put two files in it:

- `index.html`: the app, [below](#2-the-app).
- [`serial-markdown.js`](https://yashjadeja7.github.io/open-serial/mini-reader/serial-markdown.js): the reference parser for chapter text. It turns a chapter into safe HTML and needs nothing else. Right-click and save it.

Then start any small web server in that folder, because browsers don't load scripts from a file on disk:

```sh
npx serve          # with Node.js
python3 -m http.server   # or with Python
```

## 2. The app

```html mini-reader
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mini reader</title>
<style>
  body { max-width: 38rem; margin: 2rem auto; padding: 0 1rem; font: 1.1rem/1.7 Georgia, serif; color-scheme: light dark; }
  input, button { font: inherit; padding: .3rem .6rem; max-width: 100%; box-sizing: border-box; } li { margin: .5rem 0; } img { max-width: 100%; }
</style>
<form><label>Link to a novel<br><input name="link" size="40"></label> <button>Open</button></form>
<main aria-live="polite"></main>
<script type="module">
import { parse, render } from './serial-markdown.js';
const page = document.querySelector('main');
const el = (tag, text, more) => Object.assign(document.createElement(tag), { textContent: text }, more);

async function get(address) {
  const answer = await fetch(address);
  if (answer.status === 410) throw new Error('The author took this novel down.');
  if (!answer.ok) throw new Error(`This address doesn’t answer right now (${answer.status}).`);
  return { at: answer.url || address, text: await answer.text() };
}

// Any link leads to a file: directly, or through a web page that says where the file is.
async function load(link) {
  const given = link.trim().replace(/^web\+openserial:/, '').split('#')[0];
  const address = /^https?%3a/i.test(given) ? decodeURIComponent(given) : given; // some browsers pass links on encoded
  if (new URL(address).searchParams.has('gift')) throw new Error('This is a gift: a chapter somebody bought for you. This small app can’t redeem it, so open the link in your browser.');
  let { at, text } = await get(address);
  if (!text.trimStart().startsWith('{')) {
    const tag = new DOMParser().parseFromString(text, 'text/html').querySelector('link[type="application/vnd.openserial+json"]');
    if (!tag) throw new Error('There is no novel at this link.');
    ({ at, text } = await get(new URL(tag.getAttribute('href'), at).href));
  }
  const file = JSON.parse(text);
  if (!/^1\./.test(file.spec)) throw new Error('This novel needs a newer version of this app.');
  if (file.gone) throw new Error('The author took this novel down.');
  return { at, file };
}

async function showNovel(link) {
  const { at, file } = await load(link);
  if (file.private) {
    alert('This is your personal link to chapters you bought. This small app can’t use it, so here is the public novel. Keep the link safe: it works like a password.');
    return showNovel(file.public);
  }
  if (file.kind === 'library') throw new Error('This is a Library from another app. This small app can’t keep one.');
  if (file.kind === 'author') {
    const novels = file.novels.map((n) => { const li = el('li'); li.append(el('button', n, { onclick: () => run(showNovel, n) })); return li; });
    return page.replaceChildren(el('h1', file.name), ...novels);
  }
  if (!['all', 'teen', 'mature'].includes(file.rating) && !confirm('This story is for adults, or has no age rating. Open it?')) return;
  let entries = file.entries.map((e) => ({ ...e, base: at })); // links count from the file they are in
  for (const a of file.archives || []) {
    const old = await load(new URL(a.url, at).href);
    entries = [...entries, ...old.file.entries.map((e) => ({ ...e, base: old.at }))];
  }
  const chapters = entries.filter((e) => ['chapter', 'extra'].includes(e.type || 'chapter'))
    .sort((a, b) => a.number - b.number || Date.parse(a.published) - Date.parse(b.published));
  const list = el('ul');
  for (const c of chapters) {
    const li = el('li'), name = `${c.label || `Chapter ${c.number}`}: ${c.title}`;
    if (c.access === 'free') li.append(el('button', name, { onclick: () => run(showChapter, c) }));
    else li.append(`${name} (locked) `, /^https:/.test(file.page) ? el('a', 'Get it on the author’s page', { href: file.page }) : '');
    list.append(li);
  }
  page.replaceChildren(el('h1', file.title), el('p', file.summary || ''), list);
  const spot = new URLSearchParams(link.split('#')[1]); // "#entry=second-path&paragraph=12": a link to one place
  const asked = chapters.find((c) => c.id === spot.get('entry'));
  if (asked && asked.access === 'free') await showChapter(asked, spot.get('paragraph'));
}

async function showChapter(c, paragraph) {
  if (c.warnings?.length && !confirm(`This chapter has: ${c.warnings.join(', ')}. Go on?`)) return;
  const { at, text } = await get(new URL(c.content, c.base).href);
  const blocks = parse(text);
  for (const b of blocks) if (b.type === 'image') b.src = new URL(b.src, at).href; // pictures sit next to the chapter
  document.querySelector('article')?.remove();
  const story = el('article', '', { innerHTML: render(blocks) }); // render() makes safe HTML. Never put the text itself here
  const place = [...story.children].filter((x) => x.tagName !== 'HR')[paragraph - 1]; // scene breaks have no number
  story.prepend(el('h2', c.title));
  page.append(story);
  (place || story).scrollIntoView();
}

const run = (what, ...args) => what(...args).catch((e) => page.replaceChildren(el('p', e.message)));
const form = document.querySelector('form');
form.onsubmit = (e) => { e.preventDefault(); run(showNovel, form.link.value); };
</script>
```

## 3. Try it on real novels

Paste any of these into your app:

- `https://yashjadeja7.github.io/open-serial/smallest/`: the smallest novel there is, one chapter.
- `https://yashjadeja7.github.io/open-serial/demo/the-cartographers-fox/`: pictures, author's notes and locked chapters.
- `https://yashjadeja7.github.io/open-serial/demo/the-adventures-of-sherlock-holmes/`: a whole book.

This project runs the code above against its own [example novels](../examples/) every time it changes, so what you copy is what was tested.

## 4. What you have now

An app at the first of three levels, called **Opens**. This is the whole list for that level, and the code does all of it:

| What an app that "Opens" does | Where in the code |
|---|---|
| Takes a web page, a novel file, a share link or a Follow link | `load` |
| Checks that `spec` starts with `1.`, and ignores what it doesn't know | `load` |
| Lists the chapters of the main file and its archives, in order | `showNovel` |
| Shows chapters as safe text, never as raw HTML | `showChapter` |
| Leaves locked chapters locked and says where to get them | `showNovel` |
| Opens the chapter and paragraph a link points at | end of `showNovel`, `showChapter` |
| Says what a gift or a personal link is, instead of failing | `load`, `showNovel` |
| Says in plain words what went wrong | every `new Error` |

The exact rules are in [readers §1](../spec/3-readers.md#1-what-every-reader-app-must-do).

## 5. Four mistakes to avoid

1. **Putting chapter text straight into the page.** A chapter comes from a stranger's website. `parse` and `render` make it safe. If you write your own parser, run the [test cases](../tests/vectors/serial-markdown.json) against it: they work in any language.
2. **Treating an unknown `access` as free.** Only `"access": "free"` is free. Anything else is locked, words you have never seen included.
3. **Using an address from the file without looking at it.** `page` could be `javascript:…` and run a stranger's program in your app. Only make links that start with `https:`.
4. **Working out links from the wrong place.** Links in an archive count from the archive, and pictures in a chapter count from the chapter.

## 6. Where to go next

- **Follow novels, remember the place, work offline.** That is the second level, **Keeps**. The main piece is a Library file that readers can take to another app: [readers 1.3](../spec/3-readers.md#13-level-2-keeps).
- **Sell chapters.** The third level, **Unlocks**: [buying, against a real host](app-makers.md#buying-and-signing-in-against-a-real-host).
- **Not in a browser?** The same thing for the command line is [`examples/smallest/reader.mjs`](../examples/smallest/reader.mjs). A native app also doesn't need the hosts' permission headers that web apps do.
- **Stuck, or a rule is unclear?** [Tell us](https://github.com/Yashjadeja7/open-serial/issues/new).
