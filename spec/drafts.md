# Drafts

Ideas that are written down but **not part of Open Serial 1.0**, because no two programs have used them together yet. They may change or be dropped.

- An app or a tool that ignores this page follows the standard completely.
- The field names here are reserved: nobody uses them for something else. Files that already have them stay valid, because apps ignore what they don't know.
- A draft joins a 1.x version once two programs, written separately, use it with each other.

| | Draft | In one line |
|---|---|---|
| D1 | [Reading signals](#d1-reading-signals) | With the reader's yes, an app tells the author how the reading goes, without saying who read |
| D2 | [A recovery seal](#d2-a-recovery-seal) | A second key, kept in a drawer, that can name the next one |
| D3 | [Dated receipts](#d3-dated-receipts) | "This exact text existed on this day", says an outside service |
| D4 | [Comment counts](#d4-comment-counts) | How many comments each paragraph has, in one small answer |
| D5 | [Coins](#d5-coins) | Prices in the coins of a shared wallet |
| D6 | [Instant news](#d6-instant-news) | Apps and directories hear about a chapter within seconds |
| D7 | [Peer-to-peer links](#d7-peer-to-peer-links) | Copies that need no website |
| D8 | [Moods and music](#d8-moods-and-music) | A suggested feeling, or a track, for a scene |
| D9 | [A chapter's history](#d9-a-chapters-history) | Which text a corrected chapter had before |
| D10 | [Comics](#d10-comics) | Pictures to scroll through without gaps or jumps, or pages to turn, sealed, and with their words written down |
| D11 | [Following from Mastodon](#d11-following-from-mastodon) | A shared service posts new chapters there, so no author needs a server |

---

## D1. Reading signals

An author's host sees which files are fetched. It can't see whether anyone read them. With the reader's permission, an app can say how the reading went.

```json
"signals": { "api": "https://saltlantern.example/api/signals" }
```

**How to count readers without knowing them:** the reader's own phone knows whether it opened this chapter before. So it says "somebody started chapter 3 for the first time", once. A hundred of those are a hundred readers, and nobody was recognised.

**The address** is the same for every reader: no query, no `#` part, and it counts only in the public novel file. *Why:* an address made for one reader would be a hidden name tag.

**Asking.**
- Signals are off until the reader says yes. The app asks in its own words, says who gets what, and makes "No thanks" as easy as yes. If the address is on another host than the novel, it names that host.
- It asks once per novel, never in the middle of a chapter, and never a reader it knows is a child.
- The reader can stop at any time. What was already added to a total can't be taken out, and the app says so beforehand.
- Authors don't give or withhold anything because of the answer, and apps don't tell them about a no.

**Sending.** `POST {signals.api}` with one JSON body ([schema](../schema/signals.schema.json), examples: [one reader](../examples/analytics/signals.json), [an app's server adding up at least 10 readers](../examples/analytics/signals-combined.json)). `batch` is random and new for each body. At most 20 reports.

| Report | Sent | Says |
|---|---|---|
| `read` | Once per chapter per sitting | The chapter. The first time: `started`, `within` (how soon after release), `reached` (in quarters). At the end, the first time: `finished`. `minutes`, in steps of 5. |
| `active` | Once per calendar week and month in which the novel was read | `new`, `returning` or `back`; for `new` in the month also `via` and `campaign` |
| `offer` | The first time they see how to unlock a chapter | The chapter |
| `follow`, `unfollow` | When it happens | Nothing else |
| `highlight` | Only with a separate yes | Chapter, revision, paragraph number. Never the words. |

- A sitting ends when the app is closed or nothing moved for 30 minutes. Apps send then, and send what didn't get through the next time they open. Reports older than 7 days are dropped.
- Minutes are rounded up or down to a multiple of 5 **by chance**: 7 becomes 5 three times out of five, and 10 twice. Each number is vague and the totals still come out right.
- Nothing else is sent: no name, account, device number, other novels, exact time, place, chosen words. Requests carry no cookies, no `Authorization`, no referring page. Hosts accept a body labelled `text/plain`, so a web app can send it while closing.
- Answers: `202` accepted; `400` don't send it again; `429` later; `404` or `410` stop for this novel.

**The host** adds reports to daily totals and deletes the body within 24 hours. It keeps no network address or arrival time with them, ignores fields it doesn't know, never connects them with sign-ins, comments or purchases, and shows the totals to the author only. They can be faked, so they're never used for rankings, public numbers or payments.

The analytics file has room for these numbers ([community §7](4-community.md#7-author-analytics)): `starts`, `finishes`, `reached`, `went_on`, `kept`, `minutes`, `active`, `new`, `returning`, `back`, `within`, `saw_offer`, `sharing`. What each one means is in the [schema](../schema/analytics.schema.json). Tools say that they cover only readers who chose to share, and never multiply them up to "all readers".

---

## D2. A recovery seal

Today an author who loses their key makes a new one, and every reader is asked whether to trust it ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)). A second key, marked `"use": "recovery"` in the profile and kept on paper, could avoid that. It never signs novels. Its only job is to sign a profile that names the next key, and apps that remembered it take that key over without asking. A profile signed by the main key alone can't remove a recovery key: otherwise a thief with the main key throws it out first.

Nobody has built it. Apps that meet such a key today don't trust it for novels, which is right.

---

## D3. Dated receipts

An outside service can confirm "this exact file existed on this day". It gets only the fingerprint, never the text. Receipts go in `proof`, on an entry or on the novel:

```json
"proof": [ { "type": "rfc3161", "of": "sha256-RZ2d0C98lv+bTn/ibTtl9i+dRedvB31sO0ew58vMM3Y=",
             "url": "https://stamps.example/receipts/8c1f.tsr", "by": "Example Timestamp Service", "at": "2026-11-16T08:55:00+05:30" } ]
```

`type` is `rfc3161` or `opentimestamps`. `of` is the fingerprint of the text, now or before the last edit. The receipt at `url` is what counts; `by` and `at` are for people.

- Tools get the receipt **before** the chapter comes out. Afterwards, a thief could have one from the same day.
- Apps say "This text existed on 16 November 2026, says Example Timestamp Service". Never that it shows who wrote it.

---

## D4. Comment counts

`GET {api}/counts?entry=<id>` answers how many comments a chapter has, so an app can show a number beside each paragraph without loading them all ([schema](../schema/comment-counts.schema.json), [example](../examples/the-salt-lantern/comment-counts.json)):

```json
{ "spec": "1.0", "kind": "comment-counts", "entry": "low-tide", "total": 48, "paragraphs": { "3": 14, "20": 31 } }
```

Without `entry` it counts the whole novel's comments and has no `paragraphs`. Removed and hidden comments aren't counted. The paragraph numbers are those of the chapter as it is now; a host that can't work them out after an edit leaves `paragraphs` out. On `404` the app counts the comments it has loaded.

---

## D5. Coins

Card fees make very small charges expensive or impossible. A shared wallet would solve it: readers prepay, and spend coins across authors. Holding readers' money may need a licence (for example the RBI's rules on prepaid instruments in India), so nobody runs one, and this waits for legal advice.

A price in coins names the wallet that issued them, because "10 coins" means nothing without it: `{ "amount": 10, "currency": "coins", "issuer": "https://wallet.example" }`. The reader pays on the author's page as always. The account provider file reserves `wallet`.

---

## D6. Instant news

`push` in a novel file names a [WebSub](https://www.w3.org/TR/websub/) hub, a web standard that works for any file. The host tells it about each change, and services that subscribed hear within seconds instead of at their next check. A directory can name one too, for its lists. `peers` in a directory's info file names other directories it passes announcements on to; each one checks the novel itself.

---

## D7. Peer-to-peer links

`copies.p2p` lists peer-to-peer addresses of a novel's bundle ([permanence 5.3](6-permanence.md#53-bundles)). A bundle checks out wherever it came from, so nothing else is needed. One trap: a `magnet:` or `ipfs://` link is made from the bundle's contents, and the bundle contains the novel file. Write the link into the novel file, and the bundle changes, and so does the link. So only addresses that stay the same when the content changes (`ipns://`) belong here. The others go on the novel's web page.

---

## D8. Moods and music

`extras.moods` on an entry is a list of `{ scene, mood, music }`: a suggested feeling for a scene (counted as in [text §4](2-text.md#4-scenes-and-paragraph-numbers)), or for the whole chapter without `scene`. Words: `calm`, `happy`, `sad`, `romantic`, `tense`, `action`, `mysterious`, `eerie`, `epic`. An app can match a word to music it has the rights to. `music` is a suggested track `{ url, title, artist, license }`; `license` is required, because the author must have the right to share it. Apps play nothing unless the reader turned music on.

---

## D9. A chapter's history

`revision.previous_hash` is the fingerprint of the text a chapter had before its last edit. Together with a seal it says that the old and the new version come from the same author, so nobody can pass an old text off as the current one, or the other way round. It holds one step back, not the whole history.

---

## D10. Comics

A chapter can already be nothing but pictures ([text §5](2-text.md#5-pictures)). A webtoon is one long drawing cut into slices, and three things are missing for it: apps leave gaps between pictures, the page jumps while they load, and no seal covers them. Examples: [The Star That Slipped](../examples/tamsin-vale/star-that-slipped/) scrolls, and [Soot Borrows an Umbrella](../examples/tamsin-vale/soot-borrows-an-umbrella/) has pages that turn from right to left.

```json
{ "kind": "novel", "layout": "strip",
  "entries": [ { "id": "the-edge", "number": 1, "title": "The Edge", "access": "free", "published": "…",
    "content": "chapters/001.md", "content_hash": "sha256-…",
    "pictures": { "url": "chapters/001.pictures.json", "hash": "sha256-…", "size": 380308 } } ] }
```

**`layout`**, on the novel: `strip` means pictures to scroll through, like a webtoon. `pages` means pages to turn, like a manga; each picture is one page. Missing or unknown: a text, as always.

**`page_direction`**, on the novel: which way the pages turn, `ltr` or `rtl`. Missing or unknown: the way the text runs.

*Why not `direction`?* That one is about the text. English manga reads left to right, but its pages go right to left.

*Why not a `kind` of its own?* Apps skip a file whose `kind` they don't know. This way, an app that has never heard of comics still shows every picture.

**`pictures`**, on an entry, names the chapter's **picture list**, on the same host ([schema](../schema/pictures.schema.json)). `size` is all its pictures together, in bytes, so an app can say what a download takes.

```json
{ "spec": "1.0", "kind": "pictures",
  "items": [
    { "url": "001/03.webp", "width": 800, "height": 1280, "hash": "sha256-…",
      "transcript": [ { "who": "Pim", "text": "Sorry! Sorry!" }, { "text": "Three geese fly by." } ] },
    { "url": "001/04.webp", "width": 800, "height": 1280, "hash": "sha256-…", "transcript": [] }
  ] }
```

*Why a file of its own?* Every app downloads the novel file to look for news. 200 chapters of 60 pictures would be 12,000 more lines in it.

**The text still decides.** The chapter's text has every picture on a line of its own, and says which ones are shown and in which order. The list only adds to it, and each picture is in it once. An app finds a picture's place in the list by its full address ([core 1.4.1](1-core.md#1-shared-rules-for-every-file)). One that isn't in the list is shown like any picture today. One that is only in the list isn't shown. If the list doesn't load, the chapter opens without it.

**`transcript`** is what is said and what happens, in reading order and in the novel's language. One text serves blind readers, read-aloud, search and translation.
- `who` says it. Without `who`, it's a sound, a caption, or what the picture shows.
- A speech bubble that runs across a cut belongs to the picture it starts in.
- An empty list means that there is nothing to say: apps read nothing aloud there. Missing means that nobody has written it, and apps use the picture's description.
- It's plain text. Nothing in it is a style.

**Apps that show a strip:**
- Pictures fill the width of the reading column and touch each other: no gap, no frame, no round corners, no limit to their height. Text between them is shown as text.
- Space is kept from `width` and `height` before a picture loads. If the real picture has another shape, the real one counts, and is never stretched.
- With pictures turned off ([text 5.5](2-text.md#5-pictures)), the transcript stands in their place.

**Apps that show pages:**
- One picture fills the screen, whole, and in its own shape. Where the screen is wider than tall, two go side by side, with no gap between them.
- **A drawing over two pages** is one picture, wider than tall. It is never split and never shares the screen.
- **The first picture of a chapter is a cover** and stands alone. The others go two by two.
- **`page`**, on a picture in the list, says otherwise: `left`, `right`, or `center` for alone. A chapter that starts with a pair gives its first picture the side where reading starts: `left` for `ltr`, `right` for `rtl`. *Example:* `{ "url": "001/01.webp", "width": 1200, "height": 1800, "page": "right" }`.
- A picture of unknown size stands alone: it could be a wide one.
- Text between pictures gets a place of its own.
- Swipes, taps and arrow keys follow `page_direction`. The app's own buttons and the text don't.
- Readers can zoom, and can choose one page at a time.

[`tests/vectors/comic-pages.json`](../tests/vectors/comic-pages.json) has a case for each of these rules, and `sheetsOf` in [`tools/lib/pictures.js`](../tools/lib/pictures.js) follows them.

**Locked chapters.** A transcript tells the story. So a public file MUST NOT have `pictures` on a locked entry, and never on an `upcoming` one. The reader's private copy has it, and the list and its pictures load from the private address like the text. A host that keeps a removed chapter for its owners ([monetization 6.9](5-monetization.md#6-private-copies)) keeps the list with it. No `hash` is needed there ([permanence 3.2](6-permanence.md#3-fingerprints-hashes)).

**Seals.** The sealed novel file holds the list's fingerprint, and the list holds those of the pictures. A novel that is sealed and has picture lists needs all of them. A picture that doesn't fit counts as changed ([permanence 4.9](6-permanence.md#4-signatures-and-key-pinning) first), and the app says so in its place instead of showing it. Mirrors and bundles include the lists.

**Writing tools** cut long pictures into slices of at most 4096 px and 2 MB, measure them after turning them upright, and take each picture's description in the text from its transcript, so nobody has to write both. They never cut a page: one that is too big is made smaller.

---

## D11. Following from Mastodon

Mastodon and the apps it talks to send messages between servers. Authors here don't need a server, so a **bridge** does it for them: one service that gives a novel an account there and posts when a chapter comes out. It is an extension ([V5](README.md#versions-and-extensions)): only a bridge has to know it.

```json
"extensions": {
  "https://openserial.example/ext/bridge/1": { "service": "https://bridge.example/", "name": "salt-lantern" }
}
```

- **`service`** is the bridge the author chose, and the only one that may use this. Another bridge that finds the novel leaves it alone.
- **`name`** is what the novel is called there: `@salt-lantern@bridge.example`. Small letters, numbers and dashes, 2 to 30 of them, with no dash at either end.

**The novel file is the permission.** A bridge gives a novel an account only while the novel file at its own address (`self`) says so. Anybody may tell a bridge to look, because that alone changes nothing. If the novel was sealed, a file with another author's seal, or with none, changes nothing until it fits again: nothing is posted, and nothing is deleted ([permanence §4](6-permanence.md#4-signatures-and-key-pinning)).

**Telling the bridge.** `POST <service>novels` with `{ "novel": "<address of novel.json>" }`, the way an app asks a club ([discovery §4](8-discovery.md#4-announcing-a-novel)). It answers `{ "state": "on", "handle", "name", "page", "followers" }`, or an `error` with a `message` for people. Apps do this after publishing. In between, the bridge looks at the usual pace ([core 12.3](1-core.md#123-checking-for-updates)).

**What a bridge posts:**
- One short post for each new chapter or extra: its name, its `summary`, the cover and a [share link](3-readers.md#10-sharing). **Never a chapter's text, locked or free.** For a locked chapter it says so, and when it becomes free.
- **Nothing old.** What came out before the switch isn't posted, and neither is an old chapter that is added to the file later. Many at the same moment become one post.
- A chapter with a date in the future waits for that date.
- Novels rated above `teen`, and novels and chapters with `warnings`, go behind the content warning of the other network. A novel without a `rating` isn't taken. If the rating goes missing later, nothing new is posted until it is back, and what was behind a content warning stays there.
- When a title or a warning is corrected, the post is too. When a chapter leaves the novel file, the post is deleted, however old it is. A post about several chapters loses that one.

**What ends it.** The extension is gone, or the novel is `unlisted`, `private` or `gone`: the bridge deletes the account and its posts, and asks every server that has them to do the same. For a novel that was sealed, only a file with the right seal can say so. A bare `410` can't: whoever gets hold of the address could send it ([core 13.3](1-core.md#133-taking-down)). A new name takes effect only when the bridge can give it; until then the account stays as it is. A novel that can't be reached isn't gone ([core 12.3.3](1-core.md#123-checking-for-updates)). A move is followed ([core 13.2](1-core.md#132-moving)), and the account and its followers stay.

**Writing tools** leave it off until the author says yes, and say first that a post which has reached other servers can be asked back, but that nobody can make them delete it. They don't write the extension into an `unlisted` novel.

**What a bridge keeps about followers** is what it needs to send them posts, and only while they follow. It shows how many there are, never who. It says where to complain, and can block servers and people.

[`bridge/`](../bridge/README.md) follows these rules. It hasn't been tried with a real Mastodon server yet.
