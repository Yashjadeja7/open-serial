# Open Serial *(working name)*

**An open standard for web novels.** Authors own their novel page and get paid directly. Readers follow novels from any app. Nobody is locked in.

> **Website and live demo:** https://yashjadeja7.github.io/open-serial/ · **Reader app:** [open-serial-reader](https://github.com/Yashjadeja7/open-serial-reader) ([live](https://serial-reader-woad.vercel.app/)) · **Author app:** [open-serial-author](https://github.com/Yashjadeja7/open-serial-author) ([live](https://writing-desk-iota.vercel.app/))
>
> Status: **1.0 release candidate.** Complete, tested, and proven with two real apps.

## Why this exists

This project is my way of giving back to the web novel community.

Web novels are where I had my greatest adventures, where I found my calling, and the medium that has brought me the most joy. I want their future to be open and solid: a thriving ecosystem, not something locked inside a few apps until it fades away.

The goal is simple:
- **Anyone can create** and find readers easily.
- **Creators earn fairly**, in the best way possible, without predatory contracts.
- **The stories outlast us.** The adventures we all love should never disappear because a platform shut down.

It all comes from a place of love, and nothing else.

## How creators earn

**Readers pay authors directly, and the author sets the prices.** A reader taps a locked chapter in any reader app, sees every way to get it, and pays once on the **author's own checkout page** (run by the author's host). The chapter then unlocks in whatever app they use. Reader apps never hold money and never take a cut of other people's sales.

| Way to earn | In one line |
|---|---|
| Early access | New chapters for paying readers first, free for everyone later |
| Subscription, with tiers | Monthly: read all early chapters; higher tiers read further ahead and get audio |
| One chapter at a time | In money or in coins |
| Day pass · free after waiting | Binge for a day · one free early chapter every 23 hours |
| Bundles · whole book | A volume at a discount · everything, including future chapters |
| Tips · paid narration · gifts · sales | Pay what you want · audiobooks · buy for a friend · prices on sale until a date |
| Membership across all your novels | One subscription for everything you write |
| Your own links | Support pages, merchandise, print books |

Money goes **reader → payment service → author**, minus a fee the checkout page must show. **Built today:** every route in the format, the author app sets prices, the reader app shows every option, and a [reference author host](host/README.md) runs the checkout page, personal links and comments on the author's own domain (test payments). **Next:** a finished payment adapter, so that host pays authors real money. Full explanation: **[How money works](docs/earning.md)**.

## How readers find stories

No single company decides who gets seen. Discovery works in [five layers](spec/8-discovery.md):

1. **Catalogs:** signed lists of novels anyone can publish (communities, publishers, curators). Readers add them to their app like an app-store repository and search them on the device, even offline. A **club** is one anyone can start in a minute and share with a six-digit code, a link or a QR code.
2. **Directories:** search services over everything, with standard lists in every app: **new, recently updated, popular, rising, completed, free, and every genre**.
3. **Announcements:** authors announce a novel once and directories share it with each other.
4. **Social:** share links, reading lists, following authors, series, reviews, popularity totals.
5. **Web search:** every novel has a normal web page that search engines find.

Questions? See the **[FAQ](docs/faq.md)**.

## The problem

Most web novels live inside closed apps. The app keeps a large share of the money (up to ~70%), often takes broad rights to the book, and holds authors and readers in place.

## The idea

Podcasts are the model: anyone can host a show, any app can follow it, and you can switch apps without losing anything. Open Serial is a **new format for serialized writing** that works the same way.

- **Authors own their page and their rights**, can move whenever they like, and take their readers with them.
- **Readers follow novels from any app**, keep one Library across all of them, share chapters with anyone, and can export everything at any time.
- **Creators choose how to earn:** single chapters (money or coins), early-access subscriptions with tiers, passes, free-after-waiting, bundles, whole books, tips, paid narration, gifts and sales, in any combination. Money goes straight to the author, minus a small, visible fee.
- **Private and fair:** pen names welcome, no tracking, no DRM; a reference tool traces leaked paid chapters instead.
- **Built to last:** signatures, key pinning and opt-in permanent copies (mirrors, peer to peer) keep writing alive even if a website disappears.

## What's in this repo

| Folder | Inside |
|---|---|
| [`spec/`](spec/README.md) | **The standard:** core, chapter text, readers, community, monetization, permanence, identity and rights, discovery, scenarios, edge cases, terms |
| [`docs/`](docs/) | [How money works](docs/earning.md), the [FAQ](docs/faq.md), [how the two apps connect](docs/connected-apps.md), and guides for [app makers](docs/app-makers.md) and [authors](docs/authors.md) |
| [`site/`](site/) | The website and its live demo novels (built with the author app) |
| [`schema/`](schema/) | Machine-checkable rules for every file type |
| [`examples/`](examples/) | A complete example novel, an author with three novels, a Library, a reading list, an account provider, a reader app's client info |
| [`tools/`](tools/) | Reference code: text parser, offers, sharing, Library merge, e-book (EPUB) builder, rule checker, validator, signing tool |
| [`tests/`](tests/) | 564 automated tests (including the author host's, the account provider's and the club service's), plus language-neutral test vectors |
| [`host/`](host/README.md) | The reference author host: checkout pages, personal links, comments and an author API on the author's own domain; runs on any Node server, Docker, Vercel or Netlify (88 tests) |
| [`provider/`](provider/README.md) | The reference account provider: one sign-in for reader apps, Library sync between devices, reviews and popularity totals; runs on any Node server, Docker, Vercel or Netlify |
| [`clubs/`](clubs/README.md) | The club service: anyone starts a shared list of stories, others join with a six-digit code, a link or a QR code; its main club is the list behind Discover |
| [`interop/`](interop/README.md) | End-to-end tests: the author app publishes, the reader app reads, in code (38 scenarios) and in a real browser, including buying, commenting, syncing and clubs through the reference servers |

## Try it

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm test                               # run all tests
node tools/validate.js examples        # check the example files
npm run host -- --config host.config.json   # run an author host (see host/README.md)
OPENSERIAL_ISSUER=http://localhost:7200 OPENSERIAL_DEV_LOCALHOST=1 npm run provider   # run an account provider (see provider/README.md)
npm run clubs                          # run a club service (see clubs/README.md)
```

## Roadmap

1. **Spec**: 1.0 release candidate ← *done*
2. **Reader app and author app** (separate repos, built and tested end to end) ← *done*; more real-world use, then 1.0 final
3. **Payments**: connect pages, personal links, comments and the author API in the [reference author host](host/README.md) ← *built, test mode*; next: a real payment adapter with split payments, and a dashboard in the author app
4. **Accounts**: sign-in, Library sync, reviews and popularity totals in the [reference account provider](provider/README.md) ← *built*; next: sign-in and sync in the reader app

Progress on all of this, across the three repos, is tracked in [docs/status.md](docs/status.md).

## Contributing

Ideas, problems and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Free and open: code under [Apache 2.0](LICENSE), spec and docs under [CC BY 4.0](LICENSE-SPEC). Anyone may implement the standard, with no permission or payment needed. Authors always keep the rights to their own novels. Details: [LICENSING.md](LICENSING.md).
