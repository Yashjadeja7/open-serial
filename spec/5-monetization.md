# 5. Monetization: how creators earn

## 1. Principles

1. **Money goes to creators.** Payments go straight to the author, minus a clearly stated fee, using split payments: the payment service divides each payment between the author and the platform.
2. **Reader apps never touch money and never decide what's locked.** They show what the novel file says and open the author's host to pay.
3. **Fees are visible** to readers and authors (§11).
4. **What you buy, you keep** (§8).
5. **No forced business model.** Fully free, fully paid, or any mix.

---

## 2. Every way to earn

| Route | In the format | Example |
|---|---|---|
| **One chapter at a time** | A locked entry's own `price`, in real money and/or coins | "Chapter 4: ₹10 or 10 coins" |
| **Early-access subscription** | Offer `type: "subscription"` with a `period` | "Privilege: all advance chapters, ₹99/month" |
| **Subscription tiers** | Offers with `tier`; locked entries with `tier` | "Tier 1: 5 chapters ahead. Tier 2: 15 ahead and narration" |
| **Time pass** | `type: "pass"` with a `duration` (no renewal) | "Day pass: ₹19" |
| **Free after waiting** | `type: "wait"` with an `interval` | "One advance chapter free every 23 hours" |
| **Bundle** | `type: "bundle"` for a `volume` or a list of `entries` | "All of Part One: ₹30" |
| **Whole book** | `type: "book"`: everything, including future chapters | "The whole story: ₹299" |
| **Pay what you want** | `flexible: true` on any offer: the price is the minimum | |
| **Tip** | `type: "tip"` (always flexible, unlocks nothing) | "Buy the author a tea" |
| **Paid narration** | `includes: ["audio"]`; locked audio in the entry ([core 11.2](1-core.md#11-extras-on-an-entry)) | |
| **Gifts** | `giftable: true` on an offer | "Gift Part One to a friend" |
| **Sales** | `was` and `until` on a price | "₹24 (was ₹30) until 31 Dec" |
| **Becomes free later** | `free_on` on a locked entry | Early access that ends |
| **Membership across all books** | Author-wide offers in `author.json` (§2.4) | "Join: all my novels, ₹299/month" |
| **Elsewhere** | `links` of type `support` or `shop` | Membership pages, merchandise, print books |
| **Translations** | The translator's own novel file, with a revenue split (§12) | |
| **Free** | No `offers`, no locked entries | |

Example offers (from the [example novel](../examples/the-salt-lantern/novel.json)):

```json
"connect": { "page": "https://saltlantern.example/unlock", "token": "https://saltlantern.example/unlock/token" },
"offers": [
  { "id": "privilege", "type": "subscription", "tier": 1, "title": "Privilege", "period": "month", "giftable": true,
    "price": [ { "amount": 9900, "currency": "INR" }, { "amount": 299, "currency": "USD" }, { "amount": 99, "currency": "coins", "issuer": "https://wallet.example" } ] },
  { "id": "privilege-plus", "type": "subscription", "tier": 2, "title": "Privilege Plus", "period": "month", "includes": ["text", "audio"], "price": [ … ] },
  { "id": "day-pass", "type": "pass", "title": "Day pass", "duration": "P1D", "price": [ … ] },
  { "id": "wait-free", "type": "wait", "title": "Free every 23 hours", "interval": "PT23H" },
  { "id": "part-one-bundle", "type": "bundle", "title": "All of Part One", "volume": "part-one", "price": [ { "amount": 2400, "currency": "INR", "was": 3000, "until": "2026-12-31T23:59:59+05:30" } ] },
  { "id": "whole-book", "type": "book", "title": "The whole story", "price": [ … ] },
  { "id": "tip", "type": "tip", "title": "Buy Tamsin a cup of tea", "flexible": true, "price": [ … ] }
]
```

### 2.1 Offer rules

- **2.1.1** Offer ids are unique. Every offer except `wait` has a `price`. A `wait` offer has none.
- **2.1.2** `subscription` needs `period` (`week`, `month`, `year`). `pass` needs `duration` and `wait` needs `interval`, both written in the standard time format (`P1D` = 1 day, `PT23H` = 23 hours, `P7D` = 7 days).
- **2.1.3** **Scope.** `entries` or `volume` limit an offer to those entries. With neither, it covers the **whole novel, including future entries**. Bundles MUST have one.
- **2.1.3a** A `volume` scope covers every entry in that volume, **including entries added to it later**, just as an offer without a scope covers future entries. An `entries` list covers only the entries it lists; to sell a fixed set, list them. Hosts SHOULD keep entries a reader owns through a bundle even if the author later moves them to another volume ("what you buy, you keep", §8).
- **2.1.4** **Tiers.** A locked entry's `tier` (default 1) is the lowest subscription or pass tier that unlocks it. An offer without a `tier` covers every tier.
- **2.1.5** `includes` lists what an offer unlocks: `text` (default) and/or `audio`.
- **2.1.5a** An entry's own `price` buys its text only. Its paid audio ([core 11.2](1-core.md#11-extras-on-an-entry)) comes only with an offer whose `includes` has `audio`. To sell one narrated chapter on its own, use a bundle listing just that entry with `"includes": ["text", "audio"]`.
- **2.1.6** Apps ignore offers whose `type` or `period` they don't know.
- **2.1.7 Free after waiting.** A `wait` offer opens one locked entry it covers for a reader; that reader then waits `interval` before the next one (`reader.wait_until`, §5). The wait counts per reader and per offer. Entries opened this way are borrowed (§8): they stay while the wait offer is still listed, and the host MAY also end them after a time of its choosing, which it SHOULD show before the reader picks a chapter. Hosts SHOULD tie wait unlocks to something a reader can't multiply for free, such as an account: if every new personal link started a fresh wait, a reader could open everything by asking again. How an app asks for one: 7.11.

### 2.2 Ads

Apps MUST NOT put ads inside or between the paragraphs of a chapter. What an app shows around the reading view is its own business.

### 2.3 Every locked entry must be obtainable

A locked entry MUST have its own `price` or be covered by at least one offer that unlocks it. The validator reports `E_LOCKED_UNREACHABLE` otherwise.

### 2.4 Author-wide offers

`author.json` MAY have its own `connect` and `offers`, covering **every novel that profile verifies** ([core 8.2](1-core.md#8-author-profiles-one-author-many-books)): a membership across all the author's books. Author offers can't be limited to entries or volumes. They only make sense when one host serves all of that author's novels, because that host keeps the purchase records.

- **2.4.1** Author-wide offer ids SHOULD differ from the offer ids of every novel the profile verifies, because the connect flow (`offer=`) names offers by id alone. If one is the same, the novel's own offer wins for that novel. The validator warns (`W_AUTHOR_OFFER_ID_CLASH`).

---

## 3. Combining routes

One locked chapter is usually obtainable several ways at once. Apps SHOULD show all of them on the locked chapter, for example:

> **Chapter 4 · The Drowned Bell** 🔒
> ₹10 · or 10 coins · included in **Privilege** (₹99/month) · **Day pass** ₹19 · **free in 23 h** · in **All of Part One** · in **The whole story** · free for everyone on 3 Jan

The reference function [`unlockOptions(novel, entry)`](../tools/lib/offers.js) lists every route for an entry. Test cases for apps in any language: [`tests/vectors/unlock-ways.json`](../tests/vectors/unlock-ways.json). A route applies if:

| Route | Applies when |
|---|---|
| The entry's own price | The entry has `price` |
| Subscription or pass | Its scope covers the entry, and its `tier` (if any) is at least the entry's `tier` |
| Bundle | Its `volume` or `entries` include the entry |
| Book | Its scope covers the entry (no scope means everything, including future entries) |
| Wait | Its scope covers the entry |
| Author-wide offer | The novel is verified to that author |
| `free_on` | Always shown, as a date |
| Tip | Never: a tip unlocks nothing |

The host decides what to charge when a reader already owns part of a bundle (for example a lower price), and shows it on its own page.

---

## 4. Prices

```json
"price": [
  { "amount": 1000, "currency": "INR" },
  { "amount": 25, "currency": "USD" },
  { "amount": 30, "currency": "EUR", "region": "DE" },
  { "amount": 10, "currency": "coins", "issuer": "https://wallet.example" }
]
```

- **4.1** A price lists ways to pay. Real money uses a 3-letter currency code, and `amount` is a whole number in the **smallest unit**: `1000` INR = ₹10.00, `25` USD = $0.25. Whole numbers avoid the rounding mistakes computers make with decimals.
- **4.2** **Coins** are `"currency": "coins"` plus the `issuer`: the wallet that issues them. "10 coins" is only meaningful for one wallet, so the issuer is required.
- **4.3** `region` (a 2-letter country code) allows different prices per country, for example EUR in Germany and France. The same currency, issuer and region may appear only once.
- **4.4** `was` + `until` mark a sale: `amount` is the sale price, `was` the usual price (must be higher), `until` when it ends.
- **4.5** Amounts are what the reader pays, tax included. How tax is shown is still a legal question ([README](README.md#decisions-still-needed)).
- **4.6** Apps show, in order of preference: the reader's currency and country; their currency; coins from their wallet; the first real-money price. (Reference: `pickPrice`.)
- **4.7 Small payments.** Card and bank fees make very small charges (like ₹10) expensive or impossible. Hosts SHOULD offer bundles, passes or subscriptions next to single chapters, and MAY set a minimum purchase. Coins solve this too, but need a wallet (§10).

---

## 5. Supporter levels

A reader's private copy MAY include their standing with this author:

```json
"reader": { "level": 2, "label": "Lantern Bearer", "since": "…", "subscription": { "offer": "privilege", "until": "…" } }
```

The host decides how levels are earned and named. Apps show them on the reader's view and next to their comments, and use `subscription.until` for renewal reminders. `wait_until` (optional) is when this reader can next use a "free after waiting" offer, so apps can show "free in 5 h" for this reader. Levels are per author because only the author's host knows what a reader actually supported.

- **5.1** `subscription.offer` names one of **this novel's own** offers (the validator checks it). A membership bought through an author-wide offer (§2.4) shows through `level` and `label`; a place for its renewal date is left for a later version.
- **5.2 Does it renew?** `subscription.renews` says when the next payment is taken: `"renews": "2026-12-28T00:00:00Z"`. `null` means "it won't renew: access ends at `until`", for example after the reader cancelled. If the field is missing, the app doesn't know, and says only "Paid until 28 December".
  *Why:* "until 28 December" can mean "you'll be charged again" or "it ends". People need to know which.

---

## 6. Private copies

After a reader buys anything, the author's host gives them a **private copy** at a secret address, for example `https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json`. This address is the reader's **personal link**.

A private copy is an **overlay**: a small file that adds this reader's access on top of the public copy.

```json
{ "spec": "1.0", "kind": "novel", "self": "https://saltlantern.example/r/k7Qx…/novel.json",
  "public": "https://saltlantern.example/novel.json", "private": true,
  "reader": { "level": 2, "label": "Lantern Bearer", … },
  "entries": [ { "id": "drowned-bell", …, "access": "locked", "content": "004-the-drowned-bell.md",
                 "extras": { "narration": { "url": "audio/004.mp3", "access": "locked", … } } } ] }
```

([example](../examples/the-salt-lantern/private/novel.reader-copy.json))

- **6.1** It lists only the entries this reader has access to beyond the public copy (bought or subscribed locked entries, with their `content` and paid audio links), plus drafts for beta readers.
- **6.2** Apps read the **public** copy for the chapter list, details, offers, `connect`, comments and authors. They take only `entries` (matched by id) and `reader` from the private copy. Anything else in a private copy is ignored.
- **6.3 Hijack protection.** The private copy's address MUST be on the **same host as its public copy** (at a [shared address](1-core.md#131-hosting), in the same `@` folder: core 13.1.6), and apps MUST check this before trusting it, including when a reader pastes a personal link. Every private entry MUST exist in the public copy, unless it's a draft or a removed entry the reader owns (6.9).
  *Why:* otherwise a fake personal link could point at a popular novel and replace its payment page with an attacker's.
- **6.4** The secret part of the address MUST be long and random (at least 128 bits, about 22 random letters and digits). It works like a password.
- **6.5** One private address per reader per novel. New purchases add to the same copy.
- **6.6** Locked text and paid audio MUST only ever be sent through a private address, after payment is confirmed, never in any public file, even hidden.
- **6.7** Apps MUST NOT show, share or send a private address anywhere except the reader's own Library, export and (with permission) sync.
- **6.8** Private copies change per reader, so they need a host with a server that builds them from purchase records. Free novels stay plain static files.
- **6.9 Owned entries the author removed.** When the author deletes an entry that readers own (§8), the host MAY keep it in those readers' private copies marked `"removed": true`, though it's no longer in the public copy. It keeps its fields as they were (`id`, `number`, `title`, `published`, `access`) and its `content` link. Apps that know `removed` show it only to that reader, clearly labelled ("Removed by the author. You keep it because you bought it."), and never as a new chapter. Apps that don't know it ignore it, as 6.2 already says. Public files MUST NOT contain `removed`.
  *Why:* this is how a host keeps its promise in §8 without a public trace of the chapter.

*Why overlays?* Each new free chapter changes only the public file, never thousands of private copies, and apps need almost no extra code.

---

## 7. The connect flow

How a reader app sends a reader to the author's host to buy, sign in, restore access or redeem a gift, and gets the result back safely. It follows the standard OAuth pattern with PKCE (a protection against stolen codes), so developers already know it.

```
 Reader app                          Author's host                   Payment service
    │ 1. open connect page (browser)   │                                  │
    │ ────────────────────────────────►│ 2. shows which app is asking     │
    │                                  │ 3. reader signs in and/or pays ──►│
    │                                  │◄──────────── payment confirmed ───│
    │ 4. back to the app, with a code  │                                  │
    │◄──────────────────────────────── │                                  │
    │ 5. swap the code (POST)          │                                  │
    │ ────────────────────────────────►│                                  │
    │ 6. { "private": … } or a token   │                                  │
    │◄──────────────────────────────── │                                  │
```

**Step 1.** The app opens the **system browser** (never a hidden web view) at:

```
{connect.page}?action=unlock|signin|restore|gift
              &novel=<public novel address>
              &entry=<id> and/or &offer=<id>      (for unlock and gift; 7.11)
              &gift=<code>                        (only in a gift link; 7.7.1)
              &client_id=<address of the app's client info>
              &return_to=<an address listed in that client info>
              &state=<random value>
              &code_challenge=<PKCE challenge>&code_challenge_method=S256
```

**Client info.** `client_id` is the address of a small file the app publishes ([schema](../schema/client.schema.json), [example](../examples/reader-app/client.json)) with its name and every `return_to` address it uses. The host fetches it, shows the app's name, and refuses any `return_to` not listed there.

**Steps 2–3.** The host MUST show which app is asking and where the reader will be sent back ("Example Reader wants access to your purchases"), and MUST get the reader's explicit OK for `restore` and `signin`. For `unlock` and `gift`, it shows the price and fee (§11) and takes payment. The reader MAY sign in (for example with their reader account) so future purchases join the same private copy.

**Step 4.** The host redirects to `return_to?state=…&code=…`, or `&error=cancelled|failed` (7.10).

**Step 5.** The app sends `POST {connect.token}` with `code`, `client_id`, `return_to`, `code_verifier`, and, if it already has one, the reader's current personal link as `private`, as a form (7.8).

**Step 6.** The host replies with JSON:
- `unlock` or `restore`: `{ "private": "<personal link>" }`
- `signin`: `{ "access_token": "…", "token_type": "Bearer", "expires_in": 3600 }`, a token valid **only at this host** (for comments and similar; 7.9)
- `gift`: `{ "gift_link": "<link>" }` for the buyer to send

Rules:
- **7.1** The app checks `state`. The host checks `code_verifier` against `code_challenge`, and that `client_id` and `return_to` match step 1 exactly.
- **7.2** Codes are single-use and expire within 10 minutes.
- **7.3** A personal link is only ever returned in the step 6 response, never in a redirect address (those end up in browser history and logs).
- **7.4** If step 5 includes a valid personal link for this novel, the host adds the new purchase to it. A reader who bought without signing in, on two devices, then still has one copy.
- **7.5 Without an app** (buying on the author's website), the host MAY show the personal link with a Copy button and a warning to keep it private. Apps accept pasted personal links, after the check in 6.3.
- **7.6 Restore and re-link.** `action=restore` (no payment) gives a signed-in reader their personal link again: after a new phone, a revoked link, or a new account provider. For buyers who never signed in, hosts SHOULD offer recovery through the purchase receipt or a recovery code shown at purchase.
- **7.7 Gift links** are single-use: the first person to redeem one gets the access, through the same flow (without paying).
- **7.7.1** A gift link is the novel's connect page with the gift's code: `{connect.page}?action=unlock&novel=<public novel address>&gift=<code>`. The code SHOULD be long and random, like a personal link's secret (6.4). An app given a gift link fetches the novel named by `novel` and SHOULD check that the link, without its query, is that novel's `connect.page` before showing it as a gift. It then adds its own `client_id`, `return_to`, `state` and PKCE values and continues from step 1; step 6 answers `{ "private" }` (joined to the reader's copy if the app sends one, 7.4). Opened in a browser without an app, the host MAY show the personal link as in 7.5.
  *Why check?* A lookalike page could otherwise pose as a gift for a popular novel and ask for a password or a card.
- **7.8 The token request.** Step 5's body is an HTML form (`Content-Type: application/x-www-form-urlencoded`), as in OAuth ([RFC 6749 §4.1.3](https://www.rfc-editor.org/rfc/rfc6749#section-4.1.3)), which web apps can send without a pre-flight request. Apps SHOULD send this form. Hosts MUST accept it, and SHOULD also accept the same fields as JSON (`application/json`), which some apps send. The answer is always JSON.
- **7.9 Sign-in tokens.** Apps send the `signin` token as `Authorization: Bearer <token>`, and only to addresses on the host that gave it (such as its comments `api`). There are no refresh tokens in 1.0: when the token expires or a request answers `401`, the app runs `action=signin` again. Hosts choose how long the token lasts and say so in `expires_in` (seconds). Because signing in again means a trip through the browser, hosts SHOULD make it last days or weeks rather than an hour (the reference host uses 30 days).
- **7.10 Errors.** `error=cancelled` means the reader chose not to go on: pressed Cancel, or said no on the consent screen. `error=failed` means the host can't complete the request and the reader can't fix it on the page: the novel, entry, offer or gift is no longer available, or payments are down. A declined payment SHOULD stay on the host's page so the reader can try again or pay another way; the host returns `failed` only when it gives up. If `client_id` can't be loaded or doesn't list `return_to`, the host MUST NOT redirect at all: it shows the reader an error page, because that address can't be trusted.
- **7.11 Unlocking one entry.** `action=unlock&entry=<id>` asks for one entry: the host shows every way to get it (§3), including a `wait` offer that covers it. `offer=<id>` alone asks for that offer. Apps MAY send both to go straight to one route for that entry, and hosts SHOULD accept that; it's how an app asks for a free-after-waiting unlock directly (`offer` is the wait offer, `entry` the chapter to open). A `wait` offer without `entry` names nothing to open, so hosts then ask the reader which chapter.
- **7.12 The page to manage payments.** `connect.manage` is a page on the author's host where readers see, change and cancel what they pay for (§13). It MUST be on the same host as `connect.page`. Apps open it in the system browser, without adding anything to the address: readers sign in there.

---

## 8. What happens when…

**What you own.** A reader **owns** an entry they bought outright: on its own, in a bundle, as the whole book, or as a gift. Entries available through a subscription, pass or wait offer are **borrowed**: available while it lasts.

| Situation | What happens |
|---|---|
| Price goes up or down | Owners keep access. New price for new buyers. |
| An owned chapter is edited | Owners get the new version free. |
| A locked chapter reaches `free_on` | It becomes free for everyone once the host republishes it ([core 3.5.5](1-core.md#35-release-times-and-early-access)). No refunds: early access was what was bought. |
| Subscription or pass ends | Borrowed entries leave the private copy (unless they've turned free). Owned entries stay. |
| An owned chapter is deleted | The host SHOULD keep it in owners' private copies (marked `removed`, 6.9), or refund them. |
| Refund or chargeback | That purchase's entries leave the private copy. |
| Novel moves host | Purchase records SHOULD move too, and old personal links SHOULD redirect (301) to the new ones. |
| Author takes the novel down, or the host shuts down | Apps MUST keep owned chapters the reader already downloaded readable offline. |
| An entry leaves the private copy while the host is still running | Apps remove their offline copy of it, unless the reader owns it. |
| Personal link leaks | §9. |

*Why:* readers pay more freely when they know a purchase can't vanish.

---

## 9. Leaks and tracing

Piracy can't be fully stopped. The model: **old chapters spread freely** as marketing, and **money comes from early access** tied to personal links.

- **9.1 Revocation.** If a personal link leaks (for example, hundreds of devices fetching it), the host stops answering it with **`401`, `403` or `410`**. Apps then say plainly "Your access link stopped working", offer **Restore** (7.6), and use the public copy meanwhile. A `404` is treated as a temporary problem ([core 12.3.3](1-core.md#123-checking-for-updates)).
- **9.2 Tracing marks.** A host MAY make each reader's copy of a locked chapter very slightly different, so a leaked copy can be traced to its personal link. The text rule ([text 2.4](2-text.md#2-files)) keeps the marks intact. Guidance:
  - Use differences that survive copy-paste and retyping: equivalent wording, punctuation choices (`—` vs `–`), contractions (`do not` / `don't`), optional commas. Choose them from a secret plus the personal link's secret part, and record the choices.
  - Don't rely only on invisible characters: they're easy to strip and confuse screen readers.
  - Never change meaning.

---

## 10. Coins and a shared wallet (later)

Coins need a **wallet**: readers prepay into a balance and spend it across authors. Holding readers' money may bring financial regulation (for example RBI rules on prepaid payment instruments in India), so running a wallet waits for legal advice.

The format already supports coins (§4.2). A wallet is simply another way to pay on the author's connect page. The account provider file reserves a `wallet` field for later. Novel files never need to change.

---

## 11. Fees and transparency

- **11.1** The connect page MUST show the total before the reader pays.
- **11.2** It SHOULD show how much reaches the author ("₹8.50 of ₹10 goes to Tamsin").
- **11.3** Platforms SHOULD publish their fee in one place, in plain words.

---

## 12. Sharing revenue

Splitting money between co-authors, a translator and the original author, or a narrator is set up in the host's payment service (split payments support several recipients). `authors[].role` shows readers who did what. Official translations SHOULD have an agreement between author and translator; the format records the relationship, not the contract.

---

## 13. Seeing, changing and cancelling what you pay for

```json
"connect": { "page": "https://saltlantern.example/unlock", "token": "…", "manage": "https://saltlantern.example/account" }
```

- **13.1** A host that sells anything that **charges again by itself** MUST have a `connect.manage` page. It shows what the reader pays for, how much, and when the next payment is taken, and lets them cancel.
- **13.2** Cancelling MUST take no more steps than subscribing did, and MUST NOT need an email, a phone call or a reason.
- **13.3** After cancelling, access lasts until the time already paid for (`until`), and `renews` becomes `null`.
- **13.4** If a payment fails, the host tells the reader, and MAY leave access open for a few days while they fix it. It MUST NOT charge for that time later without saying so.
- **13.5** Before a price goes up for people who already pay, the host MUST tell them, with enough time to cancel first.
- **13.6** Apps that show a subscription SHOULD show a "Manage or cancel" button that opens `connect.manage`. Without `manage`, the button opens `connect.page`.
- **13.7** A subscription that just ends after its period needs none of this. The host says so before the reader pays ("One month, doesn't renew").

*Why this is in the standard:* readers subscribe to unknown authors more easily when they know they can leave. Many countries also have laws about cancelling; this doesn't replace them.
