# Reference account provider

A small, complete **account provider** for Open Serial ([readers §6–9](../spec/3-readers.md#6-accounts-one-login-across-apps-optional), [community §3, 4 and 7](../spec/4-community.md), [publishing](../spec/9-publishing.md)). One account serves both sides:

- **Readers** use it in any reader app: their Library (follows, progress, bookmarks, highlights, shelves, personal links to bought chapters) syncs between devices and apps, they write reviews that stay theirs, and their reading counts in a novel's popularity totals, never in anything about them.
- **Authors** use it in a writing app: their desk, drafts included, is saved and opens on any device, and Publish puts their novels online at `https://<provider>/@<name>/`, with later chapters coming out on time by themselves. The key that signs their novels never reaches the provider, except as a copy locked with a phrase only the author knows, if they keep one in their desk.

Anyone can run one, like email. This one is meant to be read, run and copied:

- **Sign-in** with OpenID Connect: authorization code + PKCE (S256 only), for public apps identified by their client info address. Consent page that names the app and says plainly what it gets. Single-use codes, access tokens bound to this provider, refresh tokens that change on every use, signed id_tokens (ES256, EdDSA or RS256).
- **Accounts**: email and password (scrypt), a recovery code to get back in, server-rendered pages with no outside scripts and a strict Content Security Policy, CSRF protection, rate limits. People choose their public profile, see and remove the apps they allowed, download everything, and delete their account (export offered first).
- **Library sync** (readers §7): `GET` + `ETag`, `PUT` + `If-Match`, `412` on conflicts, Libraries up to 10 MB (5 MB minimum). Personal links are encrypted at rest (AES-256-GCM), given only to apps the reader allowed to have them, and never lost because an app without that permission saved.
- **Writing desk**: files sent once, by fingerprint; the list of them saved with `If-Match`, so two devices never overwrite each other. Files and list are encrypted at rest.
- **Publishing**: the author's app sends the site and its dated versions; the provider serves the right one by the clock, on the same origin as sign-in but boxed in so nothing published can touch it.
- **Numbers for authors** (community §7): how often each novel's page and chapters were opened, per week and month. Nothing about who.
- **Reports**: a page where anyone can report a story, with everything a copyright notice needs, and a way to stop an address.
- **Reviews** (community §3): one per reader per novel or chapter, edits, deletion by the reader only, reports and moderation, rate limits and an account-age minimum, paging.
- **Popularity totals** (community §4.2): followers, new followers, readers and chapters read in the last 7 and 30 days, readers per chapter, star ratings. Totals only, a threshold of at least 10, and readers can opt out.
- **Host it anywhere**: one request handler, three storage back ends (files, Postgres on Neon, or Redis over REST), and ready-made setups for a server, Docker, Vercel and Netlify.

No packages: Node 20 or newer and its built-in modules only.

## Contents

- [Try it](#try-it)
- [Host it anywhere](#host-it-anywhere)
- [Deploy your provider on Vercel](#deploy-your-provider-on-vercel)
- [Settings](#settings)
- [For reader apps: sign in and sync, step by step](#for-reader-apps-sign-in-and-sync-step-by-step)
- [For writing apps: save a desk and publish](#for-writing-apps-save-a-desk-and-publish)
- [Endpoints](#endpoints)
- [How it decides things](#how-it-decides-things)
- [Security notes](#security-notes)
- [Not done yet](#not-done-yet)
- [Code map and tests](#code-map-and-tests)

## Try it

From the repository root:

```sh
node provider/server.mjs --data ./provider-data
```

Open <http://localhost:7200/>, create an account, and type `http://localhost:7200` as the account service in an app. On first run it creates the folder you named, with your data and `secrets.json` (your keys). `--port 7300` picks another port.

With no address set, it's for this computer only: it listens on `127.0.0.1` and allows plain `http://localhost` (and `127.0.0.1`) addresses for itself and for apps' client info (the spec allows them while testing, core 1.3.1). As soon as you set an address (`OPENSERIAL_ISSUER`), that stops, unless you also set `OPENSERIAL_DEV_LOCALHOST=1`: on a real server it would mean fetching from itself.

With a config file (paths in it are relative to the file):

```sh
cp provider/provider.config.example.json provider/provider.config.json   # edit the issuer
node provider/server.mjs --config provider/provider.config.json
node provider/server.mjs --help
```

`provider/.gitignore` keeps `provider-data/` and `provider-secrets.json` out of git. **Back up the secrets file**: without it, desks, published novels and personal links can't be opened, and everyone must sign in again.

## Host it anywhere

Everything is one function, `handle(req, res)` in [`lib/app.js`](lib/app.js). Each host below runs that same function; only storage and the way settings arrive differ.

| Where | How | Storage | Settings |
|---|---|---|---|
| **Any server or VPS** | `node provider/server.mjs --config provider.config.json`, behind an HTTPS reverse proxy (Caddy, nginx) | Files (`data_dir`) | Config file and/or environment variables. Keys made on first run. |
| **Docker** | [`Dockerfile`](Dockerfile): `docker build -f provider/Dockerfile -t openserial-provider .` from the repository root, then `docker run -p 7200:7200 -e OPENSERIAL_ISSUER=https://accounts.example.org -v openserial-data:/data openserial-provider` | Files on the `/data` volume | Environment variables. Keys made in `/data/secrets.json` on first run, or pass them. |
| **Fly.io** | `fly launch --dockerfile provider/Dockerfile`, `fly volumes create data`, mount it at `/data`, set `OPENSERIAL_ISSUER` | Files on a Fly volume | `fly secrets set …` |
| **Render** | New Web Service from the repository, runtime Docker, Dockerfile path `provider/Dockerfile`, a persistent disk at `/data` | Files on the disk | Environment tab |
| **Railway** | New service from the repository with `RAILWAY_DOCKERFILE_PATH=provider/Dockerfile`, a volume at `/data` | Files on the volume | Variables tab |
| **Vercel** | [`vercel/`](vercel/): one function serves every path. See [below](#deploy-your-provider-on-vercel). | Postgres (Neon, from Vercel's Storage tab), or Redis over REST | Environment variables |
| **Netlify** | [`netlify/`](netlify/): set the site's base directory to `provider/netlify`. Make a Neon database and set `DATABASE_URL`. | Postgres (Neon), or Redis over REST | Environment variables |
| **Cloudflare Workers** | Not supported yet: the code uses Node's `crypto` (scrypt, key objects) and streams directly. | – | – |

Rules that apply everywhere:

- **HTTPS is required.** The `issuer` is the public `https://` address readers and apps see. Behind a proxy that terminates TLS, set `trust_proxy` (or `OPENSERIAL_TRUST_PROXY=true`) so rate limits use the visitor's address from `X-Forwarded-For` (the last hop, the one your proxy added). Vercel and Netlify are detected and use their own headers.
- **One process per data folder.** The file store holds a lock file (`.lock`); a second process on the same folder refuses to start. To run several instances, use Postgres or Redis.
- **Function hosts keep nothing between requests**, so they need a database: sign-in codes, sessions, refresh tokens, files and rate-limit counters all live in the store, never in memory. The function refuses to start on files unless `OPENSERIAL_ALLOW_FILE_STORE=1`.
- **Requests up to 4.5 MB** on function hosts: that's why one file is at most 4 MB. On your own server, let the proxy pass bodies up to 12 MB (the longest file lists and Libraries).
- **The same keys everywhere.** Every instance of one provider needs the same signing key, encryption key and cookie secret.

Health check: `GET /healthz` answers `{"ok":true}`.

A minimal Caddy setup for a server:

```
accounts.example.org {
  reverse_proxy 127.0.0.1:7200
}
```

## Deploy your provider on Vercel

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
   | `OPENSERIAL_ADMIN_TOKEN_SHA256` | Optional. Turns on [moderation](#moderation-admin). |

5. **Check it**: `https://<your address>/.well-known/openserial.json` should list your addresses, and `/` should show the sign-in page. If a setting is missing, every request answers `500` and names exactly the variables still to set.
6. **Connect a reader app**: in the reader app, choose *Sign in with an account provider* and type your provider's address. The app must have a public client info file (`openserial-client.json`, [client schema](../schema/client.schema.json)) listing the address readers come back to; the provider fetches it over HTTPS to show the app's name and refuses any other return address. A reader app on Vercel serves that file like any other static file.

How it works: [`vercel/vercel.json`](vercel/vercel.json) rewrites every path to the one function, [`vercel/api/provider.js`](vercel/api/provider.js), which restores the original path and calls `handle(req, res)`. Each sign-in takes one scrypt hash (about 0.1 s). The function may run for 60 s, for downloading a whole desk.

**Space.** Neon's free plan holds about half a gigabyte in all, so with the default 200 MB per account a few heavy accounts can fill it. Lower `OPENSERIAL_SPACE_MB` or take a paid plan before opening sign-up to everyone. A full database refuses saves; it doesn't lose anything. The numbers for authors take about 200 bytes a day for each chapter that was opened that day (300 chapters opened every day: about 2 MB for a month), and shrink to a small total per week when the month is final.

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
| `store.prefix` | `OPENSERIAL_KV_PREFIX` | `osp:` | Redis key prefix. |
| `secrets_file` | `OPENSERIAL_SECRETS_FILE` | `<data dir>/secrets.json` (file store) | Keys, made on first run by `server.mjs`. |
| – | `OPENSERIAL_SIGNING_KEY` | – | Comma-separated base64 private JWKs. The first signs; the others are still published and accepted. |
| – | `OPENSERIAL_ENCRYPTION_KEY` | – | `id:base64key,id:base64key` (32-byte keys). The first encrypts; all decrypt. |
| – | `OPENSERIAL_COOKIE_SECRET` | – | Base64, at least 32 bytes. Keys the CSRF tokens of sign-in forms and the Library ETags. |
| `signing_alg` | – | `ES256` | Algorithm for keys made on first run (`ES256`, `EdDSA`, `RS256`). |
| `admin.token_sha256` | `OPENSERIAL_ADMIN_TOKEN_SHA256` | off | SHA-256 (hex) of the moderator token. |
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

## For reader apps: sign in and sync, step by step

1. **Discover.** The reader types the provider's address. `GET https://<provider>/.well-known/openserial.json`, check it against the [provider schema](../schema/provider.schema.json) and that `library`, `reviews` and `stats` are on the `issuer`'s host (readers 6.2). Then `GET {issuer}/.well-known/openid-configuration` and check its `issuer` is the same.
2. **Start sign-in** in the system browser (not an embedded web view). Make a random `code_verifier` (43–128 characters), `state` and `nonce`, and open:

   ```
   {authorization_endpoint}?response_type=code
     &client_id=<your client info address, https://…/openserial-client.json>
     &redirect_uri=<one of the return_to addresses in that file>
     &scope=openid profile openserial:library[ openserial:library-private][ openserial:reviews]
     &state=…&nonce=…
     &code_challenge=<base64url(SHA-256(code_verifier))>&code_challenge_method=S256
   ```

   Ask for `openserial:library-private` only if the reader wants personal links synced, and `openserial:reviews` only if your app posts reviews.
3. The reader signs in (or creates an account) and sees a consent page naming your app and what it gets. Personal links are a separate tick box.
4. **Back in your app** at `redirect_uri?code=…&state=…&iss=…`: check `state` is yours and `iss` is the issuer you started with (RFC 9207), then:

   ```
   POST {token_endpoint}
   Content-Type: application/x-www-form-urlencoded

   grant_type=authorization_code&code=…&redirect_uri=…&client_id=…&code_verifier=…
   ```

   You get `access_token`, `refresh_token`, `id_token`, `expires_in` and the granted `scope`. **Read `scope`**: the reader may have said no to personal links.
5. **Check the id_token**: signature against `jwks_uri` (find the key by `kid`; the key's `alg` decides the algorithm), `iss` is the issuer, `aud` is your `client_id`, `nonce` is yours, `exp` is in the future. `sub` is the account; `name` and `picture` are the reader's chosen public profile.
6. **Sync** (readers §7), when the app opens, after a finished chapter, at most once a minute while reading:
   1. `GET {library}` with `Authorization: Bearer <access_token>` (and `If-None-Match: <last ETag>` if you have one: `304` means nothing changed).
   2. Merge the answer into your copy with the readers §8 rules ([`tools/lib/library-merge.js`](../tools/lib/library-merge.js)).
   3. If the merge changed nothing compared with what you downloaded, stop: there's nothing to upload.
   4. `PUT {library}` with `If-Match: <the ETag from step 1>`. The first save ever uses `If-Match: "empty"`.
   5. `204` with a new `ETag`: done; keep it. `412`: another device saved in between, so go back to step 1.

   After signing in again with different scopes (for example adding personal links), GET once without `If-None-Match`: a `304` would hide links you can now see (readers 7.4).
7. **Refresh** with `grant_type=refresh_token&refresh_token=…&client_id=…` before or when the access token expires (`401`). You get a **new refresh token every time**; the old one stops working, and if an old one is used again later the whole sign-in ends (it may have been stolen). Save the new one before using the new access token, and refresh from one place at a time (in a web app, one tab, for example under the Web Locks API, sharing the result; readers 6.7). For a few seconds the provider forgives a repeat: sending the same request again (a retry after a lost answer, or two tabs at once) gets the same answer back.
8. **Sign out**: `POST {revocation_endpoint}` with `token=<refresh token>&client_id=…`. That ends this app's sign-in.

The provider's token goes to the provider only (readers 6.4): never to author hosts or anyone else.

## For writing apps: save a desk and publish

Signing in works as above, with `openserial:desk` (the author's desk) and `openserial:publish` (put novels online). `desk` and `publish` in the provider's `openserial.json` are the two addresses.

1. **Name each file by its fingerprint**: SHA-256 of the bytes, written `sha256-<base64>` in lists and `sha256-<base64url, no padding>` in addresses.
2. **Save the desk**: `PUT {desk}/writing-desk` with `If-Match` and the whole list of files. `409 missing_files` names the ones the provider doesn't have: `PUT` each to `{desk}/files/{hash}`, then send the list again. Only what changed is ever sent.
3. **`412`**: another device saved since. `GET` the desk, merge, save again. The files the other device replaced stay for a day, so there is always something to merge with.
4. **Choose an address** once: `PUT {publish}/name`. It can change until the first publish, then never.
5. **Publish**: `PUT {publish}/site` the same way, with a list of versions: first what readers see now, then one for each planned release, with its `from`. Sign each version in advance: the provider never has the key. Send all versions again whenever anything changes.
6. **Show the author their numbers**: `GET {publish}` lists each novel that is online with the address of its numbers (`novels[].analytics.url`) and the day counting began. Add `?period=` with a month, a week or `all`. [What they mean](#numbers-for-authors).

## Endpoints

`{issuer}` is the provider's address. Every JSON response has `Cache-Control: no-store` unless shown otherwise, and `Access-Control-Allow-Origin: *` (web apps call the API with a bearer token; no cookies are involved). Errors from the API are JSON:

```json
{ "error": "invalid_request", "error_description": "A sentence a developer can act on" }
```

Rate-limited requests answer `429` with `Retry-After`. Missing or bad tokens answer `401` with a `WWW-Authenticate: Bearer …` header; a token without the needed scope answers `403` (`insufficient_scope`).

### Discovery

| Request | Response |
|---|---|
| `GET /.well-known/openserial.json` | `200` `{ "spec": "1.0", "kind": "account-provider", "name", "issuer", "library": "{issuer}/api/library", "reviews": "{issuer}/api/reviews", "stats": "{issuer}/api/stats", "desk": "{issuer}/api/desk", "publish": "{issuer}/api/publish" }`, cacheable for an hour |
| `GET /.well-known/openid-configuration` | `200` OpenID provider metadata: `issuer`, `authorization_endpoint` (`/authorize`), `token_endpoint` (`/token`), `userinfo_endpoint` (`/userinfo`), `revocation_endpoint` (`/revoke`), `jwks_uri` (`/jwks.json`), `scopes_supported: ["openid", "profile", "openserial:library", "openserial:library-private", "openserial:reviews", "openserial:desk", "openserial:publish"]`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["none"]`, `id_token_signing_alg_values_supported`, `authorization_response_iss_parameter_supported: true`, `client_id_metadata_document_supported: true` |
| `GET /jwks.json` | `200` `{ "keys": [ { "kty", "crv", "x", "y"?, "kid", "alg", "use": "sig" } ] }` (`application/jwk-set+json`). `kid` is the RFC 7638 thumbprint. |

### Sign-in (OpenID Connect)

**`GET /authorize`**, query as in [step 2](#for-reader-apps-sign-in-and-sync-step-by-step), plus optional `prompt=none` (answer at once: a code if the reader is signed in and already allowed these scopes, else `error=login_required` or `consent_required`) or `prompt=login` (ask for the password again).

- `client_id` is fetched over HTTPS (no redirects, 64 KB, 5 s, never to private network addresses), must be a valid [client info file](../schema/client.schema.json) whose `client_id` is its own address, and `redirect_uri` must be one of its `return_to` addresses **exactly**. If not, the reader sees an error page and is **not** sent anywhere.
- Other problems are sent back to the app: `303` to `redirect_uri?error=…&error_description=…&state=…&iss={issuer}`, with `error` one of `unsupported_response_type`, `invalid_request` (no S256 PKCE), `invalid_scope` (no `openid`), `request_not_supported`. Scopes the provider doesn't know are left out, never refused (readers 6.3.1): read the granted `scope` in the token answer.
- Allowed: `303` to `redirect_uri?code=…&state=…&iss={issuer}`. Refused: `error=access_denied`.

The pages in between (`/signin`, `/signup`, `/authorize/continue`, `POST /authorize/decision`) are for the reader's browser, not for apps.

**`POST /token`** (`application/x-www-form-urlencoded`; JSON is accepted too):

| Grant | Fields | `200` response |
|---|---|---|
| `authorization_code` | `code`, `redirect_uri`, `client_id`, `code_verifier` | `{ "access_token", "token_type": "Bearer", "expires_in": 3600, "refresh_token", "scope", "id_token" }` |
| `refresh_token` | `refresh_token`, `client_id`, optional `scope` (only narrower) | the same without `id_token`, with a new `refresh_token` |

Errors: `400` with `error` `invalid_request`, `invalid_grant` (wrong, used or expired code; wrong verifier, client or redirect; used refresh token), `invalid_scope`, `unsupported_grant_type`. A code is single-use and lasts 5 minutes; using one twice ends the sign-in it created. A refresh token used again within `tokens.refresh_grace_seconds` (10) by the same app with the same request gets the **same** answer as the first time, as long as the refresh token that answer gave out hasn't been used yet; any other reuse ends the sign-in.

- `access_token`: a JWT (`typ: at+jwt`) with `iss` and `aud` both the issuer, `sub`, `client_id`, `scope`. Apps should treat it as opaque. It stops working at once when the reader removes the app or the app signs out.
- `id_token` claims: `iss`, `aud` (= `client_id`), `azp`, `sub`, `iat`, `exp`, `auth_time`, `nonce` (if sent), and with `profile`: `name`, `picture` (if set).

| Request | Response |
|---|---|
| `GET` or `POST /userinfo` with `Authorization: Bearer` | `200` `{ "sub", "name"?, "picture"? }` (`name`/`picture` with the `profile` scope) |
| `POST /revoke` with `token` (access or refresh token) and optional `client_id` | `200` `{}`. Ends that app's whole sign-in. Unknown tokens also get `200` (RFC 7009). |

### Library (scope `openserial:library`)

| Request | Response |
|---|---|
| `GET /api/library`, optional `If-None-Match: "<etag>"` | `200` the [Library](../schema/library.schema.json) with `ETag: "<etag>"`, or `304`. Never saved yet: `ETag: "empty"` and `{ "spec": "1.0", "kind": "library", "exported", "follows": [] }`. Without `openserial:library-private` (or if the reader turned personal-link sync off), follows come without `private` and `private_updated`. |
| `PUT /api/library` with `If-Match: "<etag>"` (or `If-None-Match: *` for "only if there is none yet"), `Content-Type: application/json`, the whole Library | `204` with the new `ETag`. Saving the same content again keeps the same ETag. |

`PUT` errors: `428 precondition_required` (no `If-Match`: saving blind could erase another device's changes), `412 conflict` (with the current `ETag`), `413 too_large`, `400 invalid_json`, `422 invalid_library` with `"problems": ["…"]` (fails the schema, or follows the same novel twice).

The ETag is the same whichever permission the app has (it versions the stored copy, readers 7.4). Every Library answer, errors included, has `Cache-Control: no-store` and `Vary: Authorization`. The provider only sends strong ETags; a tag that comes back as `W/"…"` matches too, since hosts that compress answers mark them so.

### Files (scope `openserial:desk` or `openserial:publish`)

One pool per account, reached through either address (`{base}` is `/api/desk` or `/api/publish`).

| Request | Response |
|---|---|
| `PUT {base}/files/sha256-<base64url>` with the bytes | `201` stored, `204` already there. `422 hash_mismatch`, `413 too_large` (over 4,000,000 bytes), `507 over_quota` with `limits`, `400 bad_hash` |
| `GET {base}/files/sha256-<base64url>` | `200` the bytes. `404` for anything this account didn't send, also if another account did. |

A file that no desk and no version of the site mentions goes after a day.

### Writing desk (scope `openserial:desk`)

| Request | Response |
|---|---|
| `GET /api/desk` | `200` `{ "desks": [ { "name", "updated", "size" } ], "limits": { "file", "total", "used" } }` |
| `GET /api/desk/<name>` (`a-z0-9-`, up to 40) | `200` with `ETag`: `{ "spec": "1.0", "kind": "desk", "name", "updated"?, "files": { "<path>": { "hash": "sha256-<base64>", "size" } } }`, or `304`. Never saved: `ETag: "empty"` and no files. |
| `PUT /api/desk/<name>` with `If-Match`, `{ "spec": "1.0", "kind": "desk", "files": {…} }` | `204` with the new `ETag`. `409 missing_files` with `missing`, `412 conflict` with the current `ETag`, `428`, `422 invalid_desk` with `problems` |
| `DELETE /api/desk/<name>` | `204` |

Paths are relative, with `/` between folders, no `..` or empty parts, no control characters or `\`, at most 300 characters; at most 20,000 files in a list and 20 desks in an account.

### Publishing (scope `openserial:publish`)

| Request | Response |
|---|---|
| `GET /api/publish` | `200` `{ "name", "address", "suggested", "site": null or { "etag", "updated", "live", "versions": [ { "from", "files", "size" } ] }, "novels": [ { "folder", "analytics": { "url", "since" } } ], "stopped": null or "<why>", "limits": { "file", "total", "used", "versions" } }` |
| `GET /api/publish/name/<name>` | `200` `{ "free": true }` or `{ "free": false, "why" }` |
| `PUT /api/publish/name` `{ "name" }` | `200` `{ "name", "address" }`. `400 bad_name`, `409 name_taken`, `409 name_fixed` once something was published there |
| `PUT /api/publish/site` with `If-Match` (`"empty"` the first time), `{ "spec": "1.0", "kind": "site", "versions": [ { "files" }, { "from": "<time>", "files" } ] }` | `200` `{ "address", "etag", "live" }`. `409 no_name`, `409 missing_files`, `412`, `428`, `422 invalid_site` with `problems`, `429` after 30 an hour |
| `DELETE /api/publish/site` | `204`. Everything is offline at once, and its numbers are deleted; the name stays the author's. |
| `GET /api/publish/analytics/<novel folder>?period=2026-11`, `2026-W47` or `all` | `200` the author's [numbers](../schema/analytics.schema.json). `400 invalid_request` for any other period, `404 not_yet`, `404 unknown_novel` if this author has no novel online in that folder |

Published files may be: .json .sig .md .html .css .txt .xml .svg .png .jpg .jpeg .webp .gif .avif .zip .torrent .epub .mp3 .m4a .ogg .opus .woff2.

### The author's address: `/@<name>/…`

`GET` and `HEAD`, for anyone, from the version whose time has come. `/@name` and folders without their last `/` redirect (`301`); a folder serves its `index.html`. Strong `ETag` (the file's fingerprint), `304`, ranges, `Access-Control-Allow-Origin: *`. Text and JSON are checked on every request; pictures, sound and fonts after a minute. `404` for what isn't there *or isn't there yet*, with nothing to tell the two apart; `410` after the author takes everything down; `451` with the reason if the provider stopped the address.

### Numbers for authors

```json
{ "spec": "1.0", "kind": "analytics", "novel": "https://accounts.example.org/@rhea/salt/novel.json", "novel_id": "urn:uuid:…",
  "counted_by": "https://accounts.example.org/", "generated": "2026-12-23T09:00:00Z", "threshold": 10, "rounded_to": 5,
  "period": { "unit": "month", "name": "2026-11", "from": "2026-11-01", "to": "2026-11-30", "final": true },
  "page_visits": 412,
  "chapters": [ { "entry": "one", "opens": 388 }, { "entry": "two", "opens": 241 } ],
  "campaigns": [ { "campaign": "newsletter", "visits": 57 } ] }
```

- **`page_visits`**: times the novel's page was opened. **`campaigns`**: visits by a link the author made with `?from=<tag>`, if the tag is in the novel file's `campaigns`. Any other tag is an ordinary visit and isn't kept.
- **`chapters[].opens`**: times a chapter's text was fetched, in any app or browser. Opens, not readers: saving a novel for offline opens every chapter. `opens_by_hour` is there from 200 opens on.
- **Counted**: `GET` answered `200` or `304`. **Not counted**: `HEAD`, parts of files, notices, programs that say they're robots or link previews, and anything about who. No address, account, browser or time is stored, only "one more" on a counter.
- **What isn't there wasn't counted.** This service sells nothing and has no comments, so there's no `money`, `unlocks` or `paragraphs`, and it doesn't take reports from reading apps, so there's nothing about readers.
- **A week or month is final 8 days after it ends**, and its file never changes after that. It's made by the first opening on that day, or when the author asks. Days are UTC. `all` goes up to last Sunday.
- **What's missed.** Pages and chapters are checked with the provider at every opening (`Cache-Control: no-cache`), and Vercel's and Netlify's own caches don't keep them, so each one is seen. Not seen: chapters read again from a copy an app saved, and copies on other hosts. If you put another cache in front, let `/@` through.
- A novel is counted from the day it's first online. One that is taken out keeps its numbers (they're in the author's download, and back in the app if the novel returns). **Taking the site down or deleting the account deletes them all.** At most 200 novels for one author are counted.
- On a server with files on disk, counters are saved every few seconds, so a crash can lose the last ones.
- A site that was put online before the provider could count starts when it's next published.

### Reports

| Request | Response |
|---|---|
| `GET /report`, optional `?url=` | The page: which story, what's wrong, what happened, who you are. For copying, also the original and the two statements a copyright notice needs. |
| `POST /report` | A reference like `R-7KQ2M9XW`. Emailed to `contact` if email is set up; always listed for the [moderator](#moderation-admin). |

### Reviews (community §3)

A review's `id` is its permanent address: `{issuer}/api/reviews/<rid>`.

| Request | Response |
|---|---|
| `GET /api/reviews?novel=<public address>` or `?novel_id=<urn:uuid:…>` (both may be given; by id you also get reviews at other addresses, so check each review's `novel`, community 3.2.8), optional `entry=<chapter id>` (`entry=` for whole-novel reviews only), `limit` (default 20, max 100), `after=<next>` | `200` `{ "spec": "1.0", "kind": "reviews", "items": [ … ], "next"? }`, newest first, cacheable for 60 s. No token needed. |
| `GET {id}` | `200` `{ "spec", "kind": "reviews", "items": [ review ] }`; `410` once deleted or removed; `404` |
| `POST /api/reviews` (scope `openserial:reviews`) `{ "novel", "novel_id"?, "entry"?, "rating": 1–5, "title"?, "text"?, "spoiler"?, "read_up_to"? }` | `201` the review, `Location: {id}`. `409 already_reviewed` with `"existing": "{id}"` and `Location` (edit that one instead); `403 account_too_new` with `Retry-After`; `422 invalid_review` with `problems`; `429` |
| `PUT {id}` (the author of the review) same fields | `200` the review with `edited`. `novel` and `entry` can't change; a missing `novel_id` may be added. `403` if it isn't yours. |
| `DELETE {id}` (the author of the review) | `204`. The address answers `410` afterwards. |
| `POST {id}/report` `{ "reason": "…" }` | `202` `{ "received": true }`. Anyone can report (an author too); no token needed; rate-limited. |

A review in `items`:

```json
{
  "id": "https://accounts.example.org/api/reviews/r-7kq2m9xw4hbt",
  "novel": "https://saltlantern.example/novel.json",
  "novel_id": "urn:uuid:…",
  "entry": "low-tide",
  "reviewer": { "name": "Ana", "id": "u-…", "avatar": "https://…" },
  "rating": 5, "title": "…", "text": "…", "spoiler": true, "read_up_to": "Chapter 12",
  "verified_reader": true,
  "published": "2026-12-03T21:00:00.000Z", "edited": "2026-12-04T08:00:00.000Z"
}
```

Authors reply on their own host ([review replies](../schema/review-replies.schema.json), community 3.5); the provider is not involved and authors have no way to delete reviews here.

#### Moderation (admin)

Turn on by setting `OPENSERIAL_ADMIN_TOKEN_SHA256` to the SHA-256 (hex) of a long random token (for example `openssl rand -base64 32`, then `printf %s "$TOKEN" | sha256sum`). Send the token itself as `Authorization: Bearer <token>`.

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

### Popularity totals (community §4.2)

| Request | Response |
|---|---|
| `GET /api/stats?novel=<public address>`, optional `&novel_id=<urn:uuid:…>` | `200` a [stats file](../schema/stats.schema.json): `{ "spec", "kind": "stats", "novel", "novel_id"?, "provider": "{issuer}", "generated", "threshold", "followers"?, "new_followers"?: { "7d", "30d" }, "readers"?: { "7d", "30d" }, "chapters_read"?: { "7d", "30d" }, "by_entry"?: [ { "entry", "readers_30d" } ], "ratings"?: { "count", "average", "verified_count", "histogram" } }`. Cacheable; totals may be up to 15 minutes old. |

`novel` is required (an `https://` address); `novel_id` alone answers `400` (community 4.2.5, see [why](#how-it-decides-things)); with `novel`, it is echoed back and changes nothing else. `ratings` counts only reviews whose `novel` is exactly this address (community 3.2.8): a review at another address never counts here because it names the same `novel_id`. Any number describing fewer readers than `threshold` is left out (a missing total is never zero, 4.2.6). Not given: `reading_minutes`, `caught_up`, `finished`, `lists`.

### The reader's own pages (browser only)

`/`, `/about` (what is kept and who can see it), `/signin`, `/signup`, `/account/recovery` (the recovery code, shown until "I've kept it"), `/forgot`, `/reset`, `POST /signout`, `/account` (writing and space used, allowed apps with *Remove*, public profile, *sync personal links* and *count my reading*, password and recovery code, downloads), `POST /account/export` (a Library file with personal links, plus reviews in `extensions["{issuer}/about#export"]`), `POST /account/export/writing` (a ZIP of every desk, everything online, and the numbers of every week and month), `/account/delete`. Also `/assets/style.css`, `/robots.txt` (search engines may read novels, not account pages), `/healthz`.

## How it decides things

**The provider doesn't merge Libraries; apps do.** The spec gives merging to apps (readers §8: "apps MUST merge"; §7: on `412`, GET, merge, try again). A provider-side merge would be a non-standard endpoint that apps can't rely on with other providers, and it would make the provider guess about data it can't fully see (an app without the personal-links permission). So the provider stores what it's given, only if it's given the version it last handed out, and never loses a change silently. The one thing it does change is the rule the spec gives to providers (7.3): an app without `openserial:library-private` can't see personal links, so whatever it sends, the stored links stay. It can't add or replace links, and a follow holding a link is kept even if that app drops it (readers 8.8: such records are never deleted).

**Turning off personal-link sync** deletes the stored links at once and stops storing new ones; apps that had the permission simply stop receiving them.

**`verified_reader`** (community 3.2.4): the reader's synced Library showed finished chapters of that novel (`read_through` or `read`) at least 24 hours before the review was written or last edited. The provider notes the first time it sees finished chapters for each novel; a Library imported in one go counts from the moment it was saved here.

**Popularity totals never count anyone twice.** Totals come from each reader's saved Library, one per account, so one reader on five devices and three apps counts once. A novel that moved is matched by the reader's own `previous` addresses, and the same account counts once even if its Library has the novel under two addresses. Totals are counted by the novel's **address**: a novel's permanent id comes only from what readers claim in reviews, so linking addresses on it would let anyone borrow a popular novel's numbers (community 4.2.5). The same goes for stars: only reviews written at the address asked about count (3.2.8). "Chapters read" counts only increases the provider saw happen, on its own clock, at most 200 per reader per day, so importing a long history adds nothing. Accounts younger than 7 days aren't counted, and readers who opt out aren't recorded at all (opting out deletes what was recorded). Followers counted as "new" must have started following recently by both the provider's and the app's clocks.

**A list never points at a file that isn't there.** Saving a list first *holds* every file on it (marks it as needed now), then checks they're all there, then saves the list if nobody changed it since. Tidying removes only files that no list mentions and that weren't sent or held for more than a day (30 hours, to be sure), in one step in the store, and stops altogether if it can't read one of the account's lists. So a file sent a moment ago, or one another device is about to use, is never removed under it.

**Later chapters come out by the clock.** Each version of a site is a complete list of files with a time. A request picks the last version whose time has come; no job runs, so nothing can fail to run. A path only a later version has answers exactly like one that never existed, and nothing in any answer says when the author last published.

**An address is for good.** Readers follow it, so it's fixed once something was published there, and after the account is deleted it answers `410` and is never given to anyone else, who could otherwise speak to that author's readers.

**Counting never makes a reader wait, and never breaks reading.** It starts after the answer has gone out. On Vercel and Netlify it's handed to the platform, which keeps the function awake until it's done; where that isn't possible, the end of the answer waits for it. Each opening is one change in the store that adds one, so none is lost when many come at once.

**Numbers belong to one stay online.** What is counted, and under which random id, stands in the site's own record. Taking the site down ends that id and deletes everything under it, and an opening that was still being counted then notices and deletes itself.

## Security notes

- **Other people's files on our own address.** Everything under `/@` is answered before any other code sees the request: no cookie is read or set, and every answer, errors too, carries `Content-Security-Policy: sandbox allow-popups allow-popups-to-escape-sandbox; default-src 'none'; …`. The page runs no scripts, sends no forms, and lives in an origin of its own, so it can't reach sign-in, cookies or the API. Only listed file types are taken, always sent with their own `Content-Type` and `nosniff`.
- **Desks and files**: AES-256-GCM like personal links, bound to the account and to the file's fingerprint. The provider holds the key: this protects a copied database, not against the person who runs the provider.
- **Fingerprints say nothing about others.** Files belong to the account that sent them. Naming a file someone else has gets the same answer as naming one that doesn't exist.
- **Getting back in**: the recovery code has 20 letters and digits (100 bits) and is stored as a hash; for up to an hour after it's made, an encrypted copy lets the page show it again until "I've kept it". Codes and email links are single-use, wrong ones are rate limited, and answers never say whether an account exists. A new password signs out every browser and app.

- **Passwords**: scrypt (N = 32768, r = 8, p = 1, 16-byte salt), compared in constant time; signing in with an unknown email takes as long as a wrong password. Rate limits per IP and per email address.
- **Pages**: nothing from other sites, and no JavaScript except one line for the Copy button on the recovery code page, allowed by its hash. `Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` (on the consent page `form-action` also allows the app's return address, so browsers follow the redirect). `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` (nothing goes to other sites; `no-referrer` would make browsers send `Origin: null` on our own forms), `nosniff`, HSTS over HTTPS.
- **Forms**: a CSRF token tied to the session (or, before sign-in, to an HMAC cookie), plus `Origin` and `Sec-Fetch-Site` checks. Session cookies are `HttpOnly`, `SameSite=Lax`, stored hashed, and over HTTPS `__Host-` prefixed and `Secure`.
- **Sign-in**: PKCE S256 required; exact `redirect_uri` matching against the app's own published list; codes stored hashed, single-use, 5 minutes; reused codes and refresh tokens end the sign-in, except that a refresh repeated within seconds gets the first answer again, never new tokens (so a copied token can't start a chain of its own, and is still caught at its next use), kept encrypted only for those seconds; `iss` in every answer to the app. Access tokens are signed for this provider only (`aud` = issuer) and refused if made for anyone else (readers 6.4). Tokens are checked against a live grant, so removing an app takes effect at once.
- **Personal links**: AES-256-GCM, a fresh IV each time, bound to the account (a stored value copied into another account doesn't open). Never logged, never in URLs.
- **Fetching client info**: HTTPS only, no redirects, size and time limits, and every resolved address is checked so it can't reach private or local networks (SSRF).
- **Everything else**: request size limits on every body, no stack traces in answers, rate limits kept in the store so they hold across function instances.

## Not done yet

- **Email verification.** An address is only used for signing in and, if email is set up, for getting back in.
- **Reading novel files.** The provider never fetches novels from other places, so `caught_up`, `finished`, `reading_minutes` and `lists` aren't in the totals, and a review's `novel_id` is not checked against the novel.
- **Importing a Library from the web pages** (readers 6.6: switching providers). Apps can import today: merge the file into their copy and sync. A page for it is next.
- **A moderation page.** Moderation is the admin requests above.
- **Pairwise subject ids** (a different `sub` per app). `sub` is the same for every app, like a public profile.
- **App logos** on the consent page (the page shows the app's name and the addresses it uses).
- **An author's own web address** (`novel.example.org`) for a published site. Authors who want one can host the same files anywhere.
- **Cloudflare Workers**: not supported (see the hosting table).
- Not run from here: an actual Docker build (the files the image copies were started the same way and work), and real Vercel, Netlify, Neon, Upstash and Resend accounts. The function entry points were run through local servers, and all three stores passed the same tests, also with many changes at once on a real Postgres 16 and a real Redis.

## Code map and tests

| File | What it does |
|---|---|
| [`server.mjs`](server.mjs) | Command line: runs the server; `keys` prints new keys. |
| [`lib/app.js`](lib/app.js) | `createProvider(cfg)` → `{ handle(req, res), close() }`: routing, errors, CORS. |
| [`lib/config.js`](lib/config.js) | Settings from file and environment, checks, key generation. |
| [`lib/oidc.js`](lib/oidc.js) | Discovery, authorize, consent, token, userinfo, revoke, token checks. |
| [`lib/accounts.js`](lib/accounts.js) | Accounts, sessions, CSRF, rate limits, account pages, export and deletion. |
| [`lib/library.js`](lib/library.js) | Library sync and the personal-link rules. |
| [`lib/reviews.js`](lib/reviews.js) | Reviews, reports, moderation, ratings. |
| [`lib/stats.js`](lib/stats.js) | Per-reader reading summaries and popularity totals. |
| [`lib/files.js`](lib/files.js) | An author's files: sending, holding, tidying, space. |
| [`lib/desk.js`](lib/desk.js) | The writing desk. |
| [`lib/publish.js`](lib/publish.js) | Addresses, checking and saving a site's versions, taking it down. |
| [`lib/public.js`](lib/public.js) | Serving `/@name/…`. |
| [`lib/author-analytics.js`](lib/author-analytics.js), [`lib/analytics.js`](lib/analytics.js) | Numbers for authors: counting, keeping, handing out; the counting rules (a copy of the [host's](../host/lib/analytics.mjs), and a test keeps the two the same). |
| [`lib/complaints.js`](lib/complaints.js) | Reports about stories, stopping and starting an address. |
| [`lib/recovery.js`](lib/recovery.js), [`lib/mail.js`](lib/mail.js) | Recovery codes, forgotten passwords, email. |
| [`lib/zip.js`](lib/zip.js) | Writes the download of everything written, as it's read. |
| [`lib/store.js`](lib/store.js) | The storage interface (get/put with expiry, add-if-absent, take, counters that expire, sets of counters, versioned compare-and-swap, sets, batches, files). |
| [`lib/store-file.js`](lib/store-file.js) | File store: atomic writes (temporary file, fsync, rename), one writer queue, a lock file. |
| [`lib/store-sql.js`](lib/store-sql.js) | Postgres store (Neon over HTTPS): one statement for each all-or-nothing change. |
| [`lib/store-redis.js`](lib/store-redis.js) | Redis REST store (Upstash, Vercel): commands as JSON arrays, Lua `EVAL` for compare-and-swap. |
| [`lib/tokens.js`](lib/tokens.js), [`lib/secure.js`](lib/secure.js) | JWT signing and checking; passwords, encryption, random ids. |
| [`lib/client-info.js`](lib/client-info.js), [`lib/net-guard.js`](lib/net-guard.js) | Fetching apps' client info safely. |
| [`lib/schema-check.js`](lib/schema-check.js) | Checks documents against the spec's own JSON Schemas (no packages). |
| [`lib/pages.js`](lib/pages.js), [`lib/layout.js`](lib/layout.js) | The HTML pages; the look they share. |
| [`lib/serverless.js`](lib/serverless.js) | Function entry points: Node `(req, res)` for Vercel, web `Request → Response` for Netlify. |

Tests (`npm test` at the root runs them all, with `node --test`):

- `tests/provider-oidc.test.js`: discovery, the whole sign-in, PKCE, consent, codes, refresh rotation and reuse, audiences, CSRF and Origin checks, rate limits, profile, apps, export and deletion.
- `tests/provider-library.test.js`: ETags, `412`, `428`, a 5.5 MB Library, schema problems, personal links (encryption at rest, scopes, the reader's switch).
- `tests/provider-reviews.test.js`, `tests/provider-stats.test.js`: the community §3 and §4.2 rules, including thresholds, opt-out and counting each account once.
- `tests/provider-desk.test.js`: saving, `412`, missing files, tidying, limits, encryption at rest, other accounts, the ZIP and deletion; on files and on Postgres.
- `tests/provider-publish.test.js`: addresses, versions by the clock, what's never revealed early, every header under `/@`, odd paths, stopping, taking down.
- `tests/provider-analytics.test.js`: what counts and what doesn't, crowds, periods and final files, whose numbers are whose, deletion, the download, odd novel files, function hosts; on all three stores.
- `tests/provider-accounts.test.js`: recovery codes, forgotten passwords, email links, reports.
- `tests/provider-stores.test.js`: all three stores pass the same tests (Postgres with PGlite, a Postgres that runs inside the tests; Redis against a small fake REST server), restarts, the lock, settings from the environment, and the Vercel and Netlify entry points through local servers.
- `tests/provider-schema-check.test.js`: the built-in schema checker agrees with `ajv` on the spec's examples and 3,000 altered documents.
- `interop/tests/provider-sync.test.mjs` (`cd interop && npm test`): three simulated reader apps sign in over real HTTP and sync, race into a `412`, merge and converge; an app without the personal-links permission can't see, wipe or replace them.

Every test server listens on a port the system picks, so the tests can run alongside anything else.
