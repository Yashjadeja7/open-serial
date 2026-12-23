# Terms in plain words

Every technical term used in the spec, explained without jargon.

| Term | Plain meaning |
|---|---|
| **Account provider** | A service that gives readers one login for many apps and keeps their Library in sync. Anyone can run one, like email. |
| **Analytics** | An author's own numbers: chapters opened, sales, and, from readers who agreed, how far people read. Only the author sees them. |
| **Archive file** | A file holding a long novel's older chapters, so the main file stays small. |
| **Base64 / base64url** | A way of writing computer data (like a key) using only letters, digits and a few symbols, so it fits in a text file. |
| **Bearer secret** | Something that works for whoever holds it, like a cinema ticket. Personal links are bearer secrets. |
| **Bundle** | One ZIP file containing a whole novel's public files. Used for backups, moving and permanent copies. |
| **Campaign tag** | A word at the end of a link (`?from=newsletter`), so the author can see how many visits that link brought. |
| **Catalog** | A downloadable list of novels that anyone can publish and any reader can add to their app. |
| **Client info / `client_id`** | A small file a reader app publishes with its name and the addresses it uses, so author hosts know who is asking. |
| **Club** | A list of novels that somebody starts and others join with a code, a link or a QR code. |
| **Connect flow** | The steps for sending a reader from an app to an author's site (to pay, sign in, restore or gift) and safely back. |
| **Copyright** | The right to decide about a text you wrote. In most countries it's yours by itself, from the moment you write it down. |
| **CORS (`Access-Control-Allow-Origin`)** | A setting on a web server that lets websites on *other* domains read its files. Web-based reader apps need it. |
| **Dated receipt** (`proof`) | A note from an outside service: "this exact file existed on this day". It doesn't say who wrote it. |
| **Desk** | Everything a writing tool keeps for an author: drafts, notes, pictures, settings. |
| **Directory** | A search service over many novels. |
| **Ed25519** | A widely used, fast method for making and checking digital signatures. |
| **ETag / If-Match** | A version tag on a file. "Replace this, but only if it's still version X" stops two devices overwriting each other. |
| **Extension** | An extra feature someone defines outside the spec, named by a web address. Apps that don't know it ignore it. |
| **Hash (fingerprint)** | A short code calculated from a file's exact contents. Change one letter and the hash changes completely. |
| **HTTPS** | The secure version of web addresses (the padlock in browsers). |
| **ID / UUID / `urn:uuid:…`** | A random identifier that is practically guaranteed to be unique. Novels use one as their permanent identity. |
| **IPFS / magnet link** | Ways of sharing files directly between people's devices (peer to peer) instead of from one website. |
| **JSON** | A simple text format for structured data that every programming language can read. |
| **JSON Schema** | Machine-readable rules describing what a valid JSON file looks like. Used for automatic checking. |
| **Key pinning** | An app remembering an author's signing key the first time, and refusing to silently accept a different one later. |
| **Level** | How much of the standard an app or a website covers. For apps: Opens, Keeps, Unlocks. For websites: Files, Sealed, Host. |
| **License** | What an author allows others to do with a text. It tells honest people the rules; it stops nobody. |
| **Markdown** | A simple way of formatting text with symbols, like `*italic*` and `**bold**`. |
| **Mirror** | Another website serving exact copies of a novel's files. |
| **OAuth / PKCE** | The standard, well-tested pattern for "go to another site, approve something, come back". PKCE adds a check so a stolen code is useless. |
| **OpenID Connect (OIDC)** | The open standard behind "Sign in with…" buttons. Defines **issuer** (who signs you in), **subject** (your id there) and **scopes** (what an app may access). |
| **Origin / host** | The `https://domain` part of a web address. "Same host" means the same origin. Where several authors share one, it means the same `@` folder (`https://host.example/@rhea/`). |
| **Overlay** | A small file adding to a bigger one: a private copy adds a reader's unlocked chapters on top of the public novel file. |
| **Personal link / private copy** | A secret address, made for one paying reader, where their unlocked chapters are listed. |
| **Public key / secret key** | A matched pair. The secret key makes signatures and stays with the author. The public key checks them and is published. |
| **Recovery seal** | A second key that an author keeps offline. Its only job is to say which seal comes next when the first one is lost or stolen. |
| **Redirect (301, 308)** | A web server saying "this has moved to another address". |
| **Seal** | The word we use with readers and authors for a signature, and for the key that makes it. |
| **Signals** | Short anonymous reports a reading app may send to an author's host, if the reader says yes ("somebody finished chapter 3"). |
| **Signature** | A mark made with a secret key. It shows that a file hasn't been changed since, and that the same key made it as last time. It doesn't show who wrote the text, because anyone can make a key. |
| **Site, version** | A site is everything an author has online. A version is that same list as it will be from a certain time on, so chapters can come out by themselves. |
| **Split payment** | A payment service dividing each payment between the author and the platform, so money goes straight to the author. |
| **Status codes (401, 403, 404, 410, 429, 503)** | Short web-server replies: 401/403 = not allowed, 404 = not found (maybe temporarily), 410 = gone for good, 429 = too many requests, 503 = temporarily unavailable. |
| **UTF-8** | The standard way of storing text in every language (including emoji) in files. |
| **WebSub** | A web standard where a "hub" instantly notifies subscribers when a file changes. |
| **Well-known address (`/.well-known/…`)** | A standard place on a website for machine-readable information. |
