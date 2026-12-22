# Edge cases

Unusual situations, what should happen, which rule says so, and which test checks it. Run all tests with `npm test` (test files are in [`tests/`](../tests/)). **"Spec only"** means the behaviour needs a running app or server; those rows are the test plan for the first reader app and host.

## Chapters and novels

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Author inserts a missed chapter | Numbers shift, ids don't; nobody loses their place | core 3.2.1 | schemas (decimal numbers), rules `E_DUP_ID` |
| Same id twice (even across archives) | Error | core 3.2.1 | rules `E_DUP_ID` |
| Two chapters with one number | Warning; ordered by date | core 3.2.2 | rules `W_DUP_NUMBER` |
| Chapter deleted while being read | Reader moves to the next chapter | core 3.2.4 | Spec only |
| Author announcement | `notice`: no number, not counted, always free | core 3.3 | schemas (3 cases) |
| Announced novel with no chapters | Valid | core 2.1 | schemas, example `tide-choir` |
| Typo fix vs rewritten ending | Revision number rises; "Revised" only if `major` | core 3.4 | rules `W_REVISION_NO_DATE` |
| Scheduled chapter's text public too early | Error | core 3.5.2 | rules `E_SCHEDULED_LEAK` |
| Locked chapter past its `free_on`, public file not yet republished | Still locked for everyone without a personal link; MAY already open in private copies | core 3.5.5 | host `access` (opens in private copies); apps Spec only |
| Early-access text in a private copy before release to all | Allowed | core 3.5.1 | rules (private copies exempt) |
| Draft in a public file / beta copy | Error / allowed | core 3.6 | schemas (2 cases) |
| Unknown volume | Error | core §4 | rules `E_UNKNOWN_VOLUME` |
| Mood for a scene that doesn't exist | Error | core 11.3 | rules `E_MOOD_SCENE` |
| Music without license | Error | core 11.4 | schemas |
| Date without timezone | Error | core 1.2 | schemas (2 cases) |
| Over-long title, too many tags | Error | core 1.7 | schemas |
| Plain-http address (except localhost) | Error | core 1.3 | schemas (3 cases) |
| Account provider or client info on `localhost` while testing; the same over plain http elsewhere | Valid; error | core 1.3.1 | schemas (4 cases) |
| Backslash in any link | Error | core 1.4 | schemas |

## Versions and future values

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Unknown field | Ignored; file valid | V3 | schemas |
| Newer 1.x version / version 2.0 | Read / "please update" | V1, V4 | schemas (3 cases) |
| New value in an open list (rating, rel, offer type, glossary type, key type) | Valid; validator warns | V2, V6 | schemas (7 cases), rules `W_UNKNOWN_VALUE` |
| Unknown rating / access / offer type | Treated as adult / locked / not shown | README table | monetization (unknown offers unlock nothing); rest Spec only |
| Unknown file kind | Skipped with a warning | V3 | validator `W_UNKNOWN_KIND` |
| Future signature algorithm | "Can't check", not "invalid" | permanence 4.6 | integrity |
| Extension | Allowed if named by a web address | V5 | schemas (2 cases) |

## Long novels and scale

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| 5,000 chapters | Main file and archives under 100 KB each; checked in seconds | core §5 | scale |
| 5,000 chapters in one file | Warning | core 5.1 | scale, rules `W_MAIN_TOO_BIG` |
| Publishing 200 more chapters | One new archive; old archives unchanged | core 5.4 | scale |
| Archive count, range or owner wrong; total wrong; archive missing | Error | core 5.3 | rules (5 codes) |
| Optional chapter count wrong (notices not counted) | Error | core 5.3 | rules `E_TOTAL_CHAPTERS` |
| Chapter over 1 MB | Fast; writer warned | core 13.1.3 | scale, rules `W_TEXT_TOO_BIG` |
| Library with 5,000 + 5,000 follows | Merged in seconds, under 2 MB | readers 7.2 | scale |
| Reader 1,350 chapters into a novel | Follow under 1 KB (`read_through`) | readers §5 | library-merge |
| Glossary with 10,000 terms | Fast | core §10 | scale |
| Thousands of readers checking | Static files, caching, 15-minute minimum, back-off | core 12.3 | Spec only |
| Reader deliberately reopens a novel after the author published | Fresh copy shown (the 15-minute rule is only for automatic checks) | core 12.3.1 | interop browser test (found a real bug) |

## Chapter text

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| HTML or `<script>` | Shown as text, never run | text 8.1 | vectors |
| Picture from another site, `//`, `data:` | Text | text 5.3 | vectors (3 cases) |
| Picture link with backslashes (`/\evil.example`) | Text (would leave the host) | text 5.3 | vectors (3 cases) |
| Picture without description | Text; writer error | text 5.2 | vectors, lint |
| Quote marks hidden in a picture link | Escaped | text 8.1 | vectors |
| GIF | Allowed (paused for reduced motion) | text 5.4–5.5 | vectors (motion: Spec only) |
| Unpaired, spaced or overlapping markers | Rules in text 6.2 | text 6.2 | vectors (7 cases), lint |
| Hostile text: 60,000 markers, deep nesting, 2-million-character line | Fast, no crash | text 6.3 | scale (3 tests), vectors |
| Windows/old Mac line endings, byte-order mark | Same as normal | text 2.1 | vectors (3 cases) |
| Hindi, Arabic, Japanese, emoji | Work | text 2.1 | vectors (4 cases) |
| Scene break at start/end/twice; `***` or `---` | Ignored; accepted (writer error) | text 3.5–3.6 | vectors, lint |
| Front-matter, invisible characters | Writer error / warning | text 2.2, 8.4 | lint |
| Links in story / in author notes | Text / work if `https` | text §7 | vectors |

## Authors, translations, related novels

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| One author, three novels on two domains | All verified | core 8.2 | rules, validator |
| Only one side points at the other | Not verified | core 8.2 | rules (3 tests) |
| Series includes an unlisted novel; novel listed twice | Error | core 8.1 | rules (2 codes) |
| Translation or related novel pointing at itself; same language | Error / warning | core §7 | rules (3 codes) |
| Fan translation (one-way link) | Shown as unofficial | core 7.1.3 | Spec only |
| Right-to-left novel | Laid out right to left | readers 4.4 | schemas (layout: Spec only) |
| Glossary term pointing at a missing chapter; picture without description | Error | core §10 | rules, schemas |

## Moving, disappearing, copies and signatures

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| `moved_to` points at itself | Error | core 13.2 | rules `E_MOVED_TO_SELF` |
| Move confirmed by pinned key or author profile | Follow switches, progress kept | core 13.2.1 | Spec only (merge part: library-merge) |
| Unconfirmed move (old host hacked) | Reader is asked | core 13.2.1 | Spec only |
| Redirect from the old address | Read, but follow only updated when confirmed | core 13.2.2 | Spec only |
| Move loop or more than 5 moves | Stop | core 13.2.3 | Spec only |
| Old host refuses or disappears | Re-find through the author profile (same id + key) | core 13.4 | Spec only |
| Copied file claiming another novel's `self` | Fetched address used | core 2.2.1 | Spec only |
| Host down (404), rate limits (429/503) | Back off; 30 days, then copies | core 12.3 | Spec only |
| Novel taken down | Not shown; owned chapters stay | core 13.3 | host `static` (410); app part Spec only |
| Tampered novel file / chapter / archive | Signature or hash fails | permanence 3–4 | integrity (3 tests) |
| Mirror copy | Verifies like the original | permanence 5.1.2 | integrity |
| Domain takeover with a new key | Rejected (pinned key) | permanence 4.2 | integrity |
| Mirror re-signs with its own profile | Rejected (pinned key) | permanence 4.2 | integrity |
| Revoked key; signer not an author | Rejected | permanence 4.2–4.3 | integrity (2 tests) |
| Planned key change (profile signed by old key) | New key pinned | permanence 4.3 | Spec only |
| Mirror serves an older signed version | Rejected | permanence 4.4 | integrity (`updated` required); comparison Spec only |
| Key rotation with the seal tool; edited archive | New key used; archive `updated` bumped | permanence 4.5, core 5.5 | integrity (2 tests) |
| Seed file saved as UTF-16 or with BOM | Works | permanence 4.5 | integrity |
| Copies without permission | Error | permanence 5.1.1 | schemas |
| Copy that can't be checked (unsigned, or offline first time) | Opened only with a warning, never as genuine | permanence 5.2.1a | Spec only |
| Bundle checked offline the first time | Works if it carries `author/author.json` | permanence 5.3.1a | Spec only |
| Preview from a writing tool's window | Accepted only from the window that opened the app, answered only to its origin, checked like any bundle, never added to the Library on its own | permanence 5.6 | the reader and author apps' own preview tests; Spec only here |
| Preview message of another version | Answered with `preview-failed` | permanence 5.6.1 | the reader app's own tests |

## Readers, sharing, Library and sync

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Two devices read different chapters offline | Both marked read; newest position wins | readers 8.2–8.3 | library-merge |
| New personal link on one device, newer progress on the other | Both kept | readers 8.5 | library-merge |
| Unfollow / re-follow | Follows the latest action | readers 8.4 | library-merge (2 tests) |
| Old unfollow holding a personal link | Never cleaned up | readers 8.8 | library-merge |
| Equal timestamps | Same result in either order | readers 8.7 | library-merge |
| Moves seen differently on two devices (X→Y, X→Z) | One follow, nothing dropped | readers 8.1 | library-merge |
| Same novel twice in one Library | Error | readers §5 | rules `E_DUP_FOLLOW` |
| Mark as unread | Doesn't sync (known limit) | readers §8 | Spec only |
| Sync conflict | `412`, merge, retry | readers §7 | Spec only |
| App without private scope | Personal links not sent; provider keeps them | readers 7.3 | Spec only |
| App without private scope sends a personal link, or leaves out a follow that holds one | Ignored; the stored link and follow are kept | readers 7.3.1 | provider `library` (`combine`, scopes), interop `provider-sync` |
| Library read with and without private addresses | One `ETag` for the stored copy; either app can save with it; never cached by others | readers 7.4 | provider `library` |
| App signs in again with more scopes | Fetches the Library once without `If-None-Match` | readers 7.4 | Spec only |
| Two tabs refresh the same sign-in at once | Apps refresh from one place; a reused refresh token can end the sign-in | readers 6.7 | provider `oidc` (rotation, reuse ends it); app part Spec only |
| ID token signed with ES256, RS256 or EdDSA | Checked with the algorithm of the provider's published key, or trusted from the HTTPS token answer | readers 6.1.1 | provider `oidc` (checks with the published keys) |
| App asks for a scope the provider doesn't know | Left out; the sign-in goes on | readers 6.3.1 | Spec only |
| Share a chapter / paragraph | Public page + `#entry=…&paragraph=…` | readers 10.1 | share |
| Share from a private copy | Never includes the personal link | readers 10.1.2 | share |
| Odd `#` parts in a share link | Ignored | readers 10.1.1 | share |
| Follow link with `javascript:` | Refused | readers 10.3 | share |
| Long quote from a locked chapter | Max 300 characters | readers 10.2 | share |
| Reading list | Valid; no private links | readers 10.4 | share, schemas |
| No account | Everything works locally | readers 1.8 | Spec only |
| "New" right after importing a Library | Published after the follow time | readers 3.2 | Spec only |
| Reading place in a chapter the author deleted | Moved on by its stored number | readers 3.4 | interop journey |

## Money

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Chapter 4 obtainable seven ways | All listed | monetization §3 | monetization |
| One chapter with money or coins | Valid; reader's currency or wallet shown | monetization §4 | monetization |
| Subscription-only chapter (no single price) | Valid | monetization 2.3 | monetization, schemas |
| Locked chapter nobody can buy | Error | monetization 2.3 | monetization, rules `E_LOCKED_UNREACHABLE` |
| Tier 1 vs tier 2 chapters | Tier 1 covers only tier 1 | monetization 2.1.4 | monetization (2 tests) |
| Bundles by volume or by list; whole book covers future chapters | Correct coverage | monetization 2.1.3 | monetization (2 tests) |
| Chapter added to a volume after its bundle was bought | Covered by the volume bundle; not by an entry-list bundle | monetization 2.1.3a | monetization, host `access`, `owned` (also: chapters moved to another volume stay owned) |
| A locked entry with paid narration bought on its own | Text only; audio comes with an offer that includes it | monetization 2.1.5a | Spec only |
| Pass, wait-for-free, pay-what-you-want | Valid | monetization §2 | monetization |
| Author-wide membership | Covers verified novels | monetization 2.4 | monetization |
| Author-wide offer with the same id as a novel's offer | Warning; in that novel, the novel's own offer wins | monetization 2.4.1 | rules `W_AUTHOR_OFFER_ID_CLASH` |
| Reader subscribed through an author-wide membership | Shown by supporter level; `subscription.offer` only names the novel's own offers | monetization 5.1 | rules `E_UNKNOWN_SUBSCRIPTION_OFFER` |
| Sale price higher than usual | Warning | monetization 4.4 | monetization |
| Regional prices | Reader's country preferred | monetization 4.3 | monetization (2 tests) |
| Coins without wallet, wallet on money, sale without end, bad durations, missing prices, tier 0 | Error | monetization §2, §4 | monetization (10 cases) |
| Same wallet twice vs two wallets | Error / fine | monetization 4.3 | monetization |
| Unknown offer type or period | Unlocks nothing | monetization 2.1.6 | monetization |
| Paid audio with a public link | Error | core 11.2 | schemas |
| Locked text in a public file | Error | monetization 6.6 | schemas |
| Fake personal link on another host | Rejected | monetization 6.3 | rules, validator |
| Private copy inventing chapters / carrying payment details | Error / ignored | monetization 6.2–6.3 | rules (2 tests) |
| Author deletes a chapter readers own | Kept in owners' private copies as `"removed": true` (or refunded); never in public files | monetization 6.9, §8 | schemas (3 cases), rules, host `owned` (kept with its text, even if never opened; borrowed ones leave; refunds) |
| Unknown subscription offer | Error | monetization §5 | rules |
| Stolen unlock code; unlisted return address | Blocked (state + PKCE + client info) | monetization 7.1 | host `connect` (PKCE, single use, 10-minute expiry, exact return address) |
| Website tricking a signed-in reader into "restore" | Blocked (consent screen, listed return address) | monetization 7.1, steps 2–3 | host `connect` (explicit Allow, form tokens, Origin, same browser) |
| Two anonymous purchases on two devices | One private copy | monetization 7.4 | host `connect` (7.4); app part Spec only |
| Price change, edit, refund, subscription end, host shutdown | See the table | monetization §8 | host (refund, subscription and pass end, wait offer withdrawn); rest Spec only |
| Leaked personal link | 401/403/410; app offers Restore | monetization 9.1 | host `connect`, interop `host` (reader app shows it stopped; Restore) |
| Gift link used twice | Second use refused | monetization 7.7 | host `connect` |
| Gift link opened in a reader app | App checks it is the novel's `connect.page`, adds its own client info and PKCE, gets `{ "private" }` | monetization 7.7.1 | host `connect` (gifts) |
| Token request sent as a form or as JSON | Form always accepted; JSON accepted too | monetization 7.8 | host `connect` (form by default, JSON too, JSON answers); interop `host` (form) |
| Host sign-in token expires | `401`; the app signs in again (no refresh tokens in 1.0) | monetization 7.9, community 2.5.4 | host `comments` (401 without a token) |
| Declined card | Stays on the host's page to try again; `error=failed` only when the host gives up | monetization 7.10 | host `connect` (declined, then paid; cancel; gift already used, unknown or unsellable chapter, payments down: `failed`) |
| Unknown app or unlisted return address | Error page, no redirect | monetization 7.10 | host `connect` (checked before anything else, no link or form to it); provider `oidc` (same rule for sign-in) |
| Free-after-waiting asked for with `entry`, or `entry` plus the wait offer | Both reach the wait route; the wait offer alone asks which chapter | monetization 7.11, 2.1.7 | host `connect` (the reader picks from the chapters it opens; the time limit is shown first) |
| Free-after-waiting used again too soon | Refused until the interval has passed; needs an account | monetization §2 | host `access`, `connect` |
| Subscription tier lower than the chapter's tier | Not unlocked | monetization 2.1.4 | host `access` |
| Sale price after its end date, not yet republished | Usual price charged | monetization 4.4 | host `basics` |
| Chapter, file or `..` path outside the export folder; dotfiles | Never served | core 13.1 | host `static` |

## Identity, rights and piracy

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Leaked whole chapter, 50 paying readers | Traced to the right personal link | identity 5.2 | tracing |
| Leaked third of a chapter, pasted with new line breaks | Still traced | identity 5.2 | tracing |
| Leaker normalises the ellipses | Still traced (other marks remain) | identity 5.2 | tracing |
| Leaker normalises everything / short quote / wrong secret | "Can't tell": never a false accusation | identity 5.2 | tracing (3 tests) |
| Marked copies | Same words, same formatting, picture lines untouched | identity 5.2 | tracing (2 tests) |
| Custom license without a link to its terms | Error | identity 4.2 | Spec only (schema) |
| Rights contact that isn't https or mailto | Error | identity 4.5 | Spec only (schema) |
| Picture with GPS location in its metadata | Removed by the author tool before publishing | identity 2.5 | Spec only (author app) |
| Verified shown as "real name" | Not allowed | identity 2.3 | Spec only |

## Bookmarks, highlights and shelves

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Highlights on two devices | Combined; later edit of the same one wins | readers 11.4 | library-merge |
| Highlight removed on one device | Removed everywhere; record cleaned after 90 days | readers 11.4 | library-merge |
| Author edits the chapter after a highlight | Found again by its words and surroundings, or marked "changed" | readers 11.1 | library-merge `findQuote` |
| Highlight without its words | Error | readers §11 | library-merge |
| Shelf renamed on another device | Newer name wins | readers §12 | library-merge |

## Discovery

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Search by title, author, tag or blurb word; partial words; any case or accent | Found | discovery 3.1.1 | discovery (2 tests) |
| Search in Japanese, Hindi, Arabic | Found | discovery 3.1.1 | discovery |
| A search word that matches nothing | No irrelevant results | discovery 3.1 | discovery |
| Filters: language, status, tags, length, free to start, recently updated, warnings | Applied | discovery 3.1 | discovery (2 tests) |
| Unrated or adult novels | Hidden unless asked for | discovery 3.1 | discovery |
| One 5-star review | Can't top the rating chart (needs 5+) | discovery 3.1.2 | discovery |
| Paging | Every result exactly once | discovery 3.1 | discovery |
| Same novel at two addresses | Listed once (by id) | discovery 3.1 | discovery |
| Standard lists (new, updated, popular, rising, completed, free, genre) | Available everywhere | discovery 3.3 | discovery |
| Signed catalog; tampered catalog | Accepted; rejected | discovery 2.2 | discovery (2 tests) |
| Catalog searched offline | Works | discovery 2.3 | discovery |
| Catalog link with key fingerprint | Key pinned on adding | discovery 2.1 | discovery |
| Paid placement | Always labelled | discovery 8.3 | Spec only |
| Announcement with a fake novel | Directory checks the novel itself | discovery 4.1 | Spec only |

## Community

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Deleted comment with replies | "Comment removed", replies kept | community 2.3 | schemas (2 cases), host `comments` |
| One host, several novels with comments | Each novel has its own comments `api` | community 2.1.1 | Spec only (the reference host gives each novel `<folder>/api/comments`) |
| Like twice, unlike, report | `200 { id, likes, liked }` each time (liking twice counts once); report `202`, body not relied on | community 2.5.4 | host `comments` (likes and reports) |
| Reply to a reply | Attached to the first comment (two levels) | community 2.3 | host `comments` |
| Link in a comment, over 10,000 characters | Refused | community 2.5.1 | host `basics`, `comments` |
| Paragraph comment after a revision | Shown at the end | community 2.4 | Spec only |
| Spoilers | Hidden until tapped | community 2.5.2, 3.2.6 | Spec only |
| Review of 0, 6 or 4.5 stars | Error | community 3.2.1 | schemas (3 cases) |
| Review of one chapter | Allowed; kept out of the novel's overall rating | community 3.4 | discovery |
| Edit or delete a review | `PUT` / `DELETE` at the review's own `id` address | community 3.1.1 | provider `reviews` |
| Second review of the same novel or chapter | `409` with the existing review's address | community 3.1.1, 3.2.2 | provider `reviews` |
| Review naming a popular novel's `novel_id` but another address | Not counted for that novel by collectors | community 3.2.8 | Spec only (collectors) |
| Totals asked for by `novel_id` alone | `400` unless the provider tied the id to addresses itself | community 4.2.5 | provider `stats` |
| A novel at two addresses in one reader's Library | Counted once, by address | community 4.2.5 | provider `stats` (moved novel) |
| Total the provider can't count (minutes, caught up, finished, lists) | Left out, and never shown as zero | community 4.2.6 | provider `stats` (left out); display Spec only |
| Author replies hosted somewhere else | Rejected | community 3.5.3 | discovery `E_REPLIES_ORIGIN` |
| Novel without comments | App must not add its own | community 2.2 | Spec only |
| Provider token sent to an author host | Never; hosts give their own tokens | readers 6.4–6.5 | Spec only |
| Fake reviews | Weighted by verification and provider trust (known limit) | community 3.3 | Spec only |
| Popularity total below 10 readers (could identify someone) | Left out | community 4.2.2 | stats (schema, 3 cases) |
| Minutes or chapters read shown without the reader count | Error | community 4.2.2 | stats `E_STATS_UNPROTECTED` |
| 7-day total above 30-day total; star breakdown not adding up; wrong average | Error | community 4.2.4 | stats (4 codes) |
| Provider's stats on another site | Error | readers 6.2 | stats `E_PROVIDER_ORIGIN` |
| Author-reported views | Shown as "reported by the author", never mixed with verified totals | community 4.3 | stats (schema); labelling Spec only |
| Fake accounts boosting a ranking | Weighted by provider trust and harder-to-fake signals (known limit) | community 4.4 | Spec only |

## Publishing checks

Cross-app checks (the author app publishes, the reader app reads) are in [`interop/`](../interop/README.md), with every bug they found in [`interop/FINDINGS.md`](../interop/FINDINGS.md). "host `…`" means the reference author host's tests in [`host/tests/`](../host/tests/) (`connect`, `access`, `static`, `comments`, `basics`).

| Case | What should happen | Tested by |
|---|---|---|
| Linked chapter or picture missing; broken JSON | Error | rules (validator) |
| Signed novel without `updated` | Error | integrity |
| All examples | Pass; 3 verified; 1 signed | rules, integrity |
