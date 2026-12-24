# 9. Publishing: from the writing desk to readers

A companion to the standard, for makers of writing tools and account services: how a tool saves an author's work to an account, and puts a finished novel online with one press. Reader apps don't need it, and neither does an author who has a web host.

Schemas: [desk](../schema/desk.schema.json), [site](../schema/site.schema.json), [publishing status](../schema/publish-status.schema.json), [locked key](../schema/locked-key.schema.json). Examples: [`examples/author-account/`](../examples/author-account/). Working code: the reference account service ([`provider/`](../provider/README.md)).

---

## 1. What this is for

Sign in, write, press Publish. The drafts open on any device, and Sunday's chapter comes out on Sunday, even if the author's laptop is off. Three promises hold it together:

- **1.1 The seal stays with the author.** The secret key MUST NOT be sent to the service. Everything is built and sealed on the author's device; the service only keeps finished files and hands them out.
  *Why:* then nobody who runs the service, or breaks into it, can publish as the author without readers' apps noticing.
- **1.2 No lock-in.** What the service hands out is an ordinary novel folder that works on any other web host.
- **1.5** The service MUST NOT use what authors keep there for anything else: not for advertising or training AI, and not for "improving the service".

**Signing in** works like in a reader app ([readers §6](3-readers.md#6-accounts-one-login-across-apps-optional)). The tool asks for `openserial:desk` to save drafts and `openserial:publish` to put novels online. A service offers one or both by naming their addresses in `/.well-known/openserial.json`:

```json
"desk": "https://accounts.readers.example/api/desk",
"publish": "https://accounts.readers.example/api/publish"
```

- **1.4** All requests below carry `Authorization: Bearer …`. Answers to them are `Cache-Control: no-store` and `Vary: Authorization`, let web apps in ([core 13.1.1](1-core.md#131-hosting)), and report problems as `{ "error": "<short word>", "error_description": "<a sentence for people>" }`.
- **1.4.1** Where an `etag` stands inside JSON it has no quotes. In `If-Match`, services accept it with quotes, without, or with `W/` in front.

### The whole thing in six requests

```
PUT  {publish}/name                      { "name": "rhea" }        → 200  the address: https://host.example/@rhea/
PUT  {publish}/site    If-Match: "empty"  { list of files }         → 409  missing: [ "sha256-JPcV…", "sha256-a5uZ…" ]
PUT  {publish}/files/sha256-JPcV…         the bytes of novel.json   → 201
PUT  {publish}/files/sha256-a5uZ…         the bytes of 1.md         → 201
PUT  {publish}/site    If-Match: "empty"  { the same list }         → 200  it's online
GET  https://host.example/@rhea/my-novel/novel.json                → 200  readers can read
```

---

## 2. Files are sent once

Both the desk and the site are **lists of files**: which path holds which file, named by its fingerprint ([permanence §3](6-permanence.md#3-fingerprints-hashes)).

```json
"files": { "my-novel/1.md": { "hash": "sha256-a5uZy+ShnvX9mR1vjtT0HoG8SvzcxaYkqtOCEmgUKmA=", "size": 104 } }
```

*Why:* a book with 300 chapters changes one file a day. Only that file travels.

| Request | Answers |
|---|---|
| `PUT {desk or publish}/files/<name>` with the bytes | `201` stored · `204` it was already there · `400` that isn't a fingerprint · `413` too large · `422` the bytes don't match the fingerprint · `507` the account's space is full |
| `GET {desk or publish}/files/<name>` | The bytes, or `404` |

- **2.1** In an address, the fingerprint is written with `-` and `_` instead of `+` and `/`, and without the `=` at the end: `sha256-a5uZy-ShnvX9mR1vjtT0HoG8SvzcxaYkqtOCEmgUKmA`. Inside JSON (`hash`, `missing`) it's always the ordinary form.
- **2.2** The service MUST check the bytes against the fingerprint before it keeps them.
- **2.3** An account sees only files it sent itself. Asking for somebody else's file answers `404`, the same as a file nobody has.
  *Why:* otherwise anyone who guesses a text could ask "does somebody have this in their drafts?".
- **2.4** The desk and the site share one store, so a chapter that is already on the desk isn't sent again to be published.
- **2.5** A file that no list names any more MAY be deleted, but not within a day of being sent, or of being named in a list the service has just answered.
- **2.6 Paths** are plain: parts joined with `/`, at most 300 characters. No empty parts, no `.` or `..`, no `/` at the start, no backslashes or control characters. At most 20,000 files in one list.
- **2.7** Services say their limits, and SHOULD take files of at least 4 MB and give each author at least 50 MB.

---

## 3. The desk: writing that travels

A desk is everything the writing tool keeps: drafts, notes, pictures, settings ([example](../examples/author-account/desk.json)).

| Request | Answers |
|---|---|
| `GET {desk}` | `{ "desks": [ { "name", "updated", "size" } ], "limits": { "file", "total", "used" } }`, in bytes |
| `GET {desk}/<name>` | The list, with an `ETag`. A desk that was never saved is an empty list with `ETag: "empty"`. `304` if nothing changed. |
| `PUT {desk}/<name>` with `If-Match: <ETag>` | `204` and the new `ETag` · `409` with `"missing": [ … ]`: send these files first, then try again · `412` another device saved since · `422` something in the list is wrong (`"problems": [ … ]`) · `428` the `If-Match` is missing |
| `PATCH {desk}/<name>` with `If-Match: <ETag>` | The same, with only what changed since that `ETag` (3.6) |
| `DELETE {desk}/<name>` | `204` |

- **3.1** Desk names use small letters, digits and `-`, up to 40. Tools SHOULD use one name for their one desk.
- **3.2 Two devices.** After a `412`, the tool gets the desk again, **merges**, and saves the merged list. It MUST NOT simply overwrite. If both devices changed the same chapter, it keeps both texts and lets the author choose.
  *Why:* a lost evening of writing is the worst thing this software can do.
- **3.2.1** To merge well, a tool remembers what it last saved and compares both sides with that. Without such a memory (a new device), something filled in wins over something empty.
- **3.3** The service MUST encrypt desks when stored, MUST NOT read them, and MUST NOT show them to anyone else.
- **3.4** Tools MUST NOT put secret keys on a desk, except locked as in §8. Sign-in tokens never go there.
- **3.5 What's inside is up to the tool.** So that another tool can at least find the texts, tools SHOULD keep one folder per novel, `novels/<folder>/`, with each chapter as a Serial Markdown file, `novels/<folder>/texts/<entry id>.md`, named by the id it will have when published.
- **3.6 Only what changed.** A `PATCH` has the new and changed files in `files` and the paths that go in `remove`: `{ "spec": "1.0", "kind": "desk", "files": { … }, "remove": [ "novels/salt/texts/old.md" ] }`. A tool that saves while somebody types SHOULD use it.
  *Why:* the list alone of a 2,000-chapter novel is half a megabyte. The change is a few hundred bytes.

---

## 4. The author's address

Every author gets one folder: `https://host.example/@rhea/`. It's theirs alone, and it's the border that "the same host" means there ([core 13.1.6](1-core.md#131-hosting)).

| Request | Answers |
|---|---|
| `GET {publish}` | What the author has online ([example](../examples/author-account/publish-status.json)) |
| `GET {publish}/name/<name>` | `{ "free": true }`, or `{ "free": false, "why": "Someone else has that name." }` |
| `PUT {publish}/name` with `{ "name": "rhea" }` | `200 { "name", "address" }` · `400` not a good name · `409` taken, or it can't change any more (4.3) |

- **4.1** `GET {publish}` says the `name` and `address` (or `null`), a `suggested` name, what's online (`site`: its `etag`, which version is `live`, and all `versions` with their dates), each novel in it (`novels`: its `folder`, and where its numbers are, 5.9), `stopped` (why the service stopped it, or `null`), and `limits`.
- **4.2** Names are 3 to 30 small letters, digits and `-`, starting and ending with a letter or digit. Services SHOULD keep back names that could pass for the service itself (`admin`, `support`…).
- **4.3** A name can change until something is published there. After that it MUST stay, and it MUST NEVER be given to another person, even after the author takes everything down or deletes the account.
  *Why:* readers' apps keep following that address. A stranger who got it could send them anything.

---

## 5. Publishing a site

A **site** is the complete list of an author's public files: the profile, every novel, and a web page for each ([example](../examples/author-account/site.json)).

```json
{ "spec": "1.0", "kind": "site", "versions": [
  { "files": { "author.json": { … }, "my-novel/novel.json": { … }, "my-novel/1.md": { … } } },
  { "from": "2026-12-06T18:00:00Z",
    "files": { "my-novel/novel.json": { … }, "my-novel/2.md": { … } } }
] }
```

| Request | Answers |
|---|---|
| `PUT {publish}/site` with `If-Match: <ETag>` (`"empty"` the first time) | `200 { "address", "etag", "live" }` · `409 missing_files` with `"missing": [ … ]`: send these files first · `409 no_name`: choose a name first (§4) · `412` something else was published since · `422` with `"problems"` · `428` no `If-Match` |
| `DELETE {publish}/site` | `204`: everything is offline; the name stays theirs |

- **5.1 Versions.** The first version is what readers see now: **all** files, and no `from`. Each later one says only what's different from the one before it: new and changed files in `files`, paths that go in `remove`. They're in order, each later than the one before, and in the future when sent (the service allows 5 minutes of clock difference and refuses anything older). At most 60.
  - So before a tool sends again, it drops the versions whose time has come, and makes the newest of them the first one.
- **5.2 Chapters come out by themselves.** At each request the service looks at the clock and answers from the version that's live. The author's tool made and sealed every version in advance.
- **5.3 All or nothing.** A new site MUST replace the old one in one step. No reader ever sees half of each.
- **5.4 Nothing leaks early.** A file that only a later version has MUST answer exactly like a file that doesn't exist. No list, error or header may hint at it.
- **5.5** The first version MUST NOT contain drafts, locked text, or text that comes out later. Tools check that before sending, as `tools/validate.js` does. (Selling chapters needs a host: [monetization §6](5-monetization.md#6-private-copies).)
- **5.6** When an author changes anything, the tool builds and signs **all** versions again, also the waiting ones, and sends the whole list.
  *Why:* otherwise Sunday's version would bring back the typo the author fixed on Friday.
- **5.7** Tools SHOULD tell authors how far ahead they have published ("The next three chapters come out by themselves. After 20 December, open the desk again.").
- **5.8 Which files.** Services take the kinds of files a novel needs (JSON, `.sig`, `.md`, web pages, pictures, audio, fonts, e-books, ZIP, torrent files) and refuse others, programs above all. File names starting with a dot are refused.
- **5.9 Numbers.** A service that counts gives the author their [analytics](4-community.md#7-author-analytics) at `GET {publish}/analytics/<novel folder>?period=…`, with the same sign-in. `GET {publish}` names that address for each novel, and the day counting began.

---

## 6. What readers get

- **6.1** Everything in [core 13.1](1-core.md#131-hosting) applies: HTTPS, web apps allowed in, the right content types, `ETag` and `304`.
- **6.2** The novel file and the texts are checked at each request (`Cache-Control: no-cache`), so a new chapter is there at its minute.
- **6.3 Strangers' web pages.** The service's own sign-in page may be on the same host, so an author's page MUST NOT be able to run programs or read cookies there. Every answer under `/@` has a `Content-Security-Policy` with `sandbox`, without scripts, and `X-Content-Type-Options: nosniff`. The service never sets or reads cookies under `/@`. (A separate domain for authors' pages is even better.)
- **6.4** After the author takes everything down, or deletes the account, the address answers `410` ([core 13.3](1-core.md#133-taking-down)). If the service stopped it, `451` with the reason in plain words (§7).

---

## 7. When something is wrong with a story

People will put up stories that aren't theirs. A service MUST be ready for that before its first author. [Identity §7](7-identity-and-rights.md#7-when-somebody-copies-a-story) applies, and:

- **7.1** The page to report a story is easy to find. The person who reports gets a reference number, and reads who answers and by when.
- **7.3 Nothing is taken down only because of a number of reports**, or by a program alone, except where the law asks for it at once. *Why:* copyright reports are also used to silence people.
- **7.4** When a service stops an address, it answers `451` and says why. The author sees the reason (`stopped`), keeps their desk and their files, and can object. The objection goes to a person too.

---

## 8. A locked copy of the seal

If the only laptop breaks, the secret key is gone, and readers' apps ask questions when the next chapter has a new seal. So a tool MAY keep a **locked copy** in the account, which only the author's own words can open ([example](../examples/author-account/locked-key.json)):

```json
{ "spec": "1.0", "kind": "locked-key", "public_key": "icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8",
  "kdf": { "name": "PBKDF2-SHA256", "iterations": 600000, "salt": "…" },
  "cipher": "AES-256-GCM", "iv": "…", "data": "…" }
```

- **8.1** It's a file on the desk: `seals/<public key>.json`.
- **8.2 The recipe.** Tidy the phrase: Unicode NFKC, no spaces at the ends, small letters, one space between words. Run it through PBKDF2 with SHA-256, the `salt` (at least 16 random bytes) and at least 600,000 rounds, to get 32 bytes. With those, lock the 32-byte secret key (the Ed25519 seed) with AES-256-GCM, a fresh random 12-byte `iv`, and the text of `public_key` as additional data. `data` is the result with its 16-byte check at the end. Everything is base64url without `=`.
- **8.3** The phrase MUST NOT leave the device, and the tool MUST NOT save it. The tool says before locking: "Nobody can open this without your words. We can't either."
- **8.4** Tools SHOULD make up the phrase themselves (six random words or more, from a list of at least 1,000), and check that the author wrote it down.
  *Why:* whoever steals the locked copy can try phrases as fast as their computers go. People's own phrases are easy to guess.
- **8.5** After opening, the tool checks that the key really belongs to `public_key`. A tool that doesn't know the `kdf` or `cipher` says that a newer version is needed. It SHOULD refuse absurdly many rounds (above 5 million), which would only freeze the device.
*Tested:* the locked key in the examples opens with "seven salted lanterns on the marsh".

---

## 9. Leaving

- **9.1 Take everything.** The service MUST let the author download everything at any time, as one file: every desk, everything that's online, the versions still waiting, and their numbers. In ordinary folders, so another tool or host can use them.
- **9.2 Say where you went.** An author who moves publishes one last version at the old address: each novel and the profile with `moved_to` ([core 13.2](1-core.md#132-moving)). Tools SHOULD do this for them.
- **9.3** Services SHOULD keep that last version online for at least 6 months after the author stops using the account, also if they delete it, unless the author asks to have it removed.
  *Why:* a reader who opens the app after a long holiday should still find the way.
- **9.4** Readers' apps follow by themselves only if the new files have the **same seal**, or the author's profile on another host says so ([core 13.2.1](1-core.md#132-moving)). Tools say this to an author who is about to move without one.

---

## 10. Previews: a novel in a reader app before it's online

A writing tool can show an author their novel in a real reader app, by handing it a bundle ([permanence 5.3](6-permanence.md#53-bundles)) from one browser window to another. Nothing is uploaded, so no server learns about it.

1. The writing tool opens the reader app's preview page in a new window (`window.open`). Serial Reader's is `#/preview`.
2. The reader app sends `{ "type": "open-serial/preview-ready", "version": 1 }` to its `window.opener`, every half second or so until the bundle arrives, for up to about 15 seconds.
3. The writing tool answers once: `{ "type": "open-serial/preview-bundle", "version": 1, "name": "<file name>.zip", "bytes": <the bundle as an ArrayBuffer> }`.
4. The reader app answers `{ "type": "open-serial/preview-opened", "version": 1 }`, or `preview-failed` with a `reason` in plain words (also for a `version` it doesn't know).

- **10.1 Only the two windows.** The reader app MUST accept messages only from its `opener`, and answer only to that message's origin, never to `*`. The writing tool MUST accept answers only from the window and origin it opened.
- **10.2** The reader app checks the bundle like any other, labels it as a preview, and never follows or syncs it on its own. It SHOULD ask the reader before opening one from a tool it wasn't set up to trust.
- **10.3** Neither page may send `Cross-Origin-Opener-Policy: same-origin`, which cuts the link between the windows (`same-origin-allow-popups` on the writing tool is fine).
