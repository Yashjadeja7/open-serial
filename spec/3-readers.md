# 3. Reading apps

**What you need to read:**

| Your app | Read here |
|---|---|
| Opens any novel from its link | §1.1 and §1.2. That's one page, and a real app. |
| Lets readers follow novels | also §1.3 and §2–5 |
| Lets readers buy chapters | also §1.4 |
| Syncs between devices or apps | also §6–8 |

Sections 9 to 13 apply when your app has the feature they describe.

---

## 1. What every reader app must do

There are three levels. Each one includes the one before, and each is useful by itself. An app says which level it reaches ("Keeps").

| Level | What a reader can do in the app |
|---|---|
| **Opens** | Read any free novel from its link. The [smallest one](../examples/smallest/reader.mjs) is about 40 lines on top of the ready-made text parser. |
| **Keeps** | Follow novels, keep their place, read offline, take everything along to another app |
| **Unlocks** | Buy chapters, open personal links and gifts |

Everything else is a separate extra: accounts and sync (§6–8), comments and reviews ([community](4-community.md)), checking seals and copies ([permanence](6-permanence.md)), search and clubs ([discovery](8-discovery.md)). An app that offers an extra MUST follow the rules of that extra, and no others.

### 1.1 Level 1: Opens

**An app that "Opens" needs only this list.** It MUST:

1. **Take a link** to a web page, a novel file, a share link or a Follow link.
   - Take `web+openserial:` off the front. If what's left starts with `https%3A`, decode it: some browsers pass links on that way.
   - Keep what follows `#` for step 6, and take it off the address.
   - If the address gives a web page, look in it for `<link rel="alternate" type="application/vnd.openserial+json" href="…">` and load that address ([core 12.1](1-core.md#121-from-a-web-page)).
   - If the file's `kind` is `author`, show the author's novels and let the reader pick one.
2. **Read the file.** Check that `spec` starts with `1.`; if not, say "This novel needs a newer version of this app". Ignore fields you don't know. For values you don't know, use the [table](README.md#what-to-do-with-unknown-values).
3. **List the chapters**: `entries`, plus the entries of every file in `archives`. Sort them by `number`, then by `published`. Entries without a `type` are chapters. Show a `notice` as news, or leave it out.
   - Links count from the address of the file they're in ([core 1.4](1-core.md#1-shared-rules-for-every-file)). That is the address you loaded it from. If the file's `self` says something else, don't believe it ([core 2.2](1-core.md#22-the-self-rule)).
4. **Show a chapter.** Load `content` and turn it into safe text by the rules of [Chapter text](2-text.md). Never put chapter text into a page as HTML.
   - You SHOULD also show `warnings` before the chapter, and ask before opening an `adult` novel ([core 6.2](1-core.md#6-ratings-and-content-warnings)).
5. **Leave locked chapters locked.** Only `"access": "free"` is free, also when `free_on` has passed. For everything else show the title, a lock, and a link to the entry's `page` or the novel's, if there is one.
6. **Go to the right spot** when the link has `#entry=…&paragraph=…` (§10.1). Ignore parts you don't know.
7. **Say what's wrong in plain words** when a file is missing or broken, or when the author took the novel down (`"gone": true`, or the answer `410`).
   - In a web app, a host that doesn't let web apps in ([core 13.1.1](1-core.md#131-hosting)) looks the same as no connection. `node tools/check-address.js` tells which one it is.
8. **Ask politely**, if the app checks for news by itself: every 15 minutes at most, less often for a novel that rarely changes, and it waits when a host answers `429` or `503` ([core 12.3](1-core.md#123-checking-for-updates)).
9. **Trust nothing in the file.** Anyone can write one, so treat it like any page from the internet:
   - Load only `https` addresses. A program that runs on a server also refuses addresses inside its own network.
   - Show titles, names and summaries as plain text, never as HTML.
   - Cope with missing or wrongly shaped parts ([core 1.10](1-core.md#1-shared-rules-for-every-file)), and stop loading files far bigger than they should be.

Not needed at this level: following, a Library, accounts, prices, seals, fingerprints, comments.

To see it done: [a reader in one page of code](../docs/build-a-reader.md), step by step.

### 1.2 When an app meets something above its level

It MUST say so plainly, and offer what it can do. It MUST NOT show an error, or act as if the thing didn't exist.

| An app that… | …is given | says, for example |
|---|---|---|
| Opens | a gift link (it has `gift=` in it) | "This is a gift: a chapter somebody bought for you. This app can't redeem gifts. Open the link in your browser, or read the free chapters here." |
| Opens or Keeps | a personal link (`"private": true`) | "This is your personal link to chapters you bought. This app can't use it yet. Keep the link safe: it works like a password." Then it offers the public novel (`public`). |
| Opens or Keeps | a locked chapter | "This chapter is locked. You can get it on the author's page." |
| Opens | a Library file | "This is a Library from another app. This app can't keep one." |
| any level | a seal it doesn't check | nothing. An app that doesn't check seals says nothing about them. |

*Why:* a reader who paid for something must never wonder whether it's broken or fake.

### 1.3 Level 2: Keeps

Everything in 1.1, and it MUST:

1. Let readers **follow** novels and see them together in a **Library** (§3).
2. Remember each reader's place in each novel (3.4).
3. Notice what's **new** and what **changed**:

   | | How the app knows | What it does |
   |---|---|---|
   | **New** | An entry `id` that wasn't there last time | Tells the reader |
   | **Changed** | Same `id`, but `content_hash`, `revision.number`, `updated` or `access` is different | Loads the text again. Tells the reader only if `revision.major` is `true`, or if a locked chapter became free |
   | **Gone from the list** | An `id` that was there last time and isn't now | Moves the reader's place to the next entry ([core 3.2.4](1-core.md#32-rules)) |

   If an author changes a chapter's text and not the novel file, no app can notice. That's the writing tool's job ([core 3.4.1](1-core.md#34-edits)).
4. **Export** and **import** the Library at any time (§5), merged as in §8. It keeps what it doesn't understand, such as personal links from another app.
5. Follow the rules for moving and taking down ([core §13.2–13.4](1-core.md#132-moving)).
6. Work **without an account**. Accounts only add sync (§6).

It SHOULD work offline (§4).

### 1.4 Level 3: Unlocks

Everything in 1.3, and it MUST:

1. Open **personal links** and lay them over the public novel ([monetization §6](5-monetization.md#6-private-copies)).
2. Open the author's own page to buy, sign in, restore and redeem gifts ([monetization §7](5-monetization.md#7-the-connect-flow)). The app never handles money.
3. Save what readers **own** on the device as soon as they buy it, keep it readable, and handle refunds and endings ([monetization §8](5-monetization.md#8-what-happens-when)).
4. Show where to change or cancel what they pay for ([monetization §13](5-monetization.md#13-seeing-changing-and-cancelling-what-you-pay-for)).
5. Treat personal links like passwords ([monetization 6.7](5-monetization.md#6-private-copies)).

The [app-maker guide](../docs/app-makers.md) walks through building one.

---

## 2. Words readers see

- **2.1** Apps MUST NOT show readers the words "RSS", "feed", "JSON", "spec", "schema" or "URL". Use **Follow**, **Library**, **Chapter**, **Unlock**, **Link**, **Share**.
- **2.2** Use the word that fits the novel's `kind`: chapters, articles or documents.

---

## 3. Following and the Library

- **3.2** The Library SHOULD show what the reader is in the middle of, what's new since they last looked, and what has just been unlocked or turned free. Right after an import, when the app has no record of what the reader saw, "new" means published after the follow's `followed` time.
- **3.3** Following an author means hearing about new novels in their profile ("Tamsin Vale started a new novel"). It doesn't follow those novels by itself.
- **3.4** A reading position is `{ entry, position }`, where `position` runs from 0 (start) to 1 (end) through that entry. A fraction works whatever the font or screen size. Apps SHOULD also store the entry's `number`, so that if the author deletes that entry, the reader can still be moved to the next one ([core 3.2.4](1-core.md#32-rules)).

---

## 4. Offline, read-aloud and accessibility

- **4.1** Apps SHOULD offer offline reading. What a reader **owns** must stay readable ([monetization §8](5-monetization.md#8-what-happens-when)).
- **4.2** Read-aloud SHOULD read the text and picture descriptions, and skip author notes unless asked.
- **4.3** Apps SHOULD follow the device's text size, contrast and reduced-motion settings, and give screen readers `cover_alt`, `avatar_alt` and picture descriptions.
- **4.4** Right-to-left novels (`direction: "rtl"`, or a right-to-left `language` such as `ar`, `he`, `fa`, `ur`) MUST be laid out right to left.

---

## 5. Library export and import

The Library is a `library.json` file ([schema](../schema/library.schema.json), [example](../examples/library-export.json)). Each follow has:

| Field | Meaning |
|---|---|
| `novel` | The novel's **public** address: the follow's permanent key |
| `previous` | Old public addresses, if the novel moved |
| `keys` | The author's public keys this app remembers for the novel ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)) |
| `private`, `private_updated` | **Secret.** The reader's private copy, if they've bought anything, and when that address last changed |
| `read_through` | Every chapter numbered up to this is finished. Keeps long novels small. |
| `read` | Ids of other finished entries (extras, or chapters read out of order) |
| `progress` | `{ entry, position, updated }` |
| `followed`, `unfollowed`, `updated` | Timestamps used for merging (§8) |

At the top, `exported` says when the file was made. It's **required**, because merging needs it (8.10).

The Library also holds followed `authors` (`profile`, `followed`, `unfollowed`, `updated`), the reader's marks (§11) and shelves (§12), and the clubs, catalogs and directories they added:

```json
"catalogs": [ { "url": "https://clubs.example/ghosts/catalog.json", "name": "Quiet Ghosts", "key": "…", "added": "…", "removed": "…", "updated": "…" } ]
```

`url` and `updated` are required. `key` is the catalog's public key, if the app remembers one ([discovery 2.2](8-discovery.md#2-catalogs)). A club owner's secret link or key MUST NOT be in here.

- **5.1** Export MUST always be available, one or two taps away.
- **5.2** The export contains private addresses, so apps MUST warn readers to keep it as safe as a password.
- **5.3** Import MUST merge with the existing Library (§8), never silently replace it.
- **5.4 Lists an app comes with.** If an app starts with some catalogs or clubs already added, it remembers each of them by itself. When a reader takes one out, the app writes it down with `removed`, and MUST NOT add it back by itself.

*Why this is part of the standard:* readers can only leave an app if their Library comes with them.

---

## 6. Accounts: one login across apps (optional)

Readers who want their Library on several devices or apps can use an **account provider**. Anyone can run one: like email, readers pick a provider and can switch. You don't have to write this part yourself: 6.1 is ordinary OpenID Connect, which every language has a library for.

- **6.1** Sign-in uses **OpenID Connect**, the open standard behind "Sign in with…" buttons.
- **6.1.1 Checking the sign-in.** The app gets the ID token straight from the provider's token address over HTTPS, so it may rely on that connection instead of checking the token's signature ([the rule](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation)). It still checks `iss`, `aud`, `exp` and `nonce`. An app that does check the signature takes the algorithm from the provider's published key, never from the token alone: a forged token would pick a weak one. Providers SHOULD sign with `ES256` or `RS256`, which every common library can check.
- **6.1.2 How an app says who it is.** An app doesn't register with providers. Its `client_id` is the web address of its **client info file** ([schema](../schema/client.schema.json), [example](../examples/reader-app/client.json)): a small public JSON file with the app's name and the addresses a reader may be sent back to. The provider loads that file, shows the name to the reader, and refuses any return address that isn't in it. Authors' hosts use the same file ([monetization §7](5-monetization.md#7-the-connect-flow)). Sign-in uses the authorization code flow with PKCE (`S256`), without a client secret.
  *Why:* a new app works with every provider on its first day, without asking anyone.
- **6.1.3 New people.** A "Make a free account" button is the same request with `prompt=create`, and the provider starts with its sign-up page. Providers that support it list `create` in `prompt_values_supported`; for others, apps leave it out.
- **6.2** A provider publishes `https://<provider>/.well-known/openserial.json` ([schema](../schema/provider.schema.json)) giving its `issuer` (sign-in), `library` (sync), `reviews`, `stats` (popularity totals, [community §4](4-community.md#4-popularity-metrics)), `desk` and `publish` (for authors, [publishing](9-publishing.md)) addresses. Each one except `issuer` is optional: a missing one means the provider doesn't offer it. These addresses MUST be on the issuer's own host.
- **6.3** Apps let readers pick a provider or type its address, then sign in at `issuer`, asking for `openid profile openserial:library`. Private addresses are only included with the extra scope `openserial:library-private` (§7.3).
- **6.3.1 Scopes.** The scopes this spec defines:

  | Scope | Lets the app |
  |---|---|
  | `openid`, `profile` | Sign the reader in and show their public profile (§9.1) |
  | `openserial:library` | Read and save the Library, without private addresses (§7) |
  | `openserial:library-private` | Also read and save private addresses (§7.3) |
  | `openserial:reviews` | Write, edit and delete the reader's own reviews ([community 3.1](4-community.md#31-reading-and-writing)) |
  | `openserial:desk` | Read and save the author's writing desk: drafts, notes, everything ([publishing §3](9-publishing.md#3-the-desk-writing-that-travels)). For writing tools. |
  | `openserial:publish` | Put novels online in the author's name, and take them down ([publishing §5](9-publishing.md#5-publishing-a-site)). For writing tools. |

  Apps ask only for what they use: `openserial:reviews` only if they post reviews. Readers may refuse some, so apps read the granted `scope` in the token response and work with what they got. Providers SHOULD leave out scopes they don't know rather than refuse the sign-in, so apps can ask for scopes added in later versions (V3).
- **6.4 Tokens stay where they belong.** An app's provider token MUST only be sent to that provider. Providers MUST reject tokens issued for a different audience.
- **6.5 Signing in to author hosts.** To buy or comment, the reader signs in to the **author's host** directly, through the host's own connect page ([monetization §7](5-monetization.md#7-the-connect-flow)), where the host may offer "sign in with your reader account". The host then gives the app its own token, valid only for that host.
  *Why:* a library token sent to every author host would let any host read the reader's whole Library, including private addresses for other authors.
- **6.6 Switching providers:** export from the old one, import into the new one. Private addresses travel in the Library, so bought chapters keep working. To keep buying from an author under the new account, the reader re-links at the author's host ([monetization 7.6](5-monetization.md#7-the-connect-flow)).
- **6.7 Refreshing tokens.** Providers SHOULD give a new refresh token at every refresh and stop the old one ([RFC 9700](https://www.rfc-editor.org/rfc/rfc9700)). They MAY end the whole sign-in when an old one is used again, and MAY forgive that for a few seconds after a lost answer. So apps SHOULD refresh from one place at a time, also when a web app is open in several tabs, and save the new refresh token before using the new access token.
  *Why:* two tabs refreshing at once look exactly like a stolen token, and the reader is signed out.
- **6.8 A way back in.** Providers SHOULD offer at least one way back into an account that doesn't depend on the password, such as a recovery code shown at sign-up or a link by email, and SHOULD say before sign-up what happens if everything is lost.
  *Why:* the account may hold every personal link a reader paid for, or an author's only copy of a book.

---

## 7. Library sync

| Request | Meaning |
|---|---|
| `GET {library}` | Returns the Library and an `ETag` (a version tag) |
| `PUT {library}` with `If-Match: <ETag>` | Replaces it, only if nothing changed since; returns the new `ETag` |
| `412 Precondition Failed` | Another device changed it: GET, merge (§8), try again |

- **7.1** Apps sync when they open, after finishing a chapter, and at most once a minute while reading.
- **7.2** Providers MUST accept Libraries up to at least 5 MB. With `read_through`, a follow usually takes well under 1 KB, so that's thousands of novels.
- **7.3 Private addresses work like passwords:** anyone holding one can read what was bought. Providers MUST encrypt them when stored, MUST only return them to apps granted `openserial:library-private`, and SHOULD let readers turn off syncing them.
- **7.3.1** An app **without** that scope can neither see nor change private addresses. Providers MUST ignore any `private` and `private_updated` it sends, and MUST keep a stored follow that holds a private address even when that app's Library leaves the follow out.
  *Why:* otherwise an app the reader never trusted with paid links could quietly replace or delete them.
- **7.3.2** An app **with** that scope is believed: a private address it leaves out is deleted at the provider. So such an app MUST always merge first (§8) and send back every private address it got, also those of novels it doesn't show.
- **7.4 One version tag.** The `ETag` stands for the stored Library, whether or not the app sees private addresses in it. Providers SHOULD send `Cache-Control: no-store` with the Library. An app whose scopes changed SHOULD fetch the Library once without `If-None-Match`, so a `304` can't hide addresses it may now see.

---

## 8. Merging two Libraries

When two copies disagree (two devices offline, or an import), apps MUST merge like this. Reference: [`tools/lib/library-merge.js`](../tools/lib/library-merge.js). Test cases for apps in any language: [`tests/vectors/library-merge.json`](../tests/vectors/library-merge.json).

- **8.1 Matching.** Follows match if they share an address: `novel`, or one listed in `previous`. The merged follow keeps the **newest** address: the one whose `previous` lists the other; otherwise the one from the copy with the later `updated`. All other addresses go into `previous`.
- **8.2 Finished chapters:** the higher `read_through`, and both `read` lists combined.
- **8.3 Position:** the `progress` with the later `progress.updated`.
- **8.4 Following:** the reader is following unless the latest `unfollowed` is after the latest `followed`.
- **8.5 Private address:** the one with the later `private_updated`; if only one copy has one, keep it. Only if neither says when does the later `updated` decide.
  *Why:* a newer paid link must never be lost because another device changed reading progress later.
- **8.6 Everything else:** from the copy with the later `updated`.
- **8.7 Ties** (equal timestamps) go to the value that sorts later as text: written as JSON without spaces, with the field names in alphabetical order. So the result never depends on which copy came first.
- **8.8** Unfollow records older than 90 days MAY be deleted, **unless they hold a private address**.
- **8.9** Followed authors merge the same way, matched by `profile`.
- **8.10 Extensions.** Apps keep the Library's `extensions` ([V5](README.md#versions-and-extensions)), including ones they don't understand. For each key, the value comes from the copy with the later `exported` (ties as in 8.7).
- **8.11 Catalogs** are matched by `url`. A list is there if its latest `added` is after its latest `removed`; the other fields come from the copy with the later `updated`. Records with `removed` are kept for good, not only for 90 days (5.4).
- **8.12 Wrong clocks.** A time more than a day in the future counts as now. *Why:* a phone set to next year would win every merge for a year.
- **8.13 After a move,** marks and shelves that name an old address (`previous`) are changed to the new one.
- **8.14 Fields you don't know** stay in the Library, at the top and inside each follow, and are merged like 8.6 and 8.10. This is the one place where "ignore unknown fields" isn't enough: a Library passes through many apps, and each one that drops a field takes it away from all the others. Providers store what they get.

The result is the same in either order and doesn't change if merged again. **Known limits:** marking a chapter *unread* doesn't sync, because finished on either device wins. If two devices change the same shelf while offline, one of the two changes is lost. Both are the price of a merge that any app can do in 100 lines without asking the reader anything.

---

## 9. Privacy

- **9.1** A reader's public profile (display name, picture) is their account's standard OpenID Connect profile. They choose what to share.
- **9.2** The Library is private. It MUST NOT be shown publicly or used for advertising without the reader's clear permission.
- **9.3** Apps MUST NOT send reading activity to third parties (analytics or advertising companies) without clear permission.
- **9.3a** A reader's provider MAY include their reading in **totals** for popularity metrics, never in anything about them individually, and SHOULD let them opt out ([community 4.2](4-community.md#42-provider-totals)).
- **9.5** Account providers MUST let readers delete their account and everything synced, at any time, after offering an export first.

---

## 10. Sharing

Reference: [`tools/lib/share.js`](../tools/lib/share.js). Test cases for apps in any language: [`tests/vectors/links.json`](../tests/vectors/links.json).

### 10.1 Share links

A share link is the novel's **public web page** (`page`, or the public novel file if there's no page), plus an optional chapter and paragraph after `#`:

```
https://saltlantern.example/                                   the novel
https://saltlantern.example/#entry=second-path                 a chapter
https://saltlantern.example/#entry=second-path&paragraph=12    a paragraph
```

- **10.1.1** Apps MUST open share links: find the novel from the page, then open the chapter and scroll to the paragraph. Unknown or broken `#` parts are ignored.
- **10.1.2** A share link MUST NEVER contain a private address. Sharing from a private copy uses the public page.
- **10.1.3** Share links work without a reader app too: they're the author's normal web page. So novels SHOULD have a `page`. Without one, the link leads to the novel file, which a browser shows as raw data.
- **10.1.4** Sharing a locked chapter shares its page. The person receiving it sees the chapter is locked and how to get it (including as a gift).
- **10.1.5** Apps share the novel's own `page`, never the address somebody typed or tapped. Otherwise an advert's tag (`?from=…`, [community §6](4-community.md#6-links-that-say-where-readers-came-from)) would travel from friend to friend.

### 10.2 Quotes

Apps MAY let readers share a quote with its share link. Quotes from **locked** chapters MUST be at most 300 characters. A quote made into a **picture** SHOULD show the novel's title and its web address in the picture itself, because a picture loses its link the moment it's saved.

### 10.3 Follow links

Authors can put a Follow button on their own website using:

```html
<a href="web+openserial:https://saltlantern.example/novel.json">Follow</a>
```

Reader apps SHOULD register to handle `web+openserial:` links; web apps and phone apps both can. The author's page SHOULD also offer a plain "Copy link", for readers without such an app.

### 10.4 Reading lists

A reader can publish a list of novels ("Quiet coastal ghost stories") as a small file ([schema](../schema/list.schema.json), [example](../examples/reading-list.json)): a title, description, and items with each novel's **public** address and an optional note. Apps MAY offer "Follow all" or "Add to Library". A reading list MUST NOT contain private addresses or reading progress.

---

## 11. Bookmarks, highlights and notes

Readers' own marks travel with the Library (§5), so switching apps never loses them.

```json
"annotations": [
  { "id": "a7f3c2e91b04", "novel": "https://saltlantern.example/novel.json", "entry": "second-path", "type": "bookmark", "position": 0.4, "created": "…", "updated": "…" },
  { "id": "c41e09d2ab77", "novel": "https://saltlantern.example/novel.json", "entry": "low-tide", "revision": 1,
    "type": "highlight", "paragraph": 3, "color": "yellow",
    "quote": { "exact": "Once. Twice. Like a signal.", "prefix": "flashed at her. " },
    "note": "This is where I got hooked.", "created": "…", "updated": "…" }
]
```

| `type` | Meaning | Needs |
|---|---|---|
| `bookmark` | "Come back to this spot" | `position` (and/or `paragraph`) |
| `highlight` | Marked words, optionally with a note | `quote` |
| `note` | The reader's own words about a spot or the whole chapter | `note` |

- **11.1 Finding the spot again.** A highlight stores its exact words (`quote.exact`), up to 64 characters before and after (`prefix`, `suffix`), the paragraph number and the entry revision. If the author edits the chapter, apps look for the exact words, using the surrounding text to choose between repeats (reference: `findQuote` in [`tools/lib/library-merge.js`](../tools/lib/library-merge.js)). If the words are gone, apps keep the highlight and show it at its paragraph, or at the end, marked "the passage changed".
- **11.2 Private.** Bookmarks, highlights and notes are as private as the rest of the Library. They're never sent to the author, the host or anyone else unless the reader shares one.
- **11.3 Sharing a highlight** uses a share link with its paragraph ([§10.1](#101-share-links)), plus the quote, within the quote limit for locked chapters ([§10.2](#102-quotes)).
- **11.4 Merging.** Matched by `id`; the later `updated` wins. A removed mark keeps a `deleted` time so other devices learn about it; such records may be cleaned up after 90 days.
- **11.5** Unknown `type` values are kept (so they survive a round trip through an older app) and shown as notes if they have text. Unknown colours show as the app's default.

## 12. Shelves

Readers can group novels their own way:

```json
"shelves": [ { "id": "favourites", "name": "Favourites", "novels": ["https://tamsinvale.example/glass-orchard/novel.json"], "updated": "…" } ]
```

They merge like marks (11.4). A novel can be on several shelves, or on none. To share a shelf, apps turn it into a reading list ([§10.4](#104-reading-lists)).

## 13. Names and words in the text

- **13.1** Apps MAY let readers tap a name in the text to see its glossary entry ([core §10](1-core.md#10-glossary)), matching a term's `name` and `aliases`, but MUST NOT reveal terms whose `first_appears` the reader hasn't reached yet.
- **13.2** Apps MUST NOT send text a reader selects (for a dictionary or a translation) to third parties without permission (9.3).
- **13.3** Apps MAY show the `summary` of recent chapters to readers who come back after a break ("Previously on…").
