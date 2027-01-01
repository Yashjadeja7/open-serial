# Example novel: *The Salt Lantern*

A short original story showing every part of the standard, and the [drafts](../../spec/drafts.md) too, so you can see that your app copes with fields it doesn't know. The author, "Tamsin Vale", is made up. Her profile, two other novels and a comic are in [`../tamsin-vale/`](../tamsin-vale/). Pretend this folder is hosted at `https://saltlantern.example/` (`.example` domains are reserved for examples).

| File | Shows |
|---|---|
| `novel.json` | The novel file: newest entries, volumes, rating, warnings, links, translation, sequel, `connect`, **seven offers** (two subscription tiers, day pass, free-every-23-hours, bundle on sale, whole book, tip), permanent copies, archive list. Also the next chapters (`upcoming`, `schedule`), the author's AI wishes and how the story was made (`ai`, `made`), campaign tags, and the page to manage payments (`connect.manage`). Drafts: a dated receipt (`proof`), an address for `signals`, a price in coins |
| `novel.json.sig` | The author's signature, or seal (made with the public **example** key; never use it for real) |
| `archive-001.json` | Chapters 1–2, moved out of the main file the way long novels do it |
| `chapters/001-low-tide.md` | Bold, italic, scene break, a **picture**; narration audio, and a mood (a draft) |
| `chapters/002-the-second-path.md` | Three scenes; moods and music (a draft) |
| `chapters/003-what-ilse-kept.md` | Headings and underline; a voice note and a written note with a link; revision 2 |
| `chapters/003b-ilse-at-twenty-two.md` | A side story (`extra`, number 3.5) with a `>` block |
| `notices/schedule.md` | An author announcement (`notice`) |
| `glossary.json` | Characters, places and terms with spoiler protection |
| `comments-page.json` | A comments API response: author reply, paragraph comment with its quote, spoiler, deleted comment |
| `comment-counts.json` | How many comments each paragraph has (a draft) |
| `private/novel.reader-copy.json` | One paying reader's **private copy** (an overlay): the text of chapter 4, which they bought (`owned`), and its narration; their supporter level and subscription |
| `private/004-the-drowned-bell.md` | The locked chapter's text |

`private/` stands in for what the author's server sends one reader. It would never be public.

## Things to notice

- **Chapter 4 is locked and can be obtained seven ways:** its own price (₹10, $0.25 or 10 coins from a named wallet), either subscription tier, the day pass, waiting 23 hours, the Part One bundle, or the whole book. It's also free for everyone from 3 Jan 2027.
- **Its narration is paid:** the public file says narration exists but has no link. The private copy has the link.
- **The private copy is tiny.** It only adds what this reader unlocked. Titles, prices and everything else come from the public file.
- **Every chapter has a `content_hash`** and the archive has a `hash`. With the signature, they show that nothing was changed since the author sealed it. They don't show who wrote it ([identity §4](../../spec/7-identity-and-rights.md#4-copyright-and-licensing)).
- **The audio and music files don't exist;** they're placeholder links.

Check everything: `node tools/validate.js examples`
