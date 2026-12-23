# Ideas for later

Things worth building that **work because Open Serial is open**, where one closed app can't follow. This is a brainstorm: nothing on this page is promised, and nothing on it works today. What does work is in [status](status.md).

*Last updated: 23 December 2026.*

## What open files make possible

| Because | It means |
|---|---|
| **A novel is open, ordered information** | Chapters, volumes, the glossary, prices and rights are plain files with a published meaning. Every app understands a novel the same way |
| **What a reader does stays with the reader** | Places, highlights and statistics are on the reader's own device or with a service they picked. No company sees what everyone reads |
| **The author owns the readers and the money** | The author's own site sells, counts and talks to readers. If the author moves, the readers come along |
| **Files are sealed** | An app can tell that a chapter comes from the same person as before, and that nobody changed it |
| **Many apps, one novel** | An idea needs one app to build it, not a platform's permission |

## Already taken from this list

These were ideas here and are now rules in the standard. The apps still have to follow.

- **What AI may do with a story**, said by the author and carried in the file ([identity §6](../spec/7-identity-and-rights.md#6-ai-what-the-author-allows-and-how-it-was-made)).
- **How a story was made**, in the author's own words ([identity 6.2](../spec/7-identity-and-rights.md#6-ai-what-the-author-allows-and-how-it-was-made)).
- **Numbers that don't watch readers**, and links that show whether an ad was worth it ([community §7](../spec/4-community.md#7-author-analytics), [what you can learn](analytics.md)).
- **"Next chapter on Sunday"** ([core 3.7](../spec/1-core.md#37-whats-coming-upcoming-and-schedule)).
- **A place for dated receipts** from an outside service ([identity 4.8](../spec/7-identity-and-rights.md#4-copyright-and-licensing)).

## For readers

### A companion that never spoils

- **Ask the story.** "Who is Mr Pell again?" The answer comes only from the chapters you have read, with links back to them.
- **Previously on.** After three weeks away, a recap up to the paragraph where you stopped.
- **Character pages that grow as you read.** Someone you haven't met yet isn't on the page.

*Why here:* the glossary says in which chapter each name first appears, and your app knows your paragraph. Everything can run on your device. *Needs:* work in a reading app, and the author's yes.

### "This is 72% your taste"

A match between a novel and everything in your Library, from every author's site, worked out on your own device. *Why here:* a platform can only compare what it sells itself, and has to keep a profile of you to do it.

### Reading and listening at once

The sentence lights up while a narrator speaks it, and you switch between reading and listening without losing your place. *Needs:* one small extra file per recording, with the time of each paragraph.

### Notes that go anywhere

Your highlights already move between apps that follow this standard. Saving them in the W3C's format for notes would also take them to ordinary e-book apps. *Waits for:* that format, which was still a draft in September 2026.

### Reading together

- **Premieres.** Everyone opens the new chapter at the same minute, in whatever app they use.
- **Book clubs with a pace.** The talk about chapter 9 opens when you have read chapter 9.

### Lending

Lend a chapter or a book you bought to a friend for two weeks, like a paper one. Public libraries could do the same.

## For authors

### Dated receipts without thinking about it

A receipt from outside says "this exact text existed on this day". That is worth much more in a dispute than a date you typed yourself. The standard has a place for receipts now. The idea is that every *Publish* collects one by itself, from [OpenTimestamps](https://opentimestamps.org/), which is free and needs no account. Only a fingerprint of the chapter is sent, never the text.

### Rights for sale

"Translation into Portuguese: available. Audiobook: sold until 2031. Training an AI: ask me." Written in the novel's file, so a publisher knows what is free and who to ask, and a directory can search for it.

### Copies found even after small changes

The fingerprint in the files changes completely when one comma changes, so a thief who edits a little isn't noticed. There is an international standard for codes that stay similar when texts are similar (ISCC, ISO 24138). *Only helps once* the lists where stories are found compare them.

### Sponsors, said openly

"This chapter is free thanks to Harbour Tea." One line and a link, always labelled, never inside the story, with nothing that follows the reader. Without a place for it, authors will write ads into their chapters, where no app can label them.

### Recommending each other

Two authors agree to show each other's novel at the end of a chapter. No company in the middle.

### Facts for readers who can't see the pictures

"All pictures are described. Works with a screen reader." The desk already asks for picture descriptions, so it could fill in most of this by itself.

### Help with a long story, on your own device

- **Continuity:** "Mira's eyes are green in chapter 3 and blue in chapter 40."
- **A story bible** drafted from your own chapters into the glossary, for you to check.
- **A first draft** of a blurb, a recap or a translation, for you to rewrite.

None of it would send your book anywhere to train on.

## For everyone

### Translations that keep your place

An author approves a translation, and readers change language at the same paragraph. The translator's share is paid by itself.

### A voice for each character

The author picks a voice for each name in the glossary, and read-aloud uses them for dialogue.

### One wallet for every author

Coins bought once and spent with any author, so a chapter can cost very little without card fees eating it. *Waits for* legal advice: holding other people's money has rules.

## Left out on purpose

- **Ownership on a blockchain.** Copyright already belongs to the author, and a token doesn't change that.
- **Locks against copying.** They punish the readers who paid ([identity 5.4](../spec/7-identity-and-rights.md#54-no-drm)).
- **"This was written by AI" scores.** Such detectors are often wrong, and a wrong label can ruin an honest writer.

**Have a better idea?** [Tell us](https://github.com/Yashjadeja7/open-serial/issues/new). What helps most is who it is for, and what an older app would do with it.
