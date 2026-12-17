# 4. Community: comments and reviews

## 1. Who holds what

| | **Comments** | **Reviews** |
|---|---|---|
| What | Conversation about a chapter or the novel | A 1–5 rating and opinion of the whole novel |
| Held by | The **author's host** | The **reader's account provider** |
| Moderated by | The author and their host | The provider |
| Can the author delete them? | Yes: it's their space | **No** |

*Why:* comments are the author's community, like their living room, so they should be able to keep it friendly. Reviews are advice to other readers, and if authors could delete bad reviews, ratings would mean nothing. So reviews live with readers, and apps and directories collect them from many providers.

---

## 2. Comments

```json
"comments": { "page": "https://saltlantern.example/discuss", "api": "https://saltlantern.example/api/comments" }
```

- **2.1** `page` is a normal web page that apps open in a browser. `api` lets apps show and post comments inside the app. At least one is present. An entry can have its own `comments`.
- **2.1.1** A comments `api` belongs to one novel. Its requests name entries by id, and ids are only unique within a novel (no request names the novel), so a host with several novels gives each its own `api` address, for example `<novel folder>/api/comments`.
- **2.2** If a novel has no `comments`, apps MUST NOT add their own public comment section for it.
  *Why:* comments are the author's space, and an app can't take that over.

### 2.3 Reading

`GET {api}?entry=<id>&after=<cursor>&limit=<n>` returns one page ([schema](../schema/comments.schema.json), [example](../examples/the-salt-lantern/comments-page.json)):

- Leave out `entry` for comments on the whole novel. `limit` defaults to 50 (max 200). `next` is the cursor for the next page; no `next` means the last page.
- `parent` makes a reply. Apps SHOULD show two levels and flatten deeper replies.
- `author.is_author` marks the author (highlight it). `level`/`label` show supporter level.
- `deleted: true` comments have no text. Show "comment removed" so replies still make sense.

### 2.4 Paragraph comments

A comment MAY have `paragraph` ([text §4](2-text.md#4-scenes-and-paragraph-numbers)) and `revision` (the entry's revision number when it was written). Apps MAY show counts beside paragraphs. If the entry's current revision differs, or the paragraph no longer exists, apps show the comment at the end, because edits can shift paragraph numbers.

### 2.5 Posting

The reader first signs in to the author's host through the connect flow ([monetization §7](5-monetization.md#7-the-connect-flow)) with `action=signin`, which gives the app a token **for that host only**.

| Request | Meaning |
|---|---|
| `POST {api}` `{ entry, paragraph, revision, parent, text, spoiler }` | Post; returns `201` and the comment |
| `DELETE {api}/{id}` | Delete your own comment |
| `POST` / `DELETE {api}/{id}/like` | Like or unlike |
| `POST {api}/{id}/report` `{ reason }` | Report to the author and host |

- **2.5.1** Comment text uses inline styles only (bold, italic, underline): no links, headings or pictures, max 10,000 characters.
  *Why no links?* Comment spam is mostly links.
- **2.5.2** `spoiler: true` comments MUST stay hidden until the reader taps to show them.
- **2.5.3** Hosts decide rate limits, moderation and who may comment. Hosts SHOULD let authors hide, delete and pin comments, and block readers.
- **2.5.4 Answers.** Posting answers `201` with the comment. Deleting answers `204`. Like and unlike answer `200` with `{ "id", "likes", "liked" }`: the comment's new number of likes, and whether this reader likes it now; liking twice or unliking twice isn't an error. Reporting answers `202` (received, for the author and host to look at); apps rely on the status, not on a body. `401` means the host's sign-in has ended or was never made: the app signs in again with `action=signin` ([monetization 7.9](5-monetization.md#7-the-connect-flow)).

### 2.6 Private feedback

A host MAY run a comments `api` visible only to the author, for beta-reader and editor feedback on drafts. Its address appears only in beta readers' private copies.

---

## 3. Reviews

### 3.1 Reading and writing

The reader's provider publishes reviews at its `reviews` address ([readers 6.2](3-readers.md#6-accounts-one-login-across-apps-optional), [schema](../schema/reviews.schema.json), [example](../examples/account-provider/reviews.json)):

| Request | Meaning |
|---|---|
| `GET {reviews}?novel=<public address>` or `?novel_id=<id>` | Public list of reviews, with `next` paging |
| `POST {reviews}` `{ novel, novel_id, rating, title, text, spoiler, read_up_to }` | Write a review (token with scope `openserial:reviews`) |
| `PUT {id}`, `DELETE {id}` | Edit or delete your own review, at its own address (3.1.1) |

- **3.1.1 A review's address.** A review's `id` is its own permanent address, and apps edit or delete a review by sending `PUT` or `DELETE` to that `id` (written `{reviews}/{id}` in 1.0-rc.1). Providers SHOULD give reviews addresses under their `reviews` address (`{reviews}/<review>`), so that both readings name the same address. Writing answers `201` with the review. Writing a second review of the same novel or chapter (3.2.2) SHOULD answer `409` with the existing review's address in `Location`, so the app can edit that one instead.

### 3.2 Rules

- **3.2.1** `rating` is a whole number from 1 to 5. Text uses inline styles only.
- **3.2.2** One review per reader per novel. Editing replaces it and sets `edited`.
- **3.2.3** `read_up_to` says how far the reviewer had read. Apps SHOULD show it ("read to chapter 4").
- **3.2.4** `verified_reader: true` means the provider saw this reader actually read the novel. Providers decide how, and SHOULD say.
- **3.2.5** `reviewer.id` is a stable public id at that provider, never an email.
- **3.2.6** `spoiler: true` reviews stay hidden until tapped.
- **3.2.7** `novel_id` (the novel's permanent id) keeps reviews together when a novel moves.
- **3.2.8** A review's `novel` and `novel_id` are what the reviewer's app said; providers don't fetch novels to check them. So a matching `novel_id` alone doesn't show that a review is about a novel. Collectors SHOULD count a review for a novel only if its `novel` is one of that novel's addresses: its current address, or one it moved from where the move is confirmed ([core 13.2.1](1-core.md#132-moving)). Asking a provider for `?novel_id=` finds reviews written under older addresses; collectors then check each review's `novel` the same way.
  *Why:* anyone can name any id. Without this, a reader who really read a copy at another address, or a fake novel claiming a popular novel's id, could add "verified" reviews to the real one.

### 3.3 Collecting reviews

Apps and directories collect reviews from the providers they know. A review's `id` is a permanent address, so it's never counted twice. Averages SHOULD show how many reviews they're based on.

**Known limit:** fake reviews. Collectors SHOULD weight reviews by `verified_reader` and by how much they trust each provider. A file format can't solve this alone.

### 3.4 Chapter reviews

A review MAY be about **one chapter** instead of the whole novel: it then has `entry` (the chapter's id). One review per reader per chapter. Apps SHOULD show chapter reviews on that chapter, and SHOULD NOT mix their stars into the novel's overall rating. (Quick reactions and discussion on a chapter are comments, §2.)

### 3.5 Author replies to reviews

Reviews belong to readers, and replies belong to the author: each stays under its owner's control.

- **3.5.1** The author publishes replies on the **novel's own host**, at the address named by `review_replies` in the novel file ([schema](../schema/review-replies.schema.json), [example](../examples/the-salt-lantern/review-replies.json)). Each reply names the review it answers by the review's permanent `id`.
- **3.5.2** Apps showing a review SHOULD show the author's reply under it, labelled as the author's.
- **3.5.3** Apps MUST only accept replies from the novel's own host (the validator checks `E_REPLIES_ORIGIN`). A reply can't change or hide the review.
- **3.5.4** Authors write replies in their author tool; the reader's provider is never involved.

*Why this way?* Neither side can silence the other. The reader's opinion stays with the reader, and the author's answer stays with the author.

---

## 4. Popularity metrics

Readers want to find popular novels, and authors want to know how they're doing. In an open system there's no central server that sees everyone, and any number someone reports about themselves can be inflated. So each number comes from **the party that can actually observe it**, labelled with **who counted it**.

### 4.1 Who reports what

| Metric | Reported by | Trust |
|---|---|---|
| Followers ("in N Libraries"), new followers this week and month | Readers' **account providers** | Counted from real readers' Libraries |
| Readers this week and month, chapters read, minutes read | Account providers | Counted from real reading |
| Readers who are caught up, readers who finished | Account providers | Counted from real reading |
| **Readers per chapter** (where readers stop) | Account providers | Counted from real reading |
| Star rating, its breakdown, verified reviews | Account providers (from public reviews, §3) | Public and checkable |
| Reading lists that include the novel | Account providers | Counted from public lists |
| Views, downloads, supporters, unlocks, comments, likes | The **author's host** (`reported` in the novel file) | A claim: apps show it as "reported by the author" |
| Rankings ("most popular this week") | **Directories and apps** | Built from the above; each explains its own formula |

### 4.2 Provider totals

A provider publishes totals at its `stats` address ([readers 6.2](3-readers.md#6-accounts-one-login-across-apps-optional)): `GET {stats}?novel=<public address>` (apps MAY add `&novel_id=<id>`; for `novel_id` alone see 4.2.5) returns one file ([schema](../schema/stats.schema.json), [example](../examples/account-provider/stats.json)):

```json
{ "spec": "1.0", "kind": "stats", "novel": "https://saltlantern.example/novel.json", "provider": "https://accounts.readers.example",
  "generated": "2026-11-29T00:00:00Z", "threshold": 10,
  "followers": 1240, "new_followers": { "7d": 86, "30d": 412 },
  "readers": { "7d": 318, "30d": 977 }, "chapters_read": { "7d": 1104, "30d": 3870 }, "reading_minutes": { "7d": 5320, "30d": 18210 },
  "caught_up": 402, "lists": 37,
  "by_entry": [ { "entry": "low-tide", "readers_30d": 977 }, { "entry": "second-path", "readers_30d": 861 } ],
  "ratings": { "count": 2, "average": 4, "verified_count": 1, "histogram": { "1": 0, "2": 0, "3": 1, "4": 0, "5": 1 } } }
```

- **4.2.1 Never who, only how many.** Stats MUST contain only totals, never any information about a single reader.
- **4.2.2 The threshold.** Any total describing fewer readers than `threshold` (at least 10) MUST be left out, including a chapter in `by_entry`. Chapters read and minutes read for a time window are only given when the reader count for that window is.
  *Why:* "1 reader, 340 minutes" in a small novel could reveal what one person reads.
- **4.2.3** Readers SHOULD be able to opt out of being counted. Being counted never needs an account to be public.
- **4.2.4** Totals must be consistent: the 7-day number never exceeds the 30-day number, and the star breakdown adds up to the count and matches the average (the validator checks these).
- **4.2.5 Counted by address.** Libraries hold novels' addresses, not their ids, so providers count by address: a reader counts for `?novel=` if a follow's `novel` or `previous` is that address, and counts once however many of their addresses match. Because a `novel_id` is only a claim (3.2.8), providers SHOULD NOT add different addresses together just because something says they share an id. Apps SHOULD always send `novel`. With `novel_id` alone, a provider answers only if it has tied that id to addresses itself (for example by checking the novel's signature against a key it pinned); otherwise it answers `400` and the app asks again with `novel`.
- **4.2.6 What each total means.** Every total is optional. A missing total means "not counted here" or "below the threshold", never zero, and apps SHOULD NOT show it as zero. A reader has **finished** a chapter when `read_through` covers it or `read` lists it ([readers §5](3-readers.md#5-library-export-and-import)). Some totals need more than the Library, and a provider that can't count one well leaves it out:
  - `reading_minutes` needs reading time, which the Library doesn't record.
  - `caught_up` counts followers who have finished the newest chapter that is **free for everyone**. Early-access chapters don't count as released here, since most readers can't read them yet. It needs the novel's chapter list.
  - `finished` counts, for a novel whose `status` is `completed`, readers who have finished its last chapter (the highest-numbered `chapter`). It needs the novel file too.
  - `lists` counts public reading lists ([readers 10.4](3-readers.md#104-reading-lists)) published through this provider that include the novel. A provider that doesn't publish reading lists leaves it out.

### 4.3 Author-reported numbers

A novel file MAY include what its host counted:

```json
"reported": { "views": 18430, "downloads": 5120, "supporters": 214, "unlocks": 655, "comments": 96, "likes": 1310, "since": "2026-11-01T00:00:00+05:30", "updated": "2026-11-23T10:00:00+05:30" }
```

Apps MUST label these as **reported by the author** and MUST NOT mix them into provider totals as if they were verified.

### 4.4 Rankings

Rankings and charts are built by **directories and apps**, not by this spec, so no single platform controls everyone's visibility.

- **4.4.1** Rankings SHOULD say which providers' totals they use and roughly how they weigh them (for example, "followers and readers this week, from 5 providers").
- **4.4.2** Rankings SHOULD weight providers by trust (a provider with a handful of brand-new accounts shouldn't move a chart) and prefer harder-to-fake signals: readers who actually read and finish over follows; verified reviews over unverified ones.
- **4.4.3** Totals from different providers are added together, matched by `novel_id` when present (so a moved novel keeps its numbers).

**Known limit:** decentralized numbers are always approximate. A reader at a provider that doesn't publish stats isn't counted, and determined fakers can create accounts. These rules make faking costly and visible; they can't make it impossible.

---

## 5. Outside this spec, on purpose

Personal recommendations (directories and apps decide; search and lists are in [discovery](8-discovery.md)), forums and chat groups (linked with `links`), and reader-to-reader messages.
