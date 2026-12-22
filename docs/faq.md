# Frequently asked questions

Short answers in plain words, with a pointer to the details. Questions for builders are at the end.

## The idea

**What is Open Serial?**
An open standard for web novels: a shared way of publishing novels as files the author owns, so any reader app can follow them. Like podcasts, but for serial fiction. ([Website](https://yashjadeja7.github.io/open-serial/))

**Is it an app or a company?**
Neither. It's a set of rules anyone can use, free. There's an example reader app and an author app, but anyone can build their own.

**Who owns my novel?**
You do, completely. Nothing in Open Serial takes any rights. You say what readers may do with your `license` ([identity and rights §4](../spec/7-identity-and-rights.md#4-copyright-and-licensing)).

**What happens if the people behind this disappear?**
Nothing breaks. Your novel is files on your own website; the rules are public; the apps are open source. That's the point.

## Authors

**How do I publish?**
Write in the [author app](https://github.com/Yashjadeja7/open-serial-author), press Publish, and upload the folder it makes to any web host, including free ones. ([Publishing guide](authors.md))

**Do I need to be technical?**
For free novels, barely: the author app does the fiddly parts. Selling chapters needs a host with payments ([how money works](earning.md#how-do-i-start-earning-three-realistic-paths)).

**Can I schedule chapters?** Yes. **Fix typos after publishing?** Yes, without readers seeing them as new chapters. **Post news or announcements?** Yes, as notices. **Add author's notes?** Yes, written or spoken, before or after a chapter.

**Can I use a pen name or stay anonymous?**
Yes. Pen names are normal. The author app can hide your time zone and removes location data from your photos ([identity §2](../spec/7-identity-and-rights.md#2-pen-names-and-anonymity)).

**Can I move to another website or platform later?**
Yes, and your readers come with you automatically ([core 13.2](../spec/1-core.md#132-moving)). Even if a platform refuses to let you go, readers can find you again through your author profile.

**Someone copied my novel. What can I do?**
Your signed files and release dates show you were first. Send complaints to the host or directory showing the copy ([identity 4.4–4.6](../spec/7-identity-and-rights.md#4-copyright-and-licensing)).

**Can I reply to reviews?**
Yes. Your replies are published on your own site and shown under the review. You can't delete reviews, and reviewers can't delete your replies ([community 3.5](../spec/4-community.md#35-author-replies-to-reviews)).

## Readers

**Do I need an account?**
No. Follow, read and keep your Library on your device. An account only adds syncing between devices.

**How do I find stories?**
Search a directory, browse lists (new, updated, popular, by genre), add catalogs from communities you like, follow authors, or open a link a friend shares ([discovery](../spec/8-discovery.md)).

**Can I switch reading apps?**
Yes. Export your Library (follows, places, bookmarks, highlights, shelves, purchases) and import it into another app.

**Can I bookmark, highlight and take notes?**
Yes, and they move with you between apps ([readers §11](../spec/3-readers.md#11-bookmarks-highlights-and-notes)).

**Is my reading tracked?**
Apps must not send your reading to third parties without permission. Popularity numbers are anonymous totals ([readers §9](../spec/3-readers.md#9-privacy)).

**Can I read offline? Listen instead of reading? Read in my language?**
Yes, yes (narration or your phone's voices), and yes where a translation exists.

## Money

**How do authors earn?**
Early access, subscriptions with tiers, single chapters (money or coins), day passes, free-after-waiting, bundles, whole books, tips, paid audio, gifts and sales, in any mix ([how money works](earning.md)).

**Where do I pay?**
On the author's checkout page, which your app opens. Never inside the app itself.

**What does a subscription do?**
While it's active, every early chapter it covers is unlocked for you, including new ones as they come out. When it ends, chapters you bought stay; the rest lock again until they turn free.

**If I buy a chapter, is it mine forever?**
Yes, even if the author moves, edits it, or the host shuts down.

**How much does the platform take?**
Whatever the author's host charges, which the checkout page must show you before you pay. Authors can compare hosts and move.

**Are coins supported?**
In the format, yes. A shared coin wallet needs legal approval first ([how money works](earning.md#questions-people-ask-about-money)).

**Can reader apps sell chapters or take a cut?**
Not of other people's sales. An app company can also be a host, if authors choose it ([how money works](earning.md#can-a-reader-app-sell-chapters)).

## Discovery

**Who decides what's popular?**
Not one company. Directories and catalogs each rank in their own published way, using anonymous totals from many places ([discovery §8](../spec/8-discovery.md#8-fairness-and-safety)).

**How does a new author get noticed?**
Announce the novel to directories once and it spreads to their peers. "New" and "rising" lists, genre lists, community catalogs, and readers sharing links all help.

**Is there one big search box?**
Any directory can offer one, and apps can use several. Catalogs you add are searchable on your device, even offline.

**If I publish from the Writing desk, does my novel show up in Serial Reader?**
Anyone with your link can read and follow it straight away. For Discover, turn on *Show it in Discover* on the Writing desk's Publish page: it goes in by itself once your files are online ([how the two apps connect](connected-apps.md)).

**What if somebody adds a copy of my story, or says it's theirs?**
A story sealed by you can't be replaced by one that isn't. Something with the same title and author, or the same first chapter, waits until the club's owner has looked at both ([one place per novel](../spec/8-discovery.md#103-one-place-per-novel)).

**Can I keep my story out of clubs and Discover?**
Yes: *Keep it out of clubs and Discover* in the Writing desk, or `"unlisted": true` in the novel file.

## Privacy, safety and piracy

**What stops piracy?**
Nothing stops it completely, anywhere. Open Serial makes early access the income, sends paid text only to buyers, can trace a leaked copy to its buyer, and can switch that access off. There's no DRM, so honest readers aren't punished ([identity §5](../spec/7-identity-and-rights.md#5-piracy)).

**What about adult content?**
Novels carry age ratings and content warnings. Apps hide adult novels unless the reader chooses to see them.

**Can a novel be made impossible to take down?**
If the author allows permanent copies, anyone can keep exact, checkable copies, so it survives a website going down ([permanence](../spec/6-permanence.md)).

## Builders (slightly technical)

**What do I need to build a reader app?**
Read novel files, show chapters safely, keep a Library with export and import. Follow the [app-maker guide](app-makers.md); reuse the reference code in `tools/lib/`; check your text renderer against the shared test vectors.

**How does unlocking work technically?**
The app opens the host's `connect.page` with an OAuth-style request (PKCE plus the app's client info). It gets a one-time code back and swaps it at `connect.token` for the reader's personal link: a small file listing their unlocked chapters ([monetization §7](../spec/5-monetization.md#7-the-connect-flow)).

**How do I build a directory?**
Index novel files with `summarize()` and search them with `Index` in `tools/lib/directory.js`; publish your info at `/.well-known/openserial-directory.json`; offer the standard lists and an open index ([discovery §3](../spec/8-discovery.md#3-directories)).

**How do I start a club?**
In Serial Reader: Discover, Clubs, *Start one*, and type a name. You get a six-digit code, a link and a QR code to share. To run the service yourself, see [`clubs/`](../clubs/README.md).

**How do I make a catalog?**
`toCatalog()` in the same file, then sign it with your key ([discovery §2](../spec/8-discovery.md#2-catalogs)).

**Is it stable?**
1.0 release candidate: complete and tested; within 1.x, changes only add things ([versions](../spec/README.md#built-to-last-versions-and-extensions)).

**How do I check my files?**
`node tools/validate.js <folder>` in the spec repo.
