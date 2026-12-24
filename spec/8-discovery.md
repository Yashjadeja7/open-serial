# 8. Discovery: finding novels

A companion to the standard. A closed platform has one search box, and decides who gets seen. Here, anyone can make a list, and every app can read every list:

| | Works like | Needs |
|---|---|---|
| **Catalog** (§2) | A signed list of novels that you add to your app. Searched on the device, also offline. | A file on any web host |
| **Directory** (§3) | A search box over many novels, with lists like "new" and "popular" | A server |
| **Club** (§10) | A directory somebody starts for a group, joined with a code or a link | An account-free service, like [`clubs/`](../clubs/README.md) |

Reader apps SHOULD let readers choose which ones they use. Everything a list says about a novel is copied from the novel file, so any list can take in any novel without asking.

---

## 2. Catalogs

A **catalog** is a file with a short summary of each novel ([schema](../schema/catalog.schema.json), live example: the [demo catalog](https://yashjadeja7.github.io/open-serial/demo/catalog.json)):

```json
{ "spec": "1.0", "kind": "catalog", "self": "https://yashjadeja7.github.io/open-serial/demo/catalog.json",
  "name": "Open Serial demo catalog", "maintainer": { "name": "Open Serial", "profile": "…/catalog-maintainer.json" },
  "updated": "…", "signature": "catalog.json.sig", "total": 8,
  "items": [ { "novel": "…/the-cartographers-fox/novel.json", "title": "The Cartographer's Fox", "authors": ["Rhea Castell"],
               "tags": ["fantasy", "adventure"], "language": "en", "chapters": 5, "updated": "…", "free_chapters": 3, "has_early_access": true } ] }
```

- **2.1** Readers add a catalog by its link. The link MAY carry the maintainer's public key (`…/catalog.json#key=<public key>`), so the app remembers it at once.
- **2.2 Signed.** A catalog SHOULD be sealed like a novel ([permanence §4](6-permanence.md#4-signatures-and-key-pinning)), with a key in its maintainer's profile. Apps MUST NOT accept one whose seal doesn't fit, or that is older than the one they have.
- **2.3** Apps download catalogs and search them locally (ready-made: [`Index.fromCatalog`](../tools/lib/directory.js)).
- **2.4** Big catalogs are split into `parts`, each with `count`, `updated` and `hash`, so apps load only what changed. A list of more than about 10,000 novels belongs in a directory (§3), which searches on its server.
- **2.6** A summary is only a pointer. Apps open the novel file before showing details or following, and the novel file always wins.
- **2.7** A catalog SHOULD be built from the novel files by a program, at least once a day, not typed by hand. Apps SHOULD fetch it again at most daily, and keep the copy they have when that fails.

---

## 3. Directories

A **directory** announces itself at `/.well-known/openserial-directory.json` ([schema](../schema/directory.schema.json), [example](../examples/directory/openserial-directory.json)): its addresses for `search` and `submit`, its standard `lists`, `known` (the open index), and its `policy` and `ranking` pages.

### 3.1 Search

`GET {search}?q=…` returns one page of results ([schema](../schema/search-results.schema.json), [example](../examples/directory/search-results.json)). Parameters, all optional:

| Parameter | Meaning |
|---|---|
| `q` | Words to find in titles, authors, tags and blurbs. Every word must match something. |
| `tags` | Only novels with all these tags (comma-separated) |
| `language`, `status` | Only this language; `ongoing`, `completed` or `hiatus` |
| `max_rating` | Highest age rating to include (default `teen`; unrated counts as `adult`) |
| `without_warnings` | Leave out novels with these warnings |
| `min_chapters`, `updated_after`, `started_after`, `free_to_start` | What they say |
| `sort` | `relevance` (default with `q`), `updated` (default without), `new`, `popular`, `rating`, `chapters` |
| `limit`, `after` | Paging: up to 100 per page; `next` in the results continues |

- **3.1.1** Search MUST ignore upper and lower case and accents, MUST work in every script (also those without spaces between words), and SHOULD match the start of a word ("lant" finds "Lantern"). Ready-made: [`tools/lib/directory.js`](../tools/lib/directory.js).
- **3.1.2** The `rating` sort SHOULD only rank novels with at least 5 ratings.
- **3.2** A result is a summary like in a catalog, plus popularity and whether the directory checked the seal.

### 3.3 Standard lists

Every directory SHOULD offer these at `{lists}/<name>`, returned as search results: `new` (newly started), `updated` (new chapters), `popular` (most followed), `rising` (most followed of those started in the last 90 days), `completed`, `free` (free to start) and `genre/<word>`. It MAY add its own.

### 3.4 Open index

A public directory SHOULD publish the full list of novels it knows as a catalog at its `known` address. *Why:* then anyone can start a competing one without crawling the whole web. The value is in search and curation, not in hoarding the list.

---

## 4. Announcing a novel

- **4.1** Authors, or their tools, announce a new or moved novel with `POST {submit}` and `{ "novel": "<public address>" }`. The directory fetches the novel file and checks it ([core 13.1.8](1-core.md#131-hosting) says how to do that safely). It MUST NOT trust anything in the request except the address.
- **4.1.1 What it answers.**

  | Answer | Meaning | What the author's tool does |
  |---|---|---|
  | `200 { "state": "listed" }` | It's in, or was already | Says so |
  | `200 { "state": "waiting", "why": "…" }` | A person looks at it first (§10.3) | Says so |
  | `422 { "error": "not-reachable", "message": "…" }` | The file couldn't be read just now | **Tries again later** by itself, more and more slowly, for a day. (New files often need a minute until the whole world can see them.) |
  | Any other `4xx` with `error` and `message` | It won't be listed like this | Shows `message`, which is a sentence for people |

- **4.2** Directories SHOULD read their novels again on their own schedule, at least daily. A novel that can't be reached for a short time stays listed.
- **4.4** They MAY also find novels by following links: author profiles, `related`, `translations`, reading lists and catalogs.

---

## 5. Genres and tags

`tags` are free words (at most 30), but common words make browsing work across apps. Authors SHOULD use these where they fit, in lower case, with hyphens for spaces:

**Genres:** `fantasy`, `science-fiction`, `romance`, `mystery`, `thriller`, `horror`, `adventure`, `action`, `comedy`, `drama`, `slice-of-life`, `historical`, `literary`, `young-adult`, `children`, `poetry`, `nonfiction`.
**Web-novel styles:** `litrpg`, `progression`, `cultivation`, `isekai`, `reincarnation`, `system`, `xianxia`, `wuxia`, `villainess`, `regression`, `kingdom-building`, `dungeon`.
**Other common tags:** `ghosts`, `magic`, `dragons`, `space`, `school`, `found-family`, `slow-burn`, `enemies-to-lovers`, `female-lead`, `male-lead`, `anti-hero`, `short`.

Directories SHOULD treat other spellings (`sci-fi`, `scifi`) as the same tag.

---

## 7. The novel's web page

Ordinary web search finds an ordinary web page. Writing tools SHOULD give it a clear `<title>`, a description, and the tags that make a link show a card in chats (`og:title`, `og:description`, `og:image`).

- **7.1** If the author has no cover, tools SHOULD make one from the title. *Why:* a story without a picture is the one people scroll past.
- **7.2** `og:image` MUST NOT be only an SVG: the programs that show link previews ignore those.
- **7.3 A page for every free chapter.** Tools SHOULD put an ordinary web page beside each free text (`chapters/one.html` beside `chapters/one.md`), linked from the novel's page and from its neighbours. Not for `adult` novels, which open in an app that asks first.
  *Why:* people without an app can read at once, and search engines find pages, not `.md` files.

---

## 8. Fairness and safety

- **8.1** A public directory MUST publish a **policy** (what it lists and removes, in plain words) and SHOULD say how its **ranking** works.
- **8.2** Directories MAY remove illegal content, abuse and spam. They SHOULD say why and let authors respond.
- **8.3 Paid placements** MUST be labelled (`sponsored: true`), and apps MUST show the label.
- **8.4** Directories MUST NOT keep a record of what an individual reader searched for without clear permission.
- **9.2** Apps MAY show a novel's opening lines to help readers choose, but not those of a locked chapter, and SHOULD skip chapters with content warnings.
- **9.3** Apps MUST NOT call a row "popular" or "rising" unless the numbers behind it come from somebody who counts them ([community §4](4-community.md#4-popularity-metrics)).

---

## 10. Clubs: lists anyone can start and join

A **club** is a directory (§3) that somebody starts for others: a reading group, a school class, friends. Starting one takes a name. Joining takes a code, a link or a QR code.

### 10.1 Invitations

A club's info file ([schema](../schema/directory.schema.json), [example](../examples/directory/club.json)) has a `join` object:

| Field | What it is |
|---|---|
| `link` | The **invite page**: an ordinary web page with the discovery tag ([core 12.1](1-core.md#121-from-a-web-page)) pointing at the club's info file, so the same link works for a person, a phone's camera and any app |
| `code` | Six to ten digits, to type or read aloud. It only means something at the service that gave it out: apps look it up at `<service>/<code>` |
| `image` | The link as a QR code |

- **10.1.1** Apps that support clubs MUST accept a pasted invite link, and SHOULD accept a code for the service they use. They show the club's name and what's in it before joining.
- **10.1.2** A code or link is an invitation, **not a password**. Services MUST say so, and MUST NOT put anything private behind one.
- **10.1.3** Any catalog can be joined the same way: a web page with the discovery tag pointing at `catalog.json`.

### 10.2 Starting and running one

- **10.2.1** A service SHOULD let anyone start a club without an account. It answers with an **owner key**, a secret that proves who started it, and keeps only a hash of it. Apps MUST NOT show it with the invitation, or put it into the Library or a shared file, and SHOULD let the owner carry it to another device.
- **10.2.2** `adding` says who can add novels: `anyone` (listed at once), `checked` (the owner looks first) or `owner`.
- **10.2.3** A novel an owner took off MUST NOT come back because someone else adds it.

### 10.3 One place per novel

The same novel gets added by many people, moves house, and gets copied. A club, or any directory, lists it **once**:

| What happens | What the directory does |
|---|---|
| The same address again, or the page instead of the file | Says the novel is already there |
| A copy (`self` names another address) | Lists the address in `self`, if the same `id` is served there |
| The novel moved, or is added again from a new address | Follows it, if the `id` is the same and **the same key sealed both** |
| The same author publishes the same title again under a new `id`, with the same seal | The newest one takes the old one's place |
| Another file claims a listed novel's `id` without its key | Refuses it |
| Same title, author name and language, or the same first chapter, without the same key | Waits for a person, who sees both |
| A listed novel loses its seal, or has another one | Doesn't take the new file, and asks a person to look ([identity 4.6.1](7-identity-and-rights.md#4-copyright-and-licensing)) |
| A translation | A novel of its own |

- **10.3.1** Apps that put several lists together MUST NOT let an entry from one list replace an entry with the same `id` at a different address from another. They keep the first, or a sealed one over an unsealed one.
- **10.3.2** The service SHOULD tell the person adding a waiting novel why it waits.
- **10.3.3 Reports.** Every list has a "Report this story" that anyone can use, and it reaches the person who runs the list. A number of reports alone MUST NOT take a novel off.
  - The info file names it: `"report": "https://clubs.example/c/482913/report"`. Apps send `POST` with `{ "novel", "reason", "note", "original", "contact" }`; only `novel` and `reason` are needed. `reason` is `copied`, `rating` (the age rating is wrong), `illegal`, `broken`, `spam` or `other`. `original` is a link to the original. Only whoever runs the service may see `contact`.
  - `contact` in the info file is an address for people (an `https` page or `mailto:`).
- **10.3.4** `first_seen` on a listed novel is when this list first had it, by the list's own clock. It helps when two people claim one story ([identity 4.4](7-identity-and-rights.md#4-copyright-and-licensing)).

### 10.4 Authors who don't want to be listed

`"unlisted": true` in the novel file asks every club, catalog, directory and search service to leave the novel out. They MUST NOT add such a novel, and MUST drop it the next time they read it. It stays readable for anyone with its link.

**Known limit:** a new author with no readers is still hard to find, as everywhere.
