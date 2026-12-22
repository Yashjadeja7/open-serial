# Open Serial 1.0 *(release candidate)*

> **Status:** Release Candidate 2, 2026-12-17. The design is complete and the file formats are fully tested (547 automated tests for the standard and its reference servers, plus end-to-end tests between the reader app, the author app, the reference author host and the reference account provider). RC2 settles the questions those servers raised ([changes since RC1](CHANGES.md)); every change is a clarification or an addition, so RC1 files stay valid. Behaviour that still needs a running app (marked "Spec only" in [edge cases](edge-cases.md)) will be tested in the reader apps. After that, and once no breaking changes have been needed, this becomes **1.0 final**.
> **Working name:** "Open Serial" is a placeholder. **License:** spec CC BY 4.0, code Apache 2.0 ([LICENSING.md](../LICENSING.md)); implementing the standard is free for everyone.

## What this is

Open Serial is an **open file format and set of rules for serialized writing**, starting with web novels. It is a new format, not built on any older one.

It works like podcasts in one way: **the author hosts the files, and any app can read them.** Readers follow novels from whatever app they like and keep one Library across all of them. Authors own their page, keep their rights, get paid directly, and can move whenever they want, taking their readers with them.

## The documents

| # | Document | What it covers |
|---|---|---|
| 1 | [Core](1-core.md) | The novel file, chapters, volumes, revisions, long novels, translations, author profiles, links, finding novels, hosting, moving |
| 2 | [Chapter text](2-text.md) | Serial Markdown: the small formatting language for chapters and author notes |
| 3 | [Readers](3-readers.md) | What reader apps do, the Library, sharing, accounts, sync, bookmarks, highlights, notes and shelves |
| 4 | [Community](4-community.md) | Comments, reviews and popularity metrics |
| 5 | [Monetization](5-monetization.md) | Every way creators earn, how routes combine, private copies, the connect flow |
| 6 | [Permanence](6-permanence.md) | Signatures, key pinning, permanent copies, peer-to-peer sharing |
| 7 | [Identity and rights](7-identity-and-rights.md) | Pen names and anonymity, what can reveal an author, copyright and licenses, complaints, piracy and tracing |
| 8 | [Discovery](8-discovery.md) | Catalogs, directories and search, standard lists (new, updated, popular, genres), announcements, fairness |
| | [Scenarios](scenarios.md) | Everyday situations for readers, authors and others, and how each is handled |
| | [Edge cases](edge-cases.md) | Unusual situations, what should happen, and the test that checks each one |
| | [Terms](terms.md) | Plain-words explanations of every technical term |
| | [Changes since RC1](CHANGES.md) | What Release Candidate 2 clarified and added, notes for 2.0, and what's left open |

Practical guides: [how money works](../docs/earning.md), [FAQ](../docs/faq.md), [for app makers](../docs/app-makers.md) and [for authors](../docs/authors.md).

## How to read the rules

**MUST** / **MUST NOT** = a hard rule. **SHOULD** / **SHOULD NOT** = strongly recommended. **MAY** = optional.

Rules are numbered (for example **core 5.3**) so tests, bug reports and apps can point at them. "Why" notes explain the reasoning.

## Roles

| Role | What they do | Follows |
|---|---|---|
| **Publisher** (author or host) | Puts novel files online | Core, Chapter text |
| **Reader app** | Shows novels, keeps the Library | Core, Chapter text, Readers |
| **Account provider** *(optional)* | One sign-in and Library sync across apps | Readers §6–8 |
| **Paid host** *(optional)* | Sells and delivers locked chapters | Monetization |
| **Mirror** *(optional)* | Keeps permanent copies when authors allow it | Permanence |

One person or company can play several roles. No role needs anyone's permission: there is no central server and no registration.

## Files

| File | `kind` | Schema |
|---|---|---|
| `novel.json`: a novel's table of contents | `novel` (also `book`, `articles`, `documents`) | [novel](../schema/novel.schema.json) |
| `archive-NNN.json`: older entries of a long novel | `archive` | [archive](../schema/archive.schema.json) |
| `glossary.json`: characters, places, terms | `glossary` | [glossary](../schema/glossary.schema.json) |
| `author.json`: an author's profile, novels, series, keys | `author` | [author](../schema/author.schema.json) |
| `*.md`: chapter text | none | [2-text](2-text.md) |
| `*.sig`: proof a file came from its author | `signature` | [signature](../schema/signature.schema.json) |
| `library.json`: a reader's Library | `library` | [library](../schema/library.schema.json) |
| A shareable reading list | `list` | [list](../schema/list.schema.json) |
| `/.well-known/openserial.json`: an account provider | `account-provider` | [provider](../schema/provider.schema.json) |
| A reader app's client info | `client` | [client](../schema/client.schema.json) |
| A catalog of novels; a directory's info; search results | `catalog`, `directory`, `search-results` | [catalog](../schema/catalog.schema.json), [directory](../schema/directory.schema.json), [search results](../schema/search-results.schema.json) |
| An author's replies to reviews | `review-replies` | [review replies](../schema/review-replies.schema.json) |
| Comments, reviews, popularity totals (API responses) | `comments`, `reviews`, `stats` | [comments](../schema/comments.schema.json), [reviews](../schema/reviews.schema.json), [stats](../schema/stats.schema.json) |

Every JSON file starts with `"spec"` (version) and `"kind"` (file type).

---

## Built to last: versions and extensions

- **V1.** Every file says `"spec": "1.x"`. An app built for 1.0 MUST read every 1.x file.
- **V2.** Minor versions (1.1, 1.2 and so on) only **add**: new optional fields, new file kinds, new values in open lists. They never remove anything, change a meaning, or make something required. A 1.0 file is valid forever.
- **V3.** Apps MUST ignore fields they don't understand, and MUST treat unknown **values** as shown below. Unknown file kinds are skipped.
- **V4.** Breaking changes need 2.0. 1.x apps then say "please update" instead of misreading the file.
- **V5. Extensions.** Anyone can add features in an `extensions` object, keyed by a web address that names and documents the extension: `"extensions": { "https://fanart.example/ext/v1": { … } }`. Apps that don't know an extension ignore it. Popular extensions can later join a 1.x version.
- **V6.** The published schemas accept unknown values, so files from later versions still pass. The validator **warns** about them, because today they're usually typos.

### What to do with unknown values

| Field | Unknown value means | Why |
|---|---|---|
| `access` | Locked, with no way to unlock | Never show something as free by mistake |
| `rating` | `adult` (hidden unless the reader opted in) | Safe for younger readers |
| entry `type` | Don't show the entry | It may not be a story chapter |
| offer `type`, subscription `period` | Don't show the offer | Never sell something the app can't describe |
| signature `algorithm`, key `type` | "Can't check", which is not the same as "invalid" | Newer cryptography mustn't look like tampering |
| `status` | Show no status | |
| author `role` | Show the name without a role | |
| `rel` | Ignore that related link | |
| link `type` | `other` | |
| `position` (notes) | `after` | |
| glossary `type` | `term` | |
| `direction` | Work it out from `language` | |
| `mood`, `warnings` | Show the word as-is (moods: no music) | Free-text by design |
| `kind` (whole file) | Skip the file | |

---

## Decisions still needed

None of these change the file format.

| # | Decision | Who |
|---|---|---|
| 1 | **Final name** and web media type (`application/vnd.openserial+json` is a placeholder) | Project owner |
| 2 | **Shared coin wallet:** whether one platform may hold readers' prepaid money | Project owner and a chartered accountant (RBI rules in India, similar elsewhere) |
| 3 | **Tax on prices:** how GST/VAT is included and shown | Chartered accountant |
| 4 | **Age checks** for adult novels | Lawyer |

## Changelog

- **After rc.2 (2026-12-22).** Additions from redesigning both apps: catalogs built by a program (discovery 2.7) and showing stories from live sources (discovery §9). How the two apps connect is written up in [connected apps](../docs/connected-apps.md).
- **1.0-rc.2 (2026-12-17).** Questions from building the reference author host and account provider, settled ([full list](CHANGES.md)), all as clarifications or additions:
  - **Connect flow:** the token request is a form (JSON accepted too); sign-in tokens without refresh; `cancelled` vs `failed`; gift links; asking for a wait unlock; `entry` and `offer` together.
  - **Money:** volume bundles cover later entries; an entry's price buys its text; free after waiting is per reader and borrowed; author-wide offer ids; owned entries the author removed stay in private copies (new optional `removed`); `access` decides after `free_on`.
  - **Accounts and sync:** `localhost` providers and client info while testing; scopes including `openserial:reviews`; ID token algorithms; refreshing from one place; apps without the private scope can't change personal links; one `ETag` per stored Library.
  - **Community:** one comments `api` per novel; the answers to likes, reports and deletes; reviews edited at their own address; `novel_id` is a claim; totals counted by address, and what each one means.
  - **Previews:** the optional writing-desk-to-reader preview exchange (permanence 5.6).
- **1.0-rc.1 (2026-11-29).**
  - **New:** author profiles and series; volumes, side stories and notices; revisions, drafts and scheduling; archives for long novels; translations and related novels; ratings and warnings; links; images; right-to-left text; author notes with links; sharing and reading lists; Library sync; comments and reviews; every monetization route and their combinations, coins, regional prices and sales; the connect flow; signatures with key pinning; permanent copies; versions and extensions.
  - **Then hardened** after an independent review: picture-link and redirect security, move and private-copy hijack protection, open value lists, private copies as overlays, safer Library merging.
  - **Then tested in real apps**: an author app and a reader app built on the spec, plus end-to-end tests between them ([interop](../interop/README.md)). Their feedback added `total_chapters`, a `signature` hint, `wait_until`, the reading position `number`, CORS expose headers, the "automatic vs deliberate check" rule, safe upload order, and clearer rules for archives, imports, unchecked copies and bundles.
  - **Discovery and community**: catalogs (signed, searchable offline), directories with a standard search and standard lists (new, updated, popular, rising, completed, free, genres), announcements shared between directories, open indexes, a shared genre vocabulary, web-search guidance and fairness rules; chapter reviews and author replies to reviews. Reference search tool.
  - **Identity, rights and everyday use** (from an everyday-scenarios review): pen names and anonymity guidance, `license` and `rights_contact`, fan-work credit (`based-on`), a reference tracing tool for leaked chapters, no DRM; bookmarks, highlights, notes and shelves in the Library; tap-a-name glossary links; chapter summaries; account deletion.
  - **Popularity metrics**: followers, readers, chapters and minutes read, caught up, finished, readers per chapter, rating breakdown, reading lists (from account providers, as privacy-protected totals), plus author-reported views, downloads, supporters, unlocks, comments and likes.
- **0.1 (2026-11-29).** First draft (git commit `231ecd5`).
