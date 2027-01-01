# Account service (reference)

One sign-in for readers and authors, in any app that follows Open Serial. Anyone can run one, like email.

- **Readers** keep their Library in it: what they follow, their place, bookmarks, highlights, shelves and links to chapters they bought. They write reviews that stay theirs.
- **Authors** keep their desk in it, drafts included, and publish at `https://<service>/@<name>/`. Later chapters come out on time by themselves.

It is written to be read, run and copied. No packages: Node 20 or newer and nothing else. The rules it follows are in the standard: [accounts and Library](../spec/3-readers.md#6-accounts-one-login-across-apps-optional), [reviews, popularity and numbers for authors](../spec/4-community.md), [desk and publishing](../spec/9-publishing.md).

[Try it](#try-it) · [Host it](#host-it) · [Vercel, step by step](#deploy-on-vercel) · [Settings](#settings) · [For apps](#for-apps-what-this-service-does-beyond-the-standard) · [Moderation](#moderation) · [How it decides things](#how-it-decides-things) · [Security](#security) · [Not done yet](#not-done-yet) · [Code](#code)

## Try it

```sh
node provider/server.mjs --data ./provider-data
```

Open <http://localhost:7200/>, make an account, and type `http://localhost:7200` as the account service in an app. The first run makes the folder, with your data and `secrets.json` (your keys). `--port` picks another port, `--config` a [settings file](provider.config.example.json), `--help` shows the rest.

Without an address of its own the service is for this computer only: it listens on `127.0.0.1` and accepts `http://localhost` apps.

**Back up the secrets.** Without them, desks, published novels and personal links can't be opened, and everybody has to sign in again.

## Host it

Everything is one function, `handle(req, res)` in [`lib/app.js`](lib/app.js). Only the storage and the way settings arrive differ.

| Where | How | Storage |
|---|---|---|
| **A server of yours** | `node provider/server.mjs --config provider.config.json`, behind a web server with HTTPS | Files |
| **Docker** | `docker build -f provider/Dockerfile -t openserial-provider .` from the top folder, then `docker run -p 7200:7200 -e OPENSERIAL_ISSUER=https://accounts.example.org -v openserial-data:/data openserial-provider` | Files in `/data` |
| **Fly.io, Render, Railway** | The same Dockerfile, a disk at `/data`, and `OPENSERIAL_ISSUER` | Files on the disk |
| **Vercel** | [`vercel/`](vercel/), [step by step](#deploy-on-vercel) | Postgres (Neon) or Redis |
| **Netlify** | [`netlify/`](netlify/): base directory `provider/netlify`, and `DATABASE_URL` | Postgres (Neon) or Redis |

- **HTTPS is required.** Behind a web server of your own, set `trust_proxy`, so rate limits see the visitor's address. With Caddy:

  ```
  accounts.example.org {
    encode zstd gzip
    reverse_proxy 127.0.0.1:7200
  }
  ```
- **One process for each data folder.** A second one refuses to start. For several, use Postgres or Redis, with the same keys everywhere.
- **Sizes.** Function hosts take requests up to 4.5 MB, so one file is at most 4 MB. On your own server, let bodies up to 12 MB through.
- `GET /healthz` answers `{"ok":true}`.

## Deploy on Vercel

1. **Make keys** on your computer (not in the browser, not in chat):

   ```sh
   node provider/server.mjs keys            # ES256 signing key (default)
   node provider/server.mjs keys --alg EdDSA
   ```

   This prints three lines, `OPENSERIAL_SIGNING_KEY=…`, `OPENSERIAL_ENCRYPTION_KEY=…` and `OPENSERIAL_COOKIE_SECRET=…`. Keep a private copy: losing the encryption key loses every desk, published file and personal link.
2. **Create the project**: in Vercel, *Add New → Project*, import this repository, set **Root Directory** to `provider/vercel`, Framework Preset *Other*, no build command. Leave *Include files outside the root directory in the Build Step* on (the default): the function uses `provider/lib`, `schema/` and `tools/lib/`.
3. **Add the database**: *Storage → Create Database → Neon*, and connect it to the project. This sets `DATABASE_URL`; the tables are made on first use. Put it in the same region as the function (*Settings → Functions → Region*): every page asks the database something.
4. **Set the environment variables** (Settings → Environment Variables), then redeploy:

   | Variable | Value |
   |---|---|
   | `OPENSERIAL_SIGNING_KEY` | From step 1. Signs id_tokens and access tokens. |
   | `OPENSERIAL_ENCRYPTION_KEY` | From step 1. Encrypts desks, files and personal links at rest. |
   | `OPENSERIAL_COOKIE_SECRET` | From step 1. Protects the sign-in forms and keys the ETags. |
   | `DATABASE_URL` | Set by step 3 (`POSTGRES_URL` works too). |
   | `OPENSERIAL_ISSUER` | Optional: the public address, exactly, like `https://accounts.example.org`, with no path or slash at the end. Without it, the project's own production address is used. **Decide before people sign up**: apps and readers' follows hold this address, so changing it later breaks them. |
   | `OPENSERIAL_SPACE_MB` | Optional. Space for each account's files (default 200). |
   | `OPENSERIAL_CONTACT` | Optional. Your public email address: shown on "How it works", and told about reports if email is set up. |
   | `RESEND_API_KEY`, `OPENSERIAL_EMAIL_FROM` | Optional. A [Resend](https://resend.com) key and a sender like `Accounts <hello@example.org>`. Lets people who lost their recovery code get a link by email. |
   | `OPENSERIAL_NAME` | Optional. Shown on pages and in `openserial.json`. |
   | `OPENSERIAL_ADMIN_TOKEN_SHA256` | Optional. Turns on [moderation](#moderation). |

5. **Check it**: `https://<your address>/.well-known/openserial.json` should list your addresses, and `/` should show the sign-in page. If a setting is missing, every request answers `500` and names exactly the variables still to set.
6. **Connect a reader app**: in the reader app, choose *Sign in with an account provider* and type your provider's address. The app must have a public client info file (`openserial-client.json`, [client schema](../schema/client.schema.json)) listing the address readers come back to; the provider fetches it over HTTPS to show the app's name and refuses any other return address. A reader app on Vercel serves that file like any other static file.

**Space.** Neon's free plan holds about half a gigabyte in all. With 200 MB for each account, a few heavy ones can fill it: lower `OPENSERIAL_SPACE_MB` or take a paid plan before everybody can sign up. A full database refuses saves and loses nothing.

**File storage for pictures** (optional). Comics need far more room than novels: about 20 MB for a chapter. Files over 32 KB can go to any storage that speaks the S3 language, such as [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/): make a private bucket and a key that can read and write only that bucket, and set `OPENSERIAL_BUCKET_URL`, `OPENSERIAL_BUCKET_KEY_ID` and `OPENSERIAL_BUCKET_SECRET`. They're encrypted before they go there, under random names. Files saved earlier stay in the database and still open. Once it's on, leave it on: the database only knows where those files are. Then raise `OPENSERIAL_SPACE_MB` if you want to give authors more room.

**Redis instead** (Upstash): connect it and `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) are used. If both are set, Redis wins, so adding a database never swaps the storage under a running provider; `OPENSERIAL_STORE=postgres` changes that. Nothing is copied from one to the other. Files count towards Redis's memory, so Postgres suits authors better.

## Settings

Environment variables win over the config file. Every setting in the file has a default (see [`lib/config.js`](lib/config.js) and [`provider.config.example.json`](provider.config.example.json)).

| Config file | Environment variable | Default | Meaning |
|---|---|---|---|
| `issuer` | `OPENSERIAL_ISSUER` | on Vercel, the project's production address; on `127.0.0.1`, `http://localhost:<port>`; else required | Public https origin. Every address the provider publishes is on it. |
| `name` | `OPENSERIAL_NAME` | `Open Serial accounts` | Shown on every page. |
| `contact` | `OPENSERIAL_CONTACT` | – | The owner's public email address, for questions and reports. |
| `email` | `RESEND_API_KEY` + `OPENSERIAL_EMAIL_FROM` | off | Sends sign-in links and tells `contact` about reports. |
| `space.total_bytes` | `OPENSERIAL_SPACE_MB` | `200000000` | Space for each account's files, desk and site together. |
| `space.file_bytes`, `space.list_bytes`, `space.versions` | – | `4000000`, `12000000`, `60` | Largest file, longest file list, most dated versions of a site. |
| `listen.host`, `listen.port` | `HOST`, `PORT` | `127.0.0.1`, `7200` | Where `server.mjs` listens. |
| `trust_proxy` | `OPENSERIAL_TRUST_PROXY` (`true`, `false`, `first`) | `false` | Read the visitor's address from `X-Forwarded-For`. |
| `data_dir` or `store.dir` | `OPENSERIAL_DATA_DIR` | `./provider-data` | File store folder. |
| `store.type` | `OPENSERIAL_STORE` (`file`, `postgres`, `redis`) | `redis` if a Redis URL is set, else `postgres` if a database URL is, else `file` | Storage. |
| `store.url` | `DATABASE_URL` or `POSTGRES_URL` | – | Postgres database on Neon (spoken to over HTTPS). |
| `store.url`, `store.token` | `KV_REST_API_URL` + `KV_REST_API_TOKEN`, or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` | – | Redis REST database. |
| `bucket.url`, `bucket.key_id`, `bucket.secret` | `OPENSERIAL_BUCKET_URL`, `OPENSERIAL_BUCKET_KEY_ID`, `OPENSERIAL_BUCKET_SECRET` | off | S3-style file storage for files over 32 KB. The address ends in the bucket's name. |
| `bucket.region` | `OPENSERIAL_BUCKET_REGION` | `auto` | Its region. `auto` is right for Cloudflare R2; Amazon needs the real one. |
| `store.prefix` | `OPENSERIAL_KV_PREFIX` | `osp:` | Redis key prefix. |
| `secrets_file` | `OPENSERIAL_SECRETS_FILE` | `<data dir>/secrets.json` (file store) | Keys, made on first run by `server.mjs`. |
| – | `OPENSERIAL_SIGNING_KEY` | – | Comma-separated base64 private JWKs. The first signs; the others are still published and accepted. |
| – | `OPENSERIAL_ENCRYPTION_KEY` | – | `id:base64key,id:base64key` (32-byte keys). The first encrypts; all decrypt. |
| – | `OPENSERIAL_COOKIE_SECRET` | – | Base64, at least 32 bytes. Keys the CSRF tokens of sign-in forms and the Library ETags. |
| `signing_alg` | – | `ES256` | Algorithm for keys made on first run (`ES256`, `EdDSA`, `RS256`). |
| `admin.token_sha256` | `OPENSERIAL_ADMIN_TOKEN_SHA256` | off | SHA-256 (hex) of the moderation token. |
| `dev.allow_localhost` | `OPENSERIAL_DEV_LOCALHOST=1` | `false` | Allow `http://localhost` for the issuer and fetch client info from local addresses. Development only. |
| `tokens.code_seconds` | – | `300` | Sign-in code lifetime (at most 600). |
| `tokens.access_seconds`, `tokens.refresh_days`, `tokens.id_seconds` | – | `3600`, `60`, `3600` | Token lifetimes. |
| `tokens.refresh_grace_seconds` | – | `10` | How long a just-used refresh token, sent again by the same app, gets the same answer instead of ending the sign-in (0 to 60; 0 turns it off). |
| `sessions.days` | – | `30` | How long a reader stays signed in on the provider's own pages. |
| `passwords.min_length`, `passwords.scrypt_n` | – | `10`, `32768` | Password rules and hashing cost. |
| `library.max_bytes` | – | `10485760` | Largest Library (at least 5 MB). |
| `reviews.*` | – | `min_account_age_hours: 24`, `per_hour: 5`, `per_day: 20`, `verified_after_hours: 24`, `page_size: 20`, `max_page_size: 100` | Review rules. |
| `stats.*` | – | `threshold: 10`, `min_account_age_days: 7`, `count_by_default: true`, `cache_seconds: 900` | Popularity totals (threshold at least 10). |
| `limits.*` | – | see `lib/config.js` | Rate limits as `[count, seconds]`: sign-in per IP and per email, sign-up per IP, token requests per IP, Library saves, desk saves, files sent, publishing and address changes per account, API reads per IP, reports per IP, password resets per IP and per email. |

**Rotating keys.** Signing: put a new key first in `OPENSERIAL_SIGNING_KEY` (or `signing_keys`) and keep the old one after it for a day, so tokens it signed keep working; then remove it. Encryption: put a new `id:key` first; what the old key encrypted still opens, and uses the new one when it's next saved (files never are, so keep old keys listed for good). Changing the cookie secret only interrupts sign-in forms open at that moment; nobody is signed out, and Library ETags stay valid until the next save.

## For apps: what this service does beyond the standard

How to sign in, sync, save a desk and publish is in the standard, step by step: [signing in](../spec/3-readers.md#6-accounts-one-login-across-apps-optional), [the Library](../spec/3-readers.md#7-library-sync), [the desk and publishing](../spec/9-publishing.md). The service's addresses are in its `/.well-known/openserial.json`. What another service may do differently:

| | Here |
|---|---|
| **Signing in** | Codes last 5 minutes, access tokens an hour, refresh tokens 60 days. `prompt=none` and `prompt=login` work. Permissions it doesn't know are left out, never refused, so read `scope` in the answer |
| **Refreshing twice** | A refresh token changes at every use. The same request again within 10 seconds (a lost answer, two tabs) gets the same answer. Later, using an old one ends the sign-in |
| **Library** | Up to 10 MB. Saving the same content keeps the same `ETag`. `422 invalid_library` lists `problems` |
| **Files** | 4 MB each, 200 MB for an account. A file that no list mentions goes after a day |
| **Desk** | 20 desks, 20,000 files in each |
| **Publishing** | 30 times an hour. Allowed files: .json .sig .md .html .css .txt .xml .svg .png .jpg .jpeg .webp .gif .avif .zip .torrent .epub .mp3 .m4a .ogg .opus .woff2 |
| **Published novels** | Text is checked at every request, pictures and sound after a minute. A chapter that isn't out yet answers exactly like one that doesn't exist |
| **Numbers for authors** | Visits, campaign links and chapter opens, for up to 200 novels. Nothing about money, comments or readers, because it sees none. A cache in front hides opens: let `/@` through |
| **Reviews** | From accounts a day old, 5 an hour, 20 a day |
| **Popularity** | Followers, readers, chapters read and stars, at most 15 minutes old. Not `reading_minutes`, `caught_up`, `finished` or `lists` |

Errors are `{ "error", "error_description" }`, and `429` comes with `Retry-After`. The tests are complete examples: [`interop/tests/provider-sync.test.mjs`](../interop/tests/provider-sync.test.mjs) has three apps that sign in, collide and merge.

## Moderation

Anyone can report a story at `/report`: which story, what is wrong, and for a copyright claim everything a notice needs. You get an email if email is set up.

Turn on the requests below by setting `OPENSERIAL_ADMIN_TOKEN_SHA256` to the SHA-256 (hex) of a long random token (for example `openssl rand -base64 32`, then `printf %s "$TOKEN" | sha256sum`). Send the token itself as `Authorization: Bearer <token>`.

| Request | Response |
|---|---|
| `GET /admin/reports` | `200` `{ "reports": [ { "id", "review": "{id}", "reason", "at", "text", "hidden" } ] }` |
| `POST /admin/reviews/<rid>/hide` `{ "reason" }` | `200` `{ "id", "hidden": true }`: gone from lists and ratings, the address answers `410` |
| `POST /admin/reviews/<rid>/restore` | `200` `{ "id", "hidden": false }` |
| `GET /admin/complaints` | `200` `{ "complaints": [ { "id", "at", "url", "site", "kind", "work", "about", "name", "email", "contact", "good_faith"?, "accurate"?, "state", "note"? } ] }`, newest first |
| `POST /admin/complaints/<id>` `{ "state": "open", "answered", "upheld" or "rejected", "note"? }` | `200` the report |
| `POST /admin/sites/<name>/stop` `{ "why" }` | `200` `{ "name", "stopped": true }`: every address under `/@name/` answers `451` and shows `why`; the author sees it in their app |
| `POST /admin/sites/<name>/start` | `200` `{ "name", "stopped": false }` |

What to do with a report: read it, tell the author (their app shows why you stopped them; reviews and reports never show anyone the reporter's details), and stop the address if it's right. An author who believes it's wrong answers you, and you start it again. Laws on this differ. In the US, for example, a host's legal protection depends on registering a copyright agent with the Copyright Office and publishing that contact. Ask someone who knows the law where you are before opening to everyone.

## How it decides things

- **Apps merge Libraries, not the service.** It stores what it is given, only from an app that has seen the newest version. An app without permission for personal links can't see, change or delete them ([readers 7.3](../spec/3-readers.md#7-library-sync)).
- **"Read it" on a review** means that the reader's synced Library showed finished chapters of that novel at least 24 hours earlier, by the service's own clock.
- **Popularity counts each account once,** by the novel's address. A novel's permanent `id` proves nothing, so linking addresses by it would let anyone borrow a popular novel's numbers. Accounts younger than 7 days don't count, 200 chapters a day at most, and readers who opt out aren't recorded.
- **A list never points at a missing file.** Saving a list first holds every file on it, then checks that they are there, then saves. Tidying only takes files that nothing has mentioned for a day.
- **Later chapters come out by the clock.** Each version of a site has a time, and a request gets the last one whose time has come. No job runs, so none can fail.
- **An address is for good.** Once something was published there it can't change, and after the account is deleted nobody else gets it. Somebody else could otherwise speak to that author's readers.
- **Counting never makes a reader wait.** It happens after the answer went out. Taking a site down deletes its numbers.

## Security

- **Published files can't touch accounts.** Everything under `/@` is answered before any other code sees the request: no cookies, only listed file types, and `Content-Security-Policy: sandbox`, so a page there runs no scripts and has no access to sign-in.
- **Signing in:** PKCE (S256) required, exact return addresses from the app's own published file, codes that work once, tokens for this service only. Removing an app works at once. Reusing an old code or refresh token ends the sign-in.
- **Kept encrypted** (AES-256-GCM, bound to the account): desks, files and personal links. This protects a stolen database, not against the person who runs the service.
- **Passwords:** scrypt, compared in constant time, with rate limits for each address and email. An unknown email takes as long as a wrong password. The recovery code has 100 bits and is stored as a hash.
- **Pages:** no outside scripts, a strict Content Security Policy, a token in every form, and `HttpOnly` cookies.
- **Fetching an app's info:** HTTPS only, no redirects, limits on size and time, never an address inside the service's own network.

## Not done yet

- Checking that an email address is real. It is only used for signing in and getting back in.
- Reading novels from other places, so a review's `novel_id` isn't checked against the novel.
- A page for importing a Library when somebody changes services (apps can do it), and a page for moderation.
- A different id for each app; app logos on the consent page; an author's own web address for a published site.
- Cloudflare Workers.
- Never run with real accounts at Vercel, Netlify, Neon, Upstash or Resend, and the Docker image was never built. The entry points ran through local servers, and all three storages pass the same tests, on a real Postgres and a real Redis too.

## Code

| Part | Files in [`lib/`](lib/) |
|---|---|
| Every request | `app` (which part answers), `config`, `http`, `pages` and `layout` (the look) |
| Accounts | `accounts`, `oidc` (signing in), `tokens`, `client-info`, `recovery`, `mail` |
| Readers | `library`, `reviews`, `stats` (popularity) |
| Authors | `files`, `desk`, `publish`, `public` (serves `/@name/`), `author-analytics`, `zip` (the download) |
| Reports | `complaints` |
| Storage | `store` (what a storage must do), `store-file`, `store-sql` (Postgres), `store-redis` |
| Safety | `secure` (passwords, encryption), `net-guard` (strangers' addresses), `schema-check` (files against the standard) |
| Function hosts | `serverless` |

`analytics.js` is a copy of [the host's](../host/lib/analytics.mjs), and a test keeps the two the same. The tests are `tests/provider-*.test.js`; `npm test` runs them.
