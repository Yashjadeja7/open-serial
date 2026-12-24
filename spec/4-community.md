# 4. Community: comments, reviews and numbers

A companion to the standard: how apps and services talk to each other about comments (§2), reviews (§3), popularity (§4) and an author's own numbers (§7). An app that only opens novels needs none of it.

## 1. Who holds what

| | **Comments** | **Reviews** |
|---|---|---|
| What | Conversation about a chapter or the novel | A 1–5 rating and opinion of the whole novel |
| Held by | The **author's host** | The **reader's account provider** |
| Can the author delete them? | Yes: it's their space | **No** |

*Why:* comments are the author's living room, so they should be able to keep it friendly. Reviews are advice to other readers, and if authors could delete bad ones, ratings would mean nothing.

---

## 2. Comments

```json
"comments": { "page": "https://saltlantern.example/discuss", "api": "https://saltlantern.example/api/comments" }
```

- **2.1** `page` is a normal web page that apps open in a browser. `api` lets apps show and post comments inside the app. At least one is present. An entry can have its own `comments`.
- **2.1.1** A comments `api` belongs to one novel. Its requests name only the entry, so a host with several novels gives each novel its own address.
- **2.1.2** How many comments each paragraph has, in one small answer, is a [draft](drafts.md#d4-comment-counts).
- **2.2** If a novel has no `comments`, apps MUST NOT add their own public comment section for it.
  *Why:* comments are the author's space, and an app can't take that over.

### 2.3 Reading

`GET {api}?entry=<id>&after=<cursor>&limit=<n>` returns one page ([schema](../schema/comments.schema.json), [example](../examples/the-salt-lantern/comments-page.json)):

- Leave out `entry` for comments on the whole novel. `limit` defaults to 50 (max 200). `next` is the cursor for the next page; no `next` means the last page.
- `parent` makes a reply. Apps SHOULD show two levels and flatten deeper replies.
- `author.is_author` marks the author (highlight it). `level`/`label` show supporter level.
- `deleted: true` comments have no text. Show "comment removed" so replies still make sense.

### 2.4 Paragraph comments

A comment MAY have `paragraph` ([text §4](2-text.md#4-scenes-and-paragraph-numbers)) and `revision` (the entry's revision number when it was written).

- **2.4.1** When an app posts a paragraph comment, it SHOULD also send `quote`: the first 200 characters of that paragraph's plain text (without `*` and `+` marks, with every run of spaces as one space).
- **2.4.2 After an edit.** If the entry's revision is no longer the comment's, numbers alone can't be trusted. Apps then look for the paragraph by its `quote`: first the same text; if it isn't there, the paragraph that shares most of its words (at least 6 in 10); if two are equally good, the nearest to the old place. If nothing fits, or there's no `quote`, the comment is shown at the end of the chapter, with its quote.
  Ready-made: [`tools/lib/find-paragraph.js`](../tools/lib/find-paragraph.js). Test cases: [`tests/vectors/comment-places.json`](../tests/vectors/comment-places.json).
- **2.4.3** Hosts of locked chapters show paragraph comments, with their quotes, only to readers who can open the chapter, or leave `quote` out for the others.

### 2.5 Posting

The reader first signs in to the author's host through the connect flow ([monetization §7](5-monetization.md#7-the-connect-flow)) with `action=signin`, which gives the app a token **for that host only**.

| Request | Meaning |
|---|---|
| `POST {api}` `{ entry, paragraph, revision, quote, parent, text, spoiler }` | Post; returns `201` and the comment |
| `DELETE {api}/{id}` | Delete your own comment |
| `POST` / `DELETE {api}/{id}/like` | Like or unlike |
| `POST {api}/{id}/report` `{ reason }` | Report to the author and host |

- **2.5.1** Comment text uses inline styles only (bold, italic, underline): no links, headings or pictures, max 10,000 characters.
  *Why no links?* Comment spam is mostly links.
- **2.5.2** `spoiler: true` comments MUST stay hidden until the reader taps to show them.
- **2.5.3** Hosts decide rate limits, moderation and who may comment. Hosts SHOULD let authors hide, delete and pin comments, and block readers.
- **2.5.4 Answers.** Posting: `201` with the comment. Deleting: `204`. Like and unlike: `200` with `{ "id", "likes", "liked" }`; doing it twice isn't an error. Reporting: `202`. `401` means the app has to sign in again ([monetization 7.9](5-monetization.md#7-the-connect-flow)).
- **2.5.5 Reports reach a person:** the author, or whoever moderates. A host doesn't hide a comment just because many people reported it, unless the author chose that.

---

## 3. Reviews

### 3.1 Reading and writing

The reader's provider publishes reviews at its `reviews` address ([readers 6.2](3-readers.md#6-accounts-one-login-across-apps-optional), [schema](../schema/reviews.schema.json), [example](../examples/account-provider/reviews.json)):

| Request | Meaning |
|---|---|
| `GET {reviews}?novel=<public address>` or `?novel_id=<id>` | Public list of reviews, with `next` paging |
| `POST {reviews}` `{ novel, novel_id, rating, title, text, spoiler, read_up_to }` | Write a review (token with scope `openserial:reviews`) |
| `PUT {id}`, `DELETE {id}` | Edit or delete your own review, at its own address (3.1.1) |

- **3.1.1** A review's `id` is its own permanent web address. Writing answers `201` with the review. A second one for the same novel or chapter answers `409`, with the first one's address in `Location`, so the app can edit that.

### 3.2 Rules

- **3.2.1** `rating` is a whole number from 1 to 5. Text uses inline styles only.
- **3.2.2** One review per reader per novel. Editing replaces it and sets `edited`.
- **3.2.3** `read_up_to` says how far the reviewer had read. Apps SHOULD show it ("read to chapter 4").
- **3.2.4** `verified_reader: true` means the provider saw this reader actually read the novel. Providers decide how, and SHOULD say.
- **3.2.5** `reviewer.id` is a stable public id at that provider, never an email. It SHOULD be the same as the account's `sub` from sign-in ([readers 6.1](3-readers.md#6-accounts-one-login-across-apps-optional)), so an app can tell which review is the reader's own and offer "Edit".
- **3.2.6** `spoiler: true` reviews stay hidden until tapped.
- **3.2.8** `novel` and `novel_id` are only what the reviewer's app said. Collectors SHOULD count a review for a novel only if its `novel` is that novel's address, now or before a confirmed move ([core 13.2.1](1-core.md#132-moving)).
  *Why:* anyone can write any id. A fake novel with a popular novel's id would otherwise send "verified" reviews to the real one.

### 3.3 Collecting reviews

Apps and directories collect reviews from the providers they know, and count each `id` once. Averages SHOULD show how many reviews they're based on.

**Known limit:** fake reviews. Collectors SHOULD weigh in `verified_reader` and how much they trust each provider. A file format can't solve this alone.

### 3.4 Chapter reviews

A review MAY be about **one chapter** instead of the whole novel: it then has `entry` (the chapter's id). One review per reader per chapter. Apps SHOULD show chapter reviews on that chapter, and SHOULD NOT mix their stars into the novel's overall rating.

### 3.5 Author replies to reviews

Reviews belong to readers, and replies belong to the author: each stays under its owner's control.

- **3.5.1** The author publishes replies on the **novel's own host**, at the address named by `review_replies` in the novel file ([schema](../schema/review-replies.schema.json), [example](../examples/the-salt-lantern/review-replies.json)). Each reply names the review it answers by the review's permanent `id`.
- **3.5.2** Apps showing a review SHOULD show the author's reply under it, labelled as the author's.
- **3.5.3** Apps MUST only accept replies from the novel's own host (the validator checks `E_REPLIES_ORIGIN`). A reply can't change or hide the review.

*Why this way?* Neither side can silence the other.

---

## 4. Popularity metrics

Nobody in an open system sees every reader, and any number somebody reports about themselves can be inflated. So each number comes from **whoever can really count it**, and says who that was.

### 4.1 Who reports what

| Number | Counted by | Apps show it as |
|---|---|---|
| Followers, readers this week and month, chapters read, readers per chapter, star ratings | Readers' **account providers** | Counted by that provider |
| Views, downloads, supporters, unlocks, comments, likes | The **author's host** (`reported` in the novel file) | "Reported by the author" |
| Where readers stop, what sells | The author's host, for the author only (§7) | Never shown to readers |
| Rankings | Directories and apps | Built from the above |

### 4.2 Provider totals

A provider publishes totals at its `stats` address ([readers 6.2](3-readers.md#6-accounts-one-login-across-apps-optional)): `GET {stats}?novel=<public address>` returns one file ([schema](../schema/stats.schema.json), [example](../examples/account-provider/stats.json)):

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
- **4.2.2a Rounding.** Providers SHOULD round every count of readers and followers to the nearest 5 or more.
  *Why:* "312 yesterday, 313 today" tells that one person started.
- **4.2.3** Readers SHOULD be able to opt out of being counted.
- **4.2.4** Totals must be consistent: the 7-day number never exceeds the 30-day number, and the star breakdown adds up to the count and matches the average (the validator checks these).
- **4.2.5 Counted by address.** A reader counts for `?novel=` if a follow's `novel` or `previous` is that address, and only once. Providers don't add addresses together because something says they share an id (3.2.8).
- **4.2.6 What each total means.** Every total is optional. A missing one means "not counted here" or "below the threshold", never zero. A reader has **finished** a chapter when `read_through` covers it or `read` lists it ([readers §5](3-readers.md#5-library-export-and-import)). `caught_up`: followers who finished the newest chapter that is free for everyone. `finished`: readers who finished the last chapter of a `completed` novel. `lists`: public reading lists with the novel. `reading_minutes` count only while somebody is really reading.

### 4.3 Author-reported numbers

A novel file MAY include what its host counted:

```json
"reported": { "views": 18430, "downloads": 5120, "supporters": 214, "unlocks": 655, "comments": 96, "likes": 1310, "since": "2026-11-01T00:00:00+05:30", "updated": "2026-11-23T10:00:00+05:30" }
```

- **4.3.1** `views` and `downloads` are `page_visits` and `opens` as in §7.2. `supporters` are different buyers, `unlocks` are paid or waited-for unlocks.
- **4.3.2** Apps MUST label these as **reported by the author** and MUST NOT mix them with providers' totals.

### 4.4 Rankings

- **4.4.1** Rankings SHOULD say whose totals they use and roughly how they weigh them.
- **4.4.2** They SHOULD trust a provider with a handful of brand-new accounts less, and prefer what is harder to fake: finished chapters over follows, verified reviews over others.

**Known limit:** these numbers are always approximate, and somebody determined can create accounts. The rules make faking costly and visible, not impossible.

---

## 6. Links that say where readers came from

An author who pays for an advert wants to know if it worked.

- **6.5.1** Any link to the novel's page may end in `?from=<tag>`: `https://saltlantern.example/?from=newsletter`. Tags are lowercase letters, digits and hyphens, at most 32.
- **6.5.2** The novel file lists its tags: `"campaigns": [ "ad-nov", "newsletter" ]` (at most 50). Hosts count only listed tags, and count visits, never visitors.
  *Why:* everyone can see the list. So a secret tag made for one person does nothing.
- **6.5.3** Apps never pass a tag on: they save the novel's own address, and share its `page` ([readers 10.1](3-readers.md#101-share-links)), not the link somebody typed.

What readers do inside their apps is their own business. Letting them share it with the author, if they want, is a [draft](drafts.md#d1-reading-signals).

---

## 7. Author analytics

What gets opened? What sells? Did the advert work? The author's host knows, without asking any reader, and gives it to the author's tool as one file:

```
GET <analytics address>?period=2026-11        one month
GET <analytics address>?period=2026-W47       one week, Monday to Sunday
GET <analytics address>?period=all            everything up to last Sunday
Authorization: Bearer <the author's key or sign-in>
```

| The novel is | Analytics address | Key |
|---|---|---|
| on the author's own host | `https://<host>/analytics/<novel folder or id>` | The host's admin key |
| in an author's account ([publishing](9-publishing.md)) | `{publish}/analytics/<novel folder>` | The access token from sign-in, with `openserial:publish` |

([Schema](../schema/analytics.schema.json); examples: [a month](../examples/analytics/month.json), [everything](../examples/analytics/all.json).) **Every part is optional.** Counts of *readers* (who started, finished, came back) need [reading signals](drafts.md#d1-reading-signals), which are a draft; hosts leave them out until then. Tools MUST NOT add counts of opens, sales and readers together: the same person can be in all three.

### 7.1 Rules

- **7.1.1 Only for the author.** The host MUST NOT publish the file. A host that gives tools an overview of its novels SHOULD name the address there, with the day counting began: `"analytics": { "url": "…", "since": "2026-11-01" }`. Errors: `400 invalid_request` not a period; `401` no key, or a wrong one; `404 not_yet` the period hasn't begun; `404 unknown_novel`.
- **7.1.1a A key that only reads.** The key a tool needs for this SHOULD NOT be able to do anything else (sell, refund, read readers' addresses). *Why:* an author who tries a new statistics tool shouldn't hand it the shop.
- **7.1.2 Fixed periods.** Weeks (Monday to Sunday) and months are UTC calendar weeks and months; `all` goes up to last Sunday. A host MUST NOT answer for other dates, or for two breakdowns combined ("new readers from the ad on Tuesday").
  *Why:* being able to ask freely is how single people are found: ask for "until Tuesday" and "until Wednesday", and subtract.
- **7.1.3 Small numbers.** A count of **readers** under `threshold` (at least 10) is left out, and its name goes into `few`. The others are rounded to the nearest `rounded_to` (at least 5). The same goes for three numbers that can point to one buyer, because the host knows who bought: `opens` of a chapter that was locked at any time in the period, `bought` per chapter, and `sales` per campaign link.
- **7.1.4 What a missing number means.** Named in `few`: fewer than the threshold, possibly none. Not there at all: not counted. Tools never show either as "0".
- **7.1.5 Exact numbers.** Money, sales, visits, comments and opens of **free** chapters are exact.
- **7.1.6 While it runs, and when it's final.** The current week or month has the numbers so far and `"final": false`; what 7.1.3 says about buyers is left out until it closes. *Why:* an author who asks every hour would see each paying reader arrive. Eight days after it closes, a period is `final` and its file MUST NOT change. (So a refund counts on the day the money went back.) `all` is never final.
- **7.1.7 Personal links are for access, not for watching.** A host sees which paying reader fetched which chapter. It MUST NOT show or keep that, except what tracing a leak needs ([monetization 9.2](5-monetization.md#9-leaks-and-tracing)).
- **7.1.8 The author owns the numbers.** The host MUST let the author take every file away, and MUST NOT sell, share or reuse them. When a novel moves, tools show the old host's files (`counted_by`) as history.
- **7.1.9 Never collected:** who read what; reader, device or advertising numbers; network addresses; exact times; age, gender or precise place.

### 7.2 What each number means

Two hosts must count the same thing, or an author who moves gets different numbers for the same readers.

| Number | Exactly |
|---|---|
| `page_visits` | `GET` requests for the novel's page answered `200` or `304`, without robots and link previews. Visits, not people. |
| `opens` | The same for a chapter's text, public or in a private copy, or for its web page ([discovery 7.3](8-discovery.md#7-the-novels-web-page)). **Opens aren't readers:** saving a novel for offline opens every chapter. |
| `opens_by_hour` | Opens of free chapters that had been out for more than 7 days, by weekday and UTC hour. Only when there are at least 200. |
| `opened_unlock` | Times the unlock page was opened for this chapter |
| `bought` | Paid sales that began on this chapter's unlock page, whatever was bought |
| `bought_share` % | `bought` ÷ `opened_unlock` |
| `money` | By the day it was paid; refunds by the day they were paid back. In the smallest unit ([monetization 4.1](5-monetization.md#4-prices)). Currencies are never added together. |
| `campaigns` | `visits`: page visits with that tag |

**Never guess where money came from.** "About 130 sales began at The Drowned Bell" is a fact. Splitting a membership's price over the chapters someone read would mean watching what they read.

The numbers have to agree with each other; the [checker](../tools/validate.js) says where they don't (`E_ANALYTICS_…`).
