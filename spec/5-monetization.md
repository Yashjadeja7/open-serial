# 5. Buying and supporting

How a locked chapter is offered, paid for and opened. Four things hold everywhere:

- **The author's host takes the money.** Reader apps never touch it and never decide what's locked. They show what the novel file says, and open the author's page to pay.
- **What you buy, you keep** (§8).
- **Fees are visible** (§11).
- **No forced business model.** Free, paid, or any mix.

An app that only reads free chapters needs none of this, except to show locked ones as locked.

---

## 2. Every way to earn

| Route | In the novel file | Example |
|---|---|---|
| **One chapter** | A locked entry's own `price` | "Chapter 4: ₹10" |
| **Subscription** | Offer `type: "subscription"` with a `period`; levels with `tier` | "All advance chapters, ₹99/month" |
| **Time pass** | `type: "pass"` with a `duration` | "Day pass: ₹19" |
| **Free after waiting** | `type: "wait"` with an `interval` | "One advance chapter free every 23 hours" |
| **Bundle** | `type: "bundle"` for a `volume` or a list of `entries` | "All of Part One: ₹30" |
| **Whole book** | `type: "book"`: everything, also future chapters | "The whole story: ₹299" |
| **Tip** | `type: "tip"`: unlocks nothing | "Buy the author a tea" |
| **Membership** for all of an author's novels | Offers in `author.json` (§2.4) | "All my novels, ₹299/month" |

And on top of those: `flexible: true` (pay what you want, the price is the minimum), `giftable: true` (can be bought for someone else), `includes: ["text", "audio"]` (with narration), `was` and `until` on a price (a sale), `free_on` on an entry (early access that ends). Memberships, shops and print books elsewhere are plain [`links`](1-core.md#9-links).

```json
"connect": { "page": "https://saltlantern.example/unlock", "token": "https://saltlantern.example/unlock/token",
             "manage": "https://saltlantern.example/account" },
"offers": [
  { "id": "privilege", "type": "subscription", "tier": 1, "title": "Privilege", "period": "month", "giftable": true,
    "price": [ { "amount": 9900, "currency": "INR" }, { "amount": 299, "currency": "USD" } ] },
  { "id": "wait-free", "type": "wait", "title": "Free every 23 hours", "interval": "PT23H" },
  { "id": "part-one-bundle", "type": "bundle", "title": "All of Part One", "volume": "part-one",
    "price": [ { "amount": 2400, "currency": "INR", "was": 3000, "until": "2026-12-31T23:59:59+05:30" } ] }
]
```

([All kinds of offers in one example](../examples/the-salt-lantern/novel.json).)

### 2.1 Offer rules

- **2.1.1** Offer ids are unique. Every offer except `wait` has a `price`.
- **2.1.2** `period` is `week`, `month` or `year`. `duration` and `interval` are ISO 8601 durations: `P1D` = 1 day, `PT23H` = 23 hours.
- **2.1.3** **Scope.** `entries` or `volume` limit an offer to those entries. With neither, it covers the **whole novel, including future entries**. Bundles MUST have one.
- **2.1.3a** A `volume` covers entries added to it later too. To sell a fixed set, list the `entries`.
- **2.1.4** **Tiers.** A locked entry's `tier` (1 if missing) is the lowest subscription or pass tier that opens it. An offer without a `tier` covers every tier.
- **2.1.5** `includes` lists what an offer opens: `text` (default), `audio`, or both. An entry's own `price` buys its text only.
- **2.1.6** Apps ignore offers whose `type` or `period` they don't know.
- **2.1.7 Free after waiting.** A `wait` offer opens one locked entry for a reader, who then waits `interval` before the next (`reader.wait_until`, §5). Entries opened this way are borrowed (§8). Hosts SHOULD tie this to an account: otherwise a reader opens everything by asking again as somebody new.

### 2.2 Ads

Apps MUST NOT put ads inside or between the paragraphs of a chapter.

### 2.3 Every locked entry must be obtainable

A locked entry MUST have its own `price`, be covered by at least one offer, or have a [`page`](1-core.md#31-fields) where it can be read (validator: `E_LOCKED_UNREACHABLE`).

With only a `page`, the text stays on the author's own website. Apps say "Read it on example.com" and open that page in the browser.
*Why:* a site that lives from its visitors can take part with nothing but its lists of chapters. Its readers follow the novel in their app and hear about new chapters.

### 2.4 Author-wide offers

`author.json` MAY have its own `connect` and `offers`. They cover **every novel that belongs to that profile** ([core 8.2](1-core.md#8-author-profiles-one-author-many-books)), so they can't be limited to entries or volumes, and one host has to serve all those novels.

- **2.4.1** Their ids SHOULD differ from the novels' own offer ids. If one is the same, the novel's own offer wins.

---

## 3. Combining routes

One locked chapter can usually be had in several ways. Apps SHOULD show all of them on the chapter:

> **Chapter 4 · The Drowned Bell**
> ₹10 · included in **Privilege** (₹99/month) · **Day pass** ₹19 · **free in 23 h** · in **All of Part One** · free for everyone on 3 Jan

A route is shown if its scope covers the entry and, for subscriptions and passes, its `tier` (if any) is at least the entry's. `free_on` is always shown, a tip never. Ready-made: [`unlockOptions(novel, entry)`](../tools/lib/offers.js). Test cases: [`tests/vectors/unlock-ways.json`](../tests/vectors/unlock-ways.json).

What a reader pays who already owns part of a bundle is up to the host, which says so on its own page.

---

## 4. Prices

- **4.1** `amount` is a whole number in the **smallest unit** of the `currency` (a three-letter [ISO 4217](https://www.iso.org/iso-4217-currency-codes.html) code): `1000` INR = ₹10.00, `25` USD = $0.25, `500` JPY = ¥500. *Why:* computers make rounding mistakes with decimals.
- **4.2** Apps ignore prices in a currency they don't know. (Coins of a shared wallet are a [draft](drafts.md#d5-coins).)
- **4.3** `region` (a two-letter country code) allows another price in one country. The same currency and region may appear only once.
- **4.4** `was` and `until` mark a sale: `amount` is the sale price, `was` the usual, higher one, `until` when it ends. After `until`, apps show `was`.
- **4.5** Amounts are what the reader pays, tax included. The page where they pay has the last word.
- **4.6** Apps show the reader's currency and country if there is such a price, then their currency, then the first price.
- **4.7** Card fees can eat up a very small payment. Hosts SHOULD offer bundles, passes or subscriptions next to single chapters, and MAY set a minimum.

---

## 5. Supporter levels

A reader's private copy MAY say how they stand with this author:

```json
"reader": { "level": 2, "label": "Lantern Bearer", "since": "…",
            "subscription": { "offer": "privilege", "until": "2026-12-28T00:00:00Z", "renews": null } }
```

The host decides how levels are earned and named. Apps show them to the reader and next to their comments. `wait_until` is when the reader can use the next free-after-waiting offer.

- **5.1** `subscription.offer` names one of this novel's own offers. A membership for all novels shows through `level` and `label`.
- **5.2 Does it renew?** `renews` is when the next payment is taken. `null` means it won't renew and access ends at `until`. If it's missing, apps say only "Paid until 28 December". *Why:* people need to know whether they'll be charged again.

---

## 6. Private copies

After a reader buys something, the author's host gives them a **private copy** at a secret address, like `https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json`. This address is the reader's **personal link**.

A private copy is an **overlay**: a small file that adds this reader's access on top of the public copy ([example](../examples/the-salt-lantern/private/novel.reader-copy.json)):

```json
{ "spec": "1.0", "kind": "novel", "self": "https://saltlantern.example/r/k7Qx…/novel.json",
  "public": "https://saltlantern.example/novel.json", "private": true,
  "reader": { "level": 2, "label": "Lantern Bearer" },
  "entries": [ { "id": "drowned-bell", "content": "004-the-drowned-bell.md", "owned": true },
               { "id": "salt-road", "content": "005-the-salt-road.md" } ] }
```

- **6.1** It lists the entries this reader can open beyond the public copy, and drafts for beta readers ([core 3.6](1-core.md#36-drafts-and-beta-readers)). An entry needs its `id` and `content`, a paid audio link if there is one, and:
  - **`owned: true` if the reader bought it outright.** Without it the entry is borrowed (§8). Hosts MUST mark owned entries: only they know, and apps treat the two very differently.
- **6.2** Apps take everything about the novel and its chapters from the **public** copy. From the private one they take only `reader` and `entries`, matched by id, and from those entries only what 6.1 names. (Drafts and removed entries aren't in the public copy, so those bring their own title and number.)
- **6.3 Hijack protection.** The private copy MUST be on the **same host as its public copy** (at a [shared address](1-core.md#131-hosting), in the same `@` folder). Apps MUST check that before trusting it, also when a reader pastes a personal link. Entries that aren't in the public copy are ignored, unless they are drafts or removed entries (6.9).
  *Why:* otherwise a fake personal link could point at a popular novel and replace its chapters.
- **6.4** The secret part of the address MUST be long and random: at least 128 bits, about 22 letters and digits. It works like a password.
- **6.5** One private address per reader per novel. New purchases add to it.
- **6.6** Locked text and paid audio MUST only be sent through a private address, after payment is confirmed. Hosts send private files with `Cache-Control: private, no-cache`.
- **6.7** Apps MUST NOT show, share or send a private address anywhere except the reader's own Library, export and (with permission) sync.
- **6.8** Private copies need a host with a server. Free novels stay plain files.
- **6.9 Owned entries the author removed.** A host keeps them in their owners' private copies, marked `"removed": true`, with their title, number and date, and with the pictures of their text. Apps show them only to that reader ("Removed by the author. You keep it because you bought it."), never as a new chapter. Public files never have `removed`.

*Why an overlay?* A new free chapter changes one public file, not thousands of private ones.

---

## 7. The connect flow

How a reader app sends a reader to the author's page to buy, sign in, restore access or redeem a gift, and gets the result back safely. It's the usual OAuth pattern (authorization code with PKCE, [RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)), so libraries for it exist in every language.

```
 Reader app                          Author's host                   Payment service
    │ 1. opens the connect page        │                                  │
    │ ────────────────────────────────►│ 2. shows which app is asking     │
    │                                  │ 3. reader signs in and/or pays ──►│
    │                                  │◄──────────── payment confirmed ───│
    │ 4. back to the app, with a code  │                                  │
    │◄──────────────────────────────── │                                  │
    │ 5. swaps the code (POST)         │                                  │
    │ ────────────────────────────────►│                                  │
    │ 6. { "private": … } or a token   │                                  │
    │◄──────────────────────────────── │                                  │
```

**Step 1.** The app opens the **system browser** (never a hidden web view) at:

```
{connect.page}?action=unlock|signin|restore|gift
              &novel=<public novel address>
              &entry=<id> and/or &offer=<id>      (for unlock and gift; 7.11)
              &gift=<code>                        (only in a gift link; 7.7)
              &client_id=<address of the app's client info>
              &return_to=<an address listed in that client info>
              &state=<random value>
              &code_challenge=<PKCE challenge>&code_challenge_method=S256
```

`client_id` is the address of a small file the app publishes ([schema](../schema/client.schema.json), [example](../examples/reader-app/client.json)) with its name and every `return_to` address it uses. So an app doesn't have to register with each author.

**Steps 2–3.** The host fetches that file, MUST show the app's name and where the reader will be sent back, and MUST get the reader's explicit OK for `restore` and `signin`. For `unlock` and `gift` it shows the price and fees (§11), and takes payment.

**Step 4.** It redirects to `return_to?state=…&code=…`, or `&error=cancelled|failed` (7.10).

**Step 5.** The app sends `POST {connect.token}` with `code`, `client_id`, `return_to`, `code_verifier` and, if it already has one, the reader's personal link as `private` (7.8).

**Step 6.** The host answers with JSON:
- `unlock` or `restore`: `{ "private": "<personal link>" }`
- `signin`: `{ "access_token": "…", "token_type": "Bearer", "expires_in": 2592000 }`, for comments and similar at this host (7.9)
- `gift`: `{ "gift_link": "<link>" }` for the buyer to send

Rules:

- **7.1** The app checks `state`. The host checks `code_verifier` against `code_challenge`, that `client_id` and `return_to` are exactly those of step 1, and that `return_to` is in the client info.
- **7.2** Codes work once and expire within 10 minutes.
- **7.3** A personal link is only ever returned in step 6, never in a redirect address (those end up in browser history and logs).
- **7.4** If step 5 has a valid personal link for this novel, the host adds the purchase to it.
- **7.5 Without an app** (buying on the author's website), the host MAY show the personal link with a Copy button and a warning to keep it private. Apps accept a pasted one after the check in 6.3.
- **7.6 Restore.** `action=restore` gives a signed-in reader their personal link again, after a new phone or a revoked link. For buyers who never signed in, hosts SHOULD offer recovery through the receipt, or a recovery code shown when they buy.
- **7.7 Gift links** work once: the first person to redeem one gets the access. The link is `{connect.page}?action=unlock&novel=<public novel address>&gift=<code>`, with a code as random as a personal link's (6.4).
- **7.7.1** An app given a gift link fetches the novel it names, and MUST check that the link, without its query, is that novel's `connect.page`. Then it adds its own values and goes on from step 1. *Why check?* A lookalike page could pose as a gift and ask for a card.
- **7.8** The body of step 5 is an HTML form (`application/x-www-form-urlencoded`), as in OAuth. The answer is always JSON.
- **7.9 Sign-in tokens.** Apps send them as `Authorization: Bearer <token>`, only to the host that gave them. There are no refresh tokens in 1.0: on `401` the app runs `signin` again. So hosts SHOULD let them last for days or weeks (the reference host: 30 days).
- **7.10 Errors.** `cancelled`: the reader chose not to go on. `failed`: the host can't do it (the chapter, offer or gift is gone, payments are down). A declined card stays on the host's page, where the reader can try again. If `client_id` can't be loaded or doesn't list `return_to`, the host MUST NOT redirect at all, and shows an error page.
- **7.11 Unlocking one entry.** `entry` alone asks for that entry: the host shows every way to get it. `offer` alone asks for that offer. Both go straight to one way for that entry, which is how an app uses a free-after-waiting offer.
- **7.12 Phone stores** have rules about buttons that lead to a payment outside the app. They differ by country and change often. Where they forbid it, an app MAY leave out prices and the button. It still says that the chapter is locked, and still opens personal links.

---

## 8. What happens when…

A reader **owns** an entry they bought outright: on its own, in a bundle, as the whole book, or as a gift. Entries that come with a subscription, a pass or a wait offer are **borrowed**: available while it lasts. The private copy says which is which (6.1).

| Situation | What happens |
|---|---|
| A reader buys an entry | Apps MUST save its text on the device at once, or as soon as there is a connection. *Why:* a copy the reader never downloaded can't survive the host. |
| The price changes | Owners keep access. New price for new buyers. |
| An owned chapter is edited | Owners get the new version free. |
| A locked chapter reaches `free_on` | Free for everyone once the host republishes it ([core 3.5.5](1-core.md#35-release-times-and-early-access)). No refunds: early access was what was bought. |
| A subscription or pass ends | Borrowed entries leave the private copy, and apps remove their saved text. Owned entries stay. |
| An owned chapter is deleted | The host SHOULD keep it for its owners (6.9), or refund them. |
| Refund or chargeback | The entries leave the private copy, and the host lists their ids in `reader.refunded`. Apps remove their saved text. |
| An owned entry is missing without being in `refunded` | Apps keep the saved text. |
| The novel moves | Purchase records SHOULD move too, and old personal links redirect (301) to the new ones. |
| The author takes the novel down, or the host shuts down | Apps MUST keep owned chapters readable. |

*Be honest about "keep".* It means: as long as the reader has a device or a backup with the text on it. No standard can make a closed shop hand out files. So hosts and apps MUST NOT promise "forever".

---

## 9. Leaks and tracing

Copying can't be stopped. The idea is: old chapters spread freely and bring readers, and money comes from being early.

- **9.1 Revoking.** If a personal link leaks (hundreds of devices fetch it), the host stops answering it with **`401`, `403` or `410`**. Apps then say "Your access link stopped working", offer **Restore** (7.6), and use the public copy meanwhile. A `404` is a temporary problem ([core 12.3.3](1-core.md#123-checking-for-updates)).
- **9.2 Tracing marks.** A host MAY make each reader's copy of a locked chapter very slightly different (a dash, a contraction, an optional comma), so a leaked copy leads back to its personal link. The [text rules](2-text.md#2-files) keep such marks intact.
  - The host MUST tell the reader before they pay ("Your copy carries marks that lead back to your purchase"), and MUST NOT change the meaning.
  - A mark shows which copy leaked, not who leaked it. Accounts get hacked.

---

## 11. Fees

- **11.1** The connect page MUST show the total before the reader pays.
- **11.2** It SHOULD show how much reaches the author ("₹8.50 of ₹10 goes to Tamsin").
- **11.3** Splitting money between co-authors, translators and narrators is set up with the payment service, not here. `authors[].role` says who did what.

---

## 13. Seeing, changing and cancelling what you pay for

- **13.1** A host that sells anything that **charges again by itself** MUST have a page at `connect.manage`, on the same host as `connect.page`. It shows what the reader pays for, how much, and when the next payment is taken, and lets them cancel.
- **13.2** Cancelling MUST take no more steps than subscribing did, and MUST NOT need an email, a phone call or a reason.
- **13.3** After cancelling, access lasts until the time already paid for, and `renews` becomes `null`.
- **13.4** If a payment fails, the host tells the reader, and MAY leave access open for a few days. It MUST NOT charge for that time later without saying so.
- **13.5** Before a price goes up for people who already pay, the host MUST tell them, early enough to cancel first.
- **13.6** Apps that show a subscription SHOULD show a "Manage or cancel" button that opens `connect.manage` in the system browser, or `connect.page` if there is none.

*Why this is in the standard:* readers pay unknown authors more easily when they know they can leave. Many countries have laws about this too; these rules don't replace them.
