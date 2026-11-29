# Open Serial *(working name)*

**An open standard for web novels.** Authors own their novel page and get paid directly. Readers follow novels from any app. Nobody is locked in.

> **Website and live demo:** https://yashjadeja7.github.io/open-serial/ · **Reader app:** [open-serial-reader](https://github.com/Yashjadeja7/open-serial-reader) ([live](https://yashjadeja7.github.io/open-serial-reader/)) · **Author app:** [open-serial-author](https://github.com/Yashjadeja7/open-serial-author)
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
| [`spec/`](spec/README.md) | **The standard:** core, chapter text, readers, community, monetization, permanence, edge cases, terms |
| [`docs/`](docs/) | Guides for [app makers](docs/app-makers.md) and [authors](docs/authors.md) |
| [`site/`](site/) | The website and its live demo novels (built with the author app) |
| [`schema/`](schema/) | Machine-checkable rules for every file type |
| [`examples/`](examples/) | A complete example novel, an author with three novels, a Library, a reading list, an account provider, a reader app's client info |
| [`tools/`](tools/) | Reference code: text parser, offers, sharing, Library merge, rule checker, validator, signing tool |
| [`tests/`](tests/) | 357 automated tests, plus language-neutral test vectors |
| [`interop/`](interop/README.md) | End-to-end tests: the author app publishes, the reader app reads, in code and in a real browser |

## Try it

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm test                               # run all tests
node tools/validate.js examples        # check the example files
```

## Roadmap

1. **Spec**: 1.0 release candidate ← *done*
2. **Reader app and author app** (separate repos, built and tested end to end) ← *done*; more real-world use, then 1.0 final
3. **Payments**: connect pages, author dashboard, split payments

## Contributing

Ideas, problems and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Free and open: code under [Apache 2.0](LICENSE), spec and docs under [CC BY 4.0](LICENSE-SPEC). Anyone may implement the standard, with no permission or payment needed. Authors always keep the rights to their own novels. Details: [LICENSING.md](LICENSING.md).
