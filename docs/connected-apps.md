# How the reading app and the writing app work together

Serial Reader (for readers) and the Writing desk (for authors) are two separate apps. They have no shared server, no shared account and no private arrangement: everything between them goes through the Open Serial formats, so either one can be swapped for another app.

| | Serial Reader | Writing desk |
|---|---|---|
| Live | https://serial-reader-woad.vercel.app/ | https://writing-desk-iota.vercel.app/ |
| Code | [open-serial-reader](https://github.com/Yashjadeja7/open-serial-reader) | [open-serial-author](https://github.com/Yashjadeja7/open-serial-author) |
| Knows the other through | `authorApp` (and `authorApps`) in `config.json` | `readerAppUrl` in `config.json` |
| Set when hosting | `AUTHOR_APP_URL`, `AUTHOR_APPS` | `READER_APP_URL` |
| Both use | `CLUBS_URL`: the [club service](../clubs/README.md) | `CLUBS_URL`, the same one |
| Only the desk uses | | `BRIDGE_URL`: a [bridge to Mastodon](../bridge/README.md). None is set yet |

## The path of a chapter

1. **Written.** The author types in the Writing desk. The work stays on the author's device.
2. **Previewed (optional).** *Preview* opens Serial Reader in a new window and hands the novel over directly. Nothing is uploaded. ([publishing §10](../spec/9-publishing.md#10-previews-a-novel-in-a-reader-app-before-its-online))
3. **Published.** *Publish* makes a folder of files: `novel.json`, the chapters, the author's profile, the seal and a download copy.
4. **Uploaded.** The author puts the folder on their website, or points their own [author host](../host/README.md) at it. <!-- accounts:off -->This is the only step the desk does not do by itself.<!-- accounts:on With an account, the desk does this step by itself ([publishing](../spec/9-publishing.md)). -->
5. **Read.** Anyone with the link can follow the novel in Serial Reader. Followers see the next chapter by themselves: the app looks at `novel.json` again.
6. **Found.** With *Show it in Discover* on, the desk asks the main club to list the novel as soon as its files are online, and Discover shows it. The same page puts it in any other club by its code. ([clubs](../spec/8-discovery.md#10-clubs-lists-anyone-can-start-and-join))

**Does publishing put a novel in Discover?** Only if the author turns that switch on. People with the link can read the novel at once, listed or not.

## What passes between them

| What | From → to | How | Rules |
|---|---|---|---|
| Published novels | desk → any reader app | Files on the author's site | [core](../spec/1-core.md) |
| A private preview | desk → reader | `open-serial/preview-*` window messages carrying the download copy | [publishing §10](../spec/9-publishing.md#10-previews-a-novel-in-a-reader-app-before-its-online) |
| "Open in Serial Reader" | desk → reader | A link: `<reader app>#/open?link=<novel address>` | The reader opens it like any pasted link |
| Clubs | desk → club service → reader | The desk sends the novel's address, nothing else; the service reads the novel from the author's site; the reader fetches the club's catalog | [discovery §10](../spec/8-discovery.md#10-clubs-lists-anyone-can-start-and-join) |
| Following from Mastodon | desk → bridge → other servers | The switch is in the novel file. The desk sends the novel's address, nothing else; the bridge posts titles, teasers, covers and links | [draft D11](../spec/drafts.md#d11-following-from-mastodon) |
| "Start writing" | reader → desk | A link to `authorApp` | Only a link; nothing about the reader is sent |
| Locked chapters | desk → the author's host | The `private/` folder, never with the public files | [core 13.1.4](../spec/1-core.md#131-hosting) |
| Buying, comments, sales figures | reader ↔ host ↔ desk | The host's connect pages, comments and author API | [monetization](../spec/5-monetization.md), [community](../spec/4-community.md) |
| A reader's Library | reader ↔ the reader's account service | Library sync | [readers §7](../spec/3-readers.md#7-library-sync) |

Never passed: what a reader reads, follows or searches for (not to the desk, and not to the author), and an author's drafts, scheduled chapters, locked text or seal (not to a reader app).

## Where each thing is kept

| Thing | Kept | Moving it |
|---|---|---|
| A novel being written | The author's computer (`workspace/`), or the browser for the web version | *You → A copy of everything* downloads the desk as one ZIP and brings it back on another device. A novel already there is never overwritten |
| The author's seal | Apart from the work, and never in that ZIP | Its own backup file |
| A reader's Library, places, marks, stats | The reader's device | A saved Library file, or sync with an account service |
| The clubs a reader is in, and the owner key of one they started | The reader's device | Join again with the code. The owner copies their *owner link* (Club settings) to another device |
| Which clubs a novel should be in | With the novel on the desk, never published | In the desk's copy |
| A club and its list | The club service | Its catalog is an ordinary file any app can read |
| Published files | The author's website | Any website: `moved_to` and the seal keep readers with the author |

<!-- accounts:off -->Neither app needs an account. Readers can sign in to an account service of their choice, and the desk keeps its work on the author's device.<!-- accounts:on Neither app needs an account. Readers and authors can sign in to an account service of their choice; for an author it keeps the desk and puts the novel online. -->

## A preview, step by step

1. The desk opens `<reader app>#/preview` with `window.open`.
2. The reader sends `preview-ready` until it is answered.
3. The desk builds a fresh download copy (published chapters only) and sends it once as `preview-bundle`, to the reader app's own origin.
4. The reader checks it like any copy: hashes, and the seal if there is one. It opens at once if the desk is its `authorApp` or in `authorApps`, and asks first for any other desk.
5. It answers `preview-opened`, or `preview-failed` with a reason the desk shows. A banner stays until the reader presses *Stop previewing*. The novel joins the Library only if they follow it.

Code: `lib/reader-link.js` in the desk, `app/js/preview.js` in the reader. Neither page may send `Cross-Origin-Opener-Policy: same-origin`, which cuts the link between the windows.

## Nothing on the screens is placed by hand

Every section in both apps is filled when it is opened. If there is nothing to show, the section is left out.

| Section | Filled from |
|---|---|
| Reader: front page, Home rows, genres, Discover, First lines | The catalogs, directories and reading list in `config.json`. Opening lines come from the novels' own first chapters |
| Reader: a shelf per club, *Clubs* | The clubs this reader is in, asked again every hour |
| Reader: continue reading, new chapters, streak | The reader's Library and reading on this device |
| Desk: front page covers and page | The title typed there, and the example novels' own files |
| Desk: *Keep writing*, next step, schedule, words | The author's own chapters |
| Desk: *Get it found* | What each club answered, asked again by itself until the novel is in |
| Desk: example shelf | The folders in `examples/`. Add a folder and it appears |
| Demo novels, reading list and catalog | Built from the desk's examples and the whole books in `site/books/` (*Dracula*, *The Hound of the Baskervilles*) by `site/build-demo.mjs`, on every website release and once a day (`.github/workflows/pages.yml`), so scheduled chapters come out on their day |

## Checking the connection

`interop/` tests the pair: 38 scenarios in code, and three runs in a real browser where only the screens are used (`npm run test:ui`): write, publish, follow, new chapter, revise, lock, schedule, delete; then buy on the author's host, comment, sync, and read on a second device; and clubs: start one, join it with its link, add a story, publish into it, refuse a copy, close it.

To run both on one computer:

```
cd open-serial-reader && npm start                                              # http://localhost:8080
cd open-serial-author && READER_APP_URL=http://localhost:8080/ npm start        # http://localhost:5180
```

The reader asks before opening a preview from that desk, since `localhost:5180` isn't in its settings.
