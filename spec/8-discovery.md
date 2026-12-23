# 8. Discovery: finding novels

Readers need to find stories, and authors need to be found. A closed platform does this with one search box it controls. Open Serial does it in **five layers**, so no single company decides who gets seen, and finding stories still feels easy.

| Layer | Works like | What it gives readers |
|---|---|---|
| 1. **Catalogs** (§2) | Adding a repository to an app store | Curated, signed lists you add to your app; searchable on the device, even offline |
| 2. **Directories** (§3) and **clubs** (§10) | A podcast index; a chat server you join with a link | A big search box over everything, plus standard lists: new, updated, popular, rising, completed, free, each genre |
| 3. **Announcements** (§4) | Telling a search engine about a new page | Authors announce a novel once; directories share it with each other |
| 4. **Social** (§6) | Word of mouth | Share links, reading lists, follow an author, series, "related", reviews |
| 5. **Web search engines** (§7) | Any website | The author's page shows up in normal web searches |

Reader apps SHOULD offer at least one way to search and browse, and SHOULD let readers choose which catalogs and directories they use, the way people choose a search engine.

---

## 1. What a novel says about itself

Everything discovery needs is already in the novel file ([core §2](1-core.md#2-the-novel-file-noveljson)), so any directory can index any novel without asking:

| Searchable detail | Field |
|---|---|
| Title, tagline, blurb | `title`, `subtitle`, `summary` |
| Author(s), translator(s) | `authors` |
| Genres and tags | `tags` (§5) |
| Language | `language` |
| Age rating, content warnings | `rating`, `warnings` |
| Finished, ongoing or on a break | `status` |
| Length | `total_chapters`, `word_count` per entry |
| Started, last updated | the earliest and latest `published` times |
| Free to start? Early access? | `access` of the entries |
| Series, sequels, translations | the author profile's `series`; `related`; `translations` |
| Popularity | provider totals ([community §4](4-community.md#4-popularity-metrics)) |

---

## 2. Catalogs

A **catalog** is a downloadable list of novels with a short summary of each ([schema](../schema/catalog.schema.json), live example: the [demo catalog](https://yashjadeja7.github.io/open-serial/demo/catalog.json)). Anyone can publish one: a reading community, a publisher, a translation group, a school, a fan of a genre.

```json
{ "spec": "1.0", "kind": "catalog", "self": "https://yashjadeja7.github.io/open-serial/demo/catalog.json",
  "name": "Open Serial demo catalog", "maintainer": { "name": "Open Serial", "profile": "…/catalog-maintainer.json" },
  "updated": "…", "signature": "catalog.json.sig", "total": 8,
  "items": [ { "novel": "…/the-cartographers-fox/novel.json", "title": "The Cartographer's Fox", "authors": ["Rhea Castell"],
               "tags": ["fantasy", "adventure"], "language": "en", "chapters": 5, "updated": "…", "free_chapters": 3, "has_early_access": true } ] }
```

- **2.1 Adding a catalog.** Readers add a catalog by its link. A link MAY carry the maintainer's key fingerprint (`…/catalog.json#key=<public key>`), so the app pins the key at once ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)), just as app-store repository links do.
- **2.2 Signed.** A catalog SHOULD be signed (`.sig` next to it), with a key in its maintainer's profile. Apps MUST NOT accept a catalog whose signature fails, or that is older than one they already have.
- **2.3 Search on the device.** Apps download added catalogs and search them locally (the reference [`Index.fromCatalog`](../tools/lib/directory.js) does this), so searching is fast, private and works offline.
- **2.4 Big catalogs** are split into `parts` (like long novels' archives), each with a `count`, `updated` and `hash`, so apps only re-download parts that changed.
- **2.5** A catalog MAY recommend other catalogs (`catalogs`). Apps SHOULD ask before adding them.
- **2.6** A summary in a catalog is only a pointer. Apps open the novel file itself before showing details or following, and the novel file always wins.
- **2.7 Kept current by a program.** A catalog SHOULD be built from the novel files it lists, not typed by hand, and rebuilt at least once a day while any of them is still releasing. `updated` changes only when something in it did. Apps SHOULD fetch the catalogs they use again at most daily, with caching headers, and MUST keep using the copy they have when a fetch fails.

*Why catalogs?* They need no server (any static host works), they can't track what readers search for, they keep working offline, and anyone can make one. Curation stays in many hands.

---

## 3. Directories

A **directory** is a search service over many novels. It announces itself at `/.well-known/openserial-directory.json` ([schema](../schema/directory.schema.json), [example](../examples/directory/openserial-directory.json)): its `search` address, `submit` address, standard `lists`, `known` (its open index), `peers`, `policy` and `ranking` pages.

### 3.1 Search

`GET {search}?q=…` returns one page of results ([schema](../schema/search-results.schema.json), [example](../examples/directory/search-results.json)). Parameters, all optional:

| Parameter | Meaning |
|---|---|
| `q` | Words to find in titles, authors, tags and blurbs. Every word must match something. |
| `tags` | Only novels with all these tags (comma-separated) |
| `language` | Only this language |
| `status` | `ongoing`, `completed` or `hiatus` |
| `max_rating` | Highest age rating to include (default `teen`; unrated counts as `adult`) |
| `without_warnings` | Leave out novels with these warnings |
| `min_chapters` | At least this many chapters |
| `updated_after`, `started_after` | Recently updated, or started recently |
| `free_to_start` | Only novels with free chapters |
| `sort` | `relevance` (default with `q`), `updated` (default without), `new`, `popular`, `rating`, `chapters` |
| `limit`, `after` | Paging: up to 100 per page; `next` in the results continues |

- **3.1.1** Search MUST ignore upper and lower case and accents, MUST work in every script (including scripts written without spaces), and SHOULD match the start of a word ("lant" finds "Lantern"). The reference implementation is [`tools/lib/directory.js`](../tools/lib/directory.js), tested in `tests/discovery.test.js`.
- **3.1.2** The `rating` sort SHOULD only rank novels with at least 5 ratings, so a single five-star review can't top a chart.

### 3.2 What results contain

Each result is a summary copied from the novel's own file: title, authors, blurb, cover, language, tags, status, rating, warnings, chapters, words, started, updated, free chapters, early access, plus popularity (followers, stars, ratings) and whether the directory checked the author's signature. Apps open the novel file itself before following.

### 3.3 Standard lists

Every directory SHOULD offer these lists at `{lists}/<name>`, returned as search results, so every app can show the same sections:

| List | Means |
|---|---|
| `new` | Newly started novels |
| `updated` | Recently updated (new chapters) |
| `popular` | Most followed |
| `rising` | Most followed among novels started in the last 90 days |
| `completed` | Finished novels |
| `free` | Free to start |
| `genre/<word>` | One genre or tag (§5), most followed first |

A directory MAY add its own lists (charts, staff picks, seasonal lists). It MAY name a WebSub hub (`push`) that announces when lists change, so apps can show "New this week" without checking constantly.

### 3.4 Open index

A public directory SHOULD publish the full list of novels it knows about as a catalog at its `known` address. Then anyone can start a competing directory without crawling the whole web from scratch.
*Why:* this is what keeps discovery from becoming a monopoly. The value is in the search, ranking and curation a directory adds, not in hoarding the list.

---

## 4. Announcing a novel

- **4.1** Authors (or their hosts or tools) announce a new or moved novel with `POST {submit}` and `{ "novel": "<public address>" }`. The directory fetches the novel file, checks it, and adds it. It MUST NOT trust anything in the request except the address.
- **4.1.1 What it answers.**

  | Answer | Meaning | What the author's tool does |
  |---|---|---|
  | `200 { "state": "listed" }` | It's in, or was already | Says so |
  | `200 { "state": "waiting", "why": "…" }` | A person looks at it first (§10.3) | Says so |
  | `422 { "error": "not-reachable", "message": "…" }` | The file couldn't be read just now | **Tries again later** by itself: after a few minutes, then more and more slowly, for a day |
  | Any other `4xx` with `error` and `message` | It won't be listed like this | Shows `message`, which is a sentence for people |

  *Why `not-reachable` isn't an error:* new files often need a minute until the whole world can see them, and an author who presses Publish and Announce right after each other shouldn't be told "failed".
- **4.2** Directories SHOULD re-check novels on their own schedule, and SHOULD follow a novel's `push` hub ([core 12.4](1-core.md#124-instant-updates-optional)) to hear about new chapters within seconds.
- **4.3** Directories MAY share announcements with their `peers` (other directories), so announcing once reaches many. A directory receiving a shared announcement checks the novel itself, exactly as in 4.1.
- **4.4** Directories SHOULD also find novels by following links: author profiles' `novels`, `related`, `translations`, reading lists and catalogs.

---

## 5. Genres and tags

`tags` are free words, but common words make browsing work across apps. Authors SHOULD use these where they fit (lower case, hyphens for spaces), then add their own:

**Genres:** `fantasy`, `science-fiction`, `romance`, `mystery`, `thriller`, `horror`, `adventure`, `action`, `comedy`, `drama`, `slice-of-life`, `historical`, `literary`, `young-adult`, `children`, `poetry`, `nonfiction`.
**Web-novel styles:** `litrpg`, `progression`, `cultivation`, `isekai`, `reincarnation`, `system`, `xianxia`, `wuxia`, `villainess`, `regression`, `kingdom-building`, `dungeon`.
**Other common tags:** `ghosts`, `magic`, `dragons`, `space`, `school`, `found-family`, `slow-burn`, `enemies-to-lovers`, `female-lead`, `male-lead`, `anti-hero`, `short`.

- **5.1** Directories SHOULD treat `science-fiction`/`sci-fi`/`scifi` and similar spellings as the same tag, and SHOULD keep their own list of such equivalents public.
- **5.2** At most 30 tags per novel ([core 1.7](1-core.md#1-shared-rules-for-every-file)).

---

## 6. Social discovery

Already built into the standard:

- share links to a novel, chapter or paragraph ([readers §10](3-readers.md#10-sharing));
- public reading lists ([readers 10.4](3-readers.md#104-reading-lists));
- following an author ([readers 3.3](3-readers.md#3-following-and-the-library)) and series in profiles;
- related novels and translations;
- reviews ([community §3](4-community.md#3-reviews));
- popularity totals ([community §4](4-community.md#4-popularity-metrics)).

---

## 7. Web search engines

The author's novel page is a normal web page, so ordinary web search finds it. Author tools SHOULD give the page a clear `<title>` and description; social preview tags (`og:title`, `og:description`, `og:image`, so shared links show a card); and structured data describing the work as a book series (for example the widely used `schema.org` `BookSeries` vocabulary). They SHOULD also list chapter pages for search engines (a sitemap). Locked chapters only ever show their title and teaser.

- **7.1 Every novel gets a cover.** If the author has no cover, tools SHOULD make one from the title and publish that. *Why:* a story without a picture is the one people scroll past, in every list and every chat.
- **7.2 As JPEG or PNG.** The picture for link previews (`og:image`) MUST NOT be only an SVG: the programs that show previews in chats and on social pages ignore SVG files, so the link looks empty.
- **7.3 AI and search are separate wishes.** `"ai": { "search": true, "training": false }` means "find me, but don't train on me" ([identity 6.1](7-identity-and-rights.md#6-ai-what-the-author-allows-and-how-it-was-made)). Directories MUST NOT read a missing `ai` as a wish to be left out: that's what `unlisted` is for (§10.4).

---

## 8. Fairness and safety

- **8.1** A public directory MUST publish a **policy** (what it lists and removes, in plain words) and SHOULD publish how its **ranking** works.
- **8.2** Directories MAY remove illegal or abusive content and spam; they SHOULD say why and let authors respond. Removal from one directory doesn't remove a novel from the web: other directories and catalogs decide for themselves.
- **8.3 Paid placements** MUST be labelled (`sponsored: true`), and apps MUST show the label. A directory that sells placements says so in its info file (`sponsored`).
- **8.4** Directories MUST NOT keep a record of what an individual reader searched for without clear permission. Catalog search on the device (§2.3) is the most private option.
- **8.5** Spam defences belong to directories, for example limits on announcements per author or host, requiring a signed novel, or preferring novels that real readers follow.

---

## 9. Showing stories in an app

- **9.1 From live sources.** The rows on an app's home and discover screens SHOULD be filled from the catalogs, directories, reading lists and Library it has at that moment, not from a list of novels built into the app. A row with nothing to show SHOULD be left out.
- **9.2 Openings.** Apps MAY show a novel's opening line or paragraphs to help readers choose, loaded from the author's address like any chapter. They MUST NOT do this for a locked chapter, and SHOULD skip a chapter with content warnings. The title and author MUST be one step away.
- **9.3 No false popularity.** An app that orders stories itself SHOULD give new and little-read ones a place on the first screen, and MUST NOT call a row "popular" or "rising" unless the numbers behind it come from a source that counts them (§3.3, [community §4](4-community.md)).

---

## 10. Clubs: lists anyone can start and join

A **club** is a directory (§3) that somebody starts for other people to join: a reading group, a school class, a translation team, friends. Starting one takes a name. Joining one takes a code, a link or a QR code. The reference service is in [`clubs/`](../clubs/README.md).

### 10.1 Invitations

A club's info file ([schema](../schema/directory.schema.json), [example](../examples/directory/club.json)) has a `join` object:

| Field | What it is |
|---|---|
| `link` | The **invite page**. MUST be an ordinary web page that carries the discovery tag ([core 12.1](1-core.md#121-from-a-web-page)) pointing at the club's info file, so the same link works for a person, a phone's camera and any app. |
| `code` | Six to ten digits, to type or read aloud. Digits work on every keyboard and in every language. A code only means something at the service that gave it out: apps look it up at `<service>/<code>`, and MUST offer the link as well, which works across services. |
| `image` | The link as a QR code. |

- **10.1.1** Apps that support clubs MUST accept a pasted invite link, and SHOULD accept a code for the service they use, with or without spaces. They show the club's name and what's in it before joining, and joining is one step.
- **10.1.2** A code or link is an invitation, **not a password**. Services MUST say so, and MUST NOT put anything private behind one. They SHOULD slow down visitors who try many codes.
- **10.1.3** Any catalog (§2) can be joined the same way: a web page with the discovery tag pointing at `catalog.json` is an invitation, with no service needed.

### 10.2 Starting and running one

- **10.2.1** A service SHOULD let anyone start a club without an account. It answers with an **owner key**, a secret that proves who started it. The service keeps only a hash of it. Apps MUST keep it on the owner's device, MUST NOT show it with the invitation, and SHOULD let the owner carry it to another device. It never goes into the Library or a shared file ([readers §5](3-readers.md#5-library-export-and-import)).
- **10.2.2** `adding` says who can add novels: `anyone` (listed at once), `checked` (the owner looks first) or `owner`.
- **10.2.3** Owners can always take a novel off their list. A novel an owner took off MUST NOT come back because someone else adds it.
- **10.2.4** Everything shown about a novel comes from the novel file, never from whoever added it (§4.1), and is read again at least once a day (§2.7). A novel that can't be reached for a short time SHOULD stay listed.

### 10.3 One place per novel

The same novel gets added by many people, moves house, and gets copied. A club, or any directory, lists it **once**:

| What happens | What the directory does |
|---|---|
| The same address again, or the page instead of the file | Nothing new. It says the novel is already there. |
| A copy (`self` names another address) | Lists the address in `self`, if the same `id` is served there. |
| The novel moved (`moved_to`), or is added again from a new address | Follows it, if the `id` is the same and **the same key signed both**. |
| The same author publishes the same title again under a new `id`, signed with the same key | The newest one takes the old one's place. |
| Another file claims a listed novel's `id` without its key | Refuses it. An `id` proves nothing on its own. |
| Same title, author name and language, or the same first chapter (`content_hash`), without the same key | Waits for a person, who sees both. A program can't tell which one is real. |
| A translation | A novel of its own. |
| A signed novel's address starts serving a file without that signature, or with another seal | Doesn't take the new file, and asks a person to look ([identity 4.6.1](7-identity-and-rights.md#4-copyright-and-licensing)). |

- **10.3.1** Apps that put several lists together MUST NOT let an entry from one list replace an entry with the same `id` at a different address from another. They keep the first, or a signed one over an unsigned one.
- **10.3.2** Which copy came first is not proof of who wrote it. The service SHOULD tell the person adding a waiting novel why it waits. A date typed into a file counts for nothing here; a date the service wrote down itself, when it first saw each copy, helps the person who decides ([identity 4.6](7-identity-and-rights.md#4-copyright-and-licensing)).
- **10.3.3 Reports.** Every list has a "Report this story" that anyone can use: copied, illegal, or something else, with room for words. It reaches the person who runs the list. A number of reports alone MUST NOT take a novel off.
  - The info file names it: `"report": "https://clubs.example/c/482913/report"`. Apps send `POST` with `{ "novel", "reason", "note", "original", "contact" }`; only `novel` and `reason` are needed. `reason` is `copied`, `rating` (the age rating is wrong), `illegal`, `broken`, `spam` or `other`; unknown words count as `other`. `original` is a link to the original, `contact` is how to reach the person, and only whoever runs the service may see it.
  - `contact` in the info file is an address for people (an `https` page or `mailto:`).
- **10.3.4 First seen.** Each novel in a list MAY have `first_seen`: when this list first had it, by the list's own clock. It's a date somebody other than the author kept, so it helps when two people claim one story ([identity 4.4](7-identity-and-rights.md#4-copyright-and-licensing)). It doesn't show who wrote it.

### 10.4 Authors who don't want to be listed

`"unlisted": true` in the novel file asks every club, catalog and directory to leave the novel out. They MUST NOT add such a novel, and MUST drop it the next time they read it. It needs no account and no contact with any of them, because the file is the author's own. The novel stays readable for anyone with its link.

**Known limit:** a new author with no readers is still hard to find, as everywhere. Catalogs run by communities, "new" and "rising" lists, and announcements are how this design gives new authors a fair first chance.
