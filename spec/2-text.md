# 2. Chapter text: Serial Markdown

Chapter text is a `.md` file in **Serial Markdown**: a small, fixed part of Markdown (the simple formatting style many writing tools already use), plus underline.

It is small on purpose, because every app must show every chapter the same way. Use the [reference parser](../tools/lib/serial-markdown.js) (one file, no dependencies), or write your own and run the [test cases](../tests/vectors/serial-markdown.json), which work in any programming language.

---

## 1. The whole language

| You write | Reader sees |
|---|---|
| A blank line | New paragraph |
| Lines next to each other | One paragraph (joined with a space) |
| `\` at the end of a line | A line break (poems, letters) |
| `**bold**`, `*italic*`, `***both***` | **bold**, *italic*, ***both*** |
| `++underline++` | underlined text |
| `# Heading`, `## …`, `### …` | Headings |
| `* * *` alone on a line | Scene break |
| `> text` | A set-apart block: letters, signs, messages, "status windows" |
| `![description](picture.png)` alone on a line | A picture from the same host |
| `{漢字\|かんじ}` | A small reading above Chinese or Japanese characters (§6.5) |
| `\*` | A real `*` |

Everything else (HTML, links, lists, tables, code) shows as **plain text, exactly as typed**.

- **1.1 Chinese and Japanese** are written without spaces. So next to one of their characters, lines join **without** a space. And where words are counted (`word_count`, reading time), each of their characters counts as one word. "One of their characters" means U+2E80–U+9FFF, U+F900–U+FAFF, U+FF00–U+FFEF and U+20000–U+3FFFF.

---

## 2. Files

- **2.1** UTF-8 plain text. LF, CRLF and CR line endings are all fine. A byte-order mark at the start is ignored.
- **2.2** No front-matter (a header between `---` lines): chapter details live in the novel file.
- **2.3** Don't repeat the chapter's title at the top. Apps show it from the novel file.
- **2.4** Apps MUST NOT change the words or characters of the text. Fonts, sizes and spacing are the app's choice.
  *Why:* the text is the author's. This also keeps per-reader tracing marks intact ([monetization §9](5-monetization.md#9-leaks-and-tracing)).

---

## 3. Blocks (line by line)

| A line that is… | Becomes |
|---|---|
| Empty, or only spaces | The end of the current paragraph |
| Starting with `>` | Part of a set-apart block |
| Only 3 or more `*`, or 3 or more `-`, with optional spaces between | A scene break |
| `#`, `##` or `###`, a space, then text | A heading |
| `![description](link)` and nothing else | A picture (§5) |
| Anything else | Part of a paragraph |

- **3.1** Spaces at the start of a line are ignored. Heading, `>` and picture markers must start within the first three spaces.
- **3.2** A heading, scene break, picture or `>` line ends the paragraph before it, even without a blank line.
- **3.3** `####` or deeper, `#` with nothing after it, and `#word` are plain text.
- **3.4 Set-apart blocks.** Lines starting with `>` (plus one optional space) form one block. A `>` line with nothing else starts a new paragraph inside it. The block ends at the first line without `>`. Inside: paragraphs and inline styles only.
- **3.5** Writing tools SHOULD write scene breaks as `* * *`. Apps MUST accept all the forms in the table (`***`, `---`), because pasted text uses them.
- **3.6** A scene break at the very start or end, or straight after another, is ignored.

---

## 4. Scenes and paragraph numbers

- **Scenes** are counted by scene breaks: two breaks make three scenes, and none makes one. Breaks ignored under 3.6 don't count.
- **Paragraph numbers** count every block except scene breaks: paragraphs, headings, set-apart blocks (one each) and pictures, starting at 1. Comments, highlights and share links use them.

---

## 5. Pictures

```
![A green bronze bell, half-buried in grey mud.](images/bell.png)
```

- **5.1** A picture line is alone on its line. A picture inside a sentence is plain text.
- **5.2** The description MUST NOT be empty. Screen readers and read-aloud use it.
- **5.3** The link MUST be relative: no `https:`, `data:` or other scheme, no leading `//`, and **no backslash anywhere**. After working out the full address from the chapter's address, apps MUST check it is on the **same host as the chapter**, and show the line as plain text if not.
  *Why:* a picture from another site could track readers or leak a paying reader's private address. Browsers treat `\` like `/`, so `/\evil.example/x.png` would leave the host.
- **5.4** Formats: PNG, JPEG, WebP, GIF (including animated), AVIF, SVG. Keep each under 2 MB and 4096 px.
- **5.5** Apps MUST show pictures in a way that can't run code (for example an HTML `<img>`, never by inserting SVG into the page). Apps SHOULD pause animations when the device asks for reduced motion, and SHOULD let readers turn pictures off.
- **5.6** In a locked chapter, pictures load from the reader's private address, so only buyers get them.
- **5.7 SVG files** can contain a program. That's harmless in an app that follows 5.5, but not when someone opens the picture's own address: there it runs as part of the author's site. So writing tools SHOULD refuse SVG files with scripts, event handlers (`onload="…"`) or links to other files, and hosts SHOULD send SVG with `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.
- **5.8 Photos** carry hidden details, such as the place they were taken. Writing tools MUST remove them ([identity 2.5](7-identity-and-rights.md#2-pen-names-and-anonymity)). Two traps: turn the picture upright *before* removing the details, because "turn me" is one of them; and convert or refuse AVIF if you can't clean it safely.

---

## 6. Inline styles

### 6.1 Markers

`*` italic · `**` bold · `***` bold and italic · `++` underline. A run of 4 or more `*`, or a `+` run that isn't exactly 2, is plain text.

### 6.2 How markers pair up

1. A marker can **open** a style if the next character exists and isn't whitespace.
2. A marker can **close** a style if the previous character exists and isn't whitespace. (Whitespace includes non-breaking spaces.)
3. Reading left to right, a marker that can close looks back for the nearest open marker of **the same kind** (`*` with `*`, `**` with `**`, `++` with `++`). If it finds one, the text between gets the style, and any unpaired open markers in between become plain text.
4. Otherwise, if it can open, it waits to be closed.
5. Markers that never pair are plain text.

| Input | Result |
|---|---|
| `*a **b** c*` | Bold inside italic: different kinds nest |
| `5 * 3 = 15` | Unchanged (spaces on both sides) |
| `2*3*4` | "3" in italics (write `2\*3\*4` to avoid it) |
| `**not closed` | Unchanged |
| `*a **b* c**` | `a **b` in italics, then ` c**`: overlaps aren't supported, so the first complete pair wins |

### 6.3 Limits

- **6.3.1** Styles nest at most **5 levels** deep (`***` counts as two). Pairs are found from the inside out, so when a sixth pair is wrapped around five, that outermost pair is plain text.
- **6.3.2** Only the first **1,000** markers in a paragraph count. Later ones are plain text.

*Why:* without limits, a hostile chapter could freeze or crash an app. Real writing never comes close.

### 6.4 Escapes and line breaks

- A backslash before any of ``\ * + # > ! [ ] ( ) { | } - _ ` `` shows that character as-is. Before anything else it's just a backslash (`C:\Users` stays as typed).
- A line ending in an **odd** number of backslashes, followed by another line of the same paragraph, gets a line break (the last backslash is removed). On a paragraph's last line, the backslash is shown as-is.

### 6.5 Readings above characters

`{漢字|かんじ}` shows the second part small above the first (in HTML: `<ruby>漢字<rt>かんじ</rt></ruby>`). Japanese novels do this for rare characters and invented names: `{火球|ファイアボール}`.

- **6.5.1** Both parts have at least one character, and neither has `{`, `|`, `}`, a backslash or a line break in it. At least one part has a Chinese or Japanese character (1.1). Anything else is plain text, so `{HP|MP}` in a status window stays as typed. Nothing inside is a style.
- **6.5.2** The first part is the text. Search, highlights, quotes and word counts use only that. Read-aloud SHOULD say the second.
- **6.5.3** Chinese and Japanese have no slanted letters. Apps SHOULD show italics in them as dots beside the characters (CSS `text-emphasis`).

---

## 7. Author notes

Author notes (`extras.notes`) use paragraphs and inline styles, plus **links**:

```
Thanks for reading! Join the [Saltmere reader community](https://community.example/saltmere).
```

- **7.1** Only `https` links work. `http:`, `javascript:` and relative links are plain text.
- **7.2** Headings, pictures, scene breaks and set-apart blocks are plain text in notes.
- **7.3** Apps show a link's domain and open links outside the reading view.

*Why links only in notes?* Authors need to point readers to their community and support pages. Links inside the story invite spam and phishing, and break immersion.

---

## 8. Safety rules for apps

- **8.1** Never insert chapter text into a page as HTML. Build the view from the parsed structure, or escape everything.
- **8.2** Pictures only from same-host relative links (§5.3), shown so they can't run code (§5.5).
- **8.3** Respect the limits in §6.3.
- **8.4** Writing tools SHOULD warn before publishing about front-matter, non-standard scene breaks, HTML, links, lists, unpaired markers, pictures without descriptions, and invisible characters. The reference `lint()` does this.

---

## 9. Not included, and why

| Not included | Why |
|---|---|
| Links in the story | Spam and phishing. Use author notes. |
| Lists, tables, code | Rare in fiction. Each one makes every app harder to build. |
| Colours, fonts, sizes | The reader chooses those in their app. |
| Footnotes | A candidate for an extension. The glossary covers most uses. |
| Raw HTML | Safety. |

New formatting can only join a 1.x version if older apps would show it acceptably as plain text.
