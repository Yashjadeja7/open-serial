# Findings from end-to-end testing

Every problem the cross-app tests found, where it was, and what was done. "Test harness" problems were mistakes in the tests themselves, listed so the next person doesn't repeat them.

## Round 1

| # | Where | Problem | Fix |
|---|---|---|---|
| 1 | **Spec validator** | A chapter picture linking to another website (already an error under the text rules) was *also* reported as a "missing local file", a confusing duplicate. | The validator only looks for same-host pictures as files (`tools/validate.js`). |
| 2 | **Reader app** | Once a novel was opened, the app kept that copy for the whole session: reopening the novel or its link didn't show new chapters or edits until a reload or the 15-minute background check. | Reported to the reader app. Fixed there: a reader deliberately opening a page gets a fresh (cheap, conditional) copy. The spec now states the rule plainly (core 12.3.1: the 15-minute minimum is for **automatic** checks). |
| 3 | **Spec** (from both apps' building notes) | Gaps found while implementing: web apps can't read `Retry-After` without an expose header; `total_entries` counts notices; archives and the novel page; apps don't know a novel is signed without asking for `.sig`; reading position had no chapter number; "new" after an import was undefined; unchecked copies; bundle contents; per-reader wait offers; share links without a page; half-finished uploads. | Spec updated (all additive, nothing breaks): `total_chapters`, `signature` hint, `wait_until`, `progress.number`, core 12.3.1–12.3.1a, 13.1.1, 13.1.5, readers 3.2/3.4/10.1.3, permanence 5.2.1a, 5.3.1/5.3.1a/5.4. New tests and edge-case rows. |

### What worked first time (no bugs found)

- **720 random publishes** (12 seeds × 60 steps of adding, editing, deleting, scheduling, locking, unlocking and news): after every one, the reader saw exactly what the author intended, the validator found no errors, signatures checked out, and `updated` never went backwards.
- Scheduling and early access never leaked text early (checked byte by byte in every published file).
- Early access with every way to pay (subscription, pass, wait, bundle, whole book, coins) listed identically by both apps.
- 320-chapter novel: archives created once and never changed afterwards; the reader read all of them and checked their fingerprints.
- One author with three novels on two domains, an Arabic (right-to-left) novel and an official translation: all verified by the reader.
- Republishing with no changes produced byte-identical files, so readers aren't woken for nothing.
- Hostile chapter text (HTML, scripts, fake pictures, thousands of markers) was blocked by the author app where the spec forbids it, and shown as harmless text by the reader otherwise.
- The author app's permanent-copy ZIP was accepted by the reader app.

### Test harness lessons

- Node's built-in `fetch` reuses idle connections. After a slow publish, the pretend host had closed them, so one download failed and the reader (correctly) fell back to its saved copy. The pretend host now closes each connection after replying.
- "Publish finished" must be detected by the result heading, not by words that also appear in the page's introduction.
- The author app renames the "Now" choice to "Published (date)" once chosen; tests must look for the new name.

## Round 2

Skipped for now at the project owner's request. After the fixes above, a quick regression run (journey and multi-author scenarios, 18 tests) passed. Re-run everything any time with `npm test` and `npm run test:ui` in this folder.
