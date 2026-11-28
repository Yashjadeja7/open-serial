# Everyday scenarios

What real people want to do on an ordinary day, and how Open Serial handles each one. This checks the standard from the user's side instead of the format's side.

**Key:** ✅ **in the spec** (where) · 📱 **app feature**: no shared format needed, each app does it its own way · ➕ **added after this analysis** · 🔜 **later or an extension**: noted, not designed yet

## Readers

| Scenario | How it's handled |
|---|---|
| Find a story a friend mentioned and start reading | ✅ Paste the author's page or a share link ([readers §10](3-readers.md#10-sharing)) |
| Follow it and hear about new chapters | ✅ Follow, Library "New chapters" ([readers §3](3-readers.md#3-following-and-the-library)); instant alerts through push ([core 12.4](1-core.md#124-instant-updates-optional)) |
| Read on the train with no signal | ✅ Offline reading ([readers 4.1](3-readers.md#4-offline-read-aloud-and-accessibility)); 📱 how much to download ahead |
| Start on the phone, continue on the laptop | ✅ Library sync, reading position ([readers §7–8](3-readers.md#7-library-sync)) |
| Bookmark a page to come back to | ➕ Bookmarks ([readers §11](3-readers.md#11-bookmarks-highlights-and-notes)) |
| Highlight a beautiful line, add a thought | ➕ Highlights and notes, which survive author edits ([readers 11.1](3-readers.md#11-bookmarks-highlights-and-notes)) |
| Keep favourites and "to read" lists | ➕ Shelves ([readers §12](3-readers.md#12-shelves)) |
| "Who is this character again?" | ✅ Glossary with spoiler protection; ➕ tap a name in the text ([readers 13.1](3-readers.md#13-words-names-and-definitions)) |
| Look up an unfamiliar word | 📱 The device's dictionary ([readers 13.2](3-readers.md#13-words-names-and-definitions)) |
| Come back after a month: "what happened?" | ➕ Chapter summaries for "previously on" ([readers 13.3](3-readers.md#13-words-names-and-definitions)) |
| Listen while cooking or driving | ✅ Narration, or device read-aloud ([core §11](1-core.md#11-extras-on-an-entry)); 📱 sleep timer, speed |
| Bigger text, dark mode, a dyslexia-friendly font | 📱 Reader app settings; ✅ never blocked by the format ([identity 5.4](7-identity-and-rights.md#54-no-drm)) |
| Use a screen reader | ✅ Picture descriptions, no DRM, right-to-left ([readers 4.3–4.4](3-readers.md#4-offline-read-aloud-and-accessibility)) |
| Read in my own language, or switch language mid-story | ✅ Translations with matching chapter ids ([core 7.1](1-core.md#71-translations)) |
| Know how long a chapter is before starting | ✅ `word_count` |
| Avoid topics that upset me | ✅ Content warnings per novel and chapter ([core §6](1-core.md#6-ratings-and-content-warnings)); 📱 filters |
| Keep adult novels away from my child | ✅ `rating`; 📱 parental controls |
| Save mobile data | ✅ Pictures can be turned off ([text 5.5](2-text.md#5-pictures)); 📱 Wi-Fi-only downloads |
| Don't spoil it for me in the comments | ✅ Spoiler flags ([community 2.5.2](4-community.md#25-posting)) |
| Share a quote with a friend | ✅ Share links with paragraph, quote limits on paid chapters ([readers 10.1–10.2](3-readers.md#101-share-links)) |
| Recommend a list of my favourites | ✅ Reading lists ([readers 10.4](3-readers.md#104-reading-lists)) |
| Find what's popular | ✅ Popularity metrics and rankings ([community §4](4-community.md#4-popularity-metrics)) |
| Rate and review | ✅ Reviews held by the reader's provider ([community §3](4-community.md#3-reviews)) |
| Read the next chapter early, cheaply | ✅ Single chapter, coins, passes, wait-for-free, subscriptions ([monetization §2](5-monetization.md#2-every-way-to-earn)) |
| See everything I've unlocked | ✅ "Unlocked" in the Library, private copies ([readers 3.2](3-readers.md#3-following-and-the-library)) |
| New phone: get my purchases back | ✅ Restore ([monetization 7.6](5-monetization.md#7-the-connect-flow)) |
| Gift a story or subscription to a friend | ✅ Gift links ([monetization 7.7](5-monetization.md#7-the-connect-flow)) |
| Tip the author after a great chapter | ✅ Tip offers |
| Spot a typo and tell the author | ✅ Comments ([community §2](4-community.md#2-comments)); 📱 a "report a typo" shortcut |
| Move to a different reading app | ✅ Library export and import, including bookmarks, highlights and shelves ([readers §5](3-readers.md#5-library-export-and-import)) |
| Delete my account and data | ➕ Providers must allow it ([readers 9.5](3-readers.md#9-privacy)) |
| Hide a novel or author I don't like | 📱 App-level filters |
| Read the same story with a book club | 🔜 Shared annotations or group reading, as an extension |
| Download the whole novel as an ebook | ✅ Bundles ([permanence 5.3](6-permanence.md#53-bundles)); 🔜 converting to ebook formats is a tool |

## Authors

| Scenario | How it's handled |
|---|---|
| Write a chapter, publish it when it's ready | ✅ Drafts stay out of public files ([core 3.6](1-core.md#36-drafts-beta-readers-and-editors)) |
| Release every Sunday at 6 pm | ✅ Scheduling ([core 3.5](1-core.md#35-release-times-and-early-access)); 📱 the author app's "publish what's due" |
| Fix a typo after publishing | ✅ Revisions, not shown as new ([core 3.4](1-core.md#34-revisions-and-edits)) |
| Rewrite an arc / a second edition | ✅ Major revisions, or a new edition with `related` ([core 7.2](1-core.md#72-related-novels)) |
| Take a break, tell readers | ✅ `hiatus` status, notices ([core §3.3](1-core.md#33-chapters-extras-and-notices)) |
| Write under a pen name / stay anonymous | ➕ Pen names, keeping identities apart ([identity §2](7-identity-and-rights.md#2-pen-names-and-anonymity)) |
| Don't reveal my time zone or home location | ➕ UTC release times, picture metadata removed ([identity 2.5](7-identity-and-rights.md#2-pen-names-and-anonymity)) |
| Earn a living | ✅ Every route, in any combination ([monetization](5-monetization.md)) |
| Run a holiday sale | ✅ Sale prices with end dates |
| Give free copies to reviewers or beta readers | ✅ Gift links; beta private copies with drafts |
| Get feedback from an editor before publishing | ✅ Drafts in private copies, private comments ([community 2.6](4-community.md#26-private-feedback)) |
| See where readers stop reading | ✅ Readers per chapter ([community 4.1](4-community.md#41-who-reports-what)) |
| Add maps and illustrations | ✅ Pictures ([text §5](2-text.md#5-pictures)), glossary art |
| Add an audiobook, free or paid | ✅ Narration, paid audio ([core 11.2](1-core.md#11-extras-on-an-entry)) |
| Co-write with a friend and split the money | ✅ Several authors, revenue splits ([monetization §12](5-monetization.md#12-sharing-revenue)) |
| Hire a translator | ✅ Official translations, splits |
| Say what readers may do with my story | ➕ `license` and `rights_contact` ([identity §4](7-identity-and-rights.md#4-copyright-and-licensing)) |
| Someone stole my novel | ➕ Proof of authorship, complaints ([identity 4.4–4.6](7-identity-and-rights.md#4-copyright-and-licensing)) |
| My paid chapters leaked | ➕ Tracing marks and revocation ([identity §5](7-identity-and-rights.md#5-piracy)) |
| Moderate my comments | ✅ Author's own space ([community 2.5.3](4-community.md#25-posting)) |
| Publish several novels and a series | ✅ Author profile, series ([core §8](1-core.md#8-author-profiles-one-author-many-books)) |
| Move to another host | ✅ Moving, with readers following ([core 13.2](1-core.md#132-moving)) |
| A platform bans me or shuts down | ✅ Readers re-find me through my profile ([core 13.4](1-core.md#134-when-the-old-host-wont-cooperate)) |
| Bring 300 chapters from another site | 🔜 An import tool (author app feature) |
| Plan for my stories after I'm gone | ➕ Key and license planning ([identity 2.8](7-identity-and-rights.md#2-pen-names-and-anonymity)) |

## Translators, fans and others

| Scenario | How it's handled |
|---|---|
| Translate a novel as a fan | ✅ Shown as unofficial unless the author links back ([core 7.1.3](1-core.md#71-translations)) |
| Write fan fiction | ➕ `based-on` credit, where the license allows ([identity 4.7](7-identity-and-rights.md#4-copyright-and-licensing)) |
| Keep an important document from being taken down | ✅ Permanence: signatures, mirrors, peer to peer ([permanence](6-permanence.md)) |
| Build a recommendation site | ✅ Novel files, reviews, popularity totals; no permission needed |
| Build a reader app | ✅ [App-maker guide](../docs/app-makers.md), test vectors, reference code |
| Run a paid hosting service for authors | ✅ [Monetization](5-monetization.md), private copies, connect flow |

## What this analysis changed

It added bookmarks, highlights and notes; shelves; tap-a-name glossary links; chapter summaries; account deletion; pen-name guidance (time zones, picture metadata, keeping identities apart); licenses and rights contacts; fan-work credit; succession planning; and the tracing tool. The 🔜 items are recorded so they aren't forgotten.
