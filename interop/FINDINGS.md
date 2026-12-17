# Findings from end-to-end testing

Every problem the cross-app tests found, where it was, and what was done. "Test harness" problems were mistakes in the tests themselves, listed so the next person doesn't repeat them.

## Round 1

| # | Where | Problem | Fix |
|---|---|---|---|
| 1 | **Spec validator** | A chapter picture linking to another website (already an error under the text rules) was *also* reported as a "missing local file", a confusing duplicate. | The validator only looks for same-host pictures as files (`tools/validate.js`). |
| 2 | **Reader app** | Once a novel was opened, the app kept that copy for the whole session: reopening the novel or its link didn't show new chapters or edits until a reload or the 15-minute background check. | Reported to the reader app. Fixed there: a reader deliberately opening a page gets a fresh (cheap, conditional) copy. The spec now states the rule plainly (core 12.3.1: the 15-minute minimum is for **automatic** checks). |
| 3 | **Spec** (from both apps' building notes) | Gaps found while implementing: web apps can't read `Retry-After` without an expose header; `total_entries` counts notices; archives and the novel page; apps don't know a novel is signed without asking for `.sig`; reading position had no chapter number; "new" after an import was undefined; unchecked copies; bundle contents; per-reader wait offers; share links without a page; half-finished uploads. | Spec updated (all additive, nothing breaks): `total_chapters`, `signature` hint, `wait_until`, `progress.number`, core 12.3.1–12.3.1a, 13.1.1, 13.1.5, readers 3.2/3.4/10.1.3, permanence 5.2.1a, 5.3.1/5.3.1a/5.4. New tests and edge-case rows. |

### What worked first time (no bugs found)

- **720 random publishes** (12 seeds × 60 steps of adding, editing, deleting, scheduling, locking, unlocking and news): after every one, the reader saw exactly what the author intended, the validator found no errors, signatures checked out, and `updated` never went backwards.
- Scheduling and early access never leaked text early (checked byte by byte in every published file).
- Early access with every way to pay (subscription, pass, wait, bundle, whole book, coins) listed identically by both apps.
- 320-chapter novel: archives created once and never changed afterwards; the reader read all of them and checked their fingerprints.
- One author with three novels on two domains, an Arabic (right-to-left) novel and an official translation: all verified by the reader.
- Republishing with no changes produced byte-identical files, so readers aren't woken for nothing.
- Hostile chapter text (HTML, scripts, fake pictures, thousands of markers) was blocked by the author app where the spec forbids it, and shown as harmless text by the reader otherwise.
- The author app's permanent-copy ZIP was accepted by the reader app.

### Test harness lessons

- Node's built-in `fetch` reuses idle connections. After a slow publish, the pretend host had closed them, so one download failed and the reader (correctly) fell back to its saved copy. The pretend host now closes each connection after replying.
- "Publish finished" must be detected by the result heading, not by words that also appear in the page's introduction.
- The author app renames the "Now" choice to "Published (date)" once chosen; tests must look for the new name.

## Round 2

Skipped for now at the project owner's request. After the fixes above, a quick regression run (journey and multi-author scenarios, 18 tests) passed. Re-run everything any time with `npm test` and `npm run test:ui` in this folder.

## Reference account provider: questions for the spec (not yet decided)

> **Note, not a spec change.** Found while building `provider/` and its end-to-end test (`tests/provider-sync.test.mjs`). Each row says what the provider does for now; the spec text is unchanged.

| # | Where | Problem | What the provider does for now |
|---|---|---|---|
| 1 | `schema/provider.schema.json` | `issuer`, `library`, `reviews` and `stats` must start with `https://`, unlike the shared `url` rule that also allows `http://localhost`. A provider running locally for development can't publish a valid `openserial.json`. | Publishes the same shape on localhost (dev mode only); it fails the schema there. |
| 2 | Community 3.1 | `PUT {reviews}/{id}`: is `{id}` the review's full `id` address or a last path segment? The example review ids (`…/reviews/r-58`) aren't under the example `reviews` address (`…/api/reviews`). | A review's `id` is `{reviews}/<rid>`, so `PUT`/`DELETE` on the `id` works either way. |
| 3 | Community 3.2.7, 4.2 | A review's `novel_id` is only the reviewer's claim. Collectors that accept reviews by `novel_id` can be fed reviews for any novel, and a provider can't safely join a novel's addresses by id without fetching the novel file. | `?novel_id=` finds reviews naming it; addresses are never joined by id; stats need `?novel=` (an id alone answers 400). |
| 4 | Community 4.2 | The Library carries no reading time or novel state, so a provider can't compute `reading_minutes`, `caught_up` or `finished` without fetching every novel; `lists` needs public lists, which don't exist yet. Also undefined: whether early-access chapters count as "released". | Leaves those totals out. |
| 5 | Readers 7.3 | Says apps without the private scope send follows without `private`, but not what a provider does if one *does* send `private`, or drops a follow holding one (the app can't know it holds one, so 8.8 can't protect it). | Ignores `private` from such apps, and keeps stored follows holding a private address even when such an app drops them. |
| 6 | Readers 7 | One stored Library has two views (with and without private addresses). Should they share an ETag? | Same ETag for both (it versions the stored copy), with `Vary: Authorization` and `no-store`. |
| 7 | Readers 6.3, community 3.1 | `openserial:reviews` is used by the community section and app makers' guide, but readers 6.3 lists only the Library scopes. | Supports `openserial:reviews`, asked for separately. |
| 8 | Readers 6.1 | OpenID Connect Core makes RS256 support mandatory for providers; the spec doesn't say which algorithms apps must accept. | Defaults to ES256 (EdDSA and RS256 available); apps should use the key's `alg` from the JWKS. |
| 9 | Readers 6 | Strict refresh-token rotation (reuse ends the sign-in) can sign out an app that refreshes from two tabs at once. Worth a note for app makers: refresh from one place. | Strict rotation, no grace period. |

## Reference author host: questions for the spec (not yet decided)

> **Note, not a spec change.** Found while building `host/` and its end-to-end test (`tests/host.test.mjs`). Each row says what the host does for now; the spec text is unchanged.

| # | Where | Problem | What the host does for now |
|---|---|---|---|
| 1 | Monetization 7.2, step 5 | The token request's body format isn't given (JSON or a form). | Accepts both; always answers JSON. |
| 2 | Monetization §2 (`wait`), §7 | How an app asks for a free-after-waiting unlock (`entry` alone, or `offer` plus `entry`) isn't said, nor how long a waited-for entry stays ("borrowed", with no end). Without an identity, wait offers can be farmed. | With `entry`, the page lists every route, the wait offer included. A wait unlock needs an account, and stays while the wait offer is listed (optionally limited by the host's `wait_keep`). |
| 3 | Monetization 7.7 | How a gift link enters the connect flow isn't defined. | The gift link is `{connect.page}?action=unlock&novel=…&gift=<code>`; the receiving app adds its own `client_id`, `return_to`, `state` and PKCE values and gets `{ "private" }`. |
| 4 | Monetization §2, §4 | Does a single entry's `price` include its paid narration? | Text only; narration comes with offers whose `includes` has `audio`. |
| 5 | Monetization §2 (`bundle`) | Does a `volume` bundle cover entries added to the volume later? | Yes, like `book` covers future entries. |
| 6 | Monetization §8 and 6.3 | An owned chapter the author deletes should stay in owners' private copies, but apps ignore private entries that aren't in the public copy (unless drafts). | Lists only entries still in the public copy. |
| 7 | Monetization 7.2 | No refresh tokens, and no guidance on how long a sign-in `access_token` lasts (the example says 3600). | 30 days (configurable); the app signs in again after that. |
| 8 | Community 2.3 | `GET {api}` has no novel parameter, so each novel needs its own `api`. | `<novel folder>/api/comments`. |
| 9 | Community 2.5 | The answers to like, unlike, report and delete aren't given. | `200 { id, likes, liked }`, `202 { reported: true }`, `204`. |
| 10 | Monetization 2.4 | An author-wide offer's `id` can be the same as one of a novel's offers. | The novel's own offer wins. |
| 11 | Monetization 6.2 | `reader.subscription.offer` must name an offer of the novel, so an author-wide membership can't be shown there. | Left out of `subscription`; the supporter level still shows it. |
| 12 | Monetization §7 | When to return `error=failed` isn't spelled out. | Only `cancelled` is used; a failed payment stays on the page so the reader can try again. |
| 13 | Monetization §6, core 3.5 | A locked entry whose `free_on` has passed still says `locked` until the author republishes. | Opens it in every private copy; readers without a personal link wait for the republish. |
| 14 | **Author app** | Doesn't write `comments` or `reported` into `novel.json`, so apps can't find the host's comments. Its export correctly never contains locked text, so a host needs the workspace's `novels/<slug>/texts/` folder; pictures in locked chapters (`files/`) aren't cleaned of metadata. | The host reads `texts/` and `files/` from the workspace; the end-to-end test uses the host's comments address directly. Reported here for the author app. |
