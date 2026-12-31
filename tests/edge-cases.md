# Edge cases

Unusual situations, what should happen, which rule says so, and which test checks it. For makers of apps, this is the list to try your own program on. "Vectors" are cases as plain data in [`vectors/`](vectors/), usable from any language. "Spec only" means that it can only be tested in a running app, or nobody has written the test yet.

## Chapters and novels

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Same id twice (even across archives) | Error | core 3.2.1 | rules `E_DUP_ID` |
| A forgotten chapter goes in between | `3.5`; the other numbers stay, because Libraries say "finished up to 40" | core 3.2.2 | schemas (decimal numbers) |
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
| Date without timezone | Error | core 1.2 | schemas (2 cases) |
| Entry without an `id`, a field with the wrong shape, a file that isn't JSON | Left out; missing; can't be opened | core 1.10 | Spec only |
| The smallest novel: one JSON file of about ten lines and one text | Valid, no warnings; a 40-line reader opens it | core "Start here" | smallest (5 tests) |
| Glossary term from a chapter that isn't out yet, also when only a `related` id names it | Warning: leave it out until then | core 10.1.1 | new-fields `W_GLOSSARY_EARLY`, `W_GLOSSARY_RELATED` |
| Next chapter announced with only a date | Valid; shown in the reader's own time | core 3.7.1 | new-fields; showing it: Spec only |
| Next chapter announced with its text, fingerprint or a summary | Error | core 3.7.2 | new-fields (3 cases) |
| The planned time has passed and no chapter came | The app stops showing the item, without calling it late | core 3.7.5 | Spec only |
| A planned chapter that is already out; a list out of order | Warning | core 3.7.1 | new-fields `W_UPCOMING_OUT`, `W_UPCOMING_ORDER` |
| A planned chapter uses an id that is taken | Error | core 3.7.3 | new-fields `E_DUP_ID` |
| Thousands of apps look for the new chapter at 6 pm sharp | Each waits a random moment first | core 3.7.6 | Spec only |
| A chapter is planned, and nothing will publish it (plain web host) | The writing tool says what the author still has to do | core 3.5.4 | Spec only (writing tool) |
| Novel without a rating | Valid, but many apps hide it; writing tools ask first | core 6.1 | discovery (unrated counts as `adult`), rules `W_NO_RATING`; asking: Spec only |
| Over-long title, too many tags | Error | core 1.7 | schemas |
| Plain-http address (except localhost) | Error | core 1.3 | schemas (3 cases) |
| Account provider or client info on `localhost` while testing; the same over plain http elsewhere | Valid; error | core 1.3.1 | schemas (4 cases) |
| Backslash in any link | Error | core 1.4 | schemas |

## Versions and future values

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Unknown field | Ignored; file valid | V3 | schemas |
| Misspelt field (`raiting`, `coverAlt`) | Valid, with a warning: "Did you mean…?" | core 1.9 | new-fields `W_UNKNOWN_FIELD` (7 slips) |
| The project gets another name | `web+openserial:`, the page tag and the other technical names stay | core 12.1.1 | Spec only |
| Newer 1.x version / version 2.0 | Read / "please update" | V1, V4 | schemas (3 cases) |
| New value in an open list (rating, rel, offer type, glossary type, key type) | Valid; validator warns | V2 | schemas (7 cases), rules `W_UNKNOWN_VALUE` |
| Unknown rating / access / offer type | Treated as adult / locked / not shown | README table | vectors `unlock-ways` (offers, access); rating: Spec only |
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
| A finished novel, followed by a million readers | Asked once a day by each app | core 12.3.1 | reader app `permanence` |
| Reader deliberately reopens a novel after the author published | Fresh copy shown (the 15-minute rule is only for automatic checks) | core 12.3.1b | interop browser test (found a real bug) |

## Chapter text

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| HTML or `<script>` | Shown as text, never run | text 8.1 | vectors |
| Picture from another site, `//`, `data:` | Text | text 5.3 | vectors (3 cases) |
| Picture link with backslashes (`/\evil.example`) | Text (would leave the host) | text 5.3 | vectors (3 cases) |
| Picture without description | Text; writer error | text 5.2 | vectors, lint |
| Quote marks hidden in a picture link | Escaped | text 8.1 | vectors |
| GIF | Allowed (paused for reduced motion) | text 5.4–5.5 | vectors (motion: Spec only) |
| SVG with a script, opened by its own address | Writing tools refuse it; hosts switch scripts off with a header | text 5.7 | host `static`, provider `publish` (the header); refusing: Spec only |
| Phone photo that lies on its side; AVIF | Turned before its hidden details go; converted or refused | text 5.8 | Spec only (writing tool) |
| Unpaired, spaced or overlapping markers | Rules in text 6.2 | text 6.2 | vectors (7 cases), lint |
| Hostile text: 60,000 markers, deep nesting, 2-million-character line | Fast, no crash | text 6.3 | scale (3 tests), vectors |
| Scene break at start, end or twice; `***` or `---` | Ignored; accepted (the writer gets a warning) | text 3.5–3.6 | vectors, lint |
| Six styles inside each other; 1,001 markers in one paragraph | The outermost pair is plain text; the last ones are | text 6.3 | vectors |
| Windows/old Mac line endings, byte-order mark | Same as normal | text 2.1 | vectors (3 cases) |
| Front-matter, invisible characters | Writer error / warning | text 2.2, 8.4 | lint |
| `{漢字\|かんじ}`; the same with nothing Chinese or Japanese in it, empty, or with a style inside | A reading above; plain text; plain text; the marks show | text 6.5 | vectors (8 cases) |
| Japanese lines next to each other; an English word beside a Japanese one | No space; still no space | text 1.1 | vectors |
| Word count of a chapter without spaces | Each character counts | text 1.1 | vectors `words` (5 cases) |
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
| Another folder on the same site, or in the same `@` folder | Followed without asking | core 13.2.1 | vectors `moves` |
| Bookmarks and shelves of a novel that moved | Go to the new address with it | core 13.2.4, readers 8.13 | vectors `library-merge` |
| Move confirmed by pinned key or author profile | Follow switches, progress kept | core 13.2.1 | vectors `moves`, `library-merge` |
| Unconfirmed move (old host hacked) | Reader is asked | core 13.2.1 | vectors `moves` |
| Redirect from the old address | Read, but follow only updated when confirmed | core 13.2.2 | vectors `moves` |
| Move loop or more than 5 moves | Stop | core 13.2.3 | vectors `moves` |
| Old address names a new profile, and that profile lists the new address | Not a confirmation: only the profile known before the move counts | core 13.2.1 | vectors `moves` |
| Two authors on one host, each in an `@` folder | Each folder counts as a host of its own for personal links, replies and payment pages | core 13.1.6 | new-fields (shared host) |
| A move confirmed by a profile in another `@` folder of the same host | Not confirmed: whoever breaks into the host has both | core 13.1.6, 13.2.1 | vectors `moves` |
| Old host refuses or disappears | Re-find through the author profile (same id + key) | core 13.4 | Spec only |
| Copied file claiming another novel's `self` | Fetched address used | core 2.2.1 | Spec only |
| Host down (404), rate limits (429/503) | Back off; 30 days, then copies | core 12.3 | Spec only |
| Novel taken down | Not shown; owned chapters stay | core 13.3 | host `static` (410); app part Spec only |
| Tampered novel file / chapter / archive | Signature or hash fails | permanence 3–4 | integrity (3 tests) |
| The seal fits a remembered key, and the author's website is gone | Same seal as before: the profile isn't needed | permanence 4.2 | vectors `signatures` |
| Somebody takes over the author's address and seals with a new key | A new key: the reader is asked | permanence 4.2 | vectors `signatures` |
| ... and calls the old key revoked, or gives it another meaning | Doesn't count without the old key's seal | permanence 4.3.1 | vectors `signatures` |
| ... and simply leaves the seal out, or answers `410` | Counts as changed; the last good copy stays | permanence 4.10 | reader app |
| The author changes keys, and the old key seals the profile | The new key is taken over without asking | permanence 4.3 | vectors `signatures` |
| An old profile or novel file with a perfectly good seal | Refused | permanence 4.4 | vectors `signatures` (profile); novel: reader app |
| A key that was revoked, for an app that never saw it | Never trusted | permanence 4.2 | vectors `signatures` |
| The reader opens the novel in the middle of the author's upload | Both files are fetched again before anybody says "changed" | permanence 4.9 | Spec only |
| Sealed novel with a free chapter that has no fingerprint | Error | permanence 4.7 | integrity `E_SIGNED_NO_HASH` |
| Bundle with `../` in a path, or one that unpacks to 50 GB | Refused | permanence 5.3.3 | reader app |
| A web app asks a host before it posts (`OPTIONS`) | The host says what it allows | core 13.1.1 | host, provider |
| A "novel" at `http://10.0.0.1/` sent to a directory | Refused, also behind a redirect | core 13.1.8 | clubs, provider |
| Mirror copy | Verifies like the original | permanence 5.1.2 | integrity |
| The seal can't be checked (offline, unknown method) | "We couldn't check the seal just now", never a word about tampering | permanence 4.6.1 | vectors `signatures` (result); wording: Spec only |
| A tool switches on `copies.allowed` for every new novel | Not allowed: only the author can choose it | permanence 5.1.1 | Spec only (writing tool) |
| Key rotation with the seal tool; edited archive | New key used; archive `updated` bumped | permanence 4.5, core 5.5 | integrity (2 tests) |
| Seed file saved as UTF-16 or with BOM | Works | permanence 4.5 | integrity |
| Copy that can't be checked (unsigned, or offline first time) | Opened only with a warning, never labelled as checked | permanence 5.2.1a | Spec only |
| Bundle checked offline the first time | Works if it carries `author/author.json` | permanence 5.3.1a | Spec only |

## Readers, sharing, Library and sync

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Two devices read different chapters offline | Both marked read; newest position wins | readers 8.2–8.3 | library-merge |
| New personal link on one device, newer progress on the other | Both kept | readers 8.5 | library-merge |
| Unfollow / re-follow | Follows the latest action | readers 8.4 | library-merge (2 tests) |
| Old unfollow holding a personal link | Never cleaned up | readers 8.8 | library-merge |
| Equal timestamps | Same result in either order | readers 8.7 | library-merge |
| A phone with its clock a year ahead | Its times count as now | readers 8.12 | vectors `library-merge` |
| A Library with a field from a later version, or from another app | Kept | readers 8.14 | vectors `library-merge` |
| Moves seen differently on two devices (X→Y, X→Z) | One follow, nothing dropped | readers 8.1 | library-merge |
| Same novel twice in one Library | Error | readers §5 | rules `E_DUP_FOLLOW` |
| Mark as unread | Doesn't sync (known limit) | readers §8 | Spec only |
| App of the level "Opens" gets a gift link, a personal link or a Library | Says what it is and what it can't do, and offers the free chapters | readers 1.2 | Spec only |
| Library without `exported` | Error | readers §5 | new-fields |
| A club joined on one device or in another app | There too | readers §5, 8.11 | vectors `library-merge`, new-fields |
| Same catalog twice in one Library | Error | readers §5 | new-fields `E_DUP_CATALOG` |
| A list the app came with, taken out by the reader; then the app is updated | Stays out | readers 5.4, 8.11 | vectors `library-merge` |
| Sync conflict | `412`, merge, retry | readers §7 | Spec only |
| App without private scope | Personal links not sent; provider keeps them | readers 7.3 | Spec only |
| App without private scope sends a personal link, or leaves out a follow that holds one | Ignored; the stored link and follow are kept | readers 7.3.1 | provider `library` (`combine`, scopes), interop `provider-sync` |
| App **with** private scope leaves out a personal link | It's deleted, so the app merges first and sends everything back | readers 7.3.2 | provider `library` (it is believed); app part Spec only |
| Forgotten password, and no email address on the account | The recovery code shown at sign-up opens it | readers 6.8 | provider `accounts` |
| Somebody new presses "Make a free account" | `prompt=create`: straight to the sign-up page | readers 6.1.3 | Spec only (the reference provider does it) |
| A brand-new app wants to sign readers in | Its `client_id` is the address of its client info file; nobody registers anything | readers 6.1.2 | provider `oidc` |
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
| Quote shared as a picture | The title and address are in the picture | readers 10.2 | Spec only |
| Reading list | Valid; no private links | readers 10.4 | share, schemas |
| "New" right after importing a Library | Published after the follow time | readers 3.2 | Spec only |
| Reading place in a chapter the author deleted | Moved on by its stored number | readers 3.4 | interop journey |

## Money

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Chapter 4 obtainable seven ways | All listed | monetization §3 | monetization |
| Locked chapter nobody can buy | Error | monetization 2.3 | monetization, rules `E_LOCKED_UNREACHABLE` |
| Chapter whose text is only on the author's website | Valid with a `page`; the app says "Read it on example.com" | monetization 2.3 | monetization; reader app |
| Tier 1 vs tier 2 chapters | Tier 1 covers only tier 1 | monetization 2.1.4 | monetization (2 tests) |
| Bundles by volume or by list; whole book covers future chapters | Correct coverage | monetization 2.1.3 | monetization (2 tests) |
| Chapter added to a volume after its bundle was bought | Covered by the volume bundle; not by an entry-list bundle | monetization 2.1.3a | monetization, host `access`, `owned` (also: chapters moved to another volume stay owned) |
| Author-wide membership | Covers verified novels | monetization 2.4 | monetization |
| Author-wide offer with the same id as a novel's offer | Warning; in that novel, the novel's own offer wins | monetization 2.4.1 | rules `W_AUTHOR_OFFER_ID_CLASH` |
| Reader subscribed through an author-wide membership | Shown by supporter level; `subscription.offer` only names the novel's own offers | monetization 5.1 | rules `E_UNKNOWN_SUBSCRIPTION_OFFER` |
| Regional prices | Reader's country preferred | monetization 4.3 | monetization (2 tests) |
| Unknown offer type, period or currency | Unlocks nothing | monetization 2.1.6 | monetization |
| Paid audio with a public link | Error | core 11.2 | schemas |
| Locked text in a public file | Error | monetization 6.6 | schemas |
| Fake personal link on another host | Rejected | monetization 6.3 | rules, validator |
| A chapter bought, and one from a subscription, in the same private copy | The bought one says `"owned": true`; only that one stays when the subscription ends | monetization 6.1, §8 | host `owned`; reader app |
| A bought chapter disappears from the private copy without being in `refunded` | Its saved text stays | monetization §8 | reader app |
| A leaked chapter with tracing marks | Leads back to a personal link, never to a wrong one; the buyer was told before paying | monetization 9.2 | tracing; host `connect` |
| Private copy with chapters that don't exist, or with payment details | Ignored | monetization 6.2–6.3 | rules (2 tests) |
| Author deletes a chapter readers own | Kept in owners' private copies as `"removed": true` (or refunded); never in public files | monetization 6.9, §8 | schemas (3 cases), rules, host `owned` (kept with its text, even if never opened; borrowed ones leave; refunds) |
| Unknown subscription offer | Error | monetization §5 | rules |
| Subscription paid until 28 December: renews, ends, or not known | Three different sentences (`renews`: a date, `null`, missing) | monetization 5.2 | new-fields; wording: Spec only |
| Reader wants to stop paying | `connect.manage`, in no more steps than subscribing took | monetization §13 | new-fields (field); page: Spec only |
| The price goes up for people who already subscribe | The host tells them in time to cancel first | monetization 13.5 | Spec only |
| `connect.manage` on another site than the payment page | Error | monetization 13.1 | new-fields `E_MANAGE_HOST` |
| Stolen unlock code; unlisted return address | Blocked (state + PKCE + client info) | monetization 7.1 | host `connect` (PKCE, single use, 10-minute expiry, exact return address) |
| Website tricking a signed-in reader into "restore" | Blocked (consent screen, listed return address) | monetization 7.1, steps 2–3 | host `connect` (explicit Allow, form tokens, Origin, same browser) |
| Two anonymous purchases on two devices | One private copy | monetization 7.4 | host `connect` (7.4); app part Spec only |
| Leaked personal link | 401/403/410; app offers Restore | monetization 9.1 | host `connect`, interop `host` (reader app shows it stopped; Restore) |
| Gift link used twice | Second use refused | monetization 7.7 | host `connect` |
| Gift link opened in a reader app | App checks it is the novel's `connect.page`, adds its own client info and PKCE, gets `{ "private" }` | monetization 7.7.1 | host `connect` (gifts) |
| Token request sent as a form | Accepted by every host | monetization 7.8 | host `connect` (form by default, JSON too, JSON answers); interop `host` (form) |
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
| Custom license without a link to its terms | Error | identity 4.2 | new-fields |
| Rights contact that isn't https or mailto | Error | identity 4.5 | new-fields |
| Picture with GPS location in its metadata | Removed by the author tool before publishing | identity 2.5 | Spec only (author app) |
| Verified shown as "real name" | Not allowed | identity 2.3 | Spec only |
| Neither `license` nor `rights` | Apps don't suggest that anything is allowed | identity 4.2.1 | Spec only |
| The same story twice, and the copy has the earlier `published` date | The dates in the files count for nothing; a person decides, with dates others recorded | identity 4.6 | clubs (waits for a person) |
| A listed novel suddenly has another seal | Held back; a person sees both. Never dropped or accepted without a word | identity 4.6.1 | clubs (changed seal) |
| `ai` says nothing about training | "The author hasn't said", never yes | identity 6.1.1 | Spec only |
| `ai` says no to everything, and the reader is blind | Screen reader and read-aloud still work | identity 6.1.3 | Spec only |
| `"made": { "text": "human" }` | "The author says: written by a person". Not a badge, not checked | identity 6.2.2 | Spec only |
| Host keeps its logs for years | Not allowed to use them to follow one reader; addresses go within 30 days | identity 1.1 | Spec only |
| Author picks a Creative Commons license | The tool first says that it can't be taken back for copies already out there | identity 4.2.2 | Spec only (writing tool) |
| `"training": false` and CC0 together | The tool points out that the license already gave it away | identity 6.1.5 | Spec only (writing tool) |
| Author with a pen name sends a copyright notice | Warned first: it needs a real name and often reaches the copier | identity 7.5 | Spec only (writing tool) |
| Value from a later version in `ai` or `made`; `"no"` instead of `false` | Valid; error | identity §6 | new-fields (5 cases) |
| Somebody copied a story | List, then host, then search engine, then lawyer; the tool prepares the letter and never sends it | identity §7 | Spec only (writing tool) |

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
| Review of 0, 6 or 4.5 stars | Error | community 3.2.1 | schemas (3 cases) |
| Review of one chapter | Allowed; kept out of the novel's overall rating | community 3.4 | discovery |
| Edit or delete a review | `PUT` / `DELETE` at the review's own `id` address | community 3.1.1 | provider `reviews` |
| Review naming a popular novel's `novel_id` but another address | Not counted for that novel by collectors | community 3.2.8 | Spec only (collectors) |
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

Cross-app checks (the author app publishes, the reader app reads) are in [`interop/`](../interop/README.md). "host `…`" means the reference author host's tests in [`host/tests/`](../host/tests/) (`connect`, `access`, `static`, `comments`, `basics`).

| Case | What should happen | Tested by |
|---|---|---|
| Linked chapter or picture missing; broken JSON | Error | rules (validator) |
| Signed novel without `updated` | Error | integrity |

## Comments and numbers

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Typo fixed in a paragraph with comments | Comments stay with it, found by their quote | community 2.4.2 | vectors `comment-places` |
| Paragraph added above; the same words twice; paragraph cut | Found by its words; the nearest one; shown at the end with the quote | community 2.4.2 | vectors `comment-places` |
| Old comment without a quote, chapter edited since | Shown at the end | community 2.4.2 | vectors `comment-places` |
| Comments under a locked chapter quote its text | Only shown to readers who can open the chapter | community 2.4.3 | Spec only |
| 312 followers yesterday, 313 today | Providers round, so one person can't be seen arriving | community 4.2.2a | Spec only |
| "Which of these reviews is mine?" | The one whose `reviewer.id` is the account's `sub` | community 3.2.5 | provider `reviews` |
| Reported comment | Stays until a person has looked | community 2.5.5 | Spec only |
| Tag that isn't in `campaigns` | An ordinary visit; the tag isn't kept | community 6.5.2 | host `analytics` |
| Fewer than 10 readers, or opens of a locked chapter | Left out and named in `few`, otherwise rounded | community 7.1.3 | analytics `E_ANALYTICS_FEW`, `E_ANALYTICS_ROUNDING`; host `analytics` |
| The month is still running | Exact numbers so far, `final: false`, locked opens left out | community 7.1.6 | analytics; host `analytics` |
| Refund in December for a sale in November | Counts in December; November's file doesn't change | community 7.1.6 | host `analytics` |
| Counting began in the middle of the month | What wasn't counted is missing, not zero | community 7.1.4 | host `analytics` |
| `all` marked as final, or not ending on a Sunday | Error | community 7.1.6, 7.1.2 | analytics `E_ANALYTICS_FINAL`, `E_ANALYTICS_PERIOD` |
| Shares that don't fit the numbers next to them | Error | community 7.2 | analytics `E_ANALYTICS_SHARE` |

## Finding stories

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Novel announced a minute after its upload, not reachable yet | "Not reachable": the tool asks again by itself later | discovery 4.1.1 | Spec only (the club service answers so) |
| Same story added twice, by its page or from a mirror | One entry | discovery 10.3 | clubs |
| Another file claims a listed novel's `id` | Refused | discovery 10.3 | clubs, discovery |
| Novel an owner took off, added again by somebody else | Stays off | discovery 10.2.3 | clubs |
| `"unlisted": true` | In no club, catalog or directory | discovery 10.4 | clubs |
| A hundred reports about one story | A person looks; the number alone does nothing | discovery 10.3.3 | Spec only (the club service keeps it listed until someone decides) |
| Opening lines of a locked chapter on a discover screen | Not allowed | discovery 9.2 | Spec only |
| Link preview with an SVG cover | Stays empty in most chats, so tools publish JPEG or PNG | discovery 7.2 | Spec only (writing tool) |
| Novel without a cover | The tool makes one from the title | discovery 7.1 | Spec only (writing tool) |
| Two people claim one story | The list's own `first_seen` dates help the person who decides | discovery 10.3.4 | clubs |

## Publishing from an account

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| Two devices saved the desk | `412`: get, merge, save again; nothing overwritten | publishing 3.2 | provider `desk` |
| New device without memory: a planned date on one side, blank on the other | The date wins | publishing 3.2.1 | Spec only (writing tool) |
| Somebody breaks into the service's storage | Drafts are encrypted there; no seal is there to steal, at most a locked one | publishing 1.1, 3.3, 3.4 | provider `desk` (encryption) |
| A file arrives that doesn't match its fingerprint | `422`, not kept | publishing 2.2 | provider `desk` |
| "Do you have this file?", about somebody else's draft | `404`, like a file nobody has | publishing 2.3 | provider `desk` |
| Path with `..`, a backslash or a `/` in front | Error | publishing 2.6 | publishing; provider `desk` |
| Publish before choosing a name | `409 no_name` | publishing §5 | provider `publish` |
| Sunday, 6 pm, and the author's laptop is off | The chapter comes out | publishing 5.2 | provider `publish` |
| Somebody guesses the address of Sunday's chapter on Friday | The same answer as for a file that doesn't exist | publishing 5.4 | provider `publish` |
| A version dated last week, or versions out of order | Refused | publishing 5.1 | publishing `E_SITE_ORDER`; provider `publish` |
| Draft, locked or early text in the version that is live now | The tool stops before sending | publishing 5.5 | rules `E_SCHEDULED_LEAK`, schemas |
| Typo fixed on Friday, next chapter waiting for Sunday | The waiting versions are made and sealed again too | publishing 5.6 | Spec only (writing tool) |
| Program or dotfile in a site | Refused | publishing 5.8 | publishing `E_SITE_FILE`; provider `publish` |
| Script in an author's own web page | Doesn't run | publishing 6.3 | provider `publish` |
| Author deletes the account | `410`; nobody else ever gets the name | publishing 4.3, 6.4 | provider `publish` |
| Service stops an address | `451` with the reason; the author keeps desk and files | publishing 7.4 | provider `publish` |
| Somebody without an account reports a story | A person gets it; the number of reports decides nothing | publishing 7.1, 7.3 | provider `accounts` |
| Author leaves | Takes everything along as files; the old address says where the novel went | publishing 9.1, 9.2 | provider `desk` (download); moving: Spec only |
| Locked seal opened with capitals and extra spaces; with other words | Opens; stays shut | publishing 8.2 | publishing |
| Locked seal handed over as another author's | Doesn't open | publishing 8.2, 8.5 | publishing |
| Desk or publish address on another site than the sign-in | Error | readers 6.2 | new-fields `E_PROVIDER_ORIGIN` |

## Comics (a draft)

[Drafts D10](../spec/drafts.md#d10-comics). "Vectors" here is [`pictures.json`](vectors/pictures.json).

| Case | What should happen | Rule | Tested by |
|---|---|---|---|
| An app that knows nothing about comics opens one | It's a novel with pictures in it | drafts D10 | pictures (same file without the new fields) |
| `layout` from a later version | Shown as a text; warning | drafts D10 | pictures `W_UNKNOWN_VALUE` |
| Picture list missing, broken or not loaded yet | The chapter opens, without known sizes | drafts D10 | Vectors |
| Picture in the text but not in the list; only in the list | Shown as today; not shown. Warnings | drafts D10 | Vectors, pictures `W_PICTURE_UNLISTED`, `W_PICTURE_UNUSED` |
| The list is in another folder than the text | Each link counts from its own file, and full addresses are compared | core 1.4 | Vectors |
| Picture from another host, also when the list has it | Plain text | text 5.3 | Vectors |
| Nothing is said in a picture / nobody wrote it down | Read-aloud skips it / says the description | drafts D10 | Vectors, pictures `W_NO_TRANSCRIPT` |
| Somebody swaps one picture of a sealed comic, or changes a line of the transcript | Error | drafts D10 | pictures `E_HASH_MISMATCH` |
| Sealed comic whose list or picture has no fingerprint | Error | drafts D10 | pictures `E_SIGNED_NO_HASH` |
| Picture list on a locked or planned chapter in the public file | Error: the transcript tells the story | drafts D10 | pictures (schemas) |
| Picture list on another host; a picture listed twice | Error | drafts D10 | pictures `E_PICTURES_ORIGIN`, `E_DUP_PICTURE` |
| Uncut webtoon, 800 × 20,000 px | Warning: some phones can't show it | text 5.4 | pictures `W_PICTURE_SIZE` |
| Comic without a picture list; wrong `size` | Warning | drafts D10 | pictures `W_NO_PICTURE_LIST`, `W_PICTURES_TOTAL` |

## A live address

`node tools/check-address.js https://…` looks at a novel the way a web app does. All rows are tested in `check-address`.

| Case | What it says |
|---|---|
| Host doesn't let web apps in, for all files or only for some, or only when nothing changed | `E_NO_CORS`, `W_NO_CORS_304` |
| Page without the tag that says where the novel is | `E_PAGE_NO_LINK` |
| Host answers missing files with its own page | `E_NOT_TEXT` |
| Chapter, picture or seal that was never uploaded | `E_UNREACHABLE`, `E_MISSING_FILE`, `E_SIGNATURE` |
| Novel, chapter or archive changed after sealing | `E_SIGNATURE`, `E_HASH_MISMATCH` |
| File says it lives somewhere else | `E_SELF` |
| No `ETag`, wrong content type, hidden `Retry-After` | `W_NO_ETAG`, `W_TYPE`, `W_NO_EXPOSE` |
| A reader's personal link | `E_PRIVATE`: the checker stops there |
