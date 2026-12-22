# Ideas: what only Open Serial can do

*Written 2026-12-22. A brainstorm, not a plan: nothing here is promised or built yet. [Status](status.md) says what is built.*

Most of the work so far has been catching up with what closed web novel platforms already do. This page is about the other direction: features that work **because** Open Serial is an open standard, where one closed app can't follow.

## What the standard gives us that a platform can't

Every idea below is built on one of these properties.

| Property | What it means |
|---|---|
| **The novel is open, structured data** | Chapters, volumes, the glossary (with the chapter where each name first appears), prices and rights are plain files with a published meaning. Any app or tool can understand a novel the same way. |
| **The reader's data stays with the reader** | Reading position, Library, highlights and stats live on the reader's device, or with an account provider the reader picks. No company sees what everyone reads. |
| **The author owns the readers and the money** | The author's own site sells, counts and talks to readers. The author can leave and readers' apps follow. |
| **Signed files** | A novel can be signed with the author's key, so anyone can check who wrote it and that it wasn't altered. |
| **Many apps, one novel** | Apps compete on features, not on owning novels. A new idea needs one app to build it, not a platform's permission. |

## The ideas

### 1. A spoiler-safe reading companion
*AI that knows exactly where you are in the story, and never goes further.*

- **Ask the story**: "Who is Mr Pell again?" or "Why did they leave the Copper Bridge?" The answer comes only from the chapters you have read, quoted with links back to them.
- **Previously on**: coming back after three weeks, you get a recap up to the paragraph where you stopped, not the chapter.
- **Character pages that grow as you read** (the character pages idea): each character's page is built from the glossary and every chapter you've passed: first appearance, what you know about them so far, who they're connected to, the author's picture. A name you haven't met yet doesn't exist on the page.
- **Who's who map and timeline**, up to your point.

**Why only here:** the spoiler line is part of the standard. The glossary says where each name first appears (core §10, readers §13.1), and the app knows your exact paragraph. Everything can run on the device (browser and phone models are now capable enough for questions and recaps), so no reading history leaves it. A platform could build a companion, but it would run on its servers, with your reading history.

**Needs:** reader app work; an on-device model, or the reader's own AI key; the author's permission (idea 2).

### 2. AI rights the author controls, carried in the file
*Like a licence, but for AI, readable by machines.*

- A new `ai` field in the novel's rights, set in the writing desk with plain choices: may apps summarise it, answer questions about it, translate it, read it aloud with synthetic voices? May anyone train a model on it?
- Reader apps honour it: the companion (idea 1) only works on novels whose author allows it.
- **AI licences as an offer**: an author can sell a training or use licence like any other offer, at their own price. That is a new income an author never gets on a platform, where the platform signs the deal.
- **Made by a person, provably**: a disclosure field (no AI / AI for editing / AI for drafting) shown on the novel page, plus the author's signature on the files. Readers can filter by it. Nobody else can prove where a chapter came from.

**Why only here:** a platform decides AI rights for every author at once. Here each author decides, and the answer travels with the novel to every app.

**Needs:** a spec addition (rights §, as an additive 1.x field), writing desk settings, reader filters, a new offer type in monetization.

### 3. Taste match: "This is 72% your taste"
*The "40% like this book" idea, done privately.*

- **Story DNA** for every novel: "40% slow-burn romance, 30% political intrigue, 20% found family, 10% magic school", from the author's tags plus an on-device reading of the text.
- **Your taste**, from everything in your Library from every site, and how you read it (finished, dropped at chapter 4, reread).
- **Match on the novel page**: "72% your taste. Most like *Frankenstein* (64%), which you finished in four days."
- **For authors**: "Readers who love your novel also read…", and which books yours is closest to, for blurbs and promotion.

**Why only here:** your Library spans every author's site, and the match is worked out on your device. A platform can only match within its own catalogue, and it has to keep your profile to do it.

**Needs:** reader app work; shared tag vocabulary (discovery §); an open "similar novels" signal catalogs can publish.

### 4. Analytics that don't watch readers
*What authors need to know, without tracking anyone.*

- **Chapter funnel**: how many readers reach each chapter, where they stop, and which chapter turns free readers into paying ones.
- **Release days**: how fast readers arrive after a release, and which day and hour works best for this novel.
- **Money**: revenue per chapter, per offer and per country; what bundles and memberships earn compared with single chapters.
- **Paragraph heat**: where readers comment and highlight (highlights only from readers who chose to share them).
- **Campaigns**: which link (a post, an ad, another author's recommendation) brought followers and sales, counted without cookies.

**Why only here:** the author's own site already serves every chapter file, so it can count without asking apps for anything. A small optional spec addition lets apps send anonymous, batched reading signals (no reader ID, only counts above a minimum group size) when the reader allows it. The data belongs to the author and can be exported. On a platform, the platform owns it and shows authors a fraction.

**Needs:** host counters and campaign links; a dashboard tab in the writing desk (the Readers & money tab is the start); an optional "reading signals" spec section.

### 5. Ads and sponsors the author runs
*Earn from free readers without an ad network.*

- **A sponsor slot**: the author places one sponsor message (text, picture, link) on the end-of-chapter card. It is declared in the novel's files, so every app shows it the same way, with no tracking. Members and supporters never see it.
- **Author swaps**: authors recommend each other's novels in the "Up next" card, agreed both ways. A small co-op network with no middleman.
- **Ads elsewhere that you can measure**: campaign links (idea 4) show what an ad on social media actually brought in.

**Why only here:** the author keeps every cent of the sponsorship, and apps can't insert their own ads into someone else's novel, because the standard says what may appear.

**Needs:** a spec field for the sponsor slot (additive), reader app display rules, writing desk editor, host counting.

### 6. Translations and voices that follow the reader
- **Linked translations**: an author approves a translation (their own, hired, or by fans), and readers switch language at the same paragraph. Income can be shared with the translator automatically.
- **On-device translation** for novels with no official one, where the author allows it (idea 2), clearly labelled as machine translation.
- **Voice casting**: the author gives each character in the glossary a voice. Listening mode reads dialogue in those voices. Human narrators can sell official audio editions.

### 7. Ownership that outlives everything
- Chapters you bought stay yours if the author's site, the app or Sapprex itself disappears: permanent copies, signed files and e-book export already make this real.
- **Lending**: lend a bought chapter or book to a friend for two weeks, like a paper book.
- **Libraries**: public libraries could carry and lend Open Serial novels.

### 8. Reading together
- **Premieres**: readers read a new chapter together at release, with reactions beside paragraphs, across apps.
- **Book clubs**: a shared reading pace, with discussion unlocked chapter by chapter (no spoilers for slower members).

### 9. One wallet for every author
- Coins bought once and spent with any author, which fixes card fees on small prices (the writing desk's fee warning shows the problem). Waiting on legal advice (monetization §10).

## For authors, AI in the writing desk
Every one of these runs on the author's device or with the author's own AI key, and never trains on the book.
- **Continuity checker**: "Mira's eyes are green in chapter 3 and blue in chapter 40."
- **Story bible**: characters, places and timeline drafted from the author's own chapters into the glossary, for the author to check.
- **Recaps and blurbs**: a draft synopsis, chapter summary or store blurb.
- **Translation drafts** for the author to edit.

## Suggested order
1. **AI rights (idea 2)**: small, mostly a spec field and a settings panel, and it must come before any AI feature.
2. **Spoiler-safe companion and character pages (idea 1)**: the strongest "only here" feature, and it uses the glossary that already exists.
3. **Analytics (idea 4)**: authors choose a platform for this, and the host already has most of the data.
4. **Taste match (idea 3)**.
5. **Sponsors and author swaps (idea 5)**.
6. Then translations and voices, lending and reading together.
