# Building a reader app

The whole path, step by step, from opening a novel to paid chapters. The [spec](../spec/README.md) has the exact rules, and [terms](../spec/terms.md) explains the words.

**No permission, API key or account is needed to build an app.** Novels are plain files on the web. In a hurry? [Build a reader in one page of code](build-a-reader.md) gets you to the first level today.

## Three levels

Stop at any of them: each one is a useful app ([readers §1](../spec/3-readers.md#1-what-every-reader-app-must-do)).

| Level | Your readers can | Steps |
|---|---|---|
| **Opens** | Read any free novel from its link | 1 to 4 |
| **Keeps** | Follow novels, keep their place, read offline, take everything to another app | 5 and 6 |
| **Unlocks** | Buy chapters, open personal links and gifts | 8 |

Accounts, comments, reviews and checking seals (steps 7, 9 and 10) are extras you can add at any level that makes sense for them.

**Meeting something above your level?** Say so in plain words and offer what you can do, such as the free chapters. Never show an error ([readers 1.2](../spec/3-readers.md#1-what-every-reader-app-must-do)).

## What this repo gives you

| Thing | Where | Use |
|---|---|---|
| JSON Schemas | [`schema/`](../schema/) | Check files in any language with a JSON Schema library |
| Text test vectors | [`tests/vectors/serial-markdown.json`](../tests/vectors/serial-markdown.json) | Prove your text renderer matches everyone else's |
| Reference code (plain JavaScript) | [`tools/lib/`](../tools/lib/) | Use it directly, or read it as an exact description |
| Example files | [`examples/`](../examples/) | Test data covering every feature |
| Checker for a folder | `node tools/validate.js <folder>` | Check your own test files |
| Checker for an address | `node tools/check-address.js <address>`, or [the page](https://yashjadeja7.github.io/open-serial/check/) | When a real novel won't open: is it you or the website? |

| Reference file | Gives you |
|---|---|
| `serial-markdown.js` | `parse`, `render` (safe HTML), `parseNote`, `stats`, `lint`, `sameOrigin` |
| `offers.js` | `unlockOptions` (every way to get a locked chapter), `pickPrice`, `onSale` |
| `share.js` | `shareLink`, `parseShareLink`, `followLink`, `parseFollowLink`, `quoteAllowed` |
| `library-merge.js` | `mergeLibraries`, `isRead` |
| `integrity.js` | `hash`, `verifySignatureFile` (with key pinning), `newKeysAccepted` |
| `find-paragraph.js`, `moves.js` | Where a comment belongs after an edit, and whether a move is confirmed |
| `rules.js`, `schemas.js` | Every check the validator does |

---

## Step 1: Open whatever link the reader gives you

```
link starts with "web+openserial:"  → take the https address after it, continue below
fetch(link)
HTML page → find <link rel="alternate" type="application/vnd.openserial+json" href="…">,
            resolve it against the page address, fetch it, continue below.
            Remember any "#entry=…&paragraph=…" part to open that chapter afterwards.
JSON:
  private == true        → a personal link: fetch its "public" address too;
                           check both are on the same host (else refuse);
                           follow the PUBLIC address and store the personal link as "private"
                           (below the level "Unlocks": say what it is, and open "public"
  kind == "author"       → show the author's novels
  kind is novel / book / articles / documents → a novel
  anything else          → "This link isn't supported"
spec doesn't start with "1." → "This novel needs a newer version of the app"
```

- Ignore unknown fields; treat unknown values as the [table](../spec/README.md#what-to-do-with-unknown-values) says (for example, unknown `access` means locked).
- Keep the address **you fetched**, not what `self` claims ([core 2.2](../spec/1-core.md#22-the-self-rule)).

## Step 2: The novel page

Title, cover (with `cover_alt`), summary, authors, status, rating, warnings, `rights`, links, and notices as news.

- Hide `adult` novels (and unknown ratings) unless the reader opted in.
- **Who it's by:** link to the author's profile only if that profile lists this novel too ([core 8.2](../spec/1-core.md#8-author-profiles-one-author-many-books)).
- A big **Follow** button. Never show "RSS", "feed" or "JSON".

## Step 3: The chapter list

```
entries = public main file + archives (load archives when the full list is opened)
if the reader has a private copy: for each private entry, replace the public entry with the same id
                                  (add drafts, clearly labelled)
chapters = type "chapter" or "extra" (or no type); notices go to news; unknown types are skipped
sort by number, then published; group by volume; show label instead of "Chapter N" when present
locked entries: show every way to get them (unlockOptions) and free_on
```

Re-download an archive only when its `updated` or `hash` changes.

## Step 4: Show a chapter

1. Fetch `content`, resolved against the file the entry came from (main file, archive, or private copy).
2. Check `content_hash` if present.
3. Show this entry's `warnings` first.
4. Parse Serial Markdown and build your view from the result. **Never insert chapter text as HTML.**
5. Pictures: work out the full address, check it's on the chapter's host (`sameOrigin`), and show it so it can't run code. Pause animations for reduced motion.
6. Author notes before or after (`position`), collapsible; links show their domain and open outside the reader.
7. Right-to-left layout when needed.

**Prove your renderer:** run every case in `tests/vectors/serial-markdown.json`. The structure of your output must match.

## Step 5: Extras

| Extra | What to do |
|---|---|
| `narration` | Play button. If `access` is `locked` with no `url`, show it as part of an offer. No narration? Offer device read-aloud (read picture descriptions, skip notes). |
| `voice_notes` | Play buttons before or after. |
| `moods` | If the reader turned music on, play matching music per scene. |
| Glossary | Hide terms the reader hasn't reached (`first_appears`). |

### A home screen people come back to

What the reference reader does, if you want a starting point: a place to continue, new chapters, then rows from the catalogs, and *First lines* (one opening at a time, title hidden until the reader turns it over). Nothing is placed by hand ([discovery §9](../spec/8-discovery.md#9-showing-stories-in-an-app)), covers supply the colour, and the reading screen shows only the words until it is tapped. To accept previews from writing tools, see [connected apps](connected-apps.md#a-preview-step-by-step).

### Clubs: let people bring their friends

A [club](../spec/8-discovery.md#10-clubs-lists-anyone-can-start-and-join) is a catalog with an invitation. If your app can already add a catalog, supporting clubs takes three things:

1. **One box** that takes a six-digit code or any link. A code is looked up at `<club service>/<code>`; a link is opened like every other link (Step 1), and `"kind": "directory"` means it's a club.
2. **An invitation screen** with the club's name, a few covers and one button. Joining adds `club.catalog` to the reader's catalogs.
3. **An invite sheet**: `join.code` as two threes, `join.link` to share, `join.image` for a camera.

After you add a story to a club, fetch its catalog again past any cache, or the reader won't see what they just did. When several clubs list the same novel, `Index` in `tools/lib/directory.js` keeps one entry and won't let one list replace another's. The service's own requests are in [`clubs/README.md`](../clubs/README.md#what-it-answers).

---

## Step 6: Follow, Library, sharing

- Store follows as in [`library.json`](../spec/3-readers.md#5-library-export-and-import), keyed by the **public** address.
- Library home: **Continue reading**, **New chapters**, **Unlocked**.
- Check followed novels at most every 15 minutes, with caching headers. Respect `Retry-After`; back off on errors.
- `upcoming` says when the next chapter is planned: "Next chapter Sunday, 6 pm". Drop it quietly when the time passes and nothing came ([core 3.7](../spec/1-core.md#37-whats-coming-upcoming-and-schedule)).
- "New" means entry ids you haven't seen. Ignore revisions unless `major`.
- Moves: follow `moved_to` and redirects for reading, but switch the follow only when confirmed; otherwise ask the reader ([core 13.2](../spec/1-core.md#132-moving)).
- **Export and Import**: import merges, never replaces.
- **Share:** `shareLink(novel, { entry, paragraph })`. It never includes a personal link. Quotes from locked chapters: 300 characters at most.
- Register as a handler for `web+openserial:` links if your platform allows.

- **Bookmarks, highlights, notes and shelves** are stored in the Library (`annotations`, `shelves`) so they move with the reader. Find highlights again after edits with `findQuote` ([readers §11–12](../spec/3-readers.md#11-bookmarks-highlights-and-notes)).
- Show `license` in plain words and a link to `rights_contact` if present. A seal says "from the same person as before". Never say it proves who wrote the story ([identity and rights](../spec/7-identity-and-rights.md)).

*Your app now "Keeps".* Everything below is optional.

## Step 7: Accounts and sync

- Publish your client info first ([step 8](#step-8-buying-and-signing-in-at-author-hosts), number 1): the provider reads it instead of asking you to register.
- Sign in with OpenID Connect at the provider's `issuer`. Ask for `openserial:library-private` only if the reader wants paid links synced, and `openserial:reviews` only if you post reviews; then read the granted `scope` ([readers 6.3.1](../spec/3-readers.md#6-accounts-one-login-across-apps-optional)).
- The ID token comes straight from the provider over HTTPS, so you may rely on that; if you check its signature, support `ES256` and `RS256` and use the algorithm of the provider's published key (readers 6.1.1).
- Refresh tokens change at every use: refresh from one place at a time (one tab, under a lock), and save the new refresh token first (readers 6.7).
- `GET` the Library, merge (`mergeLibraries`), `PUT` with `If-Match`; on `412`, repeat. After your granted scopes change, `GET` once without `If-None-Match` (readers 7.4).
- **Never send the provider's token anywhere except that provider.**

## Step 8: Buying and signing in at author hosts

1. Publish your **client info**, a small public file that says who your app is. Its address is your `client_id` everywhere: for hosts, and for account services too ([readers 6.1.2](../spec/3-readers.md#6-accounts-one-login-across-apps-optional)). There is no other registration. Send it with `Access-Control-Allow-Origin: *`.

   ```json
   {
     "spec": "1.0",
     "kind": "client",
     "client_id": "https://your-app.example/openserial-client.json",
     "name": "Your App",
     "return_to": ["https://your-app.example/"]
   }
   ```
2. Open the **system browser** at `connect.page` with `action`, `novel`, `entry`/`offer`, `client_id`, `return_to`, `state` and a PKCE challenge.
3. On return: check `state`; `POST` to `connect.token`, as a form (`application/x-www-form-urlencoded`, [monetization 7.8](../spec/5-monetization.md#7-the-connect-flow)), with `code`, `client_id`, `return_to`, `code_verifier`, and the reader's existing personal link (if any). `error=cancelled` is the reader's choice; `error=failed` deserves a short message (7.10).
4. Store the returned `private` link in the follow (with `private_updated`), or the host's own `access_token` for comments: send it only to that host, and sign in again when it answers `401` (no refresh tokens, 7.9).
5. Personal link answers 401/403/410 → "Your access link stopped working" + **Restore**. (404: retry later.)
6. Keep owned chapters readable offline; remove borrowed ones when the private copy drops them (unless the host is gone).
7. Never log or share personal links.
8. Next to anything the reader pays for every month, show **Manage or cancel**: open `connect.manage`, or `connect.page` if there is none ([monetization 13.6](../spec/5-monetization.md#13-seeing-changing-and-cancelling-what-you-pay-for)). `subscription.renews` says when the next payment is, `null` means it ends.

**Try it against a real host.** The [reference author host](../host/README.md#for-app-makers-the-addresses-and-what-they-answer) runs the whole flow in test mode (card `4242 4242 4242 4242`). Its token address answers exactly:

```
POST {connect.token}   { "code", "client_id", "return_to", "code_verifier", "private"? }
200 { "private": "https://author.example/r/<secret>/novel.json" }                     unlock, restore
200 { "access_token": "…", "token_type": "Bearer", "expires_in": 2592000 }            signin
200 { "gift_link": "https://author.example/unlock?action=unlock&novel=…&gift=…" }     gift
400 { "error": "invalid_grant", "error_description": "…" }    wrong, used or expired code
```

A gift link opens the connect page: check it is the novel's own `connect.page`, then add your own `client_id`, `return_to`, `state` and PKCE values to it ([monetization 7.7.1](../spec/5-monetization.md#7-the-connect-flow)). For free after waiting, send `entry` (every route is shown) or `entry` plus the wait offer's id (7.11). [`interop/tests/host.test.mjs`](../interop/tests/host.test.mjs) is a complete app-side example in about a hundred lines.

## Step 9: Comments and reviews

- Comments only if the novel has `comments`. Posting needs the host's own token (step 8, `action=signin`). Hide spoilers. When the chapter was edited since, find the paragraph again by its `quote` ([`find-paragraph.js`](../tools/lib/find-paragraph.js)), and show the comment at the end of the chapter only if it is gone.
- With the reference host: `POST {api}` answers `201` with the comment; likes answer `200 { "id", "likes", "liked" }`; reports `202 { "reported": true }`; delete `204`. Replies to replies come back attached to the first comment (two levels).
- Reviews: post to the reader's provider (scope `openserial:reviews`); edit and delete at the review's own `id` address. Read from providers you know, by the novel's address; `?novel_id=` also finds reviews written under older addresses, but count a review only if its `novel` is one of the novel's own or confirmed-moved addresses ([community 3.2.8](../spec/4-community.md#32-rules)).

## Step 10: Permanence

- **Pin** each novel's signing key (the key bytes) the first time you accept it. Afterwards, reject signatures by other keys, unless the profile signed by a pinned key adds them; otherwise ask the reader ([permanence 4.2–4.3](../spec/6-permanence.md#4-signatures-and-key-pinning)).
- Never accept a copy older (`updated`) than one you've seen.
- When the address fails for a long time: cached copy → `mirrors` → `p2p`. Verify first, and tell the reader it's a copy.

---

## Checklists

**Security:** no chapter text as HTML · pictures same-host only, no backslashes · style limits respected · personal links never logged or shared · provider tokens never sent to hosts · connect flow with state, PKCE and client info · moves only switched when confirmed · keys pinned · private copies checked for same host.

**Accessibility:** descriptions for covers, avatars and pictures · device text size, contrast, reduced motion · right-to-left · read-aloud reads descriptions, skips notes.

**Good citizen:** at most one check per 15 minutes per novel · caching headers · `Retry-After` and back-off · no ads inside chapters · no reading data to third parties without permission · Library export always available.

## Testing your app

1. Serve [`examples/`](../examples/) locally with any static file server, and map the `.example` addresses to it.
2. Run the test cases in [`tests/vectors/`](../tests/vectors/). They are plain JSON, so they work in any language: chapter text, links, merging two Libraries, ways to unlock, signatures and moves.
3. Feed your app broken files: [`tests/`](../tests/) shows dozens of ways files go wrong.
4. Use [edge-cases.md](../spec/edge-cases.md) as your QA checklist. Every "Spec only" row is a test your app should have.
