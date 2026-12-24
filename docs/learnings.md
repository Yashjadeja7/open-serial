# What we learned

A standard looks finished until somebody builds with it. Two apps, a shop, an account service and a club service were built on this one, and each of them ran into something the rules had wrong or had left out. These are the lessons, written down so the next builder doesn't have to find them again. The first fourteen come from the apps, [eight more](#eight-more-from-accounts-and-numbers) from adding accounts and numbers for authors, and [the last ones](#what-fresh-eyes-found) from asking people to read the whole thing for the first time.

The full list of problems found while testing, with every fix, is in the [findings](../interop/FINDINGS.md).

## For authors

### 1. A plain website can't release a chapter on Sunday

We told authors to "schedule" a chapter. But a website that only holds files has nobody to press the button at 6 pm. The writing desk could only say: upload it yourself, or leave your computer on.

**What changed:** the standard now says so plainly, and forbids a writing tool from promising a release that nothing will carry out ([core 3.5.4](../spec/1-core.md#35-release-times-and-early-access)). For services that hold an author's files there is a way to send chapters ahead, already sealed, so they come out while the author sleeps ([publishing](../spec/9-publishing.md)).

### 2. A story without an age rating is invisible

Many apps hide stories with no rating, because they can't know what is in them. That is sensible, and nobody had told the authors. A new novel could be in every list and still be seen by hardly anyone.

**What changed:** the rule on ratings now says what happens without one, and writing tools should ask before the first chapter goes out ([core 6.1](../spec/1-core.md#6-ratings-and-content-warnings)). The smallest example novel has a rating too.

### 3. The glossary gave the story away

A glossary entry called "Maren's father, alive after all" spoils chapter 40 just by being in the file. Apps hid it from readers who weren't there yet, but anybody could open the file. Even the short name in a "related" list was enough.

**What changed:** authors' tools should leave a term out until its chapter is out, not only hide it ([core 10.1.1](../spec/1-core.md#10-glossary)).

### 4. A picture can carry a program

One picture format, SVG, can hold a script. Reading apps show such pictures safely. But opened by its own address, the picture would run that script as part of the author's website.

**What changed:** writing tools should refuse such files, and hosts should send pictures with a header that switches scripts off ([text 5.7](../spec/2-text.md#5-pictures)).

### 5. Photos know where they were taken

Tools must remove the hidden details in a photo, such as the place. Doing it turned some phone photos on their side, because the note that says "turn me" is one of those details. And one newer format keeps them where they are hard to clean.

**What changed:** the rule now names both traps and says what to do: turn first, then clean, or convert the picture ([text 5.8](../spec/2-text.md#5-pictures)).

### 6. "Not there yet" isn't "no"

Authors press *Show it in Discover* and then upload their files. For a few minutes the club service can't find the novel. If that counts as a refusal, the author has to come back and try again, and doesn't know it.

**What changed:** the answers to an announcement are now written down, and "not reachable" means the tool asks again by itself, for up to a day ([discovery 4.1.1](../spec/8-discovery.md#4-announcing-a-novel)).

## For readers

### 7. A list you threw out came back

An app came with a few lists of stories. It remembered "the default lists were added" as a single yes. Then an update brought a new list, and there were two bad choices: never show it, or bring back the ones readers had removed.

**What changed:** apps remember each list by itself, and never add back one that the reader took out ([readers 5.4](../spec/3-readers.md#5-library-export-and-import)).

### 8. Clubs stayed behind when you changed apps

You could take your novels, places and notes to another app, but not the clubs you had joined.

**What changed:** the Library file now has a place for them ([readers §5](../spec/3-readers.md#5-library-export-and-import)).

### 9. Leaving something out means deleting it

An app came across a novel it couldn't show, so it left it out when it saved the Library. The account service took that as "the reader removed it". With it would have gone the personal link to a book the reader had paid for. A test caught it.

**What changed:** an app that may see personal links has to merge first, and send back every one it got, also those it can't show or doesn't understand ([readers 7.3.2](../spec/3-readers.md#7-library-sync)).

### 10. Apps couldn't tell which review was yours

To offer "edit your review", an app has to know which one you wrote. The rules never said how.

**What changed:** the reviewer's id should be the same as the id of the signed-in account ([community 3.2.5](../spec/4-community.md#32-rules)).

### 11. A locked-out reader loses what they bought

An account service without an email check had no way back in for someone who forgot their password, and that account may hold every chapter they ever paid for.

**What changed:** account services should offer a way back in that doesn't need the password, such as a code to keep, and say before sign-up what happens if everything is lost ([readers 6.8](../spec/3-readers.md#6-accounts-one-login-across-apps-optional)).

### 12. A quote without its address leads nowhere

Readers share a line of a story as a picture. The picture went around, and nobody could find the story it came from.

**What changed:** the picture itself should show the title and the address of the novel ([readers §10.2](../spec/3-readers.md#102-quotes)).

## For the format itself

### 13. A box can't hold its own label

A permanent copy of a novel is a file that holds the novel. We wanted the novel's file to name that copy by its exact fingerprint. But the novel's file is inside the copy, so writing the fingerprint in changes the copy, and the fingerprint is wrong again.

**What changed:** the example that showed this impossible link is gone, and the rule says which kind of address works ([drafts D7](../spec/drafts.md#d7-peer-to-peer-links)).

### 14. Some names can never change again

"Open Serial" is a working name, and we wrote that changing it wouldn't touch the format. It would: the name is inside every page that points at a novel and every Follow link.

**What changed:** those technical names are now frozen, whatever the project is called one day ([core 12.1.1](../spec/1-core.md#121-from-a-web-page)).

## Eight more, from accounts and numbers

| What happened | What changed |
|---|---|
| Fixing one typo sent every comment to the end of the chapter, because only the number of the paragraph was remembered | A comment carries the first words of its paragraph ([community 2.4.2](../spec/4-community.md#24-paragraph-comments)) |
| Two authors at one web address could have made personal links for each other's novels | Each author has a folder that starts with `@`, and apps treat that folder as the border ([core 13.1.6](../spec/1-core.md#131-hosting)) |
| A planned date could vanish when a second device joined, because its empty field counted as the author's wish | Without a shared past, something filled in wins over a blank ([publishing 3.2.1](../spec/9-publishing.md#3-the-desk-writing-that-travels)) |
| Exact small numbers point at people: asking every hour shows each paying reader arrive | Numbers for locked chapters are rounded, and left out until the month is over ([community 7.1.3](../spec/4-community.md#71-rules)) |
| A refund would have changed the numbers of a month that was already closed | It counts on the day the money goes back ([community 7.1.6](../spec/4-community.md#71-rules)) |
| Apps that reported once a day never told an author about readers who gave up. In a trial with 2,400 pretend readers, their last day never arrived | An app reports when the reader stops for now ([drafts D1](../spec/drafts.md#d1-reading-signals)) |
| A cover saved as SVG doesn't show when a link is shared in a chat | Every novel should have a cover as JPEG or PNG ([discovery 7.2](../spec/8-discovery.md#7-the-novels-web-page)) |
| A changed seal made a novel disappear from a list without a word | It waits for a person, who sees both seals ([identity 4.6.1](../spec/7-identity-and-rights.md#4-copyright-and-licensing)) |

## What fresh eyes found

For release candidate 4 we asked for two readings from the start: somebody who tries to build an app from the text alone, and somebody who only looks for holes.

| What they found | What changed |
|---|---|
| **We had written a lot, and read it too little.** 32,000 words for something that fits in two files. The steps for the simplest app were in three places, and the three didn't agree. | A third of the text is gone. The steps are in one place. What nobody has tried is in [drafts](../spec/drafts.md) |
| **A lock is only as good as the way around it.** We checked seals with care. But a thief who bought the author's old address didn't have to break the seal: leaving it out was enough | An app that has seen a seal once expects it ([permanence 4.10](../spec/6-permanence.md#4-signatures-and-key-pinning)) |
| **The recipe for changing a key had never been cooked.** Its steps were in an order that couldn't work | Every recipe in the standard now has a test case that follows it word for word |
| **"What you buy, you keep" was a promise without a mechanism.** The file never said which chapters were bought, and the app might not have saved them | The file says it, the app saves them, and we no longer say "forever" ([monetization §8](../spec/5-monetization.md#8-what-happens-when)) |
| **"Ignore what you don't know" is right for a novel, and wrong for a Library.** Each app that ignored a field also deleted it for all the others | Apps keep what they don't know ([readers 8.14](../spec/3-readers.md#8-merging-two-libraries)) |

## What we do differently now

- Before we add something, we ask what it replaces.
- Every lesson becomes a rule with a number, and a test or a line in the [edge cases](../tests/edge-cases.md).
- The standard says [which parts nobody has used yet](../spec/README.md#what-is-proven-and-what-isnt), so nobody mistakes a plan for something that works.
- We check novels at their real address, the way an app sees them, not only as files in a folder. Most first failures were there: [check yours](https://yashjadeja7.github.io/open-serial/check/).
