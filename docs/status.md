# Progress and status

A living record of the push to make Open Serial the best place to read and publish web novels: modern features for readers and authors, the missing server side, and apps you can host anywhere. It says what is done, what is in progress, what comes next, and how to pick the work up.

*Last updated: 2026-12-22.* The redesign of both apps is merged and live. Clubs are on the branch `claude/optimistic-curie-rual7f` in each of the three repos.

## Where things stand

| Repo | Done on this branch | Tests |
|---|---|---|
| **open-serial** (standard, reference code, servers) | E-book builder, reference **author host**, reference **account provider**, both hostable anywhere, end-to-end tests for selling and syncing | 564 unit + 38 interop scenarios + 3 browser runs |
| **open-serial-reader** | Storage that holds whole novels, installable offline app, reading settings and page-turn mode, navigation and focus, host anywhere, preview from the writing desk, buying, gifting and restoring chapters, comments, owned chapters the author removed, account sign-in, Library sync and reviews, Download as e-book, listening with sentence highlight and sleep timer, "Up next", reading stats and goals, Library search and filters, new-chapter alerts, find in a novel, on-device translation, quote pictures | 385 |
| **open-serial-author** | Better editor, host anywhere, preview in Serial Reader, find and replace across a novel, version history, writing goals and streaks, connection to an author host, readers & money dashboard, EPUB export, manuscript import, card-fee warning on cheap prices, cover maker, release schedule and calendar, glossary editor, unsafe SVG refused | 129 |

## The redesign (2026-12-22)

Both apps worked but looked like a list of features. They were redesigned as apps people would choose to open.

- **Serial Reader**: a front page, then Home (carry on, new chapters, rows by mood and genre), *First lines* (swipe through openings), Discover, Library and You, in a bottom bar on phones. The reading screen shows only the words until tapped.
- **Writing desk**: a front page where the first thing you do is name your story, and Home with *Keep writing* and one next step. A new novel opens on its first page. The chapter editor is the page and the words; preview is a tap away, and release and access settings sit in a drawer. Publish checks by itself.
- **Both**: one visual family (yellow for reading, mint for writing), fonts served by the apps themselves, one icon set, light and dark.
- **Nothing placed by hand**: every section is filled from catalogs, the examples or the person's own work, and the website rebuilds its demo novels and catalog daily ([how](connected-apps.md#nothing-on-the-screens-is-placed-by-hand)).
- **A copy of the whole desk** as one ZIP, to move between browsers and computers (the seal is never inside).
- New: [How the two apps work together](connected-apps.md); discovery 2.7 and §9 in the spec.

## Clubs (2026-12-22)

Discover had no way for a new novel to get in, and readers had no way to share a list with friends. Both are now one thing.

- **Anyone starts a club** by typing a name: a six-digit code, a link and a QR code come back. Others join with any of the three, in one tap. No accounts.
- **Discover's public list is the main club** (code `100000`). An author turns on *Show it in Discover* once, and the desk gets the novel listed when its files are online.
- **Duplicates, copies and false claims** are handled by rules, with a person looking only where a program can't tell ([the table](../spec/8-discovery.md#103-one-place-per-novel)).
- The owner can check stories first, take one off, rename the club, run it from a second device, or close it.
- New: [`clubs/`](../clubs/README.md) (the service), discovery §10, `unlisted` in the novel file. What building it taught us: [FINDINGS](../interop/FINDINGS.md#clubs-what-building-them-changed-in-the-standard).

## Done

### The standard's repo (`open-serial`)
- **E-books** (`tools/lib/epub.js`): any novel becomes an EPUB 3 file for any e-reader (Kobo, Apple Books, Google Play Books, Kindle via Send to Kindle, Calibre). Cover, title page, author notes, volumes, right-to-left, pictures; text never passed through as markup; deterministic. The example books pass the W3C EPUBCheck 5.1 with no errors or warnings.
- **Reference author host** (`host/`): the server side that didn't exist anywhere. Static hosting with the spec's caching and CORS rules; the **connect flow** (unlock, sign in, restore, gift) with PKCE; checkout behind a payment adapter (a clearly marked test mode by default; a Stripe adapter outline); **personal links** for every way to earn; **comments** with paragraph comments, likes, reports and author moderation; an author API for a future dashboard. See [`host/README.md`](../host/README.md).
- **Reference account provider** (`provider/`): one sign-in across reader apps (OpenID Connect + PKCE), **Library sync** between devices with conflict handling, personal links encrypted at rest, **reviews** authors can't delete, **popularity totals** that never describe a single reader. See [`provider/README.md`](../provider/README.md).
- **Host anywhere** for both servers: one request handler, storage on disk or Redis over HTTPS (Upstash / Vercel KV); ready setups for a plain server, Docker (so Fly, Render, Railway), Vercel and Netlify.
- **End-to-end tests**: the author app publishes, the host sells a locked chapter through the full connect flow, the reader app opens it and posts a paragraph comment; three reader devices sign in and sync through the provider and converge.

### Serial Reader (`open-serial-reader`)
- **Room for whole novels**: offline copies moved from browser local storage (about 5 MB) to IndexedDB; save a whole novel for offline; storage use shown in Settings.
- **Installable, offline-first app**: service worker, "update available" prompt, Install button, share target.
- **Reading settings**: light, sepia, dark and black themes; book, modern and high-legibility fonts (the device's own); size, spacing, width, justify; **scroll or turn pages**.
- **Host anywhere**: one static folder plus an editable `config.json`; Vercel, Netlify, Cloudflare Pages, GitHub Pages, Docker or any web server, all with the same security headers (a test keeps them in step).
- **Navigation and focus**: keyboard shortcuts (with a `?` help sheet), swiping between chapters, scrolling by itself at an adjustable speed, keeping the screen on while reading, full screen.
- **Buy, gift and restore** on the author's own site through the connect flow (PKCE), coming straight back to the chapter; a stopped personal link can be restored.
- **Comments**: read and join the author's conversation, with counts beside the paragraphs people commented on.
- **Owned chapters the author removed** (monetization 6.9) stay in place, labelled "Removed by the author", still readable and saved offline; Next and Previous skip them.
- **Listening**: the sentence being read is highlighted; goes on to the next chapter (stopping at locked chapters and content warnings); sleep timer (end of chapter, 15, 30 or 60 minutes); voice, speed and skip controls; the phone's lock-screen media controls.
- **Up next**: a card at the end of every chapter with the next chapter's length and reading time, one tap to continue or unlock, and Follow for readers who don't yet.
- **Your reading**: active reading time, words and chapters per day, a streak, an optional daily goal shown as a ring on the Library, and a 7-day chart. Kept on the device (in the backup file as an extension), never sent to an account.
- **Library tools**: search, sort, filter chips with counts, covers or a list, new-chapter badges.
- **New-chapter alerts**, only after the reader turns them on: background checks in installed Chrome and Edge, checks while open elsewhere, and the number on the app icon.
- **Find in this novel**: searches the chapters saved on the device (case and accents ignored) and opens the chapter at the paragraph.
- **Translate on your device** with the browser's own translator, labelled as machine translation, with Show original; nothing is sent anywhere. When authors get AI and translation permissions ([ideas](ideas.md), idea 2), this should follow them.
- **Share a quote as a picture**: select words and press Share for a picture in four looks, with the chapter, novel, author and a link to the paragraph; quotes from locked chapters are limited to 300 characters.
- **Accounts**: sign in to an account provider, sync the Library across devices, write reviews. Checked in Chromium against the reference provider, and tested in-process against it.
- **Download as e-book (EPUB)**: the chapters the reader can open, with cover, pictures, volumes and notes, built by the spec repo's reference builder; never a personal link; works offline.
- **Connected to the writing desk**: "Write your own story" link; `#/preview` receives a novel straight from the writing desk's window, checks it like any copy, and shows it with a "Preview from your writing desk" banner. Verified across two different addresses in a real browser.

### Writing desk (`open-serial-author`)
- **A better editor**: keyboard shortcuts, focus mode with typewriter scrolling, words written this session, a word target per chapter, and "Tidy punctuation" (curly quotes, dashes, ellipses) with a preview.
- **Find and replace** in a chapter or across the whole novel, with undo of the last "replace all".
- **Version history**: earlier versions of every chapter, compared word by word and restorable.
- **Host anywhere**: the web version works at a site's root or under a sub-path without rebuilding; Vercel, Netlify, Cloudflare Pages, GitHub Pages, Docker; editable `config.json` for the Serial Reader address.
- **Preview in Serial Reader**: sends the novel's download copy to the reader app's window; nothing is uploaded. **Open in Serial Reader** for live novels.
- **Writing goals and streaks**: "Your writing" on the home page: today against a daily goal, current and best streak, a 30-day chart (with a table view). Only typed words count; restoring, tidying and replacing don't.
- **Readers & money dashboard**: from the host's author API: money for today, 7 and 30 days in the author's own time zone, per currency, after fees (never added across currencies), a net-per-day chart with a table view, supporters by level, recent sales, a comments inbox (answer, pin, hide, delete, block), personal links with leak warnings and Stop, and "Use these numbers" for `reported`. The host's admin key stays outside the workspace and never reaches the page.
- **Schedule tab**: next release with a countdown; chapters ready ahead and how long they cover you; the novel's pace ("Every 3 weeks · Usually Sundays"); word totals; one tap to schedule a ready draft in the next slot; a warning when nothing is ready; a month calendar of chapters out, planned and leaving early access (dots and a list on phones). All in the author's own calendar days.
- **Glossary tab**: characters, places and terms with kinds, other names, a picture and description, related terms and a longer page. Published as `glossary.json` only once each term's first chapter is out, so nothing leaks early; the desk finds where each name first appears and suggests frequent names. The reader already hides terms the reader hasn't reached.
- **Unsafe SVG refused**: an SVG holding a script, event handler, embedded page or a link to another file can't be added or published (it would run if opened on its own on a static host); plain drawings, gradients and the cover maker's covers pass.
- **Make a cover**: SVG covers from the title and author in four styles (typographic, geometric, gradient, minimal) and eight palettes whose text contrast is at least 7:1, or the author's own colours with a warning under 4.5:1. Titles in any script are fitted without dropping text (Arabic and Hebrew start on the right, CJK breaks between characters, letter-spacing only for Latin, Greek and Cyrillic, a hyphen when a long word must break); the same choices always give the same file. "Use this cover" saves it through the usual picture cleaning and fills in `cover_alt`; "Download JPEG" for sites that want one.
- **Card-fee warning**: under every money price (chapter, bundle, pass, membership, smallest tip) the desk shows what the author would actually receive, using the host's own fees and minimum when it can reach them and typical fees otherwise. Red when nothing is left or the price is under the host's minimum, amber when fees take a quarter or more. One tap makes a 20%-off bundle of the early-access chapters. Saving is never blocked.
- **Import a manuscript** from Word (.docx), EPUB, Markdown, HTML or plain text: chapters found by headings, "Chapter 12"/"Prologue" lines, EPUB sections or scene breaks, with a preview to rename, join or leave out parts; "Part One" headings become volumes; everything arrives as drafts with a History version. Works in the browser version too (its own ZIP reader; refuses zip bombs; scripts and styles dropped).
- **Export an e-book (EPUB)**: "Published chapters" (what readers see) or "Everything, drafts included" for beta readers and editors, with cover, volumes, notes and cleaned pictures; the same bytes in the browser and on the computer.
- **Connected to an author host**: a novel's "Readers & money" tab takes the host's address; publishing then writes `connect`, `comments` and `reported`, and lays out released locked chapters (pictures cleaned of hidden details) in a private folder for the host. Checked against the real reference host.

## In progress

| Where | Being built now |
|---|---|
| Serial Reader | Feature list done. Possible next: the ideas in [ideas.md](ideas.md) |
| Writing desk | Feature list done. Possible next: glossary on the published web page and in the e-book; drag-and-drop rescheduling |
| The standard | Release Candidate 2 is settled (2026-12-17): every question the two servers raised, as additive clarifications ([changes since RC1](../spec/CHANGES.md)). Both servers now match it: the provider (spam reviews can't raise a novel's stars, sign-in from two tabs at once), and the host (owned chapters stay as `removed` after the author deletes them, bundle ownership survives moving a chapter to another volume, `error=failed`, the wait-for-free time limit shown up front) |

## Pull requests

- Standard: https://github.com/Yashjadeja7/open-serial/pull/1 (merge first: the apps' CI and features rely on it)
- Serial Reader: https://github.com/Yashjadeja7/open-serial-reader/pull/1
- Writing desk: https://github.com/Yashjadeja7/open-serial-author/pull/1
- Sapprex website, a plain-language page at sapprex.com/open-serial and an up-to-date product page: https://github.com/Yashjadeja7/sapprex/pull/3

## Next

Done since the last update: the whole loop now runs in a real browser as a test (`interop/ui/whole-loop.test.mjs`: write → publish to a local host → buy with a test card → comment → sync → a second browser sees the same Library), and the older browser test is repaired (`two-apps`, 11 scenarios). Run both with `E2E_BROWSER_PATH=/path/to/chromium npm run test:ui` in `interop/`.

1. **Clubs, next steps**: joined clubs in the synced Library, several owners for one club, moving a club between services.
2. **Publishing straight to a website** from the web version, instead of downloading a ZIP.
3. **Keep a previewed novel** in the reader's Library, on that device only.
4. **Real money**: finish and test a payment adapter for a service that supports split payments (the Stripe one is an untested sketch). Needs a payment account, so it's the owner's call.
5. **The ideas** in [ideas.md](ideas.md), starting with AI rights the author controls, then the spoiler-safe reading companion and character pages.

## Known issues

- One interop scenario run failed once and passed on re-run; worth watching for a flaky test.
- Both apps run on Vercel. The Netlify, Cloudflare and Docker setups were only checked by serving the same files with the same headers locally.
- After signing in to an account provider, Back returns to the provider's consent page (common with sign-in redirects; the provider could show "already done, back to the app" there).
- Quote pictures run separate paragraphs together.
- Card fees (about 30¢ + 2.9% per payment) swallow per-chapter micro-prices like 25¢. Until the shared coin wallet exists (monetization §10, "later"), the writing desk now warns and offers a one-tap bundle. The worked example deliberately sells "The Toll Keeper" for 25¢, which leaves $0.00, so it shows a red note.
- Real payments need a payment account and the Stripe adapter finished and tested; the host runs in test mode by default.
- The account provider has no email sending yet, so no email check and no password reset; its totals leave out the figures a Library can't show (minutes read, caught up, finished, lists).
- Building the host and provider surfaced spec questions (provider addresses on localhost, review ids, what an app without the private scope may send, refresh tokens used from two tabs, and more). All are settled in **Release Candidate 2** ([changes since RC1](../spec/CHANGES.md)); [`interop/FINDINGS.md`](../interop/FINDINGS.md) links each to its rule and lists the few code changes the host and provider should make to match.

## How to pick this up

```
Downloads/
  open-serial/              this repo (the apps' tests expect it next to them as "Web novel": a link works)
  open-serial-author/
  open-serial-reader/
```

| Repo | Check everything |
|---|---|
| open-serial | `npm ci && npm test`, then `cd interop && npm ci && npm test` |
| open-serial-reader | `npm test`; run with `npm start` → http://localhost:8080 |
| open-serial-author | `npm test`; run with `npm start` → http://localhost:5180, web version with `npm run web` |

The plan in order of priority is the "In progress" and "Next" lists above. Each repo's README says what is in it; `docs/building-notes.md` in each app records what building it taught us.
