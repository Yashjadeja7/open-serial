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

Today an author who loses their key makes a new one, and every reader is asked whether to trust it ([permanence 4.3](6-permanence.md#4-signatures-and-key-pinning)). With a recovery seal nobody has to be asked. The author makes a second key, marks it `"use": "recovery"` in the profile, and puts its secret part away on paper. Its only job is to say which key comes next:

1. Apps remember recovery keys together with the main key: those in the profile when they first pin the author, and later ones only if a pinned main key signed the profile that adds them.
2. If the main key is lost or stolen, the author signs a profile (`author.json.sig`) with the recovery key, naming the new main key. Apps that remember that recovery key pin the new key without a warning.
3. A recovery key never signs novels, and apps refuse a novel signed by one.
4. A profile signed only by a main key can't take away a recovery key an app remembers. *Why:* otherwise a thief with the main key throws out the recovery key first.

Apps that don't know `use` warn about the new key, as today. (`newKeysAccepted` in [`tools/lib/integrity.js`](../tools/lib/integrity.js), and Serial Reader, follow this draft. No writing tool makes a recovery seal yet.)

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
