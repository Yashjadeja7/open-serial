# Publish from your own website or blog

You already have a website. Add two files, and your story opens in any reading app that follows the standard. Your site keeps looking the way it does, and you don't sign up for anything.

**On WordPress?** [A plugin does all of this](wordpress.md) with one button.

If you would rather not touch files, [the writing desk](https://writing-desk-iota.vercel.app/) makes them for you. Come back here when you want to know where they go.

## The two files

**`novel.json`** says what your novel is called and lists its chapters.

```json
{
  "spec": "1.0",
  "kind": "novel",
  "self": "https://your-site.example/story/novel.json",
  "title": "The Name of Your Story",
  "language": "en",
  "authors": [{ "name": "Your Name" }],
  "summary": "Two sentences that make someone want to read it.",
  "rating": "all",
  "page": "https://your-site.example/story/",
  "entries": [
    { "id": "one", "number": 1, "title": "The First Chapter", "published": "2026-11-01T18:00:00Z", "access": "free", "content": "1.md" }
  ]
}
```

**`1.md`** is the first chapter, as plain text. Leave an empty line between paragraphs. `*Stars*` make italics.

```text
The bus stopped where the road did.

"Last stop," said the driver, and he *wasn't* talking about the bus.
```

Three things to get right:

- `self` is the full address of `novel.json` itself, starting with `https://`.
- `rating` is `all`, `teen`, `mature` or `adult`. Many apps hide a story that has none, because they can't know what is in it.
- `id` is a short name you never change. Apps use it to remember where a reader was.

## Where to put them

Put both files in one folder, next to the page about your story.

| Your site | What to do |
|---|---|
| **GitHub Pages** | Add the folder to your repository. Nothing else is needed |
| **Netlify or Cloudflare Pages** | Add the folder, and a file called `_headers` ([below](#let-apps-in)) |
| **Vercel** | Add the folder, and a `vercel.json` ([below](#let-apps-in)) |
| **Your own server, or a web host with a file manager** | Upload the folder to where your web pages are. Then [let apps in](#let-apps-in) |
| **WordPress** where you can add plugins | You don't need these files: [the plugin](wordpress.md) makes a novel from your posts. To add the files by hand, use your web host's file manager and put the folder next to `wp-content` |
| **A blog that takes no files** (many hosted blogs and newsletters) | Keep the blog. Put the two files on a free static host, such as GitHub Pages, and link to them from your blog |

Always upload the chapter first and `novel.json` last. Someone who checks in between then never finds a chapter that isn't there yet.

## Let apps in

A browser stops one website from reading another one's files unless the other says it's fine. So your site has to send one extra line, called a header, with these files:

```text
Access-Control-Allow-Origin: *
```

It means "anyone may read this", which is already true of a public page. GitHub Pages sends it by itself. Elsewhere, add it for the folder of your story:

**Netlify, Cloudflare Pages**: a file called `_headers` in the folder you publish.

```text
/story/*
  Access-Control-Allow-Origin: *
```

**Vercel**: `vercel.json` in your project.

```json
{ "headers": [{ "source": "/story/(.*)", "headers": [{ "key": "Access-Control-Allow-Origin", "value": "*" }] }] }
```

**Apache**, which most shared web hosts use: a file called `.htaccess` in the folder of your story.

```text
Header set Access-Control-Allow-Origin "*"
AddType text/markdown .md
AddCharset utf-8 .md .json
```

**nginx**:

```text
location /story/ { add_header Access-Control-Allow-Origin *; }
```

## Tell apps where to look

Put this line in the `<head>` of your story's web page. Readers can then paste the address of the page they already know:

```html
<link rel="alternate" type="application/vnd.openserial+json" href="novel.json">
```

`href` is the way from that page to `novel.json`. If your blog doesn't let you edit the `<head>`, give readers the address of `novel.json` instead.

A link that opens your story in a reading app straight away:

```html
<a href="https://serial-reader-woad.vercel.app/#/open?link=https%3A%2F%2Fyour-site.example%2Fstory%2F">Read it in Serial Reader</a>
```

## Check it

1. **[Check your address](https://yashjadeja7.github.io/open-serial/check/).** Paste the address of your page. It reads your files the way an app does and says in plain words what to fix.
2. **Before you upload,** the same check works on a folder, without the internet: `node tools/validate.js <folder>`, from a copy of [this project](https://github.com/Yashjadeja7/open-serial). You can skip this.
3. **Open it in [Serial Reader](https://serial-reader-woad.vercel.app/)** and press Follow.

| If you see | It usually means |
|---|---|
| The address answers, but apps may not read it | The header is missing: [let apps in](#let-apps-in) |
| The file isn't valid JSON | A comma or a quotation mark is missing. Curly quotes from a word processor don't count as quotation marks |
| The chapter is a web page, not a chapter | The address of the chapter is wrong, and your host answers with its "not found" page. Capital letters matter |
| The file says its address is something else | `self` isn't the address you opened. Watch for `www.` |

## Add a chapter

1. Upload `2.md`.
2. Add a line to `entries` in `novel.json`, with a new `id` and the next `number`.
3. Upload `novel.json`.

Followers see the chapter the next time their app looks. Nothing on a plain website changes by itself, so a chapter comes out when you upload it.

## When you want more

| You want | Look at |
|---|---|
| Covers, volumes, side stories, notes, all the fields | [Publishing a novel](authors.md) and [the novel file](../spec/1-core.md#2-the-novel-file-noveljson) |
| A seal, so a copy can be told from the original | [Copyright and your seal](copyright.md#your-seal) |
| To be found in Discover | [Being found](authors.md#16-being-found) |
| To sell chapters | [How money works](earning.md) |
| To run a blog, shop or platform with many authors | [Core 13.1](../spec/1-core.md#131-hosting), and the example [author host](../host/README.md) |
