# 4. Community: comments, reviews and numbers

What's here: comments (§2), reviews (§3), public popularity numbers (§4), what readers may choose to share with an author (§6), and the author's own analytics (§7).

---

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
- **2.1.2 Counts.** `GET {api}/counts?entry=<id>` answers how many comments there are, so an app can show a number beside each paragraph without loading them all ([schema](../schema/comment-counts.schema.json), [example](../examples/the-salt-lantern/comment-counts.json)):

  ```json
  { "spec": "1.0", "kind": "comment-counts", "entry": "low-tide", "total": 48, "paragraphs": { "3": 14, "20": 31 } }
  ```

  Without `entry` it counts the whole novel's comments and has no `paragraphs`. Removed and hidden comments aren't counted. Hosts SHOULD offer this. If a host answers `404`, the app counts the comments it has loaded, and doesn't claim to know the total.
  - `paragraphs` uses the paragraph numbers of the chapter **as it is now**: the host moves older comments along (2.4.2) before counting. If it can't, it leaves `paragraphs` out.
- **2.2** If a novel has no `comments`, apps MUST NOT add their own public comment section for it.
  *Why:* comments are the author's space, and an app can't take that over.

### 2.3 Reading

`GET {api}?entry=<id>&after=<cursor>&limit=<n>` returns one page ([schema](../schema/comments.schema.json), [example](../examples/the-salt-lantern/comments-page.json)):

- Leave out `entry` for comments on the whole novel. `limit` defaults to 50 (max 200). `next` is the cursor for the next page; no `next` means the last page.
- `parent` makes a reply. Apps SHOULD show two levels and flatten deeper replies.
- `author.is_author` marks the author (highlight it). `level`/`label` show supporter level.
- `deleted: true` comments have no text. Show "comment removed" so replies still make sense.

### 2.4 Paragraph comments

A comment MAY have `paragraph` ([text §4](2-text.md#4-scenes-and-paragraph-numbers)) and `revision` (the entry's revision number when it was written). Apps MAY show counts beside paragraphs.

- **2.4.1** When an app posts a paragraph comment, it SHOULD also send `quote`: the first 200 characters of that paragraph's plain text (without `*` and `+` marks, with every run of spaces as one space).
- **2.4.2 After an edit.** If the entry's revision is no longer the comment's, numbers alone can't be trusted. Apps then look for the paragraph by its `quote`: first the same text; if it isn't there, the paragraph that shares most of its words (at least 6 in 10); if two are equally good, the nearest to the old place. If nothing fits, or there's no `quote`, the comment is shown at the end of the chapter, with its quote.
  *Why:* before this rule, fixing one typo threw every paragraph comment of the chapter to the end.
- **2.4.3** Hosts of locked chapters show paragraph comments, with their quotes, only to readers who can open the chapter, or leave `quote` out for the others.

Reference: [`tools/lib/find-paragraph.js`](../tools/lib/find-paragraph.js). Test cases for any language: [`tests/vectors/comment-places.json`](../tests/vectors/comment-places.json).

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
- **2.5.4 Answers.** Posting answers `201` with the comment. Deleting answers `204`. Like and unlike answer `200` with `{ "id", "likes", "liked" }`: the comment's new number of likes, and whether this reader likes it now; liking twice or unliking twice isn't an error. Reporting answers `202` (received, for the author and host to look at); apps rely on the status, not on a body. `401` means the host's sign-in has ended or was never made: the app signs in again with `action=signin` ([monetization 7.9](5-monetization.md#7-the-connect-flow)).
- **2.5.5 Reports reach a person.** A report carries a reason. The host keeps it until someone has looked at it, shows it to the author or whoever moderates, and doesn't hide a comment just because of the number of reports, unless the author chose that.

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
- **3.2.5** `reviewer.id` is a stable public id at that provider, never an email. It SHOULD be the same as the account's `sub` from sign-in ([readers 6.1](3-readers.md#6-accounts-one-login-across-apps-optional)), so an app can tell which review is the reader's own and offer "Edit".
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
| Which chapters get finished, where readers stop, what sells | The **author's host**, for the author only (§7) | Private: never shown to readers |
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
- **4.2.2a Rounding.** Providers SHOULD round every count of readers and followers to the nearest 5 (or more), and work each one out by itself. The numbers in the example are not rounded, which is still allowed in 1.x.
  *Why:* with exact numbers, "312 yesterday, 313 today" tells that one person started, and someone who knows them can guess who. The threshold alone doesn't stop that.
- **4.2.3** Readers SHOULD be able to opt out of being counted. Being counted never needs an account to be public.
- **4.2.4** Totals must be consistent: the 7-day number never exceeds the 30-day number, and the star breakdown adds up to the count and matches the average (the validator checks these).
- **4.2.5 Counted by address.** Libraries hold novels' addresses, not their ids, so providers count by address: a reader counts for `?novel=` if a follow's `novel` or `previous` is that address, and counts once however many of their addresses match. Because a `novel_id` is only a claim (3.2.8), providers SHOULD NOT add different addresses together just because something says they share an id. Apps SHOULD always send `novel`. With `novel_id` alone, a provider answers only if it has tied that id to addresses itself (for example by checking the novel's signature against a key it pinned); otherwise it answers `400` and the app asks again with `novel`.
- **4.2.6 What each total means.** Every total is optional. A missing total means "not counted here" or "below the threshold", never zero, and apps SHOULD NOT show it as zero. A reader has **finished** a chapter when `read_through` covers it or `read` lists it ([readers §5](3-readers.md#5-library-export-and-import)). Some totals need more than the Library, and a provider that can't count one well leaves it out:
  - `reading_minutes` needs reading time, which the Library doesn't record.
  - `caught_up` counts followers who have finished the newest chapter that is **free for everyone**. Early-access chapters don't count as released here, since most readers can't read them yet. It needs the novel's chapter list.
  - `finished` counts, for a novel whose `status` is `completed`, readers who have finished its last chapter (the highest-numbered `chapter`). It needs the novel file too.
  - Minutes count only while somebody is really reading, as in 6.3.4.
  - `lists` counts public reading lists ([readers 10.4](3-readers.md#104-reading-lists)) published through this provider that include the novel. A provider that doesn't publish reading lists leaves it out.

### 4.3 Author-reported numbers

A novel file MAY include what its host counted:

```json
"reported": { "views": 18430, "downloads": 5120, "supporters": 214, "unlocks": 655, "comments": 96, "likes": 1310, "since": "2026-11-01T00:00:00+05:30", "updated": "2026-11-23T10:00:00+05:30" }
```

- **4.3.1** `views` are visits to the novel's page and `downloads` are `opens`, both counted as in the table in §7.2: no robots, no parts of files. `supporters` are different buyers, `unlocks` are paid or waited-for unlocks, `comments` and `likes` are what's on show. (Older files may have counted differently: `since` and `updated` say when.)

Apps MUST label these as **reported by the author** and MUST NOT mix them into provider totals as if they were verified.

### 4.4 Rankings

Rankings and charts are built by **directories and apps**, not by this spec, so no single platform controls everyone's visibility.

- **4.4.1** Rankings SHOULD say which providers' totals they use and roughly how they weigh them (for example, "followers and readers this week, from 5 providers").
- **4.4.2** Rankings SHOULD weight providers by trust (a provider with a handful of brand-new accounts shouldn't move a chart) and prefer harder-to-fake signals: readers who actually read and finish over follows; verified reviews over unverified ones.
- **4.4.3** Totals from different providers are added together **by address**. For a novel that moved, the totals of its old address are added only if the move is confirmed ([core 13.2.1](1-core.md#132-moving)). A shared `novel_id` alone is never enough: anyone can write any id into a file (3.2.8, 4.2.5).

**Known limit:** decentralized numbers are always approximate. A reader at a provider that doesn't publish stats isn't counted, and determined fakers can create accounts. These rules make faking costly and visible; they can't make it impossible.

---

## 5. Outside this spec, on purpose

Personal recommendations (directories and apps decide; search and lists are in [discovery](8-discovery.md)), forums and chat groups (linked with `links`), and reader-to-reader messages.

---

## 6. Reading signals: from apps to the author

> **New, not built yet.** Expect small changes until two apps have shipped it. §7 works without it.

An author's host sees which files are fetched. It can't see whether anyone read them. With the reader's permission, an app can tell the host how the reading went, **without saying who read**.

```json
"campaigns": [ "ad-nov", "newsletter" ],
"signals": { "api": "https://saltlantern.example/api/signals" }
```

**How to count readers without knowing them:** the reader's own phone knows whether it opened this chapter before. So it says "somebody started chapter 3 for the first time", once. A hundred of those are a hundred readers, and the host never needs to recognise anybody.

### 6.1 The address

`signals.api` belongs to one novel and is the same for every reader. It MUST NOT have a query (`?…`) or a `#` part, and it counts only in the **public** novel file: apps ignore it in a private copy. It MAY be on another host, so a novel on a plain web host can use a counting service.

*Why:* an address made for one reader would be a hidden name tag.

### 6.2 Asking the reader

- **6.2.1** Signals are **off** until the reader says yes. The app MUST ask in its own words, name the author, say what is sent, and make "No thanks" as easy as yes. Nothing is ticked in advance.
- **6.2.2** If the address is on another host than the novel, the app MUST name that host. If the host changes, the old yes no longer counts and the app asks again.
- **6.2.3** Apps SHOULD ask once per novel, at a calm moment (for example after the third finished chapter), never in the middle of a chapter, and not ask again after a no.
- **6.2.4** The reader MUST be able to stop at any time, in one place. Stopping deletes everything not yet sent. What was already added to a total can't be taken out, because nobody can tell which part was theirs. The app says so before they agree.
- **6.2.5** An author MUST NOT give or withhold anything because of the answer, and the app MUST NOT tell the host about a no.
- **6.2.6** Apps MUST NOT ask, or send anything, for a reader they know is a child under the law that applies to them.

Words that work: *"Help Tamsin Vale make this story better? This app can tell her site which chapters get finished and how long they take. It never says who you are, and she only sees numbers for 10 or more readers. [Share] [No thanks]"*

### 6.3 What is sent

`POST {signals.api}` with one JSON body ([schema](../schema/signals.schema.json), [example](../examples/analytics/signals.json)).

- **6.3.1** `batch` is random and new for every body. It's used again only when the same body is sent again. An app MUST NOT work it out from anything.
- **6.3.2** Each report stands alone. The host adds it to its totals and forgets it.

| Report | Sent | Says |
|---|---|---|
| `read` | Once per chapter per sitting | Which chapter. If it was the first time: `started`, how soon after release (`within`), how far (`reached`, in quarters). If the end was reached for the first time: `finished`. `minutes`, in steps of 5. |
| `active` | Once per calendar week and once per calendar month in which the novel was read | `new`, `returning` (also read it in the one just before) or `back` (after a gap). For `new` in the monthly report also how they found it (`via`) and the `campaign`. |
| `offer` | The first time they see how to unlock a chapter | Which chapter |
| `follow`, `unfollow` | When it happens | Nothing else |
| `highlight` | When words are marked, only with a **separate** yes | Chapter, revision and paragraph number. Never the words or the note. |

- **6.3.3 A sitting** ends when the app is closed or hidden, or nothing has moved for 30 minutes. `day` is the UTC day it began. No report has a time.
- **6.3.4 Minutes** count only while the reader is really reading or listening. They're rounded up or down to a multiple of 5 **by chance**: 7 minutes becomes 5 three times out of five, and 10 twice.
  *Why:* always rounding the same way would make totals too low or too high. This way each number is vague and the totals still come out right.
- **6.3.5 First time** means the first time for this reader, as far as the app knows. An app that syncs a Library uses it, so a second phone doesn't count as a second reader.
- **6.3.6** Apps MUST NOT send anything else: no name, account, device or app number, no other novels, no exact time, place, age, chosen words or notes. They MUST NOT send signals for drafts, beta copies, files opened from the device, or the author's own reading.

### 6.4 When and how

- **6.4.1** Apps SHOULD send when the sitting ends, and send what didn't get through the next time the app opens. Reports older than 7 days are dropped.
  *Why not once a day?* We tried it with 2,400 pretend readers. People who give up on a novel often don't open the app again, so their last day never arrived, and they are exactly the readers an author asks about. It counted 72% of the readers, and chapter 1 looked much better than it was.
- **6.4.2** Requests carry no cookies, no `Authorization` and no referring page. Hosts MUST accept a body labelled `text/plain`, which lets a web app send it while closing.
- **6.4.3** At most 20 reports per body, in mixed order.
- **6.4.4** Answers: `202` accepted, also for a repeat; `400` not understood, don't send it again; `429` try later; `404` or `410` stop sending for this novel until its file changes.
- **6.4.5** An app's own server MAY add up its readers and send one body with `readers` (at least 10) and a `count` per report ([example](../examples/analytics/signals-combined.json)). The host then never sees a single reader's reports or network address.

### 6.5 Campaign links

An author who pays for an advert wants to know if it worked. These links work without signals too.

- **6.5.1** Any link to the novel's page may end in `?from=<tag>`: `https://saltlantern.example/?from=newsletter`. On a Follow link or the novel file's address it's `#from=<tag>`. Tags are lowercase letters, digits and hyphens, at most 32, starting with a letter or digit.
- **6.5.2** The novel file lists its tags in `campaigns` (at most 50). Hosts count only listed tags; a visit with any other tag is an ordinary visit, and the tag isn't kept.
  *Why:* everyone can see the list. So a secret tag made for one person does nothing.
- **6.5.3** Apps take the tag off before they save or share the address ([readers 10.1.5](3-readers.md#101-share-links)). They MAY remember it on the device for at most 30 days, and send it only with signals, and only if it's listed.
- **6.5.4** If the reader shares signals, the app MAY also add `from=<tag>` when it opens the connect page ([monetization §7](5-monetization.md#7-the-connect-flow)). After payment the host adds 1 sale to that tag's total. It MUST NOT write the tag on the sale or the buyer.
  *Why:* otherwise "30 sales came from the ad" becomes "Maya came from the ad".

Reference: `takeCampaign` in [`tools/lib/share.js`](../tools/lib/share.js).

### 6.6 What the host does with a report

- **6.6.1** The host MUST add the reports to daily totals and delete the body within 24 hours. To notice repeats, it keeps a scrambled `batch` for at most 8 days.
- **6.6.2** It MUST NOT keep the network address, the time of arrival or anything else about the request with the reports, and MUST turn off its access log for this address. To limit abuse it MAY keep a scrambled network address, made with a secret that is replaced daily, for as long as the limit runs.
- **6.6.3** It MUST NOT connect reports with sign-ins, comments, purchases, personal links or file requests.
- **6.6.4** It MUST ignore, and not keep, fields it doesn't know, reports about unknown chapters, and days in the future or more than 8 days old. (The schema is stricter and refuses extra fields: that's for people who write apps, so nobody sends one by accident. Later versions add new report types, not new fields.)
- **6.6.5 Faking.** Signals can be faked, like any anonymous count. So they're shown to the author only. They MUST NOT be used for rankings, for public numbers (`reported`) or for paying anyone.
  *Why:* nobody gains by faking a number that only its own author sees.

---

## 7. Author analytics

What an author wants to know: *Do people finish chapter one? Where do they stop? What sells? Did the advert work?*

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

The answer is one file ([schema](../schema/analytics.schema.json); examples: [a month](../examples/analytics/month.json), [everything](../examples/analytics/all.json)). **Every part is optional.** A host that only counts opens and sales still makes a useful file, needs nobody's permission, and works with every reader app there is.

| Kind of number | Who counts it | Needs the reader's yes? |
|---|---|---|
| **Opens and visits**: chapter files, the novel's page, unlock pages | The author's host | No: it's counted per chapter, not per person |
| **Sales, refunds, comments** | The author's host, which has them anyway | No |
| **Readers**: started, finished, came back, how far, minutes | The reader's app sends (§6), the host adds up | **Yes** |

Tools show these side by side with a label and MUST NOT add them together: the same person can be in all three.

### 7.1 Rules

- **7.1.1 Only for the author.** The host MUST NOT publish the file. The author can always download it. The address is not written in the novel file. A host that gives tools an overview of its novels (`novels` in an account's [publishing status](9-publishing.md#4-the-authors-address), the admin overview of a host) SHOULD name it there, with the day counting began: `"analytics": { "url": "…", "since": "2026-11-01" }`.
  - Errors: `400 invalid_request` not a period; `401` no key, or a wrong one; `404 not_yet` the period hasn't begun, or for `all` the first week isn't over; `404 unknown_novel`.
- **7.1.2 Fixed periods.** Weeks (Monday to Sunday) and months are UTC calendar weeks and months; `all` goes up to last Sunday. A host MUST NOT answer for other dates (`400`), or for two breakdowns combined ("new readers from the ad on Tuesday"). `from` and `to` always name the whole period, also while it runs.
  *Why:* being able to ask freely is how single people are found: ask for "until Tuesday" and "until Wednesday", and subtract.
- **7.1.3 Small numbers.** A count of **readers** is left out if it's under `threshold` (at least 10), and its name goes into `few`. Every other count of readers is rounded to the nearest `rounded_to` (at least 5). Each is rounded by itself, and shares are worked out from the rounded numbers. The same rule holds for numbers that aren't counts of readers but can point to one, because the host knows who bought:
  - `opens` of a chapter that was **locked at any time** in the period, for its whole count, also the part after it turned free;
  - `bought` per chapter, and `sales` per campaign link. *Why:* "1 sale began at chapter 12", next to the name on that day's only sale, says where that reader was.
  - A locked chapter that the author has since removed isn't listed at all when its count is under the threshold: being on the list would say that somebody opened it.
- **7.1.4 What a missing number means.** Named in `few`: fewer than the threshold, possibly none. Not there at all: this host didn't count it. That goes for the time before counting began, too: those numbers are missing, not zero. Tools say "fewer than 10 readers", never "0" and never "7 of 10".
- **7.1.5 Exact numbers.** Money, sales, visits, comments and opens of **free** chapters are exact: they count requests, or things the author sees one by one anyway.
- **7.1.6 While it runs, and when it's final.** A host answers for the week or month that is still running with the exact numbers so far and `"final": false`. Numbers that follow 7.1.3 because of who bought are then left out, without `few`.
  *Why:* an author who asks every hour would see each paying reader arrive.
  - A week or month is `final` 8 days after it closes, when late reports can no longer arrive. After that its file MUST NOT change. That's why a refund counts on the day the money was paid **back**, not on the day of the sale.
  - `all` is never final: there's a new one every week.
- **7.1.7 Personal links are for access, not for watching.** A host sees which paying reader fetched which locked chapter. It MUST NOT show that or keep it, except what tracing a leak needs ([identity 5.2](7-identity-and-rights.md#5-piracy)).
- **7.1.8 The author owns the numbers.** The host MUST let the author take every file away, and MUST NOT sell, share or reuse them. When a novel moves, its old files stay valid: `counted_by` says who counted, and `novel_id` ties them together. Tools show them as history and MUST NOT add two hosts' numbers for the same days.
- **7.1.9 Never collected, whatever a reader agrees to:** who read what; reader, device or advertising numbers; network addresses; exact times; age, gender or precise place; other novels they read; the words they select; their private notes.
- **7.1.10 Say how much you see.** Tools MUST say that reader numbers cover only readers who chose to share, and show `sharing`. They MUST NOT multiply them up to "all readers".
  *Why:* people who say yes are probably keener than the rest. Shares ("76% finish") can be trusted more than counts.

### 7.2 What each number means

Two hosts must count the same thing, or an author who moves gets different numbers for the same readers.

| Number | Exactly |
|---|---|
| `page_visits` | `GET` requests for the novel's page answered `200` or `304`, without robots and link previews. Visits, not people. |
| `opens` | `GET` requests for a chapter's text answered `200` or `304`, whether the public file or one in a private copy. Not `HEAD`, not parts of a file, not notices, not programs that say they're robots, and not the ones that fetch a page to show a preview of a link. **Opens aren't readers:** saving a novel for offline opens every chapter. |
| `opens_by_hour` | Opens of free chapters that had been out for more than 7 days, by weekday and UTC hour. Only when there are at least 200. Locked chapters stay out: these totals are exact, and would give theirs away. |
| `starts` | `read` reports with `started` |
| `finishes` | `read` reports with `finished`: the end of the text was on screen, or was listened to |
| `finished` % | `finishes` ÷ `starts`, same period |
| `reached` | How far readers were when the sitting in which they started the chapter ended |
| `went_on` % | Only in `all`: `starts` of the next chapter ÷ `finishes` of this one. Shown once the next chapter has been out for 14 days. |
| `kept` % | Only in `all`: `starts` ÷ `starts` of the first chapter |
| `minutes` | Minutes read ÷ `starts` |
| `active`, `new`, `returning`, `back` | `active` reports for that week or month. Different readers, as far as their apps know. |
| `came_back` % | This week's `returning` ÷ last week's `active` |
| `within` | `starts` that came within an hour, a day, 3, 7 or 30 days of release |
| `saw_offer` | `offer` reports: sharing readers only |
| `opened_unlock` | Times the unlock page was opened for this chapter: everyone |
| `bought` | Paid sales that began on this chapter's unlock page, whatever was bought (7.1.3) |
| `bought_share` % | `bought` ÷ `opened_unlock` |
| `money` | By the day it was paid; refunds by the day they were paid back. Amounts in the smallest unit of the currency ([monetization §4](5-monetization.md#4-prices)). Currencies are never added together. |
| `campaigns` | `visits`: page visits with that tag. `new`, `sales`, `net`: from signals and 6.5.4. |
| `sharing` % | `read` reports ÷ `opens`. A rough, low estimate, because apps fetch a chapter more often than people read it. |

**Three traps for whoever builds the screen:**

1. Never divide `opened_unlock` by `saw_offer`: one counts everyone, the other only readers who share.
2. Never work out `went_on` or `kept` for a single month: old readers all start the new chapter, and the share can pass 100%.
3. **Never guess where money came from.** "About 130 sales began at The Drowned Bell" is a fact. Splitting a membership's price over the chapters someone read would mean watching what they read.

The checker makes sure the numbers agree with each other (`E_ANALYTICS_…`).
