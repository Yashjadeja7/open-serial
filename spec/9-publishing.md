# 9. Publishing: from the writing desk to readers

How a writing tool saves an author's work to an account, and puts a finished novel online with one press. For makers of writing tools and account services. Authors never see any of this, and **reader apps don't need it**.

Schemas: [desk](../schema/desk.schema.json), [site](../schema/site.schema.json), [publishing status](../schema/publish-status.schema.json), [locked key](../schema/locked-key.schema.json). Examples: [`examples/author-account/`](../examples/author-account/). Working code: the reference account service ([`provider/`](../provider/README.md)).

---

## 1. What this is for

Without this part, an author has to find a web host, download a ZIP and upload it in the right order, for every chapter, at the hour it should come out. Most people stop there.

With it: sign in, write, press Publish. The drafts open on any device, and Sunday's chapter comes out on Sunday, even if the author's laptop is off.

Three promises hold it together:

- **1.1 The seal stays with the author.** The secret key that signs the novel MUST NOT be sent to the service. Everything is built and signed on the author's device. The service only keeps finished files and hands them out.
  *Why:* then nobody who runs the service, or breaks into it, can publish as the author without readers' apps noticing.
- **1.2 No lock-in.** What the service hands out is an ordinary novel folder. It works the same on any other web host.
- **1.3 It's optional.** Two files on any web host are still a real novel ([core](1-core.md#start-here-the-smallest-novel)).

**Signing in** works like in a reader app ([readers §6](3-readers.md#6-accounts-one-login-across-apps-optional)), with the same client info file. For somebody new it adds `prompt=create` ([readers 6.1.3](3-readers.md#6-accounts-one-login-across-apps-optional)), so "Make a free account" really starts there. The tool asks for `openserial:desk` to save drafts and `openserial:publish` to put novels online. A service offers one or both by naming their addresses in `/.well-known/openserial.json`:

```json
"desk": "https://accounts.readers.example/api/desk",
"publish": "https://accounts.readers.example/api/publish"
```

- **1.4** All requests below carry `Authorization: Bearer …`. Answers to them are `Cache-Control: no-store` and `Vary: Authorization`, allow web apps in (`Access-Control-Allow-Origin: *`, with `If-Match` allowed and `ETag` exposed), and report problems as `{ "error": "<short word>", "error_description": "<a sentence for people>" }`.
- **1.4.1** Where an `etag` stands inside JSON it has no quotes. In `If-Match`, services accept it with quotes, without, or with `W/` in front.
- **1.5** The service MUST NOT use what authors keep there for anything else: not for reading, advertising or training AI, and not even for "improving the service".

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
- **2.7** Services say their limits (3.1, 4.1). They SHOULD take files of at least 4 MB and give each author at least 50 MB.

---

## 3. The desk: writing that travels

A desk is everything the writing tool keeps: drafts, notes, pictures, settings ([example](../examples/author-account/desk.json)).

| Request | Answers |
|---|---|
| `GET {desk}` | `{ "desks": [ { "name", "updated", "size" } ], "limits": { "file", "total", "used" } }`, in bytes |
| `GET {desk}/<name>` | The list, with an `ETag`. A desk that was never saved is an empty list with `ETag: "empty"`. `304` if nothing changed. |
| `PUT {desk}/<name>` with `If-Match: <ETag>` | `204` and the new `ETag` · `409` with `"missing": [ … ]`: send these files first, then try again · `412` another device saved since · `422` something in the list is wrong (`"problems": [ … ]`) · `428` the `If-Match` is missing |
| `DELETE {desk}/<name>` | `204` |

- **3.1** Desk names use small letters, digits and `-`, up to 40. Tools SHOULD use one name for their one desk (the reference tool uses `writing-desk`).
- **3.2 Two devices.** After a `412`, the tool gets the desk again, **merges**, and saves the merged list. It MUST NOT simply overwrite. If both devices changed the same chapter, it keeps both texts and lets the author choose.
  *Why:* a lost evening of writing is the worst thing this software can do.
- **3.2.1** To merge well, a tool remembers what it last saved, and compares both sides with that. If it has no such memory (a new device), **something filled in wins over something empty**: a planned date or a note must never be lost to a blank field.
- **3.3** The service MUST encrypt desks when stored, MUST NOT read them, and MUST NOT show them to anyone else.
- **3.4** Tools MUST NOT put secret keys on a desk, except locked as in §8. Sign-in tokens never go there.
- **3.5 What's inside is up to the tool.** So that another tool can at least find the texts, tools SHOULD keep one folder per novel, `novels/<folder>/`, with each chapter as a Serial Markdown file, `novels/<folder>/texts/<entry id>.md`, named by the id it will have when published.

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
- **4.4** An author who has their own domain can use it instead: the files are the same.

---

## 5. Publishing a site

A **site** is the complete list of an author's public files: the profile, every novel, and a web page for each ([example](../examples/author-account/site.json)).

```json
{ "spec": "1.0", "kind": "site", "versions": [
  { "files": { "author.json": { … }, "my-novel/novel.json": { … }, "my-novel/1.md": { … } } },
  { "from": "2026-12-06T18:00:00Z",
    "files": { "author.json": { … }, "my-novel/novel.json": { … }, "my-novel/1.md": { … }, "my-novel/2.md": { … } } }
] }
```

| Request | Answers |
|---|---|
| `PUT {publish}/site` with `If-Match: <ETag>` (`"empty"` the first time) | `200 { "address", "etag", "live" }` · `409 missing_files` with `"missing": [ … ]`: send these files first · `409 no_name`: choose a name first (§4) · `412` something else was published since · `422` with `"problems"` · `428` no `If-Match` |
| `DELETE {publish}/site` | `204`: everything is offline; the name stays theirs |

- **5.1 Versions.** The first version is what readers see now, and has no `from`. Each later one replaces **all** files at its `from`. They're in order, each later than the one before, and in the future when sent (the service allows 5 minutes of clock difference and refuses anything older). At most 60.
  - So before a tool sends again, it drops the versions whose time has come, and makes the newest of them the first one.
- **5.2 Chapters come out by themselves.** At each request the service looks at the clock and answers from the version that's live. The author's tool made and signed every version in advance, so nothing has to run, and nobody needs the secret key.
- **5.3 All or nothing.** A new site MUST replace the old one in one step. No reader ever sees half of each.
- **5.4 Nothing leaks early.** A file that only a later version has MUST answer exactly like a file that doesn't exist. No list, error or header may hint at it.
- **5.5** The first version MUST NOT contain drafts, locked text, or text that comes out later. Tools check that before sending, as `tools/validate.js` does. (Selling chapters needs a host: [monetization §6](5-monetization.md#6-private-copies).)
- **5.6** When an author changes anything, the tool builds and signs **all** versions again, also the waiting ones, and sends the whole list.
  *Why:* otherwise Sunday's version would bring back the typo the author fixed on Friday.
- **5.7** Tools SHOULD tell authors how far ahead they have published ("The next three chapters come out by themselves. After 20 December, open the desk again."), and MUST say so before closing if a planned chapter is **not** on the list.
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

People will put up stories that aren't theirs. A service MUST be ready for that before its first author.

- **7.1** Anyone can report a story, without an account, on a page that is easy to find: which story, what's wrong (copied, illegal, something else), and how to reach the person who reports. They get a reference number.
- **7.2** The report goes to a **person**. The page says who answers, and by when.
- **7.3 Nothing is taken down only because of a number of reports**, or by a program alone, except where the law asks for it at once.
  *Why:* copyright reports are also used to silence people.
- **7.4** When a service stops an address, it answers `451` and says why. The author sees the reason (`stopped`), keeps their desk and their files, and can object. The objection goes to a person too.
- **7.5** For a copyright report, the page asks for what the law wants in a notice, and says that a false one can have consequences. [Part 7](7-identity-and-rights.md#7-when-somebody-copies-a-story) explains this side for authors.
- **7.6** A seal or a date is a hint in such a case, not a verdict ([identity 4.6](7-identity-and-rights.md#4-copyright-and-licensing)).

---

## 8. A locked copy of the seal

The seal is a secret key on the author's device. If the only laptop breaks, the seal is gone, and readers' apps will ask questions when the next chapter has a new one. So a tool MAY keep a **locked copy** in the account, which only the author's own words can open ([example](../examples/author-account/locked-key.json)):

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
- **8.6** A locked copy is for convenience. A [recovery seal](6-permanence.md#4-signatures-and-key-pinning), kept on paper or on a stick in a drawer, still helps when the account is gone too.

*Tested:* the locked key in the examples opens with "seven salted lanterns on the marsh".

---

## 9. Leaving

- **9.1 Take everything.** The service MUST let the author download everything at any time, as one file: every desk, everything that's online, the versions still waiting, and their numbers. In ordinary folders, so another tool or host can use them.
- **9.2 Say where you went.** An author who moves publishes one last version at the old address: each `novel.json` with `moved_to` ([core 13.2](1-core.md#132-moving)), and the profile with its own `moved_to`. Tools SHOULD do this for them.
- **9.3** Services SHOULD keep that last version online for at least 6 months after the author stops using the account, also if they delete it, unless the author asks to have it removed.
  *Why:* a reader who opens the app after a long holiday should still find the way.
- **9.4** Readers' apps follow by themselves only if the new files have the **same seal**, or the author's profile on another host says so ([core 13.2.1](1-core.md#132-moving)). On a shared host the profile usually lives at the old address too, so there it's the seal that counts. Tools say this to an author who is about to move without one.
