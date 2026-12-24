# Changes

Every file made for an earlier release candidate stays valid. Why things changed, told as stories: [what we learned](../docs/learnings.md).

## Release Candidate 4 (2026-12-24)

Two people read the whole standard for the first time: one tried to build an app from it, one looked for holes. This version is what they found.

**Shorter.** About a third of the text is gone. What two programs have never tried together moved to [drafts](drafts.md): reading signals, recovery seals, dated receipts, comment counts, coins, instant news, peer-to-peer links, moods. Five parts are [the standard](README.md#the-documents); the other four are companions that an app is complete without.

**Holes closed.** Programs that followed rc.3 should look at these:

| What was wrong | Now |
|---|---|
| **Seals: whoever buys an author's expired address could throw out the author's key** by calling it revoked, or by simply leaving the seal out. | A remembered key is tried first. An unsealed profile can't take it away, and a seal that disappears counts as "changed" ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning), 4.3.1, 4.10). |
| **Changing keys didn't work as written:** the steps were in an order that broke the new seal. | New order ([permanence 4.3](6-permanence.md#4-signatures-and-key-pinning)). |
| **Private copies never said which chapters a reader owns.** Apps had to guess what stays when a subscription ends. | `"owned": true`, and `reader.refunded` ([monetization 6.1](5-monetization.md#6-private-copies), [§8](5-monetization.md#8-what-happens-when)). |
| "What you buy, you keep" relied on a copy the app might never have downloaded. | Apps save bought chapters at once ([monetization §8](5-monetization.md#8-what-happens-when)). |
| Buyers weren't told that their copy is marked. | They are, before they pay ([monetization 9.2](5-monetization.md#9-leaks-and-tracing)). |
| A renumbered chapter moved every reader's place. | Forgotten chapters go in between, like `3.5` ([core 3.2.2](1-core.md#32-rules)). |
| A phone with a wrong clock won every merge; an app that didn't know a field deleted it for all the others; bookmarks stayed behind when a novel moved. | [Readers 8.12–8.14](3-readers.md#8-merging-two-libraries). |
| Moving a novel to another folder of the same site asked every reader. | Followed without asking ([core 13.2.1](1-core.md#132-moving)). |
| It wasn't said what services must allow so that web apps can use them, or how a server fetches strangers' addresses safely. | [Core 13.1.1 and 13.1.8](1-core.md#131-hosting). |
| Broken files, and "has this chapter changed?", were left to each app. | [Core 1.10](1-core.md#1-shared-rules-for-every-file), [core 3.4.4](1-core.md#34-edits). |

**Gone from the format,** because nothing used them: `moved_from`, `schedule.rule`/`start`/`time_zone`, `ai.search` (use [`unlisted`](8-discovery.md#104-authors-who-dont-want-to-be-listed)). Old files that have them stay valid.

**Ready for success.** We asked what would break if a million people used this ([six pictures](../docs/when-it-works.md)):

| What | Where |
|---|---|
| Apps ask for news in the novel's own rhythm, and a novel file holds about 200 chapters | [Core 12.3](1-core.md#123-checking-for-updates), [§5](1-core.md#5-long-novels) |
| Readings above Japanese and Chinese characters: `{漢字\|かんじ}`. Lines and word counts work without spaces | [Text 1.1](2-text.md#1-the-whole-language), [6.5](2-text.md#65-readings-above-characters) |
| `page` on an entry: a chapter that is read on the author's own site | [Monetization 2.3](5-monetization.md#23-every-locked-entry-must-be-obtainable) |
| An ordinary web page beside every free chapter | [Discovery 7.3](8-discovery.md#7-the-novels-web-page) |
| Publishing and saving a desk send only what changed (`PATCH`) | [Publishing §3](9-publishing.md) |

**New, all optional:** `page` on entries; `owned` and `refunded` in private copies; `keys` in a Library's follows; `updated` in author profiles.

## Earlier

- **rc.3 (2026-12-23).** The smallest novel as the first page, three levels for reading apps, [publishing](9-publishing.md) from an account, numbers for authors, plain words about copyright and seals.
- **rc.2 (2026-12-17).** Questions from building an author's host and an account service.
- **rc.1 (2026-11-29).** The first complete version, hardened after a review and tried in two apps.
- **0.1 (2026-11-29).** First draft.

## Ideas for 2.0

Breaking changes, so they wait: one word for the three things called `private`; `address` instead of `self`; `seal` instead of `signature`; dates in the Library with one meaning each. None of them is worth a 2.0 alone.
