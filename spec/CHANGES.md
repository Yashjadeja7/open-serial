# Changes since Release Candidate 1

Release Candidate 2 (2026-12-17) settles the questions raised by building the reference [author host](../host/README.md) and [account provider](../provider/README.md) (written up in [`interop/FINDINGS.md`](../interop/FINDINGS.md)), and the reader app's request to describe the writing desk's preview.

Every change follows the [versions rules](README.md#built-to-last-versions-and-extensions) (V1–V6): each one is a clarification of text that was unclear, a new optional field, or a new recommendation (SHOULD or MAY). Nothing was removed, no meaning changed, and every RC1 file is still valid. Where a question could only be settled firmly with a breaking change, the 1.x rule is a recommendation and the firmer rule is listed under [Notes for 2.0](#notes-for-20).

**Since Release Candidate 2 (2026-12-22),** from redesigning both apps: catalogs built by a program and fetched again daily ([discovery 2.7](8-discovery.md#2-catalogs)), and how apps show stories: from live sources, openings, honest "popular" rows ([discovery §9](8-discovery.md#9-showing-stories-in-an-app)). Additions only.

From building the [club service](../clubs/README.md): clubs anyone can start and join with a code, a link or a QR code (`join`, `adding`, `total` and `updated` in directory info), how a list keeps to one place per novel, and `"unlisted": true` for authors who don't want to be listed ([discovery §10](8-discovery.md#10-clubs-lists-anyone-can-start-and-join)). `Index.add` in the reference library no longer lets one list replace another's novel by claiming its `id`.

## Clarifications and additions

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

## Notes for 2.0

Firmer rules that would break 1.x files or apps, so they wait for a 2.0:

1. **Stats requests always name an address.** `?novel_id=` alone can't be answered from Libraries, which hold addresses (community 4.2.5). In 2.0, `novel` becomes required.
2. **Ids never join addresses.** Make community 3.2.8 and 4.2.5 MUSTs: collectors and providers never attach a review or a total to a novel by `novel_id` alone.
3. **Review addresses.** Make "review ids are under the provider's `reviews` address" (community 3.1.1) a MUST.
4. **Free after waiting needs an identity.** Make tying wait unlocks to an account (monetization 2.1.7) a MUST, or replace wait offers with a design that can't be farmed.
5. **Gift links are checked.** Make the `connect.page` check on gift links (monetization 7.7.1) a MUST.
6. **ID token algorithms.** Make `ES256` support a MUST for apps that check ID token signatures (readers 6.1.1).

## Left open for a later 1.x version

These need new optional fields or endpoints, so they can be added in a 1.x version once someone needs them:

- A renewal date for **author-wide memberships** in `reader` (monetization 5.1).
- **Refresh tokens** for host sign-in (monetization 7.9).
- **Reading time** in the Library, so providers can count `reading_minutes` (community 4.2.6).
- **Public reading lists** at providers, so they can count `lists` (community 4.2.6).
- **Reporting reviews** (`POST {id}/report`), which the reference provider already offers.
- A standard way to **hand locked text to a host** (core 13.1.4). Today it's between each writing tool and host.
