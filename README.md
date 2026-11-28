# Open Serial *(working name)*

**An open standard for web novels.** Authors own their novel page and get paid directly. Readers follow novels from any app. Nobody is locked in.

> Status: **1.0 release candidate.** Complete and tested; becomes final once a real reader app and author host are built on it.

## The problem

Most web novels live inside closed apps. The app keeps a large share of the money (up to ~70%), often takes broad rights to the book, and holds authors and readers in place.

## The idea

Podcasts are the model: anyone can host a show, any app can follow it, and you can switch apps without losing anything. Open Serial is a **new format for serialized writing** that works the same way.

- **Authors own their page and their rights**, can move whenever they like, and take their readers with them.
- **Readers follow novels from any app**, keep one Library across all of them, share chapters with anyone, and can export everything at any time.
- **Creators choose how to earn:** single chapters (money or coins), early-access subscriptions with tiers, passes, free-after-waiting, bundles, whole books, tips, paid narration, gifts and sales, in any combination. Money goes straight to the author, minus a small, visible fee.
- **Built to last:** signatures, key pinning and opt-in permanent copies (mirrors, peer to peer) keep writing alive even if a website disappears.

## What's in this repo

| Folder | Inside |
|---|---|
| [`spec/`](spec/README.md) | **The standard:** core, chapter text, readers, community, monetization, permanence, edge cases, terms |
| [`docs/`](docs/) | Guides for [app makers](docs/app-makers.md) and [authors](docs/authors.md) |
| [`schema/`](schema/) | Machine-checkable rules for every file type |
| [`examples/`](examples/) | A complete example novel, an author with three novels, a Library, a reading list, an account provider, a reader app's client info |
| [`tools/`](tools/) | Reference code: text parser, offers, sharing, Library merge, rule checker, validator, signing tool |
| [`tests/`](tests/) | 318 automated tests, plus language-neutral test vectors |

## Try it

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm test                               # run all tests
node tools/validate.js examples        # check the example files
```

## Roadmap

1. **Spec**: 1.0 release candidate ← *we are here*
2. **Reader app and author host** (separate repos): prove the spec in real use, then mark it 1.0 final
3. **Payments**: connect pages, author dashboard, split payments

## License

See [LICENSE.md](LICENSE.md): spec and docs CC BY 4.0, code MIT. Authors always keep the rights to their own novels.
