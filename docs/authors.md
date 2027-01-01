# Publishing a novel

How a novel goes from your folder to your readers, step by step.

**The easy way is the [writing desk](https://writing-desk-iota.vercel.app/).** It does everything on this page for you: ids, dates, the seal, the files. Name your story and write; press Publish when a chapter is ready. <!-- accounts:off -->You get a folder of files to put on any website, even a free one.<!-- accounts:on Sign in and it puts your novel online too, or gives you the files for a website of your own. -->

Read on if you want to do it by hand, or to know what the desk does. Just two files and a chapter? [Publish from your own website](publish-from-your-site.md) is shorter. Technical words are explained in [terms](../spec/terms.md).

## 1. What you need

- **Somewhere to host files.** Any web host works, including free static hosting. A free novel is just files.
- **A text editor.**
- *(Optional)* **Node.js**, to run the checker and signing tool from this repo.

## 2. Your folder

```
my-novel/
├── index.html          your novel's web page (any design you like)
├── novel.json          the table of contents
├── cover.png
├── glossary.json       optional
└── chapters/
    ├── 001-the-beginning.md
    └── images/
```

In `index.html`, inside `<head>`, add this so reader apps can find your novel:

```html
<link rel="alternate" type="application/vnd.openserial+json" href="novel.json" title="My Novel">
```

And a Follow button anywhere on the page:

```html
<a href="web+openserial:https://my-novel.example/novel.json">Follow in your reader app</a>
```

Start by copying [`examples/smallest/`](../examples/smallest/), or [`examples/the-salt-lantern/`](../examples/the-salt-lantern/) to see everything a novel can have. Make your novel's permanent `id` once, and never change it:

```
node -e "console.log('urn:uuid:' + crypto.randomUUID())"
```

## 3. Writing chapters

Use [Serial Markdown](../spec/2-text.md): `*italic*`, `**bold**`, `++underline++`, `* * *` for scene breaks, `> ` for letters or system messages, and `![description](images/map.png)` for pictures (stored in your folder). The title goes in `novel.json`, not in the chapter file.

## 4. Adding a chapter

1. Save the text as `chapters/NNN-title.md`.
2. Add an entry to `entries`:
   ```json
   { "id": "the-middle", "number": 2, "title": "The Middle",
     "published": "2026-12-06T18:00:00+05:30", "access": "free", "content": "chapters/002-the-middle.md" }
   ```
   The `id` is permanent: short, and never changed.
3. Update `updated` at the top.
4. Check: `node tools/validate.js my-novel`
5. Upload. Readers' apps pick it up at their next check.

## 5. Scheduling chapters

On a plain website, a chapter comes out when you upload it. Nothing there can press the button for you on Sunday. So keep the text outside the published folder until its time: anyone could read it there, even before you list it. The checker flags that (`E_SCHEDULED_LEAK`).

What you can do is tell readers what's coming. Apps then show "Next chapter Sunday, 6 pm" in the reader's own time:

```json
"schedule": { "text": "Every Sunday, 6 pm India time" },
"upcoming": [ { "published": "2026-12-06T18:00:00+05:30", "number": 2 } ]
```

If the day passes without a chapter, apps stop showing it and say nothing ([core 3.7](../spec/1-core.md#37-whats-coming-upcoming-and-schedule)).
<!-- accounts:on
With an account, chapters you planned come out by themselves, also when your computer is off. -->
## 6. Editing a published chapter

Edit the file, then in its entry set `updated`, increase `revision.number`, and write a short `revision.note`. Add `"major": true` only if the story changed, so readers see "Revised".

## 7. Volumes, side stories, announcements

- **Volumes:** add `volumes`, and `volume` on each entry.
- **Side stories:** `"type": "extra"`, a number like `12.5`, and `"label": "Side Story"`.
- **Announcements:** `"type": "notice"` with no number. They appear as news, not chapters.

## 8. Long novels

Past about 200 chapters, move the oldest into `archive-001.json` and so on, listed in `archives` ([core §5](../spec/1-core.md#5-long-novels)). New chapters always go in `novel.json`. Old archives then never change. The checker tells you if anything doesn't add up.

## 9. Drafts, beta readers, editors

Keep drafts **out** of your published folder, and use any writing tool for drafting and editorial feedback. To let beta readers read inside their reader app, a host can give each one a private copy containing draft chapters, plus a private feedback channel ([core 3.6](../spec/1-core.md#36-drafts-and-beta-readers)).

## 10. Your author profile

One `author.json` listing all your novels, series, links (website, newsletter, community, support pages, shop, social) and signing key ([example](../examples/tamsin-vale/author.json)). In each novel, set `authors[].profile` to it. When both point at each other, apps link your novels to you. Keep the profile on a domain **you** control: if a platform ever drops your novel, readers can find it again through your profile.

## 11. Translations and new editions

- **Translation:** its own folder and `novel.json`, translators credited, linked both ways (`original` / `translations`), using the same entry ids.
- **Rewrite / new edition:** a new novel linked with `related`.

## 12. Earning money

Free chapters need nothing more. **Today this works with test cards only:** no real payment service is connected yet ([how money works](earning.md)). To sell anything ([monetization](../spec/5-monetization.md)), you need a **host that handles payments**: it runs the connect page, takes payment through a split-payment service, and gives each buyer a private copy. In `novel.json` you then:

- mark chapters `"access": "locked"`, with a `price` and optionally `free_on` and `tier`;
- add `connect` (your host gives you the two addresses) and your `offers`: subscriptions with tiers, day passes, free-after-waiting, bundles, the whole book, tips, sales, gifts, paid narration.

Every locked chapter needs at least one way to buy it; the checker makes sure. Add `support` and `shop` links for membership pages, merchandise or print books.

## 13. Signing and permanent copies (optional)

1. `node tools/seal.js --new-key ~/my-secret-seed.txt`. Keep this file **secret, backed up, and outside your novel folder**.
2. Add the printed public key to `author.json` under `keys` (id `main`).
3. Before every upload: `node tools/seal.js my-novel/novel.json --key ~/my-secret-seed.txt`. It fills in all fingerprints and signs.
4. **Changing keys:** make a new key. In `author.json`, add it and set `revoked` on the old one, and seal `author.json` **with the old key**. Then seal your novels with the new one (`--key-id <new id>`). The order matters: the old seal is what tells apps that the new one is yours ([permanence 4.3](../spec/6-permanence.md#4-signatures-and-key-pinning)).

What the seal is good for, and what it can't show, is in [your seal](copyright.md#your-seal).

**Permanent copies** are your choice, and nobody can take them back. If you add `"copies": { "allowed": true }`, anyone may keep and pass on exact copies of your free chapters, for good, even after your own site is gone. Read [permanence §1](../spec/6-permanence.md#1-what-this-can-and-cant-do-please-read) first. Leave it out if you aren't sure.

## 14. Pen names, privacy and your rights

- **Pen names are normal.** Nothing asks for your real name. Your seal is your identity: keep it backed up somewhere a trusted person could reach ([identity and rights](../spec/7-identity-and-rights.md)).
- **Things that can reveal you:** your domain's ownership records (use your registrar's privacy option), your time zone in release times (the author app can hide it), location data inside photos (the author app removes it), and reusing one seal or website for several pen names.
- **Say what readers may do** with `license` (all rights reserved, or a Creative Commons license) and give a `rights_contact` for copyright questions.
- **If someone copies your story,** the steps are in [copyright](copyright.md#someone-copied-my-story).
- **Say what AI may do with it** in `ai`, and how the text was made in `made`, if you like ([identity §6](../spec/7-identity-and-rights.md#6-ai-what-the-author-allows-and-how-it-was-made)). It states your wish. It can't block anyone.
- **If your paid chapters leak,** a host can trace the leak to one personal link and revoke it ([monetization §9](../spec/5-monetization.md#9-leaks-and-tracing)).
- **Chapter summaries** (`summary`) help readers returning after a break.

## 15. Moving or leaving

- **Moving hosts:** upload everything to the new host (new `self`), update your author profile, set `moved_to` in the old file, seal both, and ask the old host to redirect permanently. Readers follow you ([core 13.2](../spec/1-core.md#132-moving)).
- **Taking a novel down:** replace `novel.json` with one marked `"gone": true` and no entries. Readers keep what they bought.

## 16. Being found

- **Discover and clubs:** in the Writing desk, *Publish* has *Show it in Discover* and a box for a club's code. By hand: `POST {"novel": "<address of novel.json>"}` to the club's `submit` address ([discovery §10](../spec/8-discovery.md#10-clubs-lists-anyone-can-start-and-join)). You need a seal, an age rating and one chapter anyone can read to be in Discover.
- **Mastodon:** if your Writing desk has a [bridge](../bridge/README.md), *Publish* has *Let people follow it from Mastodon*. By hand: the two lines in [draft D11](../spec/drafts.md#d11-following-from-mastodon).
- **Set a rating.** Readers don't see unrated novels unless they've asked for stories for adults.
- **Not being found:** `"unlisted": true` in `novel.json`. People with the link can still read it.

## 17. Before you publish

- [ ] `node tools/validate.js my-novel` shows no errors
- [ ] Every picture has a description; the cover has `cover_alt`
- [ ] `rating`, `warnings`, `rights` and `license` are set
- [ ] No drafts, locked text or not-yet-released text in the public folder
- [ ] The page has the `<link rel="alternate" …>` tag
- [ ] The host sends `Access-Control-Allow-Origin: *`
- [ ] If signed: `seal.js` re-run after the last change

Then, once it's online: **[check your address](https://yashjadeja7.github.io/open-serial/check/)**, or run `node tools/check-address.js https://my-novel.example/`. It reads your novel the way an app does and finds what only shows up on a real website.
