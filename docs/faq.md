# Frequently asked questions

Short answers in plain words, with a pointer to the details. Questions for builders are at the end.

## The idea

**What is Open Serial?**
An open standard for web novels: a shared way of publishing novels as files the author owns, so any reader app can follow them. Like podcasts, but for serial fiction. ([Website](https://yashjadeja7.github.io/open-serial/))

**Is it an app or a company?**
Neither. It's a set of rules anyone can use, free. There are two apps to start with, [Serial Reader](https://serial-reader-woad.vercel.app/) and the [writing desk](https://writing-desk-iota.vercel.app/), and anyone can build their own.

**Who owns my novel?**
You do, from the first sentence you write. Nothing here takes any rights, and you don't have to register anything. You choose what readers may do with your story ([copyright and your seal](copyright.md)).

**What happens if the people behind this disappear?**
Nothing breaks. Your novel is files on your own website; the rules are public; the apps are open source. That's the point.

## Authors

**How do I publish?**
Write at the [writing desk](https://writing-desk-iota.vercel.app/) and press Publish. <!-- accounts:off -->You get a folder of files to put on any website, including free ones ([where to put them](publish-from-your-site.md#where-to-put-them)).<!-- accounts:on With an account your novel is online at once. Without one you get a folder of files to put on any website ([where to put them](publish-from-your-site.md#where-to-put-them)). -->

**Is my novel really online?**
[Check it](https://yashjadeja7.github.io/open-serial/check/): paste its address and see in plain words whether apps can open it.

**Do I need to be technical?**
For free novels, hardly: the writing desk does the fiddly parts<!-- accounts:off -->, and the one thing left is putting a folder on a website<!-- accounts:on  -->. Selling chapters needs a host with payments ([how money works](earning.md#how-do-i-start-earning-three-realistic-paths)).

**Can I schedule chapters?** You can plan them and readers see what's coming. <!-- accounts:off -->On a plain website the chapter comes out when you upload it.<!-- accounts:on With an account they come out by themselves. On a plain website they come out when you upload them. --> **Fix typos after publishing?** Yes, without readers seeing them as new chapters. **Post news or announcements?** Yes, as notices. **Add author's notes?** Yes, written or spoken, before or after a chapter.

**Can I use a pen name or stay anonymous?**
Yes. Pen names are normal. The author app can hide your time zone and removes location data from your photos ([identity §2](../spec/7-identity-and-rights.md#2-pen-names-and-anonymity)).

**Can I move to another website or platform later?**
Yes, and your readers come with you automatically ([core 13.2](../spec/1-core.md#132-moving)). Even if a platform refuses to let you go, readers can find you again through your author profile.

**Someone copied my novel. What can I do?**
Have it taken down. Save the evidence, find out who runs the website, and send them [this letter](copyright.md#the-letter). Many websites have to act on a proper notice. [What to do, and who to write to](copyright.md#someone-copied-my-story).

**Does the seal prove I wrote it?**
No. It shows readers that a chapter comes from the same person as before and that nobody changed it. Anyone can put a seal on anything, a thief too. What helps to show you were first: your drafts, dated uploads, and registering the work where your country offers it ([what counts](copyright.md)).

**What can I learn about my readers?**
How often chapters are opened, what sells, what people comment on. Never who read what ([what you can learn](analytics.md)).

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
Early access, subscriptions with tiers, single chapters, day passes, free-after-waiting, bundles, whole books, tips, paid audio, gifts and sales, in any mix ([how money works](earning.md)).

**Where do I pay?**
On the author's checkout page, which your app opens. Never inside the app itself.

**What does a subscription do?**
While it's active, every early chapter it covers is unlocked for you, including new ones as they come out. You can cancel at any time on the author's page. When it ends, chapters you bought stay; the rest lock again until they turn free.

**If I buy a chapter, do I keep it?**
Yes. Your app saves it on your device when you buy it, so it stays if the author moves, takes the story down or closes the shop. Two things to know: if you get your money back, the chapter goes. And after the shop has closed there is nobody left to give you another copy, so keep an export of your Library with the saved chapters.

**How much does the platform take?**
Whatever the author's host charges, which the checkout page must show you before you pay. Authors can compare hosts and move.

**Are coins supported?**
Not yet. A coin wallet shared by all authors needs legal advice first, so it is a [draft](../spec/drafts.md#d5-coins).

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
A story sealed by you can't be replaced by one that isn't. Something with the same title and author, or the same first chapter, waits until the club's owner has looked at both ([one place per novel](../spec/8-discovery.md#103-one-place-per-novel)). A copy with small changes can still get in. If you see one, report it.

**Can I keep my story out of clubs and Discover?**
Yes: *Keep it out of clubs and Discover* in the Writing desk, or `"unlisted": true` in the novel file.

**Can people follow my novel from Mastodon?**
Not yet in public. The [bridge](../bridge/README.md) for it is built: you switch it on yourself, and followers get a short post with a link when a chapter comes out, never the chapter's text. It still needs an address of its own and a try with real servers.

## Privacy, safety and piracy

**What stops piracy?**
Nothing stops it completely, anywhere. Open Serial makes early access the income, sends paid text only to buyers, can trace a leaked copy to the purchase it came from, and can switch that access off. There's no DRM, so honest readers aren't punished ([no copy protection](../spec/7-identity-and-rights.md#5-no-copy-protection)).

**What about adult content?**
Novels carry age ratings and content warnings. Apps hide adult novels unless the reader chooses to see them.

**Can a novel be made impossible to take down?**
If the author allows permanent copies, anyone can keep exact, checkable copies, so it survives a website going down ([permanence](../spec/6-permanence.md)).

## Builders (slightly technical)

**What do I need to build a reader app?**
For one that opens any free novel, [one page of code](build-a-reader.md). A Library and buying are the next two levels ([app makers](app-makers.md)).

**Why not RSS, EPUB or ActivityPub?**
A feed doesn't know chapter 1 from chapter 300. An e-book is finished, a serial isn't. ActivityPub needs a running server for every author; a shared [bridge](../bridge/README.md) can do that part for those who want it. [The longer answer](../spec/README.md#questions-this-standard-gets).

**How does unlocking work technically?**
The app opens the host's `connect.page` with an OAuth-style request (PKCE plus the app's client info). It gets a one-time code back and swaps it at `connect.token` for the reader's personal link: a small file listing their unlocked chapters ([monetization §7](../spec/5-monetization.md#7-the-connect-flow)).

**How do I build a directory?**
Index novel files with `summarize()` and search them with `Index` in `tools/lib/directory.js`; publish your info at `/.well-known/openserial-directory.json`; offer the standard lists and an open index ([discovery §3](../spec/8-discovery.md#3-directories)).

**How do I start a club?**
In Serial Reader: Discover, Clubs, *Start one*, and type a name. You get a six-digit code, a link and a QR code to share. To run the service yourself, see [`clubs/`](../clubs/README.md).

**How do I make a catalog?**
`toCatalog()` in the same file, then sign it with your key ([discovery §2](../spec/8-discovery.md#2-catalogs)).

**Is it stable?**
1.0 release candidate: complete and tested; within 1.x, changes only add things ([versions](../spec/README.md#versions-and-extensions)).

**How do I check my files?**
A folder on your computer: `node tools/validate.js <folder>`. A novel that is online: [paste its address](https://yashjadeja7.github.io/open-serial/check/), or `node tools/check-address.js <address>`.
