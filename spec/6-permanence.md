# 6. Seals and permanent copies

Optional. A **seal** lets readers notice when a novel's text was changed by somebody else. A **permanent copy** lets a novel outlive its website. Start with the seal; most authors need nothing more.

## 1. What this can and can't do (please read)

**It can:**
- Let an app check that a novel is unchanged and comes from the same person as last time, wherever the copy was found: a mirror, a message, a USB stick.
- Keep a novel readable when its website disappears, is blocked or is forced offline, if the author allowed copies and somebody kept one.

**It can't:**
- **Show who wrote it.** Anyone can make a seal and put it on anything, also on a stolen story. A seal says "the same person as last time, and nothing changed on the way". It never says "the real author".
- **Protect against somebody who has both the author's secret key and their web address.** To an app, that person is the author.
- **Copy paid chapters.** Only public parts can be copied, and only with the author's permission.
- **Guarantee forever, or override local law.** Whoever runs a mirror is responsible for what it holds.

---

## 2. Permanent identity

A novel's `id` is a random UUID (`urn:uuid:…`), made once and **never changed**, even when the novel moves. Anyone can copy an `id` into their own file, so an `id` alone proves nothing. Together with the author's key it does: a file with the same `id`, sealed with a key the app remembers, is the same novel at any address.

---

## 3. Fingerprints (hashes)

A **hash** is a short fingerprint of a file's exact bytes: change one letter and it changes completely. It is written `sha256-<base64>`, as browsers do. An entry's `content_hash` is the fingerprint of its text file; an archive's `hash` is that of the archive file.

- **3.1** If a hash is there, apps MUST NOT show a file that doesn't match it as the novel's text (4.9 says what to try first).
- **3.2** Hashes are only for public files: private copies may differ per reader.
- **3.3** The bytes are those of the file itself, after the transfer's own compression (`Content-Encoding`) is undone. Browsers and most libraries do that by themselves.

---

## 4. Signatures and key pinning

*(In apps we call a signature a **seal**: like wax on a letter. Anyone can seal a letter, but only one person has this stamp.)*

The author has a pair of keys. The **secret** one makes seals and never leaves the author's hands. The **public** one checks them, and stands in the [author profile](1-core.md#8-author-profiles-one-author-many-books):

```json
"keys": [ { "id": "main", "type": "ed25519", "public_key": "icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8", "created": "2026-11-01T00:00:00Z" } ]
```

The seal is a small file next to the novel file, at the same address plus `.sig` ([schema](../schema/signature.schema.json)):

```json
{ "spec": "1.0", "kind": "signature", "key": "https://tamsinvale.example/author.json#main",
  "algorithm": "ed25519", "signature": "…", "signed": "2026-11-28T21:16:58Z" }
```

**One seal covers all the free text:** the sealed novel file holds the fingerprints of the texts and archives. Change a chapter anywhere, and it no longer fits.

Keys and signatures are written in base64url without `=` at the end (hashes use ordinary base64).

### For authors and their tools

- **4.1 Exact bytes.** The seal covers the novel file's exact bytes. Every change to the file needs a new seal, also a new cover or a fixed typo in the summary.
- **4.3 Changing keys.** In this order:
  1. In the profile, add the new key and set `revoked` on the old one, with today's date. Set the profile's `updated`.
  2. Seal the profile itself (`author.json.sig`) with the **old** key.
  3. Seal the novels with the new key.

  Apps that know the old key now accept the new one without asking anybody. If the old key is lost, do step 1 without 2: apps will ask each reader once (4.2, step 4). [Drafts D2](drafts.md#d2-a-recovery-seal) has an idea for avoiding even that.
- **4.5 The secret key** never goes online or into the novel's folder. Keep it offline and backed up, like a password. [`tools/seal.js`](../tools/seal.js) makes a key (`--new-key`), fills in every hash and seals the novel in one step.
- **4.7 What a sealed novel needs.** `updated`, a `content_hash` for every free text, and a `hash` for every archive. The novel names the author's profile (`authors[].profile`), and the profile lists the key. *Not* covered: locked chapters, pictures, the cover, glossary and audio.

### For apps

- **4.2 Checking a seal.** Apps remember the public keys they accepted, for each novel address the reader follows (we say the key is **pinned**).
  1. Fetch the `.sig` file. If its `algorithm` is unknown, or there was no answer, the seal **can't be checked** (4.6.1).
  2. Try each key the app remembers for this novel. If one fits, it's the **same seal** as before. The app is done: it doesn't need the author's profile, so this also works when the author's website is gone, and nobody who takes that website over can spoil it.
  3. Otherwise load the profile named in `key`. It MUST be one of the novel's `authors[].profile`, and the key with that name MUST be of type `ed25519`, not `revoked`, and without a `use` other than `sign`. If the signature doesn't fit that key, the novel **was changed**.
  4. It fits. If the app remembers no key for this novel, it remembers this one: the **first time**. If it remembers another one, this is a **new key**: the app accepts it if the profile carries a seal (`author.json.sig`) by a remembered key. If not, it MUST ask the reader before trusting it ("This author's seal is a new one. This can happen if they lost the old one.").

  *Why remember?* Otherwise whoever gets hold of the author's address (an expired domain, a hacked host) publishes a new key and seals forgeries with it.
- **4.3.1 Learning about new keys.** When an app loads a profile sealed by a key it remembers, it takes over the change: new keys in, revoked keys out. What a profile **without** such a seal says about a remembered key doesn't count. *Why:* otherwise the thief of a domain gets rid of the author's key by calling it revoked.
- **4.3.2 Moving to another app.** The keys belong to the reader's Library (`keys`, [readers §5](3-readers.md#5-library-export-and-import)). After a confirmed move ([core 13.2.1](1-core.md#132-moving)) they go along to the new address.
- **4.4 No going back in time.** Apps MUST NOT replace a sealed novel or profile with one whose `updated` is older than the newest they've seen. Every change to a sealed file MUST come with a later `updated`. An `updated` more than a day in the future is not remembered as "newest". *Why:* an old file still has a perfectly good seal. A mirror could use one to hide a correction, or a key change.
- **4.6 Algorithms.** Ed25519 ([RFC 8032](https://www.rfc-editor.org/rfc/rfc8032)) is the only one in 1.0.
- **4.6.1 What the app says.** Apps MUST keep these apart. The words are examples:

  | Result | What the app says |
  |---|---|
  | Fits, first time | "Sealed by its publisher." |
  | Fits a remembered key | "Same seal as last time." |
  | Fits, but it's a new key | Asks the reader (4.2, step 4) |
  | Doesn't fit, or a fingerprint is wrong | "This was changed after it was sealed." The app keeps showing the last good copy, if it has one. |
  | Couldn't be checked | "We couldn't check the seal just now." **Never** a word about tampering. |
  | Gone, and there was one before | 4.10 |

  Apps MUST NOT say "genuine" or "verified author".
- **4.8** Test cases for apps in any language: [`tests/vectors/signatures.json`](../tests/vectors/signatures.json).
- **4.9 Before saying "changed".** An author may be uploading at that very moment. So when a seal or a fingerprint doesn't fit, apps SHOULD fetch both files once more past any cache, then wait for their next check, and only then say so. (Writing tools make this rare by uploading texts first and the novel file and its seal last, one right after the other. Giving an edited text a new file name avoids it completely.)
- **4.10 Only a fitting seal replaces a sealed copy.** Once an app remembers a key for a novel, the copy it has stays until a file with a fitting seal comes. That goes for a new key nobody vouched for, a seal that can't be checked just now, a missing seal, an unsealed `"gone": true` and a bare `410`. The app keeps checking and tells the reader ("This novel had a seal before. Now it has none."), who MAY choose to go on without it. *Why:* otherwise a thief simply leaves the seal out, or lets it fail to load.

---

## 5. Permanent copies

### 5.1 Permission and places

```json
"copies": {
  "allowed": true,
  "mirrors": [ "https://mirror.example/saltlantern/novel.json" ],
  "bundles": [ { "url": "salt-lantern.zip", "size": 482113, "updated": "…" } ]
}
```

- **5.1.1** `allowed: true` is the author's permission for anyone to keep and share **exact copies of the public files**. Without it, mirrors MUST NOT copy the novel.
  - It's hard to take back, so a tool MUST NOT set it unless the author chose it, and MUST say what it means first: "Anyone may keep and share your free chapters, unchanged. Copies that are already out there stay out there."
  - It adds to the license. "All rights reserved" next to it still holds for everything else, and an app that shows the license MUST show this too.
- **5.1.2** `mirrors` serve the **same bytes** at the same relative paths: novel file, seal, archives, chapters.
- **5.1.3** `bundles` are single files with everything (§5.3).

### 5.2 Reading from a copy

When the novel's address fails for a long time, apps that support this SHOULD try their own saved copy, then `mirrors`.

- **5.2.1** Apps MUST check a copy like the original, with the keys they remember for the novel's **original** address (§4.2, §4.4). Showing it without a warning needs the same seal as last time, or fingerprints from a novel file the app already trusts.
- **5.2.1a** A copy that can't be checked (no seal, or a novel the app has never seen while offline) MAY be opened with a clear warning ("We couldn't check this copy. It may have been changed.").
- **5.2.2** Apps tell readers they're reading a copy.
- **5.2.3** A copy keeps its original `self`. The mirror's address never becomes the novel's home ([core 2.2.2](1-core.md#22-the-self-rule)).

### 5.3 Bundles

A bundle is a **ZIP file** with the public files at the same relative paths as on the host. It's the easy way to back up a novel, move it to another host, read it offline or hand it to somebody.

- **5.3.1** It MUST have the novel file as `novel.json` at the top, its `.sig` if there is one, all archives, and all free chapters with their pictures. It MUST NOT have private copies or locked text.
- **5.3.1a** It SHOULD have the author's profile (and its `.sig`) under `author/`, so an app that has never seen the novel can check the seal offline. Pictures, cover and audio aren't covered by the seal: apps treat them as unchecked.
- **5.3.2** A bundle is checked by its **contents**: the sealed `novel.json` vouches for the rest. Its own fingerprint can't be in the novel file, because that file is inside it.
- **5.3.3 A bundle is a stranger's file.** Apps MUST refuse one with a path that leads outside it (`..`, a leading `/`), and MUST set a limit to how much it may unpack to (the reference reader app: 200 MB). A small ZIP can unpack to fill a disk.

### 5.5 When an author takes a novel down

A sealed `gone: true` ([core 13.3](1-core.md#133-taking-down)) is the author's wish, and apps and mirrors follow it. Copies that were already shared under `allowed: true` were shared with permission. *Why not "delete everywhere"?* An author can be pressured into taking work down, and that's exactly the case permanent copies exist for.
