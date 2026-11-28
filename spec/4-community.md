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
| `PUT {reviews}/{id}`, `DELETE {reviews}/{id}` | Edit or delete your own review |

### 3.2 Rules

- **3.2.1** `rating` is a whole number from 1 to 5. Text uses inline styles only.
- **3.2.2** One review per reader per novel. Editing replaces it and sets `edited`.
- **3.2.3** `read_up_to` says how far the reviewer had read. Apps SHOULD show it ("read to chapter 4").
- **3.2.4** `verified_reader: true` means the provider saw this reader actually read the novel. Providers decide how, and SHOULD say.
- **3.2.5** `reviewer.id` is a stable public id at that provider, never an email.
- **3.2.6** `spoiler: true` reviews stay hidden until tapped.
- **3.2.7** `novel_id` (the novel's permanent id) keeps reviews together when a novel moves.

### 3.3 Collecting reviews

Apps and directories collect reviews from the providers they know. A review's `id` is a permanent address, so it's never counted twice. Averages SHOULD show how many reviews they're based on.

**Known limit:** fake reviews. Collectors SHOULD weight reviews by `verified_reader` and by how much they trust each provider. A file format can't solve this alone.

---

## 4. Outside this spec, on purpose

Rankings and votes, discovery (search, recommendations, charts), forums and chat groups (linked with `links`), reader-to-reader messages, and author replies to reviews (a possible extension).
