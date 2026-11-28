# Open Serial *(working name)*

**An open standard for web novels.** Authors own their novel page. Readers follow novels from any app. Nobody is locked in.

> Status: **draft v0.1**. Expect changes.

## The problem

Today most web novels live inside closed apps. The app keeps a large share of the money (up to ~70%), often takes broad rights to the book, and holds both authors and readers in place: an author can't take their readers elsewhere, and a reader can't take their library elsewhere.

## The idea

Podcasts are the model. Anyone can host a podcast, any podcast app can follow it, and you can switch apps without losing your shows. Open Serial is a **new format made just for serialized fiction** that works the same way:

- **Every author has their own novel page:** one link, styled the way they want.
- **Readers follow novels from any reader app.** Everything they follow sits in one Library.
- **No lock-in.** Authors can move hosts and keep their readers. Readers can export their Library at any time.
- **Authors keep all rights** and can leave at any time. Platforms built on the standard take a small, clearly stated cut.
- **What works on today's apps stays:** paid early-access ("privilege") chapters, coins and reader levels, on fair terms.

## The three layers

| Layer | What it covers | Where |
|---|---|---|
| **1. Standard** | The data only: chapter text, chapter details, optional extras | [`spec/v0.1.md`](spec/v0.1.md) |
| **2. Reader app** | Presentation: fonts, themes, dark mode, offline reading, read-aloud, music | Later sessions |
| **3. UX rules** | How it should feel to normal readers (for example, a big Follow button, and never showing words like "feed") | Guidance in the spec, built into the app later |

## What's in this repo

```
spec/v0.1.md                  The spec: rules, the reason for each one, and open questions
schema/                       Machine-checkable rules (JSON Schema) for each file type
examples/the-salt-lantern/    A complete example novel: 4 chapters, 1 locked, with extras
```

## Roadmap

1. **Spec v0.1** ← *we are here*
2. **Working demo:** an author page that publishes a novel, plus a reader web app with Follow, Library and read-aloud
3. **Payments:** locked-chapter keys, an author dashboard, and split payments that send money straight to the author

## License

See [LICENSE.md](LICENSE.md). In short: spec and examples are CC BY 4.0, code will be MIT, and authors always keep the rights to their own novels.
