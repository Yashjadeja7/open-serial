# Building a reading app

**No permission, API key or account is needed.** Novels are plain files on the web.

1. **Today:** [build a reader in one page of code](build-a-reader.md). It opens any free novel.
2. **Then:** the [rules for reading apps](../spec/3-readers.md#1-what-every-reader-app-must-do). They are the one list of what an app must do, level by level. Stop at any level: each one is a useful app.
3. **This page:** what you can take from this repository instead of writing it, and what the rules don't tell you.

## Code and test cases you can take

| You need to | Take | In another language, test yours with |
|---|---|---|
| Turn chapter text into safe HTML | [`serial-markdown.js`](../tools/lib/serial-markdown.js): `parse`, `render` | [`serial-markdown.json`](../tests/vectors/serial-markdown.json) |
| Open share links and Follow links | [`share.js`](../tools/lib/share.js): `parseShareLink`, `parseFollowLink`, `shareLink` | [`links.json`](../tests/vectors/links.json) |
| Merge two Libraries | [`library-merge.js`](../tools/lib/library-merge.js): `mergeLibraries` | [`library-merge.json`](../tests/vectors/library-merge.json) |
| Show the ways to unlock a chapter | [`offers.js`](../tools/lib/offers.js): `unlockOptions`, `pickPrice` | [`unlock-ways.json`](../tests/vectors/unlock-ways.json) |
| Check a seal | [`integrity.js`](../tools/lib/integrity.js): `verifySignatureFile`, `newKeysAccepted` | [`signatures.json`](../tests/vectors/signatures.json) |
| Decide whether a novel really moved | [`moves.js`](../tools/lib/moves.js): `moveConfirmed` | [`moves.json`](../tests/vectors/moves.json) |
| Put comments beside the right paragraph | [`find-paragraph.js`](../tools/lib/find-paragraph.js) | [`comment-places.json`](../tests/vectors/comment-places.json) |
| Search a catalog on the device | [`directory.js`](../tools/lib/directory.js): `Index` | |
| Check files | The [schemas](../schema/), in any language with a JSON Schema library | |

The code is plain JavaScript without packages (only the schemas need one), free to copy.

## Novels to try your app on

- **Online:** [`…/demo/the-cartographers-fox/`](https://yashjadeja7.github.io/open-serial/demo/the-cartographers-fox/) has pictures, author's notes and locked chapters. [`…/demo/dracula/`](https://yashjadeja7.github.io/open-serial/demo/dracula/) is a whole book. The [demo catalog](https://yashjadeja7.github.io/open-serial/demo/catalog.json) lists eight, all sealed.
- **On your computer:** `npm run examples` serves [`examples/`](../examples/) at `http://localhost:5544/`. [The Salt Lantern](../examples/the-salt-lantern/) uses every feature there is. The `.example` addresses inside lead nowhere, on purpose: your app should cope.
- **When a real novel won't open,** is it you or the website? `node tools/check-address.js <address>`, or [the page that does the same](https://yashjadeja7.github.io/open-serial/check/).
- **Broken files:** the [edge cases](../tests/edge-cases.md) are your checklist. Every row marked "Spec only" is one that your app should be tried on.

---

## Things the rules don't tell you

**Never insert chapter text as HTML.** Build your view from what `parse` gives you, or use `render`.

**Load archives late.** The novel file has the newest chapters. Fetch the others when somebody opens the full list.

**Make it fast.** Nothing twice, and nothing in a row that can go side by side. This is what helped most in Serial Reader, measured like a phone on a slow line:

| Do | Before → after |
|---|---|
| Show the saved copy at once, ask the author's site at the same time, and change the screen only if something changed | The same novel again: 745 → 53 ms |
| Open a novel from its one file, and leave the archives alone until somebody wants the full list | A new novel with 5,000 chapters: 6.3 → 0.5 s, 28 files → 3 |
| For a link to one chapter, load only the archive it's in (`from` and `to` say which) | Chapter 100 of 5,000: 3.0 → 0.7 s |
| Fetch the next chapter while this one is being read. A text that fits its `content_hash` never has to come again | The next chapter: 1.4 → 0.3 s |
| Draw the part of a long list that can be seen first | 5,000 rows at once stop a phone for a second |

**A home screen people come back to** needs little: a place to continue, new chapters, then rows from catalogs. Covers supply the colour, and the reading screen shows only the words until it is tapped.

**Private copies.** For each private entry, find the public one with the same `id` and add `content` and `owned` to it. That's the whole overlay.

**Clubs** are catalogs with an invitation. If your app can add a catalog, you need three more things: one box that takes a six-digit code or any link (a code is looked up at `<club service>/<code>`), an invitation screen with the club's name and one button, and an invite sheet that shows `join.code`, `join.link` and `join.image`. After you add a story to a club, fetch its catalog again past any cache, or the reader won't see what they just did.

**Accounts.** Publish your client info first (below). Refresh tokens change at every use, so refresh from one place at a time, also with several tabs open. Never send the provider's token anywhere except to that provider.

**Previews from writing tools:** [connected apps](connected-apps.md#a-preview-step-by-step).

## Buying and signing in, against a real host

1. Publish your **client info**, a small public file that says who your app is. Its address is your `client_id` everywhere. There is no other registration.

   ```json
   {
     "spec": "1.0",
     "kind": "client",
     "client_id": "https://your-app.example/openserial-client.json",
     "name": "Your App",
     "return_to": ["https://your-app.example/"]
   }
   ```
2. Follow the [connect flow](../spec/5-monetization.md#7-the-connect-flow): open the system browser, come back with a code, swap it.
3. Try it. The [reference author host](../host/README.md#for-app-makers-the-addresses-and-what-they-answer) runs the whole flow in test mode (card `4242 4242 4242 4242`), and its token address answers exactly:

   ```
   200 { "private": "https://author.example/r/<secret>/novel.json" }                     unlock, restore
   200 { "access_token": "…", "token_type": "Bearer", "expires_in": 2592000 }            signin
   200 { "gift_link": "https://author.example/unlock?action=unlock&novel=…&gift=…" }     gift
   400 { "error": "invalid_grant", "error_description": "…" }    wrong, used or expired code
   ```

[`interop/tests/host.test.mjs`](../interop/tests/host.test.mjs) is a complete app-side example in about a hundred lines.

---

## Before you release

- **Safe:** no chapter text as HTML · pictures only from the chapter's own host · personal links never logged or shared · provider tokens never sent to hosts · `state` and PKCE in the connect flow · private copies checked for the same host · seals remembered per novel.
- **For everybody:** descriptions for covers and pictures · device text size, contrast and reduced motion · right to left · read-aloud.
- **A good guest:** at most one check in 15 minutes per novel, fewer for quiet ones · `Retry-After` and back-off · no ads inside chapters · nothing about reading sent to others without permission · Library export always there.
