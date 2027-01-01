# Example comic: *The Star That Slipped*

One chapter of a comic to scroll through, made for the [comics draft](../../../spec/drafts.md#d10-comics). It isn't part of the standard yet. Tamsin Vale is made up, and the drawing was made with code for this project ([CC BY 4.0](../../../LICENSE-SPEC)).

| File | Shows |
|---|---|
| `novel.json` | `layout: "strip"`, and `pictures` on the chapter |
| `novel.json.sig` | A seal that covers the pictures too: novel file → picture list → picture (made with the public **example** key; never use it for real) |
| `chapters/001.md` | The chapter as every app can read it: eight pictures with descriptions |
| `chapters/001.pictures.json` | The picture list: sizes, fingerprints and the transcript |
| `chapters/001/` | Eight slices of 800 × 1280 px |
| `drawing.svg` | The whole drawing, 800 × 10,240 px, before it was cut. Apps don't need it |

## Things to notice

- **The cuts go through the drawing:** the moon, the trail, the fishing rod and a speech bubble. A gap of one pixel between two slices shows at once.
- **Slice 4 has an empty transcript.** Nobody says anything, so read-aloud skips it.
- **"Is it far, morning?" runs across the last cut.** It belongs to slice 7, where its bubble starts.
