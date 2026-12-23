# Changes

What changed in each release candidate, and why. Every file made for an earlier one stays valid.

## Release Candidate 3 (2026-12-23)

In short:

- **Easier to start.** The smallest novel is now the first thing in [part 1](1-core.md#start-here-the-smallest-novel): one file of ten lines, one text. A reading app can stop after [one page of rules](3-readers.md#1-what-every-reader-app-must-do).
- **Publishing with one press.** [Part 9](9-publishing.md) is new: accounts for authors, a desk that opens on any device, chapters that come out by themselves.
- **Numbers for authors**, without watching anyone ([community §6–7](4-community.md#7-author-analytics)).
- **Plain words about copyright and the seal**: what each does, what neither does, and who to write to when a story is copied ([identity §4](7-identity-and-rights.md#4-copyright-and-licensing), [§7](7-identity-and-rights.md#7-when-somebody-copies-a-story)).
- **Put right:** everything below that was wrong, contradictory or missing in rc.2.

### What building the two apps taught us

A reading app, a writing app, an author's host, an account service and a club service were built on this standard. Each ran into something. Some lessons reached the text in rc.2 ([below](#clarifications-and-additions-in-rc2)). These hadn't, until now.

| # | What happened | What changed |
|---|---|---|
| 1 | **Sunday's chapter didn't come out by itself.** We told authors to "schedule" chapters. But a website that only holds files has nobody to press the button. | Tools may no longer promise what nothing will do ([core 3.5.4](1-core.md#35-release-times-and-early-access)). Services can take chapters ahead of time, already sealed ([publishing 5.2](9-publishing.md#5-publishing-a-site)). |
| 2 | **A novel without an age rating was invisible.** Apps hide what they can't judge, and nobody had told the authors. | The rule says so, and tools ask for a rating first ([core 6.1](1-core.md#6-ratings-and-content-warnings)). |
| 3 | **The glossary gave the story away.** Apps hid a term from chapter 40, but anyone could open the file and read it. | The term stays out of the file until its chapter is out ([core 10.1.1](1-core.md#10-glossary)). |
| 4 | **A picture can carry a program.** An SVG with a script, opened by its own address, runs as part of the author's site. | Tools refuse such files, hosts switch scripts off ([text 5.7](2-text.md#5-pictures)). |
| 5 | **Photos fell over.** Removing the hidden place from a phone photo also removed the note "turn me". And AVIF hides its details where they're hard to clean. | Turn first, then clean; convert or refuse AVIF ([text 5.8](2-text.md#5-pictures)). |
| 6 | **"Not there yet" was taken as "no".** Authors pressed Publish and Announce, and for a minute the club service couldn't find the files. | The answers to an announcement are written down; tools ask again by themselves ([discovery 4.1.1](8-discovery.md#4-announcing-a-novel)). |
| 7 | **New lists never arrived, or old ones would have come back.** The app remembered "default lists: added" as one thing. So an update could either keep a new list from everybody, or bring back the ones a reader had thrown out. | Each list is remembered by itself, and "removed" stays removed ([readers 5.4](3-readers.md#5-library-export-and-import)). |
| 8 | **Clubs stayed behind** when a reader moved to another app. | The Library has a place for them: `catalogs` ([readers §5](3-readers.md#5-library-export-and-import)). |
| 9 | **An app nearly deleted a paid book.** It could see personal links, forgot one while saving, and the account service took that as "delete". | Such apps merge first and send back everything they got ([readers 7.3.2](3-readers.md#7-library-sync)). |
| 10 | **"Which review is mine?"** Apps couldn't tell. | The reviewer's id is the account's own `sub` ([community 3.2.5](4-community.md#32-rules)). |
| 11 | **A forgotten password meant losing everything paid for.** | Account services offer a way back in ([readers 6.8](3-readers.md#6-accounts-one-login-across-apps-optional)). |
| 12 | **Quote pictures led nowhere.** A picture loses its link the moment it's saved. | Title and address go into the picture ([readers 10.2](3-readers.md#102-quotes)). |
| 13 | **A box can't hold its own label.** We wanted the novel file to name its permanent copy by fingerprint. But the file is inside the copy: write the name in, and the fingerprint changes. Our own example showed this impossible link. | Only addresses that can change belong there; the checker warns ([permanence 5.1.5](6-permanence.md#51-permission-and-places)). |
| 14 | **We said a new project name wouldn't touch the format.** It would: "openserial" is in every page and every Follow link. | Those technical names are permanent ([core 12.1.1](1-core.md#121-from-a-web-page)). |

And from building accounts, publishing and analytics after that, and going through the text once more:

| # | What happened | What changed |
|---|---|---|
| 15 | **Fixing one typo threw all comments to the end of the chapter**, because only the paragraph's number was remembered. | Comments carry the first words of their paragraph ([community 2.4.2](4-community.md#24-paragraph-comments)). |
| 16 | **"Same host" isn't safe on a shared host.** If two authors live at one address, one could make a "personal link" for the other's novel. | Each author has an `@` folder, and that folder is the border ([core 13.1.6](1-core.md#131-hosting)). |
| 17 | **A planned date could vanish** when a new device joined: its field was empty, and nothing said that empty wasn't the author's wish. | Without a common past, something filled in wins over a blank ([publishing 3.2.1](9-publishing.md#3-the-desk-writing-that-travels)). |
| 18 | **Exact small numbers point at people.** Asking every hour shows each paying reader arrive. An exact total over the day, minus the free chapters, gives the locked ones away. | Counts of locked chapters are rounded, left out while the month runs, and kept out of the hours ([community 7.1.3](4-community.md#71-rules), [7.1.6](4-community.md#71-rules)). |
| 19 | **A refund would have changed a month that was already finished.** | It counts on the day the money goes back, so a finished month stays finished ([community 7.1.6](4-community.md#71-rules)). |
| 20 | **"Once a day" lost the readers who matter.** In a trial with 2,400 pretend readers, those who gave up never opened the app again, so their last day never arrived. | Apps send when the sitting ends ([community 6.4.1](4-community.md#64-when-and-how)). |
| 21 | **An SVG cover doesn't show in shared links.** Chats and social pages leave the picture out. | A cover for every novel, as JPEG or PNG ([discovery 7.2](8-discovery.md#7-web-search-engines)). |
| 22 | **A changed seal made a novel disappear.** The club service treated it like a site that doesn't answer, and after a while the novel was gone from the list, without a word to anyone. | It goes to "needs a look", and a person decides ([identity 4.6.1](7-identity-and-rights.md#4-copyright-and-licensing)). |

**What we do differently now:** every lesson gets a rule with a number and a test, or a line in the [edge cases](edge-cases.md); and the README says which parts [nobody has used yet](README.md#what-is-proven-and-what-isnt).

### Put right

| Where | What was wrong |
|---|---|
| [readers §1](3-readers.md#1-what-every-reader-app-must-do) | A "basic" app had to redeem gifts, which needs the whole buying flow. Now there are three levels, and a rule for meeting something above yours. |
| [community 4.4.3](4-community.md#44-rankings) | Totals were joined by `novel_id`, which 3.2.8 and 4.2.5 forbid. Now: by address. |
| [community 4.2.2a](4-community.md#42-provider-totals) | The limit of 10 readers didn't hide a change from 312 to 313. Providers should round. |
| [identity §1](7-identity-and-rights.md#1-who-knows-what) | It said that hosts can't know what readers do. They see which files are fetched. The table says so now, and 1.1 limits it. |
| [identity 4.4–4.6](7-identity-and-rights.md#4-copyright-and-licensing), [permanence §1, 4.6.1](6-permanence.md#1-what-this-can-and-cant-do-please-read) | "Proof of authorship" and "genuine" promised too much. A seal shows "same person as before, nothing changed", never who wrote it. |
| [permanence 5.1.1](6-permanence.md#51-permission-and-places) | A tool could switch on `copies.allowed` by itself. Only the author can choose that, because it can't be taken back. |
| [readers 6.1.2](3-readers.md#6-accounts-one-login-across-apps-optional) | Nothing said that an app's `client_id` is the address of its client info file. Nobody could have signed in from the text alone. |
| [core 13.2.1](1-core.md#132-moving) | A hacked old host could name a new profile and "confirm" its own move. Only the profile known before counts. |
| [monetization §13](5-monetization.md#13-seeing-changing-and-cancelling-what-you-pay-for) | Readers could subscribe, and nothing said where to cancel. |
| [core 2.1](1-core.md#21-fields), [7.2](1-core.md#72-related-novels), [readers §5](3-readers.md#5-library-export-and-import) | `review_replies`, `based-on` and the required `exported` were missing from the lists. |

### New, all optional

| In | New | Rule |
|---|---|---|
| Novel file | `upcoming`, `schedule` | [core §3.7](1-core.md#37-whats-coming-upcoming-and-schedule) |
| | `ai`, `made` | [identity §6](7-identity-and-rights.md#6-ai-what-the-author-allows-and-how-it-was-made) |
| | `proof` (also on entries) | [identity 4.8](7-identity-and-rights.md#4-copyright-and-licensing) |
| | `campaigns`, `signals` | [community §6](4-community.md#6-reading-signals-from-apps-to-the-author) |
| | `connect.manage`; in private copies `reader.subscription.renews` | [monetization §13, 5.2](5-monetization.md#13-seeing-changing-and-cancelling-what-you-pay-for) |
| Author profile | `"use": "recovery"` on a key | [permanence 4.3](6-permanence.md#4-signatures-and-key-pinning) |
| Library | `catalogs` | [readers §5, 8.11](3-readers.md#5-library-export-and-import) |
| Comments | `quote`; `GET {api}/counts` | [community 2.1.2, 2.4](4-community.md#2-comments) |
| Provider info | `desk`, `publish`; the scopes `openserial:desk` and `openserial:publish` | [readers 6.2, 6.3.1](3-readers.md#6-accounts-one-login-across-apps-optional) |
| Directory info, results | `report`, `contact`; `first_seen` | [discovery 10.3.3, 10.3.4](8-discovery.md#103-one-place-per-novel) |
| File kinds | `desk`, `site`, `publish-status`, `locked-key`, `analytics`, `signals`, `comment-counts` | parts [4](4-community.md) and [9](9-publishing.md) |

**Tools:** `node tools/check-address.js https://…` checks a novel where readers find it. The checker names likely misspellings (`W_UNKNOWN_FIELD`: "Did you mean `rating`?"). Seven lists of [test cases as plain data](../tests/vectors/) serve apps in any language.

### If your program follows rc.2

Nothing breaks. In this order, it's worth it to:

1. **Reading apps:** say which level you reach; use the four seal sentences in [permanence 4.6.1](6-permanence.md#4-signatures-and-key-pinning); on addresses with an `@` folder, use that folder as "the same host" (this one is about safety); if you sync with `openserial:library-private`, check 7.3.2.
2. **Writing tools:** ask for a rating; leave early glossary terms out; never switch on `copies.allowed` unasked; stop writing magnet links into the novel file; publish a JPEG or PNG cover.
3. **Hosts:** a `manage` page if anything renews; logs that forget; the `quote` of a comment.
4. **Providers:** a way back into an account; rounding.
5. **Lists and clubs:** a report button that reaches a person; changed seals wait.

## Release Candidate 2 (2026-12-17)

This one settled the questions raised by building the reference [author host](../host/README.md) and [account provider](../provider/README.md) (written up in [`interop/FINDINGS.md`](../interop/FINDINGS.md)), and the reader app's request to describe the writing desk's preview.

Every change followed the [versions rules](README.md#built-to-last-versions-and-extensions) (V1–V6): each one is a clarification of text that was unclear, a new optional field, or a new recommendation (SHOULD or MAY). Nothing was removed, no meaning changed, and every RC1 file is still valid. Where a question could only be settled firmly with a breaking change, the 1.x rule is a recommendation and the firmer rule is listed under [Notes for 2.0](#notes-for-20).

**After Release Candidate 2 (2026-12-22),** from redesigning both apps: catalogs built by a program and fetched again daily ([discovery 2.7](8-discovery.md#2-catalogs)), and how apps show stories: from live sources, openings, honest "popular" rows ([discovery §9](8-discovery.md#9-showing-stories-in-an-app)). Additions only.

From building the [club service](../clubs/README.md): clubs anyone can start and join with a code, a link or a QR code (`join`, `adding`, `total` and `updated` in directory info), how a list keeps to one place per novel, and `"unlisted": true` for authors who don't want to be listed ([discovery §10](8-discovery.md#10-clubs-lists-anyone-can-start-and-join)). `Index.add` in the reference library no longer lets one list replace another's novel by claiming its `id`.

### Clarifications and additions in rc.2

| Rule | What it says | Question |
|---|---|---|
| [core 1.3.1](1-core.md#1-shared-rules-for-every-file) | The `https` rule, with its `localhost` testing exception, covers every address, including account providers and client info. Schemas updated to match (`provider`, `client`). | provider 1 |
| [core 3.5.5](1-core.md#35-release-times-and-early-access) | `access` decides what's free: a `locked` entry past its `free_on` stays locked until the host republishes; hosts SHOULD republish on time and MAY open it in private copies first. | host 13 |
| [core 13.1.4](1-core.md#131-hosting) | How a writing tool hands locked text to its host is between them; locked text is never in public files or bundles. | host 14 |
| [identity 2.5](7-identity-and-rights.md#2-pen-names-and-anonymity) | Removing picture metadata includes pictures in locked chapters. | host 14 |
| [readers 6.1.1](3-readers.md#6-accounts-one-login-across-apps-optional) | Apps may rely on HTTPS for the ID token (OpenID Connect Core 3.1.3.7); apps that check signatures SHOULD support `ES256` and `RS256` and take the algorithm from the provider's key; providers SHOULD sign with one of them. | provider 8 |
| [readers 6.2](3-readers.md#6-accounts-one-login-across-apps-optional) | Provider addresses follow core 1.3.1. | provider 1 |
| [readers 6.3.1](3-readers.md#6-accounts-one-login-across-apps-optional) | The scopes, including `openserial:reviews`; apps read the granted `scope`; providers SHOULD leave out unknown scopes. | provider 7 |
| [readers 6.7](3-readers.md#6-accounts-one-login-across-apps-optional) | Providers SHOULD rotate refresh tokens; apps SHOULD refresh from one place at a time; a short grace period is allowed. | provider 9 |
| [readers 8.10](3-readers.md#8-merging-two-libraries) | Merging keeps the Library's `extensions`, known or not; per key, the copy exported later wins. The Library schema lists `extensions`. | reader app (stats kept in an extension were dropped by the reference merge) |
| [readers 7.3.1](3-readers.md#7-library-sync) | What "providers keep the stored address" means: an app without `openserial:library-private` can't add, replace or remove private addresses, even by leaving a follow out. | provider 5 |
| [readers 7.4](3-readers.md#7-library-sync) | The `ETag` stands for the stored Library, whichever view an app sees; no shared caching; re-fetch after the scopes change. | provider 6 |
| [community 2.1.1](4-community.md#2-comments) | A comments `api` belongs to one novel. | host 8 |
| [community 2.5.4](4-community.md#25-posting) | The answers to posting, deleting, liking, unliking and reporting; `401` means sign in again. | host 9 |
| [community 3.1.1](4-community.md#31-reading-and-writing) | A review is edited and deleted at its own `id` address; providers SHOULD put review addresses under `reviews`; a second review answers `409`. Example review ids moved under the example `reviews` address. | provider 2 |
| [community 3.2.8](4-community.md#32-rules) | A review's `novel` and `novel_id` are the reviewer's claim; collectors SHOULD count a review only for the novel's own address or one it moved from (confirmed). | provider 3 |
| [community 4.2.5](4-community.md#42-provider-totals) | Totals are counted by address; providers SHOULD NOT add addresses together on an id's say-so; `novel_id` alone may answer `400`. | provider 3 |
| [community 4.2.6](4-community.md#42-provider-totals) | Every total is optional and missing is never zero; what `caught_up`, `finished` and `lists` count (early-access chapters don't count as released for `caught_up`). | provider 4 |
| [monetization 2.1.3a](5-monetization.md#21-offer-rules) | A `volume` bundle covers entries added to the volume later; an `entries` list doesn't; owned entries stay owned if moved. | host 5 |
| [monetization 2.1.5a](5-monetization.md#21-offer-rules) | An entry's own `price` buys its text; paid audio comes with offers that include it. | host 4 |
| [monetization 2.1.7](5-monetization.md#21-offer-rules) | Free after waiting: per reader and per offer, borrowed while the offer is listed, any extra time limit shown first, tied to something a reader can't multiply (such as an account). | host 2 |
| [monetization 2.4.1](5-monetization.md#24-author-wide-offers) | Author-wide offer ids SHOULD differ from the novels' offer ids; the novel's own offer wins. New validator warning `W_AUTHOR_OFFER_ID_CLASH`. | host 10 |
| [monetization 5.1](5-monetization.md#5-supporter-levels) | `reader.subscription.offer` names one of the novel's own offers; author-wide memberships show through the supporter level. | host 11 |
| [monetization 6.9](5-monetization.md#6-private-copies) | **New optional field** `"removed": true`: an owned entry the author deleted may stay in owners' private copies (an exception to 6.3, like drafts). Public files must not carry it. Schema, validator and tests updated. | host 6 |
| [monetization 7.7.1](5-monetization.md#7-the-connect-flow) | The gift link's form, how an app redeems it, and the check that it is the novel's own `connect.page`. Step 1 lists `gift`. | host 3 |
| [monetization 7.8](5-monetization.md#7-the-connect-flow) | The token request is a form (`application/x-www-form-urlencoded`), as in OAuth; hosts MUST accept it and SHOULD accept JSON too. | host 1 |
| [monetization 7.9](5-monetization.md#7-the-connect-flow) | Host sign-in tokens: `Bearer`, only to that host, no refresh tokens in 1.0, lasting days or weeks. | host 7 |
| [monetization 7.10](5-monetization.md#7-the-connect-flow) | When to answer `cancelled` or `failed`; a declined payment stays on the page; never redirect to an unchecked return address. | host 12 |
| [monetization 7.11](5-monetization.md#7-the-connect-flow) | `entry` alone shows every route; apps MAY send `entry` and `offer` together, which is how they ask for a wait unlock directly. | host 2 |
| [permanence 5.6](6-permanence.md#56-previews-from-a-writing-tool-optional) | Previews from a writing tool: the optional `open-serial/preview-*` messages between two windows, with their safety rules. | reader app 16 |

Schemas: `provider` and `client` accept `http://localhost` while testing; `novel` adds the optional `removed` (private copies only); `stats` field descriptions say what `caught_up`, `finished`, `lists` and `novel_id` mean. Validator: `E_PRIVATE_UNKNOWN_ENTRY` allows removed owned entries; new `W_AUTHOR_OFFER_ID_CLASH`. New rows in [edge cases](edge-cases.md) for each rule.

---

## Notes for 2.0

Firmer rules that would break 1.x files or apps, so they wait for a 2.0:

1. **Stats requests always name an address.** `?novel_id=` alone can't be answered from Libraries, which hold addresses (community 4.2.5). In 2.0, `novel` becomes required.
2. **Ids never join addresses.** Make community 3.2.8 and 4.2.5 MUSTs: collectors and providers never attach a review or a total to a novel by `novel_id` alone.
3. **Review addresses.** Make "review ids are under the provider's `reviews` address" (community 3.1.1) a MUST.
4. **Free after waiting needs an identity.** Make tying wait unlocks to an account (monetization 2.1.7) a MUST, or replace wait offers with a design that can't be farmed.
5. **Gift links are checked.** Make the `connect.page` check on gift links (monetization 7.7.1) a MUST.
6. **ID token algorithms.** Make `ES256` support a MUST for apps that check ID token signatures (readers 6.1.1).
7. **No early glossary terms.** Make core 10.1.1 a MUST.
8. **Rounded totals.** Make community 4.2.2a a MUST.

## Left open for a later 1.x version

These need new optional fields or endpoints, so they can be added in a 1.x version once someone needs them:

- A renewal date for **author-wide memberships** in `reader` (monetization 5.1). `renews` covers the novel's own subscriptions only.
- **Refresh tokens** for host sign-in (monetization 7.9).
- **Reading time** in the Library, so providers can count `reading_minutes` (community 4.2.6).
- **Public reading lists** at providers, so they can count `lists` (community 4.2.6).
- **Reporting reviews** (`POST {id}/report`), which the reference provider already offers.
- A standard way to **hand locked text to a host** (core 13.1.4). Today it's between each writing tool and host; [part 9](9-publishing.md) covers public files only.
- **Selling from an author's account** (part 9). Sites there are free to read; selling still needs a host of one's own.
- **A page for readers at the account service** that shows what they pay for with every author at once.
- **Notes shared inside a group** that reads together.
