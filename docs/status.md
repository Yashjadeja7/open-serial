# What works today

What you can use now, what is being built, and what nobody has started. If this page and an app disagree, the app is right and this page is late: [tell us](https://github.com/Yashjadeja7/open-serial/issues/new).

*Last updated: 23 December 2026.*

## At a glance

| | Today |
|---|---|
| Reading in [Serial Reader](https://serial-reader-woad.vercel.app/) | **Works**, in any browser, offline too, with no account |
| Writing at the [writing desk](https://writing-desk-iota.vercel.app/) | **Works**, in any browser, with no account |
| Publishing | **Works**: <!-- accounts:off -->the desk makes a folder of files, and you put it on a website of your own<!-- accounts:on with one button from the desk, or as files on a website of your own --> |
| Accounts for authors: your desk saved, publishing with one button | <!-- accounts:off -->Written and tested. No public service runs it yet<!-- accounts:on **Works** --> |
| Being found: clubs, and the public list behind Discover | **Works**. The public list is new, so it is still short |
| Selling chapters | **Works with test cards only**. No real money can move yet |
| One sign-in for readers across apps, with a synced Library | The programs are written and tested. No public service runs them yet |
| Numbers for authors | **Work** on an author host<!-- accounts:on and in an account -->: sales, comments, how often each chapter is opened, at what hour, and what a link in a newsletter brought ([more](analytics.md)) |
| Reading apps telling authors how far readers got | Written in the standard. No app does it yet |
| The standard itself | Version 1.0, release candidate. From here, changes only add things |

## What Serial Reader does

- **Read.** Light, sepia, dark and black pages. Scroll, or turn pages. Three kinds of letters, and size, spacing and width to your taste. The screen shows only the words until you tap it.
- **Keep.** Follow a novel by its link, save whole novels for offline, bookmarks, highlights, notes and shelves. Take your whole Library to another app as one file.
- **Find.** A front page and *First lines* made from open lists, search and filters in your Library, and clubs you join with a code, a link or a QR code.
- **Listen.** Your device reads aloud and marks the sentence. It goes on to the next chapter, and there is a sleep timer.
- **Talk.** Comments beside a paragraph, on novels whose website offers them. Quotes shared as a picture.
- **Buy.** Every way to unlock a chapter, gifts, and getting your chapters back on a new device: all on the author's own page, with test cards for now.
- **Also.** Download a novel as an e-book, translation on your device, an alert when a new chapter is out, reading time and goals that stay on your device.

## What the writing desk does

- **Write.** An editor that is only the page and the words, with word goals, find and replace across a novel, and earlier versions of every chapter to go back to.
- **Bring a book.** Import from Word, EPUB, Markdown, HTML or plain text. Chapters are found by themselves.
- **Plan.** Release dates with a calendar, early access, volumes, and a glossary that never gives a chapter away early.
- **Make it yours.** A cover maker, prices with a warning when card fees would eat them, your own seal.
- **Publish.** It checks everything and makes the files. It can put your novel in Discover and in clubs.
- **See it first.** Preview in Serial Reader without uploading anything. Export as an e-book for beta readers.
- **Keep it safe.** One file with a copy of the whole desk.

## The programs behind it

Anyone can run these. Each one is a working example of a part of the standard.

| Program | What it does | Where it stands |
|---|---|---|
| [Club service](../clubs/README.md) | Lists of stories that anyone starts and shares with a code | Running, and used by both apps |
| [Author host](../host/README.md) | An author's own website that sells chapters and takes comments | Works, with a pretend payment service. A real one has to be connected and tested |
| [Account service](../provider/README.md) | One sign-in for reading apps, a synced Library, reviews | Works. Not running in public yet |

## Next

<!-- accounts:off -->- **Switching on accounts for authors.** Sign in, and the desk is saved. Press Publish, and the novel is online, with chapters that come out on their day by themselves. The programs are ready; somebody has to run the service and answer for it. The rules are in [publishing](../spec/9-publishing.md).
<!-- accounts:on --><!-- newDesk:off -->- **A clearer seal.** What it is, how to keep it, and what to do when it is lost or stolen, in the desk itself. Until then: [your seal](copyright.md#your-seal).
- **Help when somebody copies a story**, from the desk's own Help. Until then: [the steps](copyright.md#someone-copied-my-story).
<!-- newDesk:on -->- **Reading apps that tell authors how far readers got,** for readers who say yes. See [what you can learn](analytics.md).

## Not there yet

- **Real payments.** This needs an account with a payment service and a finished, tested connection to it.
- **Coins that work with every author.** Prices in coins are part of the format. A shared wallet needs legal advice first. Until then, card fees swallow very small prices, and the desk warns about it.
- **Three things the standard describes and no app has finished:** moods and music for a scene, hearing about new chapters within seconds, and lists that pass new novels on to each other.
- **Moving to a new address** is in the standard and Serial Reader follows a move. The desk has no button for it yet.

## Known problems

- Quote pictures run two paragraphs together.
- After signing in to an account service, the Back button returns to its question page.
- The apps are tested on Vercel. The set-ups for Netlify, Cloudflare Pages and Docker were only tried on one computer.

## For contributors

Three repositories, next to each other in one folder:

```text
open-serial/              the standard, the servers, this website
open-serial-reader/       Serial Reader
open-serial-author/       the writing desk
```

| Repository | Check everything |
|---|---|
| open-serial | `npm ci && npm test`, then `cd interop && npm ci && npm test` |
| open-serial-reader | `npm test`. Run it with `npm start` |
| open-serial-author | `npm test`. Run it with `npm start` |

`docs/building-notes.md` in each app says what building it taught us. What that changed in the standard is in [what we learned](learnings.md), and what could come after is in [ideas](ideas.md).
