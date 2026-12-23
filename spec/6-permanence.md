# 6. Permanence: signatures, key pinning and permanent copies

An optional part of the spec for writing that should be **very hard to destroy, alter or censor**: important documents, investigations, journalism, or novels whose authors want them to outlive any website.

## 1. What this can and can't do (please read)

**It can:**
- Let anyone keep and share **exact copies** of a novel, when the author allows it.
- Let readers **check that a copy has the same seal as before, is unchanged and is current**, wherever it came from: a mirror, a peer-to-peer download, a USB stick.
- Keep a novel findable and readable when its website disappears, is blocked, or is forced offline.

**It can't, and shouldn't pretend to:**
- **Show who wrote it.** Anyone can make a seal and put it on anything, also on a stolen story. A seal says "the same person as last time, and nothing changed on the way". It never says "the real author" ([identity 4.4](7-identity-and-rights.md#4-copyright-and-licensing)).
- **Guarantee forever.** A copy survives as long as someone keeps one. This makes keeping copies easy and checking them reliable; it can't force anyone to host anything.
- **Copy paid chapters.** Only public parts can be copied.
- **Override the author.** Copies need the author's explicit permission. This isn't a tool for spreading other people's work without consent.
- **Protect anyone from local law.** People who run mirrors are responsible for what they host where they live. The spec is neutral, and apps may still decide what they show.

The same features that resist censorship (an identity that doesn't depend on a domain, signatures, many copies) also protect ordinary authors from losing everything when a host shuts down.

---

## 2. Permanent identity

- **2.1** A novel's `id` is a random UUID (`urn:uuid:…`), created once and **never changed**, even when the novel moves or its domain is lost.
- **2.2** A novel's identity, for apps, is its `id` **together with the author's signing key that the app has pinned** (§4). A web address can be lost or seized; an id plus a pinned key is much harder to take over.

---

## 3. Fingerprints (hashes)

A **hash** is a short fingerprint of a file's exact bytes: change one letter and it changes completely. The format is `sha256-<base64>`, the same as browsers use.

| Where | Fingerprint of |
|---|---|
| `entries[].content_hash` | The chapter file |
| `archives[].hash` | The archive file |
| `revision.previous_hash` | The previous version of a chapter (§6) |

- **3.1** If a hash is present, apps that check it MUST refuse a file that doesn't match, and say the copy is damaged or altered.
- **3.2** Hashes are only for public files: private copies may differ per reader.

---

## 4. Signatures and key pinning

*(For readers and authors we call a signature a **seal**: like the wax seal on a letter. Anyone can seal a letter, but only one person has this stamp.)*

The author's **public** keys are in their profile; the matching secret keys never leave the author's hands:

```json
"keys": [ { "id": "main", "type": "ed25519", "public_key": "icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8", "created": "2026-11-01T00:00:00Z" } ]
```

A signature sits next to the file it signs, at the same address plus `.sig` ([schema](../schema/signature.schema.json)):

```json
{ "spec": "1.0", "kind": "signature", "key": "https://tamsinvale.example/author.json#main",
  "algorithm": "ed25519", "signature": "…", "signed": "2026-11-28T21:16:58Z" }
```

**One signature covers the whole novel:** the signed novel file holds the archives' hashes, and both hold the chapters' hashes. Change any chapter anywhere and the chain breaks.

- **4.1 Exact bytes.** A signature covers the file's exact bytes, so copies MUST be byte-for-byte identical.
- **4.2 Pinning.** The first time an app accepts a signed novel, it **pins** that key: it remembers the public key's bytes (not just its name) for that novel's `id`. Afterwards:
  - the app trusts a signature only if it was made with a pinned key;
  - comparisons always use the key's bytes, never the `#id` name;
  - the signing profile MUST be one of the novel's `authors[].profile`, and the key MUST NOT be `revoked`.

  *Why:* without pinning, whoever controls the author's domain (an expired domain bought by someone else, a seized host) could publish a new key and sign forged copies, a fake `gone`, or a fake move. A mirror could also swap in its own profile and re-sign.
- **4.3 Changing keys.**
  - **Planned change:** add the new key to the profile, sign the updated profile itself (`author.json.sig`) with the **old** key, then mark the old key `revoked`. Apps that see a profile signed by a pinned key pin the new key too.
  - **Lost or stolen key:** add a new key and revoke the old one. Apps MUST NOT trust any signature by a revoked key, whatever its date (a thief could fake dates). They MUST NOT accept the new key silently either: they tell the reader ("This author's signing key changed. This can happen if they lost it.") and let them decide.
  - **With a recovery seal** nobody has to be asked. The author makes a second key, marks it `"use": "recovery"` in the profile, and puts its secret part away on paper or on a stick. Its only job is to say which key comes next:
    1. Apps remember recovery keys together with the main key: those in the profile when they first pin the author, and later ones only if a pinned main key signed the profile that adds them.
    2. If the author's main key is lost or stolen, they take the recovery key out of the drawer, and sign a profile (`author.json.sig`) that names the new main key. Apps that remember that recovery key pin the new key without a warning.
    3. A recovery key MUST NOT sign novels, and apps MUST refuse a novel signed by one.
    4. A profile signed only by a main key can't take away a recovery key that an app remembers. *Why:* otherwise a thief who has the main key throws out the recovery key first.
    5. Older apps don't know `use`. They warn about the new key, as before.
- **4.4 No going back in time.** A signed novel file MUST have `updated`. Apps MUST NOT accept a copy whose `updated` is older than the newest version they've already seen.
  *Why:* otherwise a mirror could serve an older version with a perfectly good seal: from before a correction, before `gone`, or before a key change.
- **4.5 Keeping the secret key safe.** It never goes online or into the novel folder. Keep it offline and backed up, like a password. [`tools/seal.js`](../tools/seal.js) makes a key (`--new-key`), fills in every hash, and signs the novel in one step, and refuses to read a key file from inside the novel folder.
- **4.6 Algorithms.** Ed25519 (a widely used, fast signature method) is the only one in 1.0. Later versions may add more; older apps then report "can't check" rather than "invalid".
- **4.6.1 Four results, four sentences.** Apps MUST keep these apart:

  | Result | What the app says |
  |---|---|
  | The seal fits, first time | "Sealed by its publisher." |
  | The seal fits, and it's the pinned one | "Same seal as last time." |
  | The seal doesn't fit, or a fingerprint is wrong | "This was changed after it was sealed." The app doesn't show the changed text as the novel. |
  | It couldn't be checked: no connection, an unknown algorithm, no profile | "We couldn't check the seal just now." **Never** a word about tampering. |

  A fitting seal made with a **new** key is a case of its own: 4.3 says what to tell the reader.

  Apps MUST NOT say "genuine", "verified author", or that a seal shows who wrote the story.
- **4.7 Not covered:** the cover, glossary, pictures and audio. Bundles carry them (§5.3).
- **4.8** Test cases for apps in any language: [`tests/vectors/signatures.json`](../tests/vectors/signatures.json).

---

## 5. Permanent copies

### 5.1 Permission and places

```json
"copies": {
  "allowed": true,
  "mirrors": [ "https://mirror.example/saltlantern/novel.json" ],
  "bundles": [ { "url": "salt-lantern.zip", "size": 482113, "updated": "…" } ],
  "p2p": [ "ipns://k51qzi5uqu5d…" ]
}
```

- **5.1.1** `allowed: true` is the author's permission for anyone to keep and share **exact copies of the public files**. Without it, mirrors MUST NOT copy the novel.
  - It's a promise that is hard to take back, so a tool MUST NOT set it unless the author chose it, and MUST say what it means first: "Anyone may keep and share your free chapters, unchanged. Copies that are already out there stay out there."
  - `license` and `copies` can seem to disagree: "all rights reserved" next to "anyone may share exact copies". Both are true: the copy permission is an addition. So an app that shows the license MUST also show `copies.allowed` when it's `true` ("…but the author lets anyone share exact copies").
- **5.1.2** `mirrors` serve the **same bytes** at the same relative paths: novel file, signature, archives, chapters.
- **5.1.3** `bundles` are single downloadable files with everything (§5.3).
- **5.1.4** `p2p` are peer-to-peer links to a bundle: BitTorrent "magnet" links or IPFS addresses. Apps that support them MAY use them; others ignore them.
- **5.1.5 A bundle can't contain its own address.** A `magnet:` or `ipfs://` link is made from the bundle's contents, and the bundle contains the novel file. Write the link into the novel file, and the bundle changes, and so does the link: it never fits. So in the novel file `p2p` SHOULD hold only addresses that stay the same when the content changes (`ipns://`). A magnet link can go on the novel's web page, next to the download.

### 5.2 Reading from a copy

When the novel's address fails for a long time, or is blocked or gone, apps that support permanence SHOULD try their cached copy, then `mirrors`, then `p2p`.

- **5.2.1** Before showing anything from a copy **without a warning**, apps MUST check the signature against a **pinned** key (§4.2) and the no-going-back rule (§4.4), or check the hashes against a novel file they already trust.
- **5.2.1a** A copy that can't be checked (unsigned, or the app has never seen the novel and is offline) MAY still be opened, but only with a clear warning ("We couldn't check this copy. It may have been changed.") and never labelled as checked.
- **5.2.2** Apps tell readers they're reading a copy ("You're reading a copy. It has the same seal as the original, which isn't available right now.").
- **5.2.3** A copy keeps its original `self`. The mirror's address never becomes the novel's home ([core 2.2.2](1-core.md#22-the-self-rule)).

### 5.3 Bundles

A bundle is a **ZIP file** with the public files at the same relative paths as on the host (`novel.json`, `novel.json.sig`, archives, glossary, cover, chapters, pictures; audio optional).

- **5.3.1** A bundle MUST include the novel file, stored as `novel.json` at the top of the ZIP whatever its name on the host, its `.sig` if signed, all archives, and all public chapters with their pictures. It MUST NOT include private copies or locked content.
- **5.3.1a** A bundle SHOULD also include the author's `author.json` (and its `.sig`, if signed) under `author/`, so an app that has never seen the novel can check the signature offline (pinning the key as usual). Pictures, the cover and audio in a bundle aren't covered by the signature: apps treat them as unchecked.
- **5.3.2** A bundle is checked by its **contents**: the signed `novel.json` inside vouches for the archives and chapters through their hashes. (A bundle's own fingerprint can't be listed in the novel file, because that file is inside the bundle.)
- **5.3.3** Bundles are also the easy way to **back up** a novel, **move hosts**, and **read offline**.

### 5.4 Helping keep a novel alive

The simplest peer-to-peer sharing is the bundle **file** itself: sent by message, nearby sharing or a USB stick, and checked exactly the same way. `p2p` links (magnet, IPFS) mainly suit native apps, which can run the needed networking; plain web apps usually can't.

Apps MAY offer **"Help keep this alive"**: the app keeps the bundle and shares it peer-to-peer while the reader allows it (for example only on Wi-Fi and while charging). Directories MAY index novels by `id` and pinned key, so copies can be found even when every listed address is gone.

### 5.5 When an author takes a novel down

A signed `gone: true` ([core 13.3](1-core.md#133-taking-down)), verified with a pinned key, is the author's wish. Apps respect it on their main screens. Copies already shared under `allowed: true` were shared with permission, and the license in `rights` decides what may happen to them. Mirrors SHOULD honour a signed takedown unless the license clearly allows otherwise.

*Why not "delete everywhere"?* For public-interest writing, an author can be pressured into taking work down, and that's exactly the case permanence exists for. For everyone else, honouring a signed takedown keeps authors in control.

### 5.6 Previews from a writing tool (optional)

A writing tool can show an author their novel in a reader app **before anything is uploaded**, by handing the app a bundle (§5.3) from one browser window to another. Both sides are optional. When they offer it, they use these messages, so any writing tool works with any reader app:

1. The writing tool opens the reader app's preview page in a new window (`window.open`). Reader apps that offer previews SHOULD say where that page is (the reference reader app uses `#/preview`).
2. The reader app sends `{ "type": "open-serial/preview-ready", "version": 1 }` to the window that opened it (`window.opener`). It SHOULD repeat this every half second or so until the bundle arrives, and give up after about 15 seconds.
3. The writing tool answers once, to the reader app's origin: `{ "type": "open-serial/preview-bundle", "version": 1, "name": "<file name>.zip", "bytes": <the bundle as an ArrayBuffer> }`. `name` is a plain file name (letters, digits, `.`, `_`, `-`).
4. The reader app answers `{ "type": "open-serial/preview-opened", "version": 1 }`, or `{ "type": "open-serial/preview-failed", "version": 1, "reason": "<plain words, at most 300 characters>" }`.

- **5.6.1 Only the two windows.** The reader app MUST accept preview messages only from the window that opened it (the message's `source` is its `opener`), and MUST answer only to that message's origin, never to `*`. The writing tool MUST accept answers only from the window it opened, from the origin it opened. Messages of an unknown `type` are ignored; a `version` other than 1 is answered with `preview-failed`.
- **5.6.2 Checked like any copy.** The reader app checks a preview exactly like any other bundle (§5.2–5.3): signature and hashes when present, otherwise the unchecked-copy warning (5.2.1a). It labels it as a preview and never adds it to the Library, follows it or syncs it on its own.
- **5.6.3** The reader app SHOULD ask the reader before opening a preview from a writing tool it wasn't set up to trust, and MAY refuse very large bundles (the reference reader app takes up to 50 MB).
- **5.6.4** Browsers silently cut the link between the windows if either page sends `Cross-Origin-Opener-Policy: same-origin`. The reader app's preview page SHOULD send no such header (or `unsafe-none`); the writing tool MAY use `same-origin-allow-popups`, which keeps it.

- **5.6.5** These message names, with their `open-serial/` in front, are permanent ([core 12.1.1](1-core.md#121-from-a-web-page)).

*Why between windows?* Nothing is uploaded, so an author sees an unpublished novel exactly as readers will, and no server learns about it.

---

## 6. Edit history

Each revision of a chapter MAY record the hash of the version before it (`revision.previous_hash`). That makes a chain, like git commits: anyone with old copies can check which version came first and that nothing was quietly rewritten in between. For investigations and journalism, this shows exactly what changed. *When* is still the author's word, unless someone else kept a dated copy or there's a dated receipt ([identity 4.8](7-identity-and-rights.md#4-copyright-and-licensing)). The format stores only the chain. Keeping the old texts is up to authors, mirrors and archivists.
