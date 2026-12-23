# 1. Core

The files a publisher puts online and what each field means.

Examples: [`examples/the-salt-lantern/`](../examples/the-salt-lantern/) (a novel using every feature) and [`examples/tamsin-vale/`](../examples/tamsin-vale/) (one author with three novels and a series). Exact field rules are in the [schemas](../schema/); this document explains them.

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

**Everything else in this document is optional.** Come back for a part when you need it. If you're building a reader app, start with the [three levels](3-readers.md#1-what-every-reader-app-must-do).

---

## 1. Shared rules for every file

- **1.1** Files are UTF-8. JSON files have `spec` and `kind` at the top level.
- **1.2** Dates and times are full date-times with a timezone: `2026-11-01T18:00:00+05:30`.
- **1.3** Web addresses MUST be `https` (plain `http` only for `localhost` while testing).
- **1.3.1** This applies to every address in every file of this spec, including an account provider's addresses ([readers 6.2](3-readers.md#6-accounts-one-login-across-apps-optional)) and a reader app's client info ([monetization §7](5-monetization.md#7-the-connect-flow)); the schemas accept the same two forms everywhere. The `localhost` exception is for testing on one computer: apps, hosts and providers SHOULD accept it only when set up for development.
- **1.4** Links MAY be relative (`chapters/001.md`). A relative link is worked out from the address of the file it appears in, as on web pages, so authors can move a whole folder without editing links. Links MUST NOT contain backslashes (`\`).
- **1.5** Pictures outside chapter text (cover, avatar, glossary art) SHOULD be on the same host as the file that links them. Apps MAY fetch others through their own server so readers aren't tracked.
- **1.6** `id` values (entries, volumes, offers…) use letters, digits, `.`, `_` and `-`, up to 64 characters.
- **1.7** Text limits (title 300 characters, summary 5,000, …) are in the schemas. They keep files small and stop abuse.
- **1.8** Apps ignore unknown fields and treat unknown values as the [table in the README](README.md#what-to-do-with-unknown-values) says.
- **1.9 Misspelt names.** Because apps ignore fields they don't know, a slip like `raiting` breaks nothing and warns nobody: the field simply does nothing. Checking tools SHOULD warn when an unknown name is very close to a known one (ours says `W_UNKNOWN_FIELD`, "Did you mean…?"). Names that start with `x_`, and anything inside `extensions`, are yours and are never questioned.

---

## 2. The novel file (`novel.json`)

### 2.1 Fields

| Field | What it is |
|---|---|
| `spec`, `kind` | **Required.** Version, and `novel` / `book` / `articles` / `documents` (§2.3). |
| `self` | **Required.** The full address of this file. |
| `title` | **Required** (except in private copies). |
| `entries` | **Required.** The chapters (§3). Empty for an announced novel. |
| `id` | A permanent identity, `urn:uuid:…`, that never changes even if the novel moves ([permanence §2](6-permanence.md#2-permanent-identity)). Strongly recommended. |
| `page` | The novel's web page, for people. |
| `subtitle`, `summary` | Tagline and blurb (plain text). |
| `language`, `direction` | Language code (`en`, `hi`, `ar`, `pt-BR`); `ltr`/`rtl` if it can't be worked out from the language. |
| `authors` | `{ name, url, profile, role }`. Roles: `author` (default), `translator`, `editor`, `illustrator`, `narrator`. |
| `cover`, `cover_alt` | Cover picture, and a description of it for people who can't see it. |
| `tags`, `status`, `rating`, `warnings` | Genres; `ongoing`/`completed`/`hiatus`; §6. |
| `rights`, `license`, `rights_contact` | The author's terms in words; the same in a form apps understand; where to send copyright questions ([identity and rights §4](7-identity-and-rights.md#4-copyright-and-licensing)). |
| `ai`, `made` | What the author allows AI systems to do with the text; how the author says it was made ([identity and rights §6](7-identity-and-rights.md#6-ai-what-the-author-allows-and-how-it-was-made)). |
| `proof` | Dated receipts from an outside service ([identity 4.8](7-identity-and-rights.md#4-copyright-and-licensing)). |
| `upcoming`, `schedule` | The next chapters and the usual rhythm (§3.7). |
| `glossary`, `volumes`, `links`, `comments` | §10, §4, §9, [community](4-community.md). |
| `reported` | Views, downloads, supporters and more, as counted by the author's host. Apps label them "reported by the author" ([community §4.3](4-community.md#43-author-reported-numbers)). |
| `review_replies` | The author's answers to reviews ([community §3.5](4-community.md#35-author-replies-to-reviews)). |
| `campaigns`, `signals` | Tags the author uses on links in ads and newsletters; where apps may send anonymous reading reports if the reader agrees ([community §6](4-community.md#6-reading-signals-from-apps-to-the-author)). |
| `original`, `translations`, `related` | Connected novels (§7). |
| `archives`, `total_entries`, `total_chapters` | Long novels (§5). |
| `connect`, `offers` | Buying, signing in and cancelling ([monetization](5-monetization.md)). |
| `copies` | Permanent copies ([permanence §5](6-permanence.md#5-permanent-copies)). |
| `push` | A hub that announces updates instantly (§12.4). |
| `updated` | When anything in the file last changed. Required if the file is signed. |
| `signature` | Where the signature file is (normally `novel.json.sig`). Only a hint so apps know to look; it proves nothing by itself ([permanence §4](6-permanence.md#4-signatures-and-key-pinning)). |
| `moved_to`, `moved_from`, `gone` | Moving or removing (§13). |
| `unlisted` | `true`: please leave this novel out of clubs, catalogs and directories ([discovery 10.4](8-discovery.md#104-authors-who-dont-want-to-be-listed)). |
| `private`, `public`, `reader` | Only in private copies ([monetization §6](5-monetization.md#6-private-copies)). |
| `extensions` | Extra features defined elsewhere ([versions](README.md#built-to-last-versions-and-extensions)). |

### 2.2 The `self` rule

- **2.2.1** `self` MUST be the address the file is served from. If an app fetched a file from somewhere else (other than by following a redirect), it MUST keep using the address it fetched from.
  *Why:* otherwise a copied file could claim to be a different novel and steal its followers.
- **2.2.2** The one exception is a **verified permanent copy** ([permanence §5.2](6-permanence.md#52-reading-from-a-copy)): a mirror serves the author's exact signed file, whose `self` stays the original address.

### 2.3 Kinds

`novel`, `book`, `articles` and `documents` share **exactly the same structure**. Only the words apps use change: chapters, articles or documents. `book` is a finished work released at once. `documents` suits collections of records and public-interest material. An app that only supports novels MAY show the others with its novel screens.

---

## 3. Entries (chapters)

### 3.1 Fields

| Field | What it is |
|---|---|
| `id`, `title`, `published`, `access` | **Required.** Permanent id; title; release time (§3.5); `free` or `locked`. |
| `summary` | A short, spoiler-light teaser or "previously" recap (plain text). |
| `type` | `chapter` (default), `extra` or `notice` (§3.3). |
| `number` | **Required for chapters and extras.** Reading order and displayed number. Decimals allowed (`3.5`). Notices have none. |
| `label` | Shown instead of "Chapter N" (`"Side Story"`, `"Prologue"`). |
| `volume` | A volume id (§4). |
| `content` | Link to the text. **Required for free entries.** Never in public files for locked entries. |
| `content_hash` | Fingerprint of the text file ([permanence §3](6-permanence.md#3-fingerprints-hashes)). |
| `proof` | Dated receipts for this text ([identity 4.8](7-identity-and-rights.md#4-copyright-and-licensing)). |
| `price`, `tier`, `free_on` | For locked entries ([monetization §3](5-monetization.md#3-combining-routes)). A locked entry without `price` is sold only through offers. |
| `updated`, `revision` | Edits (§3.4). |
| `word_count`, `warnings`, `comments`, `extras` | Length; extra warnings for this entry; discussion; §11. |
| `draft` | `true` only in beta readers' private copies (§3.6). |
| `removed` | `true` only in an owner's private copy: the author removed this entry, and the reader keeps it because they own it ([monetization 6.9](5-monetization.md#6-private-copies)). |

### 3.2 Rules

- **3.2.1** Every `id` MUST be unique across the whole novel (main file and archives), and MUST NOT change or be reused, even if the chapter is renumbered, retitled or deleted.
  *Why:* apps remember "read up to here" by id. Insert a missed chapter and the numbers shift, but nobody loses their place.
- **3.2.2** Apps order chapters and extras by `number`, then by `published`. Numbers SHOULD be unique.
- **3.2.3** Chapter details (title, number, dates, price) live **only** in the novel file, never in the `.md` file.
- **3.2.4** An entry is **new** to a reader if its id wasn't there last time their app checked. If a reader's place was in a deleted entry, apps move them to the next entry by number.

### 3.3 Chapters, extras and notices

| `type` | Meaning | Apps |
|---|---|---|
| `chapter` | Main story | Listed in order, counted in progress |
| `extra` | Side story, bonus, special | Listed in order with its `label`. Readers MAY hide extras. |
| `notice` | Author announcement | Not a chapter: shown as news on the novel page, never counted in progress. Always free, no number. |

### 3.4 Revisions and edits

- **3.4.1** When a published chapter is edited, the publisher SHOULD set `updated` and increase `revision.number` (the first version is 1).
- **3.4.2** `revision.note` says what changed. `revision.major: true` means the story changed, not just typos. Apps show "Revised" (with the note) only for major revisions, and never treat a revision as a new chapter.
- **3.4.3** `revision.previous_hash` MAY hold the fingerprint of the previous version, making a checkable edit history like git commits ([permanence §6](6-permanence.md#6-edit-history)).

### 3.5 Release times and early access

- **3.5.1** `published` is when the entry was **first released to anyone**, including paying early-access readers. `free_on` is when a locked entry becomes free for everyone.
- **3.5.2** A public file MUST NOT link to the text of an entry whose `published` time is still in the future.
  *Why:* otherwise scheduled chapters leak early.
- **3.5.3** So an entry appears in the public file when it's first released: as `free`, or as `locked` (early access). To announce chapters that aren't out yet, use `upcoming` (§3.7).
- **3.5.4** Something has to change the public files at the release time. A host that takes [versions prepared in advance](9-publishing.md#5-publishing-a-site) does it by itself, even while the author sleeps. A plain web host can't: there, the author (or a program running for them) uploads the new files at that moment. Writing tools MUST NOT tell an author that a chapter "will come out on Sunday" when nothing will make that happen; they say what's still to do ([author guide](../docs/authors.md#5-scheduling-chapters)).
- **3.5.5** `access` decides what's free. A `locked` entry whose `free_on` has passed is still locked until the host republishes the file with `"access": "free"` and a `content` link, because apps can't open text the public file doesn't link to. Hosts SHOULD republish at `free_on`, like any scheduled release (3.5.4). Until they do, apps keep showing the entry as locked (they MAY say "free soon"), and a host MAY already include it in every private copy ([monetization §6](5-monetization.md#6-private-copies)).
  *Why:* the public file stays the one place that says what's free, so no app ever shows text as free that the host hasn't released.

### 3.6 Drafts, beta readers and editors

Drafting and editing happen in writing tools, outside this format. One thing is supported because it reuses existing parts:

- **3.6.1** A host MAY give beta readers or editors a private copy containing unpublished entries marked `"draft": true`. Apps MUST label drafts clearly.
- **3.6.2** Public files MUST NOT contain drafts.
- **3.6.3** Beta feedback MAY use private comments ([community §2.6](4-community.md#26-private-feedback)).

### 3.7 What's coming: `upcoming` and `schedule`

```json
"schedule": { "text": "Every Sunday, 6 pm India time", "rule": "FREQ=WEEKLY;BYDAY=SU",
              "start": "2026-11-01T18:00:00+05:30", "time_zone": "Asia/Kolkata" },
"upcoming": [
  { "published": "2026-11-29T18:00:00+05:30", "id": "under-the-marsh", "number": 5, "title": "Under the Marsh", "access": "locked" },
  { "published": "2026-12-06T18:00:00+05:30", "number": 6 }
]
```

`upcoming` is the next few chapters. `schedule` is the usual rhythm. Both are plans, not chapters.

- **3.7.1** An item in `upcoming` needs only `published`, the planned time. `id`, `type`, `number`, `label`, `title` and `access` are optional: leave the title out if it would spoil something. At most 50 items, soonest first, all still to come when the file was made.
- **3.7.2** The text, its fingerprint and a summary MUST NOT be in `upcoming`. Anyone can read this file.
- **3.7.3** If `id` is given, it MUST be the id the chapter will have, and it follows the rules for ids (3.2.1).
- **3.7.4** Apps show the next one in the reader's own time ("Next chapter Sunday, 6 pm"). They MUST NOT count upcoming items as chapters, in progress or in totals.
- **3.7.5** Once the time has passed and no chapter has come, apps stop showing that item. They don't call it late.
  *Why:* authors get ill too. A plan shouldn't turn into a public complaint.
- **3.7.6** Apps MAY check once shortly after a planned time, even inside the 15 minutes of 12.3.1, and SHOULD wait a random moment of up to 5 minutes first.
  *Why:* otherwise ten thousand apps ask one small host in the same second.
- **3.7.7** `schedule.text` is for people and is required. `rule` is the same rhythm for programs, written like a calendar's repeat rule ([RFC 5545](https://www.rfc-editor.org/rfc/rfc5545#section-3.3.10), without the `RRULE:` in front). It needs `start` (the first time) and SHOULD have `time_zone`, so that 6 pm stays 6 pm when the clocks change. `pause_until` says "back on this date".
- **3.7.8** If `upcoming` and `schedule` disagree, `upcoming` is right. Apps never make up chapters from `schedule`; they MAY say "usually every Sunday".

---

## 4. Volumes and arcs

```json
"volumes": [ { "id": "part-one", "number": 1, "title": "Part One: The Second Path" } ]
```

Entries point at a volume with `"volume": "part-one"`, and every volume used MUST be listed. Entry numbers continue across volumes (they don't restart), so order is never ambiguous.

---

## 5. Long novels

A file listing 5,000 chapters is over 1 MB, and every reader app would download it every time it checked for news. So:

- **5.1** The main file SHOULD hold only the newest entries (up to about 500, where our checker starts to warn). Older entries move to **archive files**:
  ```json
  "total_entries": 5000,
  "archives": [ { "url": "archive-001.json", "from": 1, "to": 200, "count": 200, "updated": "…", "hash": "sha256-…" } ]
  ```
  *Why 500:* that's roughly 180 KB, which most web hosts shrink to about 30 KB on the way. Most novels never get that long, and never need an archive.
- **5.2** An archive is `{ "spec", "kind": "archive", "novel": <the novel's public self>, "entries": [...] }`.
- **5.3** Every entry is in exactly one file. `count`, `from` and `to` MUST match the archive, and `total_entries` MUST equal all files together. The optional `total_chapters` counts only chapters and extras (not notices), so apps can show "320 chapters" without downloading every archive; if present, it MUST be correct.
- **5.4** New entries go in the main file. When it grows too big, the oldest move into a new archive. Old archives don't change.
- **5.5** An archive's `updated` MUST change whenever it changes. Apps re-download an archive only when its `updated` or `hash` changes, and load archives only when needed: when a reader opens the novel page (which shows the full chapter list), starts from chapter 1, or opens an old chapter. Checking for news never needs archives.

*Tested:* a 5,000-chapter novel has a main file under 100 KB and archives under 100 KB each. Publishing 200 more chapters adds one archive and changes none of the old ones.

---

## 6. Ratings and content warnings

- **6.1** `rating`: `all`, `teen` (13+), `mature` (16+), `adult` (18+, explicit). Missing means unrated: apps MAY ask readers whether to show unrated novels. **Many apps and directories hide unrated novels, because they can't know what's inside** ([discovery 3.1](8-discovery.md#31-search)). So writing tools SHOULD ask the author for a rating before the first chapter goes out, and say why.
- **6.2** Apps SHOULD hide `adult` novels unless the reader chose to see them. Age checks are up to each app and local law.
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

A rewrite is a new novel (readers keep their progress and comments on the old one, and can choose). Small edits are revisions (§3.4). Series order lives in the author profile (§8).

---

## 8. Author profiles (one author, many books)

One `author.json` per author ([schema](../schema/author.schema.json), [example](../examples/tamsin-vale/author.json)) with name, bio, avatar, links, **all their novels**, **series** in reading order, signing **keys**, and optional author-wide **offers** ([monetization §2.4](5-monetization.md#24-author-wide-offers)).

- **8.1** `novels` lists every novel (newest first), including ones on other domains. Every novel in a `series` MUST also be in `novels`.
- **8.2 Verification.** Apps show a novel as "by" a profile only if **both** point at each other: the novel's `authors[].profile` is the profile's `self`, and the profile lists the novel.
  *Why:* anyone can type any name, but only whoever runs the profile can add a novel to it. So this shows that the novel and the profile belong together. It doesn't show who the person behind them is ([identity 2.3](7-identity-and-rights.md#2-pen-names-and-anonymity)).
- **8.3** Readers can **follow an author** to hear about new novels ([readers 3.3](3-readers.md#3-following-and-the-library)).
- **8.4** Pen names are separate profiles. Co-authors each list the novel. A profile can move with `moved_to`, like a novel (§13).

---

## 9. Links and social profiles

```json
"links": [ { "type": "community", "title": "Saltmere reader community", "url": "https://community.example/saltmere" } ]
```

`type` is `website`, `newsletter`, `community` (forums, chat groups), `support` (membership and donation pages), `shop` (merchandise, print books), `social`, `wiki` or `other`. Links MUST be `https`; there are at most 20; apps SHOULD show the domain before opening. A simple typed list works for any service, today's and future ones.

---

## 10. Glossary

An optional file ([schema](../schema/glossary.schema.json), [example](../examples/the-salt-lantern/glossary.json)). Each term has an `id`, `name`, `type` (`character`, `place`, `thing`, `group`, `term`), `description`, and optionally `aliases`, `image` + `image_alt`, a longer wiki-style `article` (a Serial Markdown file), `related` term ids, and `first_appears` (an entry id).

- **10.1** Apps SHOULD hide terms whose `first_appears` the reader hasn't reached, to avoid spoilers.
- **10.1.1** Hiding isn't enough: anyone can open the file itself. So publishers SHOULD leave a term out until its `first_appears` entry has been released, and SHOULD NOT name its id in another term's `related` before then. (In 2.0 this becomes a MUST.)
  *Why:* a term called "Maren's father, alive after all" spoils the chapter just by being in the file, and so does the id `marens-father`.
- **10.2** A community-edited fan wiki stays outside the format: link to it with a `wiki` link. The glossary is the author's official version.

---

## 11. Extras on an entry

All optional, in `extras`. Apps MAY ignore any of them.

| Extra | Shape | Notes |
|---|---|---|
| `narration` | `{ url, type, access, duration_seconds, by }` | A recorded reading. Without one, apps MAY use device read-aloud. |
| `voice_notes` | `[{ url, type, title, position }]` | Spoken author's notes, `before` or `after` (default). |
| `notes` | `[{ text, position }]` | Written author's notes in Serial Markdown, **with links allowed** ([text §7](2-text.md#7-author-notes)). Apps can collapse them and skip them in read-aloud. |
| `moods` | `[{ scene, mood, music }]` | A suggested feeling per scene, or for the whole chapter if `scene` is missing. |

- **11.1** `type` is an audio type such as `audio/mpeg`.
- **11.2** **Paid audio** has `"access": "locked"` and **no `url`** in public files. The link appears only in buyers' private copies.
- **11.3** A mood's `scene` MUST NOT be higher than the chapter's scene count ([text §4](2-text.md#4-scenes-and-paragraph-numbers)). Moods SHOULD use `calm`, `happy`, `sad`, `romantic`, `tense`, `action`, `mysterious`, `eerie`, `epic`. A word can't break copyright, and each app can match it to its own licensed music.
- **11.4** `music` is an optional suggested track `{ url, title, artist, license }`. `license` is required: the author MUST have the right to share it. Apps MUST NOT play music unless the reader turned music on.

---

## 12. Finding novels and keeping up to date

### 12.1 From a web page

The novel's web page MUST include, in its HTML `<head>`:

```html
<link rel="alternate" type="application/vnd.openserial+json" href="/novel.json" title="The Salt Lantern">
```

The same tag can point at an `author.json`; apps read `kind` to tell which it is. A page MAY have several.

- **12.1.1 Permanent names.** `application/vnd.openserial+json`, `web+openserial:`, `/.well-known/openserial.json`, `/.well-known/openserial-directory.json`, the permission names that start with `openserial:`, and the preview messages (`open-serial/preview-…`) never change in 1.x, even if the project itself gets another name.
  *Why:* they're written into every published page and every app. Changing one would break links that people already saved.

### 12.2 Links apps must handle

A web page with that tag · a novel file · an author profile · a share link ([readers §10](3-readers.md#10-sharing)) · a Follow link (`web+openserial:…`) · a reader's personal link ([monetization §6](5-monetization.md#6-private-copies)) · a gift link ([monetization 7.7](5-monetization.md#7-the-connect-flow)).

Personal links and gift links are for apps at the level "Unlocks". Other apps say plainly what the link is and offer the free chapters ([readers 1.2](3-readers.md#1-what-every-reader-app-must-do)).

### 12.3 Checking for updates

- **12.3.1** **Automatic** checks (for the Library, in the background) SHOULD NOT happen more than once every 15 minutes per file. When a reader **deliberately** opens a novel page, a link, or presses "check now", apps SHOULD fetch again (a cheap "has it changed?" request), so readers never see a stale page they just asked for.
- **12.3.1a** Apps SHOULD ask "has it changed?" (`If-None-Match` / `If-Modified-Since`) so unchanged files cost almost nothing. Web apps can do this by letting the browser's cache revalidate (for example `cache: 'no-cache'`) instead of setting these headers themselves, which would trigger an extra pre-flight request many static hosts reject.
- **12.3.2** On `429` or `503`, apps wait for `Retry-After`. After repeated failures they back off (for example doubling the wait, up to a day).
- **12.3.3** `404` may be temporary. Apps keep trying with back-off for 30 days, then show "not available" and try to re-find the novel (§13.4) or a permanent copy.

### 12.4 Instant updates (optional)

`push` names a [WebSub](https://www.w3.org/TR/websub/) hub (a web standard that works for any file). The host pings it on each change, and subscribed reader services hear about new chapters within seconds.

---

## 13. Hosting, moving and taking down

### 13.1 Hosting

- **13.1.1** HTTPS, and `Access-Control-Allow-Origin: *` on every file, including private copies, so web-based reader apps can load them. Hosts SHOULD also send `Access-Control-Expose-Headers: ETag, Last-Modified, Retry-After`: browsers hide these headers from web apps otherwise, and web apps need `Retry-After` to back off politely.
- **13.1.2** Chapter files as `text/markdown; charset=utf-8`, JSON as `application/json`.
- **13.1.3** Size guidance: novel and archive files under 1 MB, chapters under 1 MB, pictures under 2 MB and 4096 px.
- **13.1.4** Free novels are plain static files that any web host can serve. Paid chapters need a host with a server ([monetization §6](5-monetization.md#6-private-copies)). A writing tool can hand finished files to a host in a standard way ([publishing](9-publishing.md)). For locked text that is still between the tool and the host (an upload, a private folder), like drafting (§3.6): locked text is never in the public files or in a bundle.
- **13.1.5** Publishing tools SHOULD replace files in a way that never leaves the host half-updated (for example upload new chapter files first and the novel file last), so a reader checking mid-upload never sees links to missing files.
- **13.1.6 Shared addresses.** Many rules here trust "the same host": personal links ([monetization 6.3](5-monetization.md#6-private-copies)), replies to reviews, the page where readers pay. That only works if one author can't put files under another author's address. A service with several authors MUST give each one either their own host name (`rhea.host.example`) or their own folder directly under the host, whose name starts with `@` (`https://host.example/@rhea/`). At such an address, "the same host" means **the same `@` folder**. A folder without the `@` isn't a border: apps can't tell it from an ordinary folder of one author's site.
  *Why:* otherwise a stranger at the same service could make a "personal link" for somebody else's novel, and apps would believe it.
  - Where a rule asks for a **different** host (13.2.1), another `@` folder on the same host isn't enough: whoever breaks into the host has both.

### 13.2 Moving

1. Put the files on the new host: new `self`, and the old address in `moved_from`.
2. Set `moved_to` in the **old** file, and SHOULD also redirect the old address permanently (301). Keep both online as long as possible (at least 6 months).
3. Update the author profile's `novels` to the new address.

- **13.2.1** An app switches a follow to a new address automatically only if the move is **confirmed** in a way the old host alone couldn't fake:
  - the new file is signed with a key the app already pinned for this novel ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)), **or**
  - the author profile (on a different host from the old novel address) lists the new address. This is the profile the app already knew **before** the move was announced, not one that the old address names now.

  Otherwise the app MUST ask the reader ("This novel says it moved to newhost.example. Follow it there?").
  *Why:* if the old host is hacked, the attacker controls `moved_to`, `moved_from` and redirects, so none of those prove anything alone. The same goes for which profile the old file points at. Test cases: [`tests/vectors/moves.json`](../tests/vectors/moves.json).
- **13.2.2** A redirect counts the same as `moved_to`: followed for reading, but the follow is updated only when confirmed under 13.2.1.
- **13.2.3** At most 5 moves in a row, and stop if an address repeats (a loop).
- **13.2.4** Progress carries over, because entry ids don't change.

### 13.3 Taking down

- **13.3.1** The author serves a novel file with `"gone": true` (title and authors kept, no entries), or the host answers `410 Gone`.
- **13.3.2** Apps stop showing the novel as available and stop checking it. Chapters the reader **owns** stay readable ([monetization §8](5-monetization.md#8-what-happens-when)).

### 13.4 When the old host won't cooperate

If a host shuts down, bans an author, or refuses to set `moved_to`, readers can still find the novel: apps SHOULD re-check the **author profile** for a novel with the **same `id`**, signed with the same pinned key, and offer to follow it there. Authors keep their profile on a domain they control for exactly this reason.

*Why:* no platform should be able to trap a novel by refusing to let it go.
