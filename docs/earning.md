# How money works

How authors earn with Open Serial, where readers pay, who does what, and what's built today. Plain words first; the technical details are at the end.

---

## The short version

- **Readers pay authors directly.** The money goes from the reader, through a payment service, to the author, minus a small fee everyone can see.
- **The author sets the prices** (in their novel's file, using their author tool).
- **Readers pay on the author's own checkout page** (run by the author's host). They never pay inside a reader app, and reader apps never hold money.
- **After paying, the chapter simply unlocks in whatever app the reader uses**, and stays theirs if they switch apps.
- Authors can combine **every popular way of earning**: early access, subscriptions with tiers, single chapters, passes, free-after-waiting, bundles, whole books, tips, paid audio, gifts and sales.

---

## Who does what

| Who | Their job | Do they touch money? |
|---|---|---|
| **Author** | Writes, sets prices and offers in their author tool | Receives it |
| **Host with payments** | Runs the checkout page; uses a payment service; gives buyers their access | Passes it on (takes its stated fee) |
| **Payment service** | Takes the card or bank payment and splits it: author's share to the author, fee to the host | Yes, it's regulated to |
| **Reader app** | Shows the prices and options; opens the checkout page; shows unlocked chapters | **Never** |
| **Reader** | Chooses how to pay, pays once, reads anywhere | Pays |

A **host with payments** is a service that does the selling for an author: like a platform, except the author keeps all rights, sets the prices, sees the fee, and can leave at any time with their readers. One company can be a host *and* make a reader app, but the two jobs stay separate.

---

## What a reader actually sees

Asha is reading *The Salt Lantern* in her reader app. Chapter 4 is early access.

1. She taps chapter 4. The app shows: **"₹10 · included in Privilege (₹99/month) · day pass ₹19 · free in 23 hours · in All of Part One (₹24, on sale) · free for everyone on 3 January."**
2. She taps **Privilege**. Her phone's browser opens the **author's checkout page**, which shows the price, the fee, and how much reaches the author.
3. She pays with a card or bank transfer and is sent back to her app.
4. Chapter 4 opens. Next Sunday, chapter 5 is already unlocked for her, because her subscription covers it.
5. She gets a new phone. She signs in on the checkout page (**Restore**), and everything she unlocked is back.
6. She stops subscribing, with **Manage or cancel** next to the subscription. Chapters she **bought** stay hers forever; chapters she only **borrowed** through the subscription lock again, unless they've turned free by then.

She never typed card details into a reader app, and she can switch apps tomorrow without losing anything.

---

## Every way an author can earn

| Way | What readers do | Good for |
|---|---|---|
| **Early access** | Pay to read new chapters before they become free | The main income for most web novels |
| **Subscription** (with tiers) | Pay monthly to read all early chapters; a higher tier reads further ahead and gets audio | Steady monthly income |
| **Single chapter** | Pay for one chapter | Readers who want just the next chapter |
| **Day pass** | Pay once to read everything early for a day | Binge readers |
| **Free after waiting** | Unlock one early chapter free every 23 hours | Bringing in readers who can't pay |
| **Bundle** | Buy a whole arc or volume at a discount | Fans who want a lot at once |
| **Whole book** | Buy everything, including future chapters | Finished novels; superfans |
| **Tip / pay what you want** | Give any amount | Thanks after a great chapter |
| **Paid narration** | Pay for the audiobook version | Listeners |
| **Gifts** | Buy any of these for someone else | Fans spreading the word |
| **Sales** | A lower price until a date | Holidays, launches |
| **Becomes free later** | Early chapters turn free on a set date | Keeps old chapters as marketing |
| **Membership across all your books** | One subscription covering every novel you write | Prolific authors |
| **Links** | Support pages, merchandise, print books | Income outside chapters |

Authors can mix any of these. One chapter can be unlockable many ways at once, and apps show them all.

---

## Where the money goes (an example)

A reader pays **₹100** for a bundle. With an example payment-service fee of about 2–3% and an example host fee of 10%:

| | Amount |
|---|---|
| Reader pays | ₹100 |
| Payment service (card or bank fee) | about ₹2–3 |
| Host fee (shown on the checkout page) | ₹10 |
| **Author receives** | **about ₹87–88** |

These numbers are only an example. Every host must show its own fee, and authors can compare hosts and move.

---

## How do I start earning? Three realistic paths

1. **Today, with no setup: free chapters plus support links.** Publish free with the author app, and add `support` and `shop` links (membership pages, donations, merchandise, print books). Many authors start this way to build readers.
2. **The easy way: use a host that sells for you.** Sign up with a hosting service that supports Open Serial payments. It runs the checkout, takes payments, gives buyers access and pays you. *No hosting service runs one yet; the reference host below is what such a service would run.*
3. **The do-it-yourself way: run your own payment host.** For technical authors or developers: the [reference author host](../host/README.md) runs the checkout page, gives buyers their personal links, and runs your comments, on your own domain. It runs on any Node server, in Docker, or on Vercel or Netlify. It takes **test payments only** until a real payment adapter (for a service that pays you directly) is finished and tested.

---

## Can a reader app sell chapters?

- **Not other people's chapters on its own terms.** Apps can't change prices, can't keep the money, and can't decide what's locked. That's what keeps authors in control and readers free to move.
- **But an app company can also be a host.** If authors choose that company as their host, its checkout page sells *their* novels, and readers in any app buy from it.
- **Mobile app stores:** apps sold through phone app stores must follow those stores' rules for digital purchases, which vary by country and change over time. Open Serial's design ("buy on the author's site, read in any app") matches how "reader" apps work in many stores, but app makers must check the current rules where they publish. Web apps aren't affected.

---

## How app makers, hosts and platforms can earn fairly

| Who | Fair ways to earn |
|---|---|
| **Hosts** | A clear, visible fee on each sale, or a monthly hosting plan |
| **Reader apps** | Premium features (themes, offline packs, extra voices, sync), a one-time price, or ads *around* the reading view (never inside chapters) |
| **Account providers** | Premium accounts (more sync, backups) |
| **Directories** | Clearly labelled sponsored listings, premium tools for authors |
| **Services** | Editing, covers, translation, narration, marketing for authors |

None of these needs rights to anyone's novel.

---

## Questions people ask about money

- **What about coins?** A prepaid balance that readers spend across authors would make very small prices possible. But whoever runs it holds readers' money, which may need a licence (in India, the rules for prepaid payment instruments). So it's only a [draft](../spec/drafts.md#d5-coins), and waits for legal advice.
- **Why not charge ₹2 per chapter?** Card and bank fees make tiny payments expensive or impossible. Bundles, day passes, or subscriptions solve it.
- **How do readers cancel?** On the author's own page, in no more steps than it took to subscribe, and without giving a reason. Apps show a button that opens it, and say when the next payment is due ([monetization §13](../spec/5-monetization.md#13-seeing-changing-and-cancelling-what-you-pay-for)).
- **Refunds and chargebacks?** The host handles them under its own policy and the law. A refunded chapter goes from the reader's app; nothing else changes.
- **Taxes and payouts?** The host and payment service handle payouts, and tax rules depend on the country (prices are tax-inclusive). Check with an accountant.
- **What if a host shuts down?** Readers keep the chapters they bought, because apps save them right after buying. The author moves to another host and takes their readers along.
- **Can someone just copy paid chapters?** Paid text is only ever sent to buyers, each copy can carry marks that lead back to one purchase (buyers are told before they pay), and leaked access can be switched off ([monetization §9](../spec/5-monetization.md#9-leaks-and-tracing)).

---

## What's built today

| Part | Status |
|---|---|
| Prices, offers and every earning route in the format | **Works** |
| Setting prices and offers | **Works**, on the writing desk |
| Showing every way to unlock a chapter | **Works**, in Serial Reader |
| Finding out who leaked a paid chapter | **Works**, as a tool for hosts |
| Checkout page, personal links, comments, sales figures | **Works with test cards**, on the example [author host](../host/README.md): every kind of offer, gifts, getting purchases back, refunds, fees |
| Taking real money and paying authors | **Not yet.** The connection to a payment service has to be finished and tested |
| A coin wallet for every author | **Not started.** It waits for legal advice |

---

## For developers: how it works technically

1. **Prices and offers** are in the novel file: `price` on locked entries; `offers` (subscription with `period` and `tier`, `pass`, `wait`, `bundle`, `book`, `tip`), plus `connect` with the host's two addresses ([monetization §2](../spec/5-monetization.md#2-every-way-to-earn)). Coins are `currency: "coins"` with the wallet's `issuer`.
2. **Every way to unlock a chapter:** `unlockOptions(novel, entry)` in [`tools/lib/offers.js`](../tools/lib/offers.js).
3. **Buying:** the app opens `connect.page` in the system browser (with `client_id`, `return_to`, `state` and a PKCE challenge). The host takes payment through a split-payment service, then redirects back with a one-time code. The app swaps the code at `connect.token` for the reader's **personal link** ([monetization §7](../spec/5-monetization.md#7-the-connect-flow)).
4. **Access:** the personal link is a **private copy**, a small file on the host listing the reader's unlocked chapters with their text links ([monetization §6](../spec/5-monetization.md#6-private-copies)). The host builds it from its purchase records, so subscriptions, passes and wait offers just change what it lists.
5. **Keeping it fair:** owned versus borrowed, refunds, edits and shutdowns ([monetization §8](../spec/5-monetization.md#8-what-happens-when)); leaks and revocation (§9); visible fees (§11); revenue splits (§12).
6. **A working host:** [`host/`](../host/README.md) does all of the above; its tests and [`interop/tests/host.test.mjs`](../interop/tests/host.test.mjs) show the whole path from the author app's publish to a reader opening a bought chapter.
