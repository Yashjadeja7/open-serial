# Reference account provider

A small, complete **account provider** for Open Serial ([readers §6–9](../spec/3-readers.md#6-accounts-one-login-across-apps-optional), [community §3–4](../spec/4-community.md)). Readers create one account and use it in any reader app: their Library (follows, progress, bookmarks, highlights, shelves, personal links to bought chapters) syncs between devices and apps, they write reviews that stay theirs, and their reading counts in a novel's popularity totals, never in anything about them.

Anyone can run one, like email. This one is meant to be read, run and copied:

- **Sign-in** with OpenID Connect: authorization code + PKCE (S256 only), for public apps identified by their client info address. Consent page that names the app and says plainly what it gets. Single-use codes, access tokens bound to this provider, refresh tokens that change on every use, signed id_tokens (ES256, EdDSA or RS256).
- **Reader accounts**: email and password (scrypt), server-rendered pages with no outside scripts and a strict Content Security Policy, CSRF protection, rate limits. Readers choose their public profile, see and remove the apps they allowed, download everything, and delete their account (export offered first).
- **Library sync** (readers §7): `GET` + `ETag`, `PUT` + `If-Match`, `412` on conflicts, Libraries up to 10 MB (5 MB minimum). Personal links are encrypted at rest (AES-256-GCM), given only to apps the reader allowed to have them, and never lost because an app without that permission saved.
- **Reviews** (community §3): one per reader per novel or chapter, edits, deletion by the reader only, reports and moderation, rate limits and an account-age minimum, paging.
- **Popularity totals** (community §4.2): followers, new followers, readers and chapters read in the last 7 and 30 days, readers per chapter, star ratings. Totals only, a threshold of at least 10, and readers can opt out.
- **Host it anywhere**: one request handler, two storage back ends (files, or Redis over REST), and ready-made setups for a server, Docker, Vercel and Netlify.

No packages: Node 20 or newer and its built-in modules only.

## Contents

- [Try it](#try-it)
- [Host it anywhere](#host-it-anywhere)
- [Deploy your provider on Vercel](#deploy-your-provider-on-vercel)
- [Settings](#settings)
- [For reader apps: sign in and sync, step by step](#for-reader-apps-sign-in-and-sync-step-by-step)
- [Endpoints](#endpoints)
- [How it decides things](#how-it-decides-things)
- [Security notes](#security-notes)
- [Not done yet](#not-done-yet)
- [Code map and tests](#code-map-and-tests)

## Try it

From the repository root:

```sh
OPENSERIAL_ISSUER=http://localhost:7200 OPENSERIAL_DEV_LOCALHOST=1 node provider/server.mjs
```

Open <http://localhost:7200/>, create an account, and point a reader app at `http://localhost:7200`. On first run it creates `provider-data/` (your data) and `provider-data/secrets.json` (your keys) in the current folder. `OPENSERIAL_DEV_LOCALHOST=1` allows plain `http://localhost` (and `127.0.0.1`) addresses for the provider and for apps' client info, for development only. The spec allows them while testing (core 1.3.1), so the provider's `openserial.json` and a local app's client info are valid files; without this setting a provider never fetches local addresses, since on a real server that would mean fetching from itself.

With a config file (paths in it are relative to the file):

```sh
cp provider/provider.config.example.json provider/provider.config.json   # edit the issuer
node provider/server.mjs --config provider/provider.config.json
node provider/server.mjs --help
```

`provider/.gitignore` keeps `provider-data/` and `provider-secrets.json` out of git. **Back up the secrets file**: without it, stored personal links can't be decrypted and every reader must sign in again.

## Host it anywhere

Everything is one function, `handle(req, res)` in [`lib/app.js`](lib/app.js). Each host below runs that same function; only storage and the way settings arrive differ.

| Where | How | Storage | Settings |
|---|---|---|---|
| **Any server or VPS** | `node provider/server.mjs --config provider.config.json`, behind an HTTPS reverse proxy (Caddy, nginx) | Files (`data_dir`) | Config file and/or environment variables. Keys made on first run. |
| **Docker** | [`Dockerfile`](Dockerfile): `docker build -f provider/Dockerfile -t openserial-provider .` from the repository root, then `docker run -p 7200:7200 -e OPENSERIAL_ISSUER=https://accounts.example.org -v openserial-data:/data openserial-provider` | Files on the `/data` volume | Environment variables. Keys made in `/data/secrets.json` on first run, or pass them. |
| **Fly.io** | `fly launch --dockerfile provider/Dockerfile`, `fly volumes create data`, mount it at `/data`, set `OPENSERIAL_ISSUER` | Files on a Fly volume | `fly secrets set …` |
| **Render** | New Web Service from the repository, runtime Docker, Dockerfile path `provider/Dockerfile`, a persistent disk at `/data` | Files on the disk | Environment tab |
| **Railway** | New service from the repository with `RAILWAY_DOCKERFILE_PATH=provider/Dockerfile`, a volume at `/data` | Files on the volume | Variables tab |
| **Vercel** | [`vercel/`](vercel/): one function serves every path. See [below](#deploy-your-provider-on-vercel). | Redis over REST (Upstash, from the Vercel Marketplace) | Environment variables |
| **Netlify** | [`netlify/`](netlify/): set the site's base directory to `provider/netlify`. Add an Upstash Redis database and set its two variables. | Redis over REST (Upstash) | Environment variables |
| **Cloudflare Workers** | Not supported yet: the code uses Node's `crypto` (scrypt, key objects) and streams directly. | – | – |

Rules that apply everywhere:

- **HTTPS is required.** The `issuer` is the public `https://` address readers and apps see. Behind a proxy that terminates TLS, set `trust_proxy` (or `OPENSERIAL_TRUST_PROXY=true`) so rate limits use the reader's address from `X-Forwarded-For` (the last hop, the one your proxy added). Vercel and Netlify are detected and use their own headers.
- **One process per data folder.** The file store holds a lock file (`.lock`); a second process on the same folder refuses to start. To run several instances, use the Redis store.
- **Function hosts keep nothing between requests**, so they need Redis: sign-in codes, sessions, refresh tokens and rate-limit counters all live in the store, never in memory. The function refuses to start on files unless `OPENSERIAL_ALLOW_FILE_STORE=1`.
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

   This prints three lines, `OPENSERIAL_SIGNING_KEY=…`, `OPENSERIAL_ENCRYPTION_KEY=…` and `OPENSERIAL_COOKIE_SECRET=…`. Keep a private copy: losing the encryption key loses every stored personal link.
2. **Create the project**: in Vercel, *Add New → Project*, import this repository, set **Root Directory** to `provider/vercel`, Framework Preset *Other*, no build command. Leave *Include files outside the root directory in the Build Step* on (the default): the function uses `provider/lib`, `schema/` and `tools/lib/`.
3. **Add storage**: *Storage → Marketplace → Upstash (Redis)*, create a database and connect it to the project. This sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` (an existing Upstash database works too, with `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
4. **Set the environment variables** (Settings → Environment Variables), then redeploy:

   | Variable | Value |
   |---|---|
   | `OPENSERIAL_ISSUER` | The provider's public address, exactly: `https://accounts.example.org` or `https://your-project.vercel.app`. No path, no trailing slash. |
   | `OPENSERIAL_SIGNING_KEY` | From step 1. Signs id_tokens and access tokens. |
   | `OPENSERIAL_ENCRYPTION_KEY` | From step 1. Encrypts personal links at rest. |
   | `OPENSERIAL_COOKIE_SECRET` | From step 1. Protects the sign-in forms and keys Library ETags. |
   | `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Set by the Upstash integration (step 3). |
   | `OPENSERIAL_NAME` | Optional. Shown on pages and in `openserial.json`. |
   | `OPENSERIAL_ADMIN_TOKEN_SHA256` | Optional. Turns on [moderation](#moderation-admin). |
   | `OPENSERIAL_KV_PREFIX` | Optional. Key prefix in Redis (default `osp:`), to share one database between providers. |

5. **Check it**: `https://<your address>/.well-known/openserial.json` should list your addresses, and `/` should show the sign-in page. If a setting is missing, every request answers `500` with a plain sentence saying which one.
6. **Connect a reader app**: in the reader app, choose *Sign in with an account provider* and type your provider's address. The app must have a public client info file (`openserial-client.json`, [client schema](../schema/client.schema.json)) listing the address readers come back to; the provider fetches it over HTTPS to show the app's name and refuses any other return address. A reader app on Vercel serves that file like any other static file.

How it works: [`vercel/vercel.json`](vercel/vercel.json) rewrites every path to the one function, [`vercel/api/provider.js`](vercel/api/provider.js), which restores the original path and calls `handle(req, res)`. Each sign-in takes one scrypt hash (about 0.1 s); the function's time limit is 10 s.

If request bodies ever arrive empty on Vercel, set `NODEJS_HELPERS=0` (the handler reads bodies itself).

## Settings

Environment variables win over the config file. Every setting in the file has a default (see [`lib/config.js`](lib/config.js) and [`provider.config.example.json`](provider.config.example.json)).

| Config file | Environment variable | Default | Meaning |
|---|---|---|---|
| `issuer` | `OPENSERIAL_ISSUER` | (required) | Public https origin. Every address the provider publishes is on it. |
| `name` | `OPENSERIAL_NAME` | `Open Serial accounts` | Shown to readers. |
| `listen.host`, `listen.port` | `HOST`, `PORT` | `127.0.0.1`, `7200` | Where `server.mjs` listens. |
| `trust_proxy` | `OPENSERIAL_TRUST_PROXY` (`true`, `false`, `first`) | `false` | Read the visitor's address from `X-Forwarded-For`. |
| `data_dir` or `store.dir` | `OPENSERIAL_DATA_DIR` | `./provider-data` | File store folder. |
| `store.type` | `OPENSERIAL_STORE` (`file`, `redis`) | `redis` if a Redis URL is set, else `file` | Storage. |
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
| `limits.*` | – | see `lib/config.js` | Rate limits as `[count, seconds]`: sign-in per IP and per email, sign-up per IP, token requests per IP, Library saves per reader, API reads per IP, reports per IP. |

**Rotating keys.** Signing: put a new key first in `OPENSERIAL_SIGNING_KEY` (or `signing_keys`) and keep the old one after it for a day, so tokens it signed keep working; then remove it. Encryption: put a new `id:key` first; personal links encrypted with the old key still open, and are re-encrypted with the new one the next time that reader's Library changes. Keep old keys listed. Changing the cookie secret only interrupts sign-in forms open at that moment; nobody is signed out, and Library ETags stay valid until the next save.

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
3. The reader signs in (or creates an account) and sees a consent page naming your app and what it gets. Personal links are a separate tick box, unticked by default.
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

## Endpoints

`{issuer}` is the provider's address. Every JSON response has `Cache-Control: no-store` unless shown otherwise, and `Access-Control-Allow-Origin: *` (web apps call the API with a bearer token; no cookies are involved). Errors from the API are JSON:

```json
{ "error": "invalid_request", "error_description": "A sentence a developer can act on" }
```

Rate-limited requests answer `429` with `Retry-After`. Missing or bad tokens answer `401` with a `WWW-Authenticate: Bearer …` header; a token without the needed scope answers `403` (`insufficient_scope`).

### Discovery

| Request | Response |
|---|---|
| `GET /.well-known/openserial.json` | `200` `{ "spec": "1.0", "kind": "account-provider", "name", "issuer", "library": "{issuer}/api/library", "reviews": "{issuer}/api/reviews", "stats": "{issuer}/api/stats" }`, cacheable for an hour |
| `GET /.well-known/openid-configuration` | `200` OpenID provider metadata: `issuer`, `authorization_endpoint` (`/authorize`), `token_endpoint` (`/token`), `userinfo_endpoint` (`/userinfo`), `revocation_endpoint` (`/revoke`), `jwks_uri` (`/jwks.json`), `scopes_supported: ["openid", "profile", "openserial:library", "openserial:library-private", "openserial:reviews"]`, `response_types_supported: ["code"]`, `grant_types_supported: ["authorization_code", "refresh_token"]`, `code_challenge_methods_supported: ["S256"]`, `token_endpoint_auth_methods_supported: ["none"]`, `id_token_signing_alg_values_supported`, `authorization_response_iss_parameter_supported: true`, `client_id_metadata_document_supported: true` |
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

The ETag is the same whichever permission the app has (it versions the stored copy, readers 7.4). Every Library answer, errors included, has `Cache-Control: no-store` and `Vary: Authorization`. Weak ETags (`W/"…"`) never match.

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

### Popularity totals (community §4.2)

| Request | Response |
|---|---|
| `GET /api/stats?novel=<public address>`, optional `&novel_id=<urn:uuid:…>` | `200` a [stats file](../schema/stats.schema.json): `{ "spec", "kind": "stats", "novel", "novel_id"?, "provider": "{issuer}", "generated", "threshold", "followers"?, "new_followers"?: { "7d", "30d" }, "readers"?: { "7d", "30d" }, "chapters_read"?: { "7d", "30d" }, "by_entry"?: [ { "entry", "readers_30d" } ], "ratings"?: { "count", "average", "verified_count", "histogram" } }`. Cacheable; totals may be up to 15 minutes old. |

`novel` is required (an `https://` address); `novel_id` alone answers `400` (community 4.2.5, see [why](#how-it-decides-things)); with `novel`, it is echoed back and changes nothing else. `ratings` counts only reviews whose `novel` is exactly this address (community 3.2.8): a review at another address never counts here because it names the same `novel_id`. Any number describing fewer readers than `threshold` is left out (a missing total is never zero, 4.2.6). Not given: `reading_minutes`, `caught_up`, `finished`, `lists`.

### The reader's own pages (browser only)

`/` (sign in, or your account), `/about` (how reviews and totals work, and what the export contains), `/signin`, `/signup`, `POST /signout`, `/account` (public profile; *sync personal links* and *count my reading* switches; allowed apps with *Remove*; *Download everything*), `POST /account/export` (a Library file with personal links, plus the reader's reviews in `extensions["{issuer}/about#export"]`), `/account/delete`. Also `/assets/style.css`, `/robots.txt` (no indexing), `/healthz`.

## How it decides things

**The provider doesn't merge Libraries; apps do.** The spec gives merging to apps (readers §8: "apps MUST merge"; §7: on `412`, GET, merge, try again). A provider-side merge would be a non-standard endpoint that apps can't rely on with other providers, and it would make the provider guess about data it can't fully see (an app without the personal-links permission). So the provider stores what it's given, only if it's given the version it last handed out, and never loses a change silently. The one thing it does change is the rule the spec gives to providers (7.3): an app without `openserial:library-private` can't see personal links, so whatever it sends, the stored links stay. It can't add or replace links, and a follow holding a link is kept even if that app drops it (readers 8.8: such records are never deleted).

**Turning off personal-link sync** deletes the stored links at once and stops storing new ones; apps that had the permission simply stop receiving them.

**`verified_reader`** (community 3.2.4): the reader's synced Library showed finished chapters of that novel (`read_through` or `read`) at least 24 hours before the review was written or last edited. The provider notes the first time it sees finished chapters for each novel; a Library imported in one go counts from the moment it was saved here.

**Popularity totals never count anyone twice.** Totals come from each reader's saved Library, one per account, so one reader on five devices and three apps counts once. A novel that moved is matched by the reader's own `previous` addresses, and the same account counts once even if its Library has the novel under two addresses. Totals are counted by the novel's **address**: a novel's permanent id comes only from what readers claim in reviews, so linking addresses on it would let anyone borrow a popular novel's numbers (community 4.2.5). The same goes for stars: only reviews written at the address asked about count (3.2.8). "Chapters read" counts only increases the provider saw happen, on its own clock, at most 200 per reader per day, so importing a long history adds nothing. Accounts younger than 7 days aren't counted, and readers who opt out aren't recorded at all (opting out deletes what was recorded). Followers counted as "new" must have started following recently by both the provider's and the app's clocks.

## Security notes

- **Passwords**: scrypt (N = 32768, r = 8, p = 1, 16-byte salt), compared in constant time; signing in with an unknown email takes as long as a wrong password. Rate limits per IP and per email address.
- **Pages**: no JavaScript at all and nothing from other sites. `Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` (on the consent page `form-action` also allows the app's return address, so browsers follow the redirect). `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` (nothing goes to other sites; `no-referrer` would make browsers send `Origin: null` on our own forms), `nosniff`, HSTS over HTTPS.
- **Forms**: a CSRF token tied to the session (or, before sign-in, to an HMAC cookie), plus `Origin` and `Sec-Fetch-Site` checks. Session cookies are `HttpOnly`, `SameSite=Lax`, stored hashed, and over HTTPS `__Host-` prefixed and `Secure`.
- **Sign-in**: PKCE S256 required; exact `redirect_uri` matching against the app's own published list; codes stored hashed, single-use, 5 minutes; reused codes and refresh tokens end the sign-in, except that a refresh repeated within seconds gets the first answer again, never new tokens (so a copied token can't start a chain of its own, and is still caught at its next use), kept encrypted only for those seconds; `iss` in every answer to the app. Access tokens are signed for this provider only (`aud` = issuer) and refused if made for anyone else (readers 6.4). Tokens are checked against a live grant, so removing an app takes effect at once.
- **Personal links**: AES-256-GCM, a fresh IV each time, bound to the account (a stored value copied into another account doesn't open). Never logged, never in URLs.
- **Fetching client info**: HTTPS only, no redirects, size and time limits, and every resolved address is checked so it can't reach private or local networks (SSRF).
- **Everything else**: request size limits on every body, no stack traces in answers, rate limits kept in the store so they hold across function instances.

## Not done yet

- **Email verification and password reset** (needs a mail sender): a reader who forgets their password can't get back in. Next step: a small mail interface (SMTP or an HTTP mail API) with single-use, short-lived links.
- **Reading novel files.** The provider never fetches novels, so `caught_up`, `finished`, `reading_minutes` and `lists` aren't in the totals, and a review's `novel_id` is not checked against the novel.
- **Importing a Library from the web pages** (readers 6.6: switching providers). Apps can import today: merge the file into their copy and sync. A page for it is next.
- **A moderation page.** Moderation is the three admin requests above.
- **Pairwise subject ids** (a different `sub` per app). `sub` is the same for every app, like a public profile.
- **App logos** on the consent page (the page shows the app's name and the addresses it uses).
- **Cloudflare Workers**: not supported (see the hosting table).
- Not run from here: an actual Docker build (the files the image copies were started the same way and work), and real Vercel and Netlify deployments (their entry points are tested through local servers and a fake Redis REST server).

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
| [`lib/store.js`](lib/store.js) | The storage interface (get/put with expiry, add-if-absent, take, counters, versioned compare-and-swap, sets, batches). |
| [`lib/store-file.js`](lib/store-file.js) | File store: atomic writes (temporary file, fsync, rename), one writer queue, a lock file. |
| [`lib/store-redis.js`](lib/store-redis.js) | Redis REST store (Upstash, Vercel): commands as JSON arrays, Lua `EVAL` for compare-and-swap. |
| [`lib/tokens.js`](lib/tokens.js), [`lib/secure.js`](lib/secure.js) | JWT signing and checking; passwords, encryption, random ids. |
| [`lib/client-info.js`](lib/client-info.js), [`lib/net-guard.js`](lib/net-guard.js) | Fetching apps' client info safely. |
| [`lib/schema-check.js`](lib/schema-check.js) | Checks documents against the spec's own JSON Schemas (no packages). |
| [`lib/pages.js`](lib/pages.js) | The HTML pages and stylesheet. |
| [`lib/serverless.js`](lib/serverless.js) | Function entry points: Node `(req, res)` for Vercel, web `Request → Response` for Netlify. |

Tests (`npm test` at the root runs them all, with `node --test`):

- `tests/provider-oidc.test.js`: discovery, the whole sign-in, PKCE, consent, codes, refresh rotation and reuse, audiences, CSRF and Origin checks, rate limits, profile, apps, export and deletion.
- `tests/provider-library.test.js`: ETags, `412`, `428`, a 5.5 MB Library, schema problems, personal links (encryption at rest, scopes, the reader's switch).
- `tests/provider-reviews.test.js`, `tests/provider-stats.test.js`: the community §3 and §4.2 rules, including thresholds, opt-out and counting each account once.
- `tests/provider-stores.test.js`: both stores pass the same tests (the Redis one against a small fake Redis REST server), restarts, the lock, settings from the environment, and the Vercel and Netlify entry points through local servers.
- `tests/provider-schema-check.test.js`: the built-in schema checker agrees with `ajv` on the spec's examples and 3,000 altered documents.
- `interop/tests/provider-sync.test.mjs` (`cd interop && npm test`): three simulated reader apps sign in over real HTTP and sync, race into a `412`, merge and converge; an app without the personal-links permission can't see, wipe or replace them.

Every test server listens on a port the system picks, so the tests can run alongside anything else.
