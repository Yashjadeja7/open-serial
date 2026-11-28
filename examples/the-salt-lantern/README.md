# Example novel: *The Salt Lantern*

A short original story, written to show every part of the spec working together. The author, "Tamsin Vale", is made up.

Pretend this whole folder is hosted at `https://saltlantern.example/` (`.example` is a domain reserved for examples, so it never points anywhere real).

## What each file is

| File | What it is | Spec section |
|---|---|---|
| `novel.json` | The **novel file**: the table of contents that reader apps follow | §4, §5 |
| `chapters/001-low-tide.md` | Free chapter. Uses **bold**, *italic* and a scene break. Has **narration audio** and a whole-chapter **mood**. | §6, §7 |
| `chapters/002-the-second-path.md` | Free chapter with three scenes, each with its own **mood**. Scene 3 also suggests a **music track**. | §7.3 |
| `chapters/003-what-ilse-kept.md` | Free chapter. Uses **headings** and **underline** (`++…++`). Has an **author voice note**. | §6, §7.2 |
| `glossary.json` | Characters, places and terms, each tagged with the chapter where it first appears | §7.4 |
| `cover.svg` | Cover image | §4 |
| `private/` | **Stands in for the author's server.** Never shared publicly in real life. | §8 |
| `private/004-the-drowned-bell.md` | The text of locked chapter 4 | §8 |
| `private/novel.reader-copy.json` | One paying reader's **personal copy** of the novel file. It has a secret address and includes the link to chapter 4. | §8 |

## Things to notice

- **Chapter 4 is in `novel.json`, but its text isn't.** Readers can see the chapter exists, what it costs (5 coins) and when it turns free (3 Jan 2027). The public file has no link to the text.
- **The `.md` files contain only the story.** The title, date and price live in `novel.json`, so the two can never disagree.
- **Scene numbers come from the scene breaks.** Chapter 2 has two `* * *` lines, so it has three scenes, and `novel.json` gives each one a mood.
- **The audio and music files don't exist.** `audio/` and `music/` are placeholder links. The spec only needs to show where they *would* go.
- **The reader copy uses full addresses** (`https://…`) for files in the public folder. Links are worked out relative to the file they appear in, and the private copy lives at a different address.
