# Example comic: *Soot Borrows an Umbrella*

One chapter of a comic with pages, made for the [comics draft](../../../spec/drafts.md#d10-comics). It isn't part of the standard yet. Tamsin Vale is made up, and the pages were drawn with code for this project ([CC BY 4.0](../../../LICENSE-SPEC)).

| File | Shows |
|---|---|
| `novel.json` | `layout: "pages"`, and `page_direction: "rtl"` beside English text |
| `novel.json.sig` | A seal that covers the pictures too (made with the public **example** key; never use it for real) |
| `chapters/001.md` | The chapter as every app can read it: six pictures with descriptions |
| `chapters/001.pictures.json` | The picture list: sizes, fingerprints and the transcript |
| `chapters/001/` | Six pages. Five are 800 × 1200 px, and the fourth is 1600 × 1200 px |

## Things to notice

- **It turns from right to left,** and so do the panels on each page. The words stay left to right.
- **On a wide screen** the cover stands alone. Then come pages 2 and 3 with 2 on the right, the drawing over two pages, and pages 5 and 6.
- **The fourth picture is wider than tall,** so it's a drawing over two pages. Nothing else marks it.
- **An app that doesn't know comics** shows six pictures below each other, in the right order.
