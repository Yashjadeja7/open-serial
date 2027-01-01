# Open Serial 1.0 *(release candidate)*

> **Status:** Release Candidate 4, 2026-12-24. Files made for earlier candidates stay valid. [What changed](CHANGES.md), and [what is proven](#what-is-proven-and-what-isnt).
> **Working name:** "Open Serial" is a placeholder. **License:** spec CC BY 4.0, code Apache 2.0 ([LICENSING.md](../LICENSING.md)). Implementing it is free for everyone.

Open Serial is a file format for stories that come out in chapters. It works like podcasts: **the author puts files online, and any app can read them.** There's no central server and nobody to ask for permission.

## You need less than you think

| You want to | Read | That's about |
|---|---|---|
| Put a novel online | [The smallest novel](1-core.md#start-here-the-smallest-novel) | 1 page |
| Build a reading app | [The nine steps](3-readers.md#11-level-1-opens), and look things up in [core](1-core.md) and [chapter text](2-text.md) | 3 pages |
| Build a writing tool | [Core](1-core.md) §1–3, 5, 6 and 13.1, then [seals](6-permanence.md#for-authors-and-their-tools) | 6 pages |
| Sell chapters | [Buying](5-monetization.md) | 8 pages |

A hands-on start, with code: [build a reader](../docs/build-a-reader.md) and [publish from your site](../docs/publish-from-your-site.md).

## The documents

**The standard.** These five parts are fixed once 1.0 is final:

| # | | What it covers |
|---|---|---|
| 1 | [Core](1-core.md) | The novel file, chapters, long novels, author profiles, hosting, moving |
| 2 | [Chapter text](2-text.md) | Serial Markdown: bold, italics, scenes, pictures |
| 3 | [Reading apps](3-readers.md) | What an app does at each level, the Library, sharing, accounts |
| 5 | [Buying and supporting](5-monetization.md) | Offers, prices, personal links, the way to the author's shop and back |
| 6 | [Seals and permanent copies](6-permanence.md) | How an app notices that a text was changed |

**Companions.** Separate agreements between services around novels. They work today and can grow at their own pace. An app is complete without them:

| # | | What it covers |
|---|---|---|
| 4 | [Community](4-community.md) | Comments, reviews, popularity, an author's own numbers |
| 7 | [Names, rights and AI](7-identity-and-rights.md) | Pen names, licenses, AI wishes, copied stories |
| 8 | [Discovery](8-discovery.md) | Catalogs, directories, clubs |
| 9 | [Publishing](9-publishing.md) | Accounts for authors, chapters that come out by themselves |

**Next to them:** [terms](terms.md) in plain words, [changes](CHANGES.md), and [drafts](drafts.md), ideas that are not part of 1.0.

## Levels

A program says which level it reaches. Each one includes the one before.

| Reading apps | What a reader can do |
|---|---|
| **Opens** | Read any free novel from its link |
| **Keeps** | Follow novels, read offline, take the Library along |
| **Unlocks** | Buy chapters, open personal links and gifts |

| Websites with novels | What they need |
|---|---|
| **Files** | A novel file and its texts on any web host that lets web apps read them |
| **Sealed** | The same, with a [seal](6-permanence.md#4-signatures-and-key-pinning) |

Apart from these, a website can have a server that sells chapters, takes comments or counts. Any one of them alone is fine, with or without a seal.

`node tools/check-address.js https://…` looks at a novel's address the way an app does, and says which level it reaches and what's missing. For a folder on your computer: `node tools/validate.js <folder>`.

## How to read the rules

**MUST** = a hard rule. **SHOULD** = strongly recommended. **MAY** = optional. Rules have numbers (**core 5.3**), so tests and bug reports can point at them. A number that's missing was a rule once, and is never used again. If a text and a [schema](../schema/) disagree, the text is right, and please [report it](../CONTRIBUTING.md).

## Files

| File | `kind` and schema |
|---|---|
| `novel.json`: a novel's table of contents | [`novel`](../schema/novel.schema.json) (also `book`, `articles`, `documents`) |
| Older entries of a long novel | [`archive`](../schema/archive.schema.json) |
| Characters, places, terms | [`glossary`](../schema/glossary.schema.json) |
| `author.json`: an author's profile, novels, keys | [`author`](../schema/author.schema.json) |
| `*.sig`: a seal | [`signature`](../schema/signature.schema.json) |
| `library.json`: a reader's Library; a reading list | [`library`](../schema/library.schema.json), [`list`](../schema/list.schema.json) |
| An account provider; an app's client info | [`account-provider`](../schema/provider.schema.json), [`client`](../schema/client.schema.json) |
| Lists of novels | [`catalog`](../schema/catalog.schema.json), [`directory`](../schema/directory.schema.json), [`search-results`](../schema/search-results.schema.json) |
| Comments, reviews, replies, popularity | [`comments`](../schema/comments.schema.json), [`reviews`](../schema/reviews.schema.json), [`review-replies`](../schema/review-replies.schema.json), [`stats`](../schema/stats.schema.json) |
| An author's numbers | [`analytics`](../schema/analytics.schema.json) |
| An author's account | [`desk`](../schema/desk.schema.json), [`site`](../schema/site.schema.json), [`publish-status`](../schema/publish-status.schema.json), [`locked-key`](../schema/locked-key.schema.json) |
| [Drafts](drafts.md) | [`signals`](../schema/signals.schema.json), [`comment-counts`](../schema/comment-counts.schema.json), [`pictures`](../schema/pictures.schema.json) |

The schemas' `$id` addresses (`https://openserial.example/…`) are names, not pages: load them from the [`schema/`](../schema/) folder and keep them together.

---

## Versions and extensions

- **V1.** Every file says `"spec": "1.x"`. An app built for 1.0 MUST read every 1.x file.
- **V2.** Minor versions only **add**: optional fields, file kinds, values. They never remove anything, change a meaning, or make something required. A 1.0 file is valid forever.
- **V3.** Apps MUST ignore fields they don't know, and MUST treat unknown **values** as shown below.
- **V4.** Breaking changes need 2.0. 1.x apps then say "please update" instead of misreading the file.
- **V5. Extensions.** Anyone can add features in an `extensions` object, keyed by a web address that documents them: `"extensions": { "https://fanart.example/ext/v1": { … } }`.

### What to do with unknown values

| Field | Treat an unknown value as | Why |
|---|---|---|
| `access` | Locked, with no way to unlock | Never show something as free by mistake |
| `rating` | `adult` | Safe for younger readers |
| entry `type` | Not there | It may not be a story chapter |
| offer `type`, `period`; a price's `currency` | Not there | Never sell something the app can't describe |
| signature `algorithm`, key `type` | "Can't check", never "invalid" | Newer cryptography mustn't look like tampering |
| key `use` | A key that can't sign novels | It was made for something else |
| `kind` of a file | A file to skip | |
| `status`, author `role`, `made` | Missing | |
| related `rel` | A link to ignore | |
| link `type` | `other` | |
| `position` of a note | `after` | |
| glossary `type` | `term` | |
| `direction` | Missing: work it out from `language` | |
| `warnings` | A word to show as it is | Free text by design |
| names in `ai` | Not there. It never means yes | Only what the author said counts |

---

## What can change, and what can't

**In the five parts of the standard, nothing changes its meaning before 2.0**, starting with 1.0 final. That includes the technical names with "openserial" in them ([core 12.1.1](1-core.md#121-from-a-web-page)), even if the project gets another name. The companions keep every field and address too, but may add to them more freely. Drafts can change or disappear.

## What is proven, and what isn't

A rule that no program follows is only a good intention. As of 24 December 2026:

| Part | Tried between separate programs |
|---|---|
| Novel files, text, archives, translations, early access; Library, export, merging; seals; catalogs and clubs | **Yes:** reading app and writing app, [end to end](../interop/README.md) |
| Buying, gifts, restoring | **Yes, with test cards only.** No real money has moved |
| Sign-in, sync, publishing from an account, numbers | **Yes, on test servers.** No public service runs yet |
| Changing keys, moving with your readers | Rules, code and test cases. No writing tool makes a move yet |
| Everything in [drafts](drafts.md) | **No** |

All of these programs were written by the same people. So before 1.0 is final we want two things: a reading app at the level "Keeps" written by somebody else from this text alone, and one real novel moved between two hosts without losing its readers. The file type `application/vnd.openserial+json` also has to be registered with IANA by then.

## Questions this standard gets

| | |
|---|---|
| **Why not RSS?** | A feed lists what's new. It doesn't know chapter 1 from chapter 300, volumes, locked chapters, or where a reader is. Anyone can still make a feed from a novel file. |
| **Why not EPUB?** | An EPUB is a finished book in one file. A serial grows every week, and readers would download the whole book each time. Apps can make an EPUB from a novel file, and Serial Reader does. |
| **Why not ActivityPub?** | It sends messages between servers, so every author would need a running server. Here, two files on any web host are enough. For authors who want readers there, one shared [bridge](drafts.md#d11-following-from-mastodon) does it for them (a draft). |
| **What if this project dies?** | The files are plain JSON and text on the author's own address. They stay readable without us. |
| **Who decides?** | Today the project owner. [How changes are made](../CONTRIBUTING.md), and what happens after 1.0. |
| **What if the author's website dies?** | Apps keep what they saved, and the author can [move](1-core.md#132-moving). If they allowed copies, a [mirror](6-permanence.md#5-permanent-copies) goes on. |

More in the [FAQ](../docs/faq.md).

## Still open

The final name; tax on prices (needs an accountant); age checks for adult novels (needs a lawyer).
