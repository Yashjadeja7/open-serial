# 1. Core

The files a publisher puts online, and what each field means. A complete example: [`the-salt-lantern`](../examples/the-salt-lantern/). Exact field rules: the [schemas](../schema/).

**What you need to read:**

| You are building | Read here |
|---|---|
| A page for one novel | [The smallest novel](#start-here-the-smallest-novel). That's all. |
| An app that opens novels | §1–3, §5, §6, and [12.2–12.3](#122-links-apps-must-handle). The steps are in [readers 1.1](3-readers.md#11-level-1-opens). |
| A writing tool | §1–3, §5, §6, §12.1 and [13.1](#131-hosting) |
| Anything else | The other sections, when you meet them |

---

## Start here: the smallest novel

Two files on any web host are enough. This is all of `novel.json`:

```json
{
  "spec": "1.0",
  "kind": "novel",
  "self": "https://my-novel.example/novel.json",
  "title": "My Novel",
  "rating": "all",
  "entries": [
    { "id": "one", "number": 1, "title": "Chapter One", "published": "2026-11-01T18:00:00Z", "access": "free", "content": "1.md" }
  ]
}
```

`1.md` is the chapter, as plain text. Leave an empty line between paragraphs.

Put both files online, and any reader app can open `https://my-novel.example/novel.json`. To add a chapter, add a line to `entries` and a second text file. Check it with `node tools/check-address.js https://my-novel.example/novel.json`.

The files are in [`examples/smallest/`](../examples/smallest/), next to a reader app of about 40 lines that opens them. (`rating` isn't required, but many apps hide novels without one: 6.1.)

**Everything else in this document is optional for authors.**

---

## 1. Shared rules for every file

- **1.1** Files are UTF-8. JSON files have `spec` and `kind` at the top level.
- **1.2** Dates and times are full date-times with a timezone: `2026-11-01T18:00:00+05:30` or `…Z`.
- **1.3** Web addresses MUST be `https`.
- **1.3.1** The one exception is `http://localhost` while testing on one computer. Apps, hosts and providers accept it only when set up for development.
- **1.4** Links MAY be relative (`chapters/001.md`). They count from the address of the file they're in, as on web pages. Links MUST NOT contain backslashes (`\`).
- **1.4.1 Comparing addresses.** Two addresses are the same if they're equal after a standard URL parser has read them, without the `#` part. Nothing else is guessed: `/novel.json` and `/` are different addresses, and so are two different queries.
- **1.5** Pictures outside chapter text (cover, avatar, glossary art) SHOULD be on the same host as the file that links them. Apps MAY fetch others through their own server so readers aren't tracked.
- **1.6** `id` values (entries, volumes, offers…) use letters, digits, `.`, `_` and `-`, up to 64 characters.
- **1.7** Text limits (title 300 characters, summary 5,000, …) are in the schemas.
- **1.8** Apps ignore unknown fields and treat unknown values as the [table in the README](README.md#what-to-do-with-unknown-values) says.
- **1.9 Misspelt names.** Because of 1.8, a slip like `raiting` breaks nothing and warns nobody. So checking tools SHOULD warn when an unknown name is very close to a known one. Your own fields go inside `extensions`, which is never questioned.
- **1.10 Broken files.** Apps show what they can:
  - An entry without `id`, `title` or `access`, or with an `id` that was already used, is left out. The rest is shown.
  - A field with the wrong shape counts as missing.
  - A file that isn't JSON, or has no `title` or `entries`, can't be opened. The app says so, and keeps the last good copy if it has one.
  - Apps SHOULD stop reading a file that is more than ten times the sizes in 13.1.3.

---

## 2. The novel file (`novel.json`)

### 2.1 Fields

Every novel:

| Field | What it is |
|---|---|
| `spec`, `kind` | **Required.** Version, and `novel` (§2.3) |
| `self` | **Required.** The full address of this file (§2.2) |
| `title` | **Required** |
| `entries` | **Required.** The chapters (§3). Empty for an announced novel. |

Most novels:

| Field | What it is |
|---|---|
| `id` | A permanent identity, `urn:uuid:…`, that never changes even if the novel moves ([permanence §2](6-permanence.md#2-permanent-identity)). Strongly recommended. Without it, the novel's identity is its address. |
| `page` | The novel's web page, for people |
| `subtitle`, `summary` | Tagline and blurb (plain text) |
| `language`, `direction` | Language code ([BCP 47](https://www.rfc-editor.org/info/bcp47): `en`, `hi`, `ar`, `pt-BR`); `ltr`/`rtl` if it can't be worked out from the language |
| `authors` | `{ name, url, profile, role }`. Roles: `author` (default), `translator`, `editor`, `illustrator`, `narrator` |
| `cover`, `cover_alt` | Cover picture, and a description of it for people who can't see it |
| `tags`, `status` | [Genres](8-discovery.md#5-genres-and-tags); `ongoing`, `completed` or `hiatus` |
| `rating`, `warnings` | §6 |
| `updated` | When anything in the file last changed. Required if the file is signed. |
| `rights`, `license`, `rights_contact`, `ai`, `made` | What others may do with it, and how it was made ([identity and rights](7-identity-and-rights.md)) |

When you need them:

| Field | What it is |
|---|---|
| `upcoming`, `schedule` | The next chapters and the usual rhythm (§3.7) |
| `volumes` | §4 |
| `archives`, `total_entries`, `total_chapters` | Long novels (§5) |
| `original`, `translations`, `related` | Connected novels (§7) |
| `links`, `glossary` | §9, §10 |
| `connect`, `offers` | Selling ([monetization](5-monetization.md)) |
| `comments`, `reported`, `review_replies`, `campaigns` | [Community](4-community.md) |
| `signature`, `copies` | Seals and permanent copies ([permanence](6-permanence.md)) |
| `unlisted` | `true`: please leave this novel out of clubs, catalogs and directories ([discovery 10.4](8-discovery.md#104-authors-who-dont-want-to-be-listed)) |
| `moved_to`, `gone` | Moving or removing (§13) |
| `private`, `public`, `reader` | Only in private copies ([monetization §6](5-monetization.md#6-private-copies)) |
| `extensions` | Extra features defined elsewhere ([versions](README.md#versions-and-extensions)) |

### 2.2 The `self` rule

- **2.2.1** `self` MUST be the address the file is served from. If an app fetched a file from somewhere else (other than by following a redirect), it MUST keep using the address it fetched from.
  *Why:* otherwise a copied file could claim to be a different novel and steal its followers.
  - On the **same host** (or in the same `@` folder, 13.1.6) that can't happen. There, an app that finds the same novel at `self` MAY use that address instead, so `/novel.json?v=2` and `/novel.json` don't become two follows.
- **2.2.2** The one exception is a **checked permanent copy** ([permanence §5.2](6-permanence.md#52-reading-from-a-copy)): a mirror serves the author's exact signed file, whose `self` stays the original address.

### 2.3 Kinds

`book` (finished, released at once), `articles` and `documents` have **exactly the same structure** as `novel`. Only the words an app uses may differ. An app MAY show all of them as novels.

---

## 3. Entries (chapters)

### 3.1 Fields

| Field | What it is |
|---|---|
| `id`, `title`, `published`, `access` | **Required.** Permanent id; title; release time (§3.5); `free` or `locked` |
| `number` | **Required for chapters and extras.** Reading order and displayed number. Decimals allowed (`3.5`). Notices have none. |
| `content` | Link to the text ([Serial Markdown](2-text.md)). **Required for free entries.** Never in public files for locked entries. |
| `content_hash` | Fingerprint of the text file ([permanence §3](6-permanence.md#3-fingerprints-hashes)) |
| `type`, `label` | `chapter` (default), `extra` or `notice` (§3.3). `label` is shown instead of "Chapter N" (`"Side Story"`, `"Prologue"`). |
| `summary` | A short, spoiler-light teaser or "previously" recap (plain text) |
| `volume` | A volume id (§4) |
| `updated`, `revision` | Edits (§3.4) |
| `word_count`, `warnings`, `comments`, `extras` | Length ([how to count](2-text.md#1-the-whole-language)); extra warnings for this entry; discussion; §11 |
| `page` | The entry as an ordinary web page. For text that is only on the author's own site ([monetization 2.3](5-monetization.md#23-every-locked-entry-must-be-obtainable)) |
| `price`, `tier`, `free_on` | For locked entries ([monetization §3](5-monetization.md#3-combining-routes)) |
| `draft`, `removed` | Only in private copies (§3.6, [monetization 6.9](5-monetization.md#6-private-copies)) |

### 3.2 Rules

- **3.2.1** Every `id` MUST be unique across the whole novel (main file and archives), and MUST NOT change or be reused, even if the chapter is renumbered, retitled or deleted.
  *Why:* apps remember where a reader is by id.
- **3.2.2** Apps order chapters and extras by `number`, then by `published`. Numbers SHOULD be unique, and SHOULD NOT change once a chapter is out: a forgotten chapter goes in between with a decimal (`3.5`).
  *Why:* a reader's Library says "finished up to 40" ([readers §5](3-readers.md#5-library-export-and-import)). Shift the numbers, and that points at another chapter.
- **3.2.3** Chapter details (title, number, dates, price) live **only** in the novel file, never in the `.md` file.
- **3.2.4** An entry is **new** to a reader if its id wasn't there last time their app checked. If a reader's place was in a deleted entry, apps move them to the next entry by number.

### 3.3 Chapters, extras and notices

| `type` | Meaning | Apps |
|---|---|---|
| `chapter` | Main story | Listed in order, counted in progress |
| `extra` | Side story, bonus, special | Listed in order with its `label`. Readers MAY hide extras. |
| `notice` | Author announcement | Not a chapter: shown as news on the novel page, never counted in progress. Always free, no number. |

### 3.4 Edits

- **3.4.1** When a published chapter is edited, the publisher SHOULD set `updated` and increase `revision.number` (the first version is 1).
- **3.4.2** `revision.note` says what changed. `revision.major: true` means the story changed, not just typos. Apps show "Revised" (with the note) only for major revisions, and never treat a revision as a new chapter.
- **3.4.4** An app knows that a text changed when its `content_hash`, `revision.number` or `updated` did. It then loads the text again.

### 3.5 Release times and early access

- **3.5.1** `published` is when the entry was **first released to anyone**, including paying early-access readers. `free_on` is when a locked entry becomes free for everyone.
- **3.5.2** A public file MUST NOT contain an entry whose `published` time is still in the future. To announce it, use `upcoming` (§3.7).
  *Why:* otherwise scheduled chapters leak early.
- **3.5.3** So **what is in `entries` is out**. Apps don't compare `published` with their own clock, which may be wrong.
- **3.5.4** Something has to change the public files at the release time. A host that takes [versions prepared in advance](9-publishing.md#5-publishing-a-site) does it by itself. A plain web host can't: there, somebody uploads the new files at that moment. Writing tools MUST NOT tell an author that a chapter "will come out on Sunday" when nothing will make that happen.
- **3.5.5** `access` decides what's free, not `free_on`. A `locked` entry whose `free_on` has passed stays locked until the host republishes the file with `"access": "free"` and a `content` link, because apps can't open text the public file doesn't link to. Hosts SHOULD do that on time. Apps MAY say "free soon".

### 3.6 Drafts and beta readers

- **3.6.1** A host MAY give beta readers or editors a private copy with unpublished entries marked `"draft": true`. Apps MUST label them.
- **3.6.2** Public files MUST NOT contain drafts.

### 3.7 What's coming: `upcoming` and `schedule`

```json
"schedule": { "text": "Every Sunday, 6 pm India time" },
"upcoming": [
  { "published": "2026-11-29T18:00:00+05:30", "id": "under-the-marsh", "number": 5, "title": "Under the Marsh", "access": "locked" },
  { "published": "2026-12-06T18:00:00+05:30", "number": 6 }
]
```

`upcoming` is the next few chapters. `schedule` is the usual rhythm. Both are plans, not chapters: apps MUST NOT count them.

- **3.7.1** An item in `upcoming` needs only `published`, the planned time. Leave the title out if it would spoil something. At most 50 items, soonest first.
- **3.7.2** The text, its fingerprint and a summary MUST NOT be in `upcoming`. Anyone can read this file.
- **3.7.3** If `id` is given, it's the id the chapter will have.
- **3.7.5** Once the time has passed and no chapter has come, apps stop showing the item. They don't call it late.
  *Why:* authors get ill too. A plan shouldn't turn into a public complaint.
- **3.7.6** Apps MAY check once shortly after a planned time, and SHOULD wait a random moment of up to 5 minutes first.
  *Why:* otherwise ten thousand apps ask one small host in the same second.
- **3.7.7** `schedule.text` is in the author's words, for people. `pause_until` says "back on this date". Programs that need times read `upcoming`.

---

## 4. Volumes and arcs

```json
"volumes": [ { "id": "part-one", "number": 1, "title": "Part One: The Second Path" } ]
```

Entries point at a volume with `"volume": "part-one"`, and every volume used MUST be listed. Entry numbers continue across volumes (they don't restart), so order is never ambiguous.

---

## 5. Long novels

A file listing 5,000 chapters is over 1.5 MB, and every app would download it whenever a chapter comes out. So:

- **5.1** The main file SHOULD hold only the newest entries, about 200 (compressed, that's 11 KB). Older ones move to **archive files**. Most novels never need one.
  ```json
  "total_entries": 5000,
  "archives": [ { "url": "archive-001.json", "from": 1, "to": 200, "count": 200, "updated": "…", "hash": "sha256-…" } ]
  ```
- **5.2** An archive is `{ "spec", "kind": "archive", "novel": <the novel's public self>, "entries": [...] }`.
- **5.3** Every entry is in exactly one file. `count`, `from` and `to` MUST match the archive, and `total_entries` MUST equal all files together. The optional `total_chapters` counts only chapters and extras, so apps can show "320 chapters" without downloading every archive.
- **5.4** New entries go in the main file. When it grows too big, the oldest move into a new archive. Old archives don't change.
- **5.5** An archive's `updated` MUST change whenever it changes. Apps load archives only when needed (the full chapter list, chapter 1, an old chapter), and again only when `updated` or `hash` changed. Several are loaded side by side. Checking for news never needs them, and neither does the first look at a novel: `total_chapters` says how many there are.

---

## 6. Ratings and content warnings

- **6.1** `rating`: `all`, `teen` (13+), `mature` (16+), `adult` (18+, explicit). Missing means unrated. **Many apps and directories hide unrated novels, because they can't know what's inside.** So writing tools SHOULD ask the author for a rating before the first chapter goes out, and say why.
- **6.2** In lists and search results, apps SHOULD hide novels that are `adult`, unrated or of an unknown rating, unless the reader chose to see them. When a reader opens a **link** to one, apps open an unrated novel, and ask first for `adult` or an unknown rating. A rating is the author's word: age checks are up to each app and local law.
- **6.3** `warnings` SHOULD use these words so apps can filter: `violence`, `gore`, `death`, `peril`, `abuse`, `self-harm`, `suicide`, `sexual-content`, `drugs`, `language`, `discrimination`. Others are shown as-is. An entry's `warnings` add to the novel's, and apps show them before the chapter opens.

---

## 7. Translations and related novels

### 7.1 Translations

A translation is its **own novel file** with its own address, translators and money. The two link both ways:

```json
"translations": [ { "language": "hi", "url": "https://…/hi/novel.json" } ]      // in the original
"original": { "language": "en", "url": "https://saltlantern.example/novel.json" }  // in the translation
```

- **7.1.1** Translators are credited in `authors` with `"role": "translator"`.
- **7.1.2** A translation SHOULD reuse the original's entry ids, so readers can switch language and land on the same chapter.
- **7.1.3** Apps show a translation as **official** only if both files link to each other. A one-way link MAY be shown as a fan translation.

### 7.2 Related novels

`related` describes **the linked novel, relative to this one**: `{ "rel": "sequel", "url": … }` means "the linked novel is this one's sequel".

| `rel` | The linked novel is… |
|---|---|
| `new-edition` / `previous-edition` | a rewrite or remaster of this one / the version this one replaces |
| `sequel` / `prequel` | the next / previous book in story order |
| `spin-off` | a side series |
| `same-world` | set in the same world |
| `based-on` | the work this one is a fan work of ([identity 4.7](7-identity-and-rights.md#4-copyright-and-licensing)) |

A rewrite is a new novel: readers keep their progress and comments on the old one, and can choose. Small edits are revisions (§3.4).

---

## 8. Author profiles (one author, many books)

One `author.json` per author ([schema](../schema/author.schema.json), [example](../examples/tamsin-vale/author.json)) with name, bio, avatar, links, **all their novels**, **series** in reading order, signing **keys**, and optional author-wide **offers** ([monetization §2.4](5-monetization.md#24-author-wide-offers)).

- **8.1** `novels` lists every novel (newest first), including ones on other domains. Every novel in a `series` MUST also be in `novels`.
- **8.2 Verification.** Apps show a novel as "by" a profile only if **both** point at each other: the novel's `authors[].profile` is the profile's `self`, and the profile lists the novel.
  *Why:* anyone can type any name, but only whoever runs the profile can add a novel to it. It shows that the two belong together, not who the person behind them is ([identity 2.3](7-identity-and-rights.md#2-pen-names-and-anonymity)).
- **8.3** Readers can **follow an author** to hear about new novels ([readers 3.3](3-readers.md#3-following-and-the-library)).
- **8.4** Pen names are separate profiles. Co-authors each list the novel. A profile can move with `moved_to`, like a novel (§13).

---

## 9. Links

```json
"links": [ { "type": "community", "title": "Saltmere reader community", "url": "https://community.example/saltmere" } ]
```

`type` is `website`, `newsletter`, `community` (forums, chat groups), `support` (membership and donation pages), `shop` (merchandise, print books), `social`, `wiki` or `other`. At most 20. Apps SHOULD show the domain before opening one.

---

## 10. Glossary

An optional file ([schema](../schema/glossary.schema.json), [example](../examples/the-salt-lantern/glossary.json)). Each term has an `id`, `name`, `type` (`character`, `place`, `thing`, `group`, `term`), `description`, and optionally `aliases`, `image` + `image_alt`, a longer wiki-style `article` (a Serial Markdown file), `related` term ids, and `first_appears` (an entry id).

- **10.1** Apps SHOULD hide terms whose `first_appears` the reader hasn't reached.
- **10.1.1** Hiding isn't enough: anyone can open the file itself. So publishers SHOULD leave a term out until its `first_appears` entry has been released, and SHOULD NOT name its id in another term's `related` before then.
  *Why:* a term called "Maren's father, alive after all" spoils the chapter just by being in the file.

---

## 11. Extras on an entry

All optional, in `extras`. Apps MAY ignore any of them.

| Extra | Shape | Notes |
|---|---|---|
| `notes` | `[{ text, position }]` | Author's notes in Serial Markdown, `before` or `after` (default), **with links allowed** ([text §7](2-text.md#7-author-notes)) |
| `narration` | `{ url, type, access, duration_seconds, by }` | A recorded reading. Without one, apps MAY use device read-aloud. |
| `voice_notes` | `[{ url, type, title, position }]` | Spoken author's notes |

- **11.1** `type` is an audio type such as `audio/mpeg`.
- **11.2** **Paid audio** has `"access": "locked"` and **no `url`** in public files. The link appears only in buyers' private copies.

---

## 12. Finding novels and keeping up to date

### 12.1 From a web page

A novel doesn't need a web page. If it has one, the page MUST include, in its HTML `<head>`:

```html
<link rel="alternate" type="application/vnd.openserial+json" href="/novel.json" title="The Salt Lantern">
```

The same tag can point at an `author.json`; apps read `kind` to tell which it is. A page MAY have several.

- **12.1.1 Permanent names.** `application/vnd.openserial+json`, `web+openserial:`, `/.well-known/openserial.json`, `/.well-known/openserial-directory.json`, the permission names that start with `openserial:`, and the preview messages (`open-serial/preview-…`) never change in 1.x, even if the project itself gets another name.

### 12.2 Links apps must handle

A web page with that tag · a novel file · an author profile · a share link ([readers §10](3-readers.md#10-sharing)) · a Follow link (`web+openserial:…`) · a reader's personal link ([monetization §6](5-monetization.md#6-private-copies)) · a gift link ([monetization 7.7](5-monetization.md#7-the-connect-flow)).

Personal links and gift links are for apps at the level "Unlocks". Other apps say plainly what the link is ([readers 1.2](3-readers.md#12-when-an-app-meets-something-above-its-level)).

### 12.3 Checking for updates

- **12.3.1** **Automatic** checks SHOULD NOT happen more than once every 15 minutes per file, and SHOULD follow the novel's own rhythm: wait about a 24th of the time since it last changed, at most a day. A novel that changed yesterday is asked once an hour, one that finished last year once a day. When an `upcoming` entry is due, look then.
  *Why:* asked every 15 minutes, an author with a million readers answers 1,100 questions a second. This way it's six times fewer for a weekly novel, and a hundred times fewer for a finished one.
- **12.3.1a** Apps SHOULD ask "has it changed?" (`If-None-Match` / `If-Modified-Since`), so unchanged files cost almost nothing. Web apps do it with `cache: 'no-cache'`, not by setting these headers themselves: that would trigger a pre-flight request many static hosts reject.
- **12.3.1b** When a reader **deliberately** opens a novel or a link, or presses "check now", apps SHOULD ask again at once. They MAY show the saved copy while they wait, if they change it when the answer differs.
- **12.3.1c** Nothing twice: a text or an archive that fits its fingerprint isn't loaded again.
- **12.3.1d** An app that has a server MAY ask from there, once for all its readers. That server then knows who follows what, so the app says so first.
- **12.3.2** On `429` or `503`, apps wait for `Retry-After`. After repeated failures they back off (for example doubling the wait, up to a day).
- **12.3.3** `404` may be temporary. Apps keep trying with back-off for 30 days, then show "not available" and try to re-find the novel (§13.4) or a permanent copy.

---

## 13. Hosting, moving and taking down

### 13.1 Hosting

- **13.1.1 Web apps must be able to read it.** A browser refuses to show a web app a file from another site, unless that site allows it. So:
  - **Every file** is served over HTTPS with `Access-Control-Allow-Origin: *`, including private copies. Hosts SHOULD also send `Access-Control-Expose-Headers: ETag, Last-Modified, Retry-After`.
  - **Every service** in this standard (comments, unlock `token`, Library, reviews, desk, publishing) also answers the browser's question beforehand (`OPTIONS`) with `Access-Control-Allow-Methods` (what it offers, for example `GET, POST, PUT, PATCH, DELETE`) and `Access-Control-Allow-Headers: Authorization, Content-Type, If-Match`. Tokens travel in `Authorization`, never in cookies.
- **13.1.2** Chapter files as `text/markdown; charset=utf-8`, JSON as `application/json`. Apps go by the content, not by these labels, because many hosts get them wrong.
- **13.1.3** Sizes: novel, archive and chapter files under 1 MB, pictures under 2 MB and 4096 px.
- **13.1.4** Free novels are plain static files that any web host can serve. Paid chapters need a host with a server ([monetization §6](5-monetization.md#6-private-copies)). Locked text is never in the public files or in a bundle.
- **13.1.5** Publishing tools SHOULD upload new chapter files first and the novel file last, so a reader checking mid-upload never sees links to missing files.
- **13.1.6 Shared addresses.** Many rules here trust "the same host": personal links, replies to reviews, the page where readers pay. That only works if one author can't put files under another author's address. A service with several authors MUST give each one either their own host name (`rhea.host.example`) or their own folder directly under the host, whose name starts with `@` (`https://host.example/@rhea/`). At such an address, "the same host" means **the same `@` folder**. A folder without the `@` isn't a border: apps can't tell it from an ordinary folder of one author's site.
  - Where a rule asks for a **different** host (13.2.1), another `@` folder on the same host isn't enough.
- **13.1.7 Caches.** Files change in place, so hosts SHOULD let caches keep `novel.json` and texts for a few minutes at most, or make them ask each time (`Cache-Control: no-cache`). They SHOULD send text compressed (gzip or Brotli): a list of chapters shrinks to a fifth. In front of a busy site, a cache that keeps files for one minute turns any number of readers into one question a minute.
- **13.1.8 Strangers' addresses.** Whenever a **server** fetches an address somebody else gave it (a directory reading a novel, a host reading an app's client info), it MUST refuse addresses inside its own network (`localhost`, `10.…`, `192.168.…`, `169.254.…` and the like), also when a redirect or the DNS leads there. It sets a time limit and a size limit.
  *Why:* otherwise a stranger's "novel" is a way into the server's own network.

### 13.2 Moving

1. Put the files on the new host, with the new `self`.
2. Set `moved_to` in the **old** file, and SHOULD also redirect the old address permanently (301). Keep both online for at least 6 months.
3. Update the author profile's `novels` to the new address.

- **13.2.1** An app switches a follow to a new address by itself only if the move is **confirmed** in a way the old host alone couldn't fake:
  - both addresses are on the same host (at a shared address, in the same `@` folder), so whoever moved it already ran the place, **or**
  - the new file is signed with a key the app already pinned for this novel ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)), **or**
  - the author profile (on a different host from the old novel address) lists the new address. This is the profile the app already knew **before** the move was announced.

  Otherwise the app MUST ask the reader ("This novel says it moved to newhost.example. Follow it there?").
  *Why:* if the old host is hacked, the attacker controls `moved_to`, the redirects and the profile the old file names. Test cases: [`tests/vectors/moves.json`](../tests/vectors/moves.json).
- **13.2.2** A redirect counts the same as `moved_to`: followed for reading, but the follow is updated only when confirmed under 13.2.1.
- **13.2.3** At most 5 moves in a row, and stop if an address repeats.
- **13.2.4** Progress carries over, because entry ids don't change. Bookmarks, highlights, shelves and the remembered seal keys move to the new address with the follow.

### 13.3 Taking down

- **13.3.1** The author serves a novel file with `"gone": true` and `"entries": []` (title and authors kept), or the host answers `410 Gone`. For a novel that had a seal, only a sealed `gone` counts ([permanence 4.10](6-permanence.md#4-signatures-and-key-pinning)).
- **13.3.2** Apps stop showing the novel as available and stop checking it. Chapters the reader **owns** stay readable ([monetization §8](5-monetization.md#8-what-happens-when)).

### 13.4 When the old host won't cooperate

If a host shuts down, bans an author, or refuses to set `moved_to`, apps SHOULD look in the **author profile** for a novel with the **same `id`**, sealed with the same key, and offer to follow it there. That's why authors should keep their profile on a domain they control.
