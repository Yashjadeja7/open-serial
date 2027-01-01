# End-to-end tests: author app → reader app → spec

These tests check that **two independent apps agree about the standard**:

- the [author app](https://github.com/Yashjadeja7/open-serial-author) writes and publishes a novel;
- the [reader app](https://github.com/Yashjadeja7/open-serial-reader) follows and reads it;
- the spec's own validator checks every file in between.

If the two apps disagree, either one of them has a bug or the spec is unclear. Either way, the test finds it.

## Two layers

| Layer | What it does | Run |
|---|---|---|
| **Scenarios** (`tests/`) | Drives the real author app's publishing code and the real reader app's reading code, with time travel (schedules, free-on dates). Fast enough for hundreds of random steps. | `npm test` |
| **Browser** (`ui/`) | A script clicks through both apps' real screens in Microsoft Edge (or Chrome, or any Chromium), exactly like a person would; `whole-loop` adds the reference author host and account provider. | `npm run test:ui` |

### Scenarios covered

| File | What happens |
|---|---|
| `journey.test.mjs` | One novel's whole life: first publish and verification, republishing with no changes, new chapter, small and story-changing edits, scheduled chapter, early access with every way to pay (subscription, pass, wait, bundle, whole book, coins), free-on date, deletion, hostile text, Library export/import, share links, host outages (503, 410), tampering, permanent copies |
| `long-novel.test.mjs` | 260 then 320 chapters: archives, old archives never change, "read through" progress |
| `authors.test.mjs` | One author with three novels on two domains, an Arabic right-to-left novel, an official translation, an author without a seal |
| `scheduled-cli.test.mjs` | The author app's "publish what's due" command, run as a timer would |
| `random-life.test.mjs` | Random author actions (add, edit, delete, schedule, lock, news) over simulated weeks. After **every** publish, the reader must see exactly what the author intended, the validator must find no errors, and the signature must check out. `E2E_SEEDS=12 E2E_STEPS=60 npm test` for a long run (about 720 publishes). |
| `ui/two-apps.test.mjs` | In a real browser: author sets up a profile and seal, writes and publishes; reader opens the author's page, follows, reads, gets new chapters, sees "Revised", early access with a price, scheduled chapters stay hidden, side stories and news, deletion, hostile text shown safely, Library export/import, no page errors |
| `ui/whole-loop.test.mjs` | In a real browser, both apps and both reference servers (`host/`, `provider/`) running on this computer: the author publishes a novel with a paid early-access chapter and gives it a host; the reader buys the chapter on the host's connect pages with its test card and comes back to it unlocked; signs in on the author's site from the app and posts a comment; signs up at the account provider and syncs the Library; a second browser signs in to the same account, gets the same Library and reads the bought chapter |
| `ui/clubs.test.mjs` | In a real browser, with the club service (`clubs/`): one reader starts a club, another joins with its link, an author publishes a novel into it and into Discover, a copy of that novel waits and is turned away, the owner runs the club from a second device and closes it |
| `ui/bridge.test.mjs` | In a real browser, with the bridge (`bridge/`) and a pretend Mastodon: an author switches it on, somebody follows, the next chapter arrives, and all of it goes when it's switched off |

## Run them

The three repos must sit side by side:

```
Downloads/
  Web novel/            (this spec repo; its folder name doesn't matter)
  open-serial-author/
  open-serial-reader/
```

Or point at them with `AUTHOR_APP=…` and `READER_APP=…`.

```
cd interop
npm install            # only for the browser layer (playwright-core; uses your installed Edge)
npm test               # scenarios
npm run test:ui        # browser (E2E_HEADED=1 to watch it, E2E_BROWSER=chrome to use Chrome)
```

On a computer with no Edge or Chrome, `E2E_BROWSER_PATH=/path/to/chromium npm run test:ui` uses any Chromium build. `whole-loop` starts every server it needs itself (the writing desk, `host/server.mjs`, `provider/server.mjs` and the reader app's `server/dev-server.js`) on free ports, and stops them at the end.

## Developer helpers

`dev/explore-author.mjs` and `dev/explore-reader.mjs` print what is on each app's screens (for writing new browser tests): `node dev/explore-reader.mjs "click:Open a link"`.
