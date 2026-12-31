# Author host (reference)

A small server for **an author's own website that sells chapters and takes comments**. It serves the novel the writing desk made, takes payments, gives each paying reader a private copy, and runs the comments. Any reading app can talk to it.

It is written to be read, run and copied, with Node 20 or newer and nothing else. **Payments are pretend** until somebody finishes and tests a real [payment adapter](#payments).

[Try it](#try-it-in-five-minutes) · [Your files](#where-your-files-go) · [Set up a novel](#set-up-your-novel) · [Host it](#host-it) · [Settings](#configuration-reference) · [For app makers](#for-app-makers-the-addresses-and-what-they-answer) · [Author's API](#the-authors-api) · [Payments](#payments) · [Numbers](#numbers-for-authors) · [Records](#records) · [Security](#security) · [Not done yet](#not-done-yet)

## Try it in five minutes

```
node host/server.mjs --new-admin-token          # prints a token and its sha256
cp host/host.config.example.json host.config.json
# edit host.config.json: your site address, the export folder, the locked-text folder, the sha256
npm run host -- --config host.config.json
```

No domain yet? Add `"dev": {}` to the configuration, and every site is also at `http://127.0.0.1:7100/sites/<host>/…`. The card **4242 4242 4242 4242** pays, **4000 0000 0000 0002** is declined.

## Where your files go

| | In the writing desk's folder | In the host's settings |
|---|---|---|
| Public files, one folder for each web address | `workspace/export/<host>/` | `public` |
| **Locked chapters**, which are never in the export | `workspace/private/<host>/` (in the web version, a second ZIP) | `private` |

The desk writes the private folder once you give it the host's address under **Readers & money**. Inside are `<novel folder>/texts/<entry id>.md`, for a [comic](../spec/drafts.md#d10-comics) also `texts/<entry id>.pictures.json` (how big each picture is, and what is said in it), the pictures of locked chapters in `images/`, and paid narration in `audio/<entry id>.mp3` (which the desk can't make yet). They only come out through a reader's personal link. A private folder inside the public one is refused.

A chapter somebody bought stays theirs after you delete it: the host keeps its own copy of the text and the pictures, in its `data` folder. A sold chapter's pictures take their space twice, then. Chapters sold before the host did this are copied when a buyer next opens their link. With Redis there is no folder to keep them in: there, the pictures go with the chapter, so think twice before you delete a comic's chapter that people paid for.

## Set up your novel

In the author app (or in `novel.json`), the novel needs:

```json
{
  "connect": { "page": "https://my-novel.example/unlock", "token": "https://my-novel.example/unlock/token" },
  "comments": { "api": "https://my-novel.example/api/comments" },
  "offers": [
    { "id": "club", "type": "subscription", "tier": 1, "title": "Lamp Club", "period": "month", "price": [{ "amount": 300, "currency": "USD" }] },
    { "id": "day", "type": "pass", "title": "Day pass", "duration": "P1D", "price": [{ "amount": 100, "currency": "USD" }] },
    { "id": "wait", "type": "wait", "title": "Free every 23 hours", "interval": "PT23H" },
    { "id": "part-one", "type": "bundle", "title": "All of Part One", "volume": "one", "giftable": true, "price": [{ "amount": 400, "currency": "USD", "was": 500, "until": "2027-01-31T23:59:59Z" }] },
    { "id": "whole", "type": "book", "title": "The whole story", "giftable": true, "price": [{ "amount": 1500, "currency": "USD" }] },
    { "id": "tip", "type": "tip", "title": "Buy me a tea", "flexible": true, "price": [{ "amount": 200, "currency": "USD" }] }
  ],
  "reported": { "views": 0, "downloads": 0, "supporters": 0, "unlocks": 0, "comments": 0, "likes": 0, "since": "…", "updated": "…" }
}
```

and locked entries with `"access": "locked"` and a `price` and/or `tier`. The connect addresses are
always `/unlock` and `/unlock/token` on the novel's own site. The comments API of a novel at
`<folder>/novel.json` is `<folder>/api/comments` (one per novel, since the API has no novel
parameter). Once the novel has a host, the author app writes `connect`, `comments` and (when
you give it numbers) `reported` for you.
`GET /admin/api/reported?novel=…` gives numbers ready to copy into `reported`.

**Author-wide memberships** (offers in `author.json`) work when the author profile is on the same
site as the novels and both point at each other (verified, core §8). They need an account, because
they belong to the reader rather than to one novel's personal link.

Prices are in the smallest unit (cents, paise). Coin prices are shown by apps but this host can't
take coins (it runs no wallet), so a coin-only price is "not sold here".

## Host it

The host is one function, `handle(req, res)`, so the same code runs as a server or as a serverless function. What it remembers is in JSON files for one server, or in Redis for many copies at once.

| Where | How | Records | Tried |
|---|---|---|---|
| **A server of yours** | `node host/server.mjs --config host.config.json`, behind a web server with HTTPS | Files | Yes |
| **Docker**, Fly.io, Render, Railway | `docker build -f host/Dockerfile .` and give it the novel as a folder, or `node host/pack.mjs docker …` with the novel inside | Files in `/data` | The server, not the image |
| **Vercel** | `node host/pack.mjs vercel …`, [step by step](#deploy-your-host-on-vercel) | Redis | On this computer only |
| **Netlify** | `node host/pack.mjs netlify …`, the same settings as Vercel | Redis (Upstash) | On this computer only |

`node host/pack.mjs <vercel|netlify|docker> --site <export folder> --private <folder> --out <folder>` makes a folder ready to deploy. **Keep that folder private: it has your locked chapters.** Settings and keys aren't in it; they are environment variables.

With a web server in front, for example Caddy, set `"trust_proxy": true`:

```
my-novel.example {
  encode zstd gzip
  reverse_proxy 127.0.0.1:7100
}
```

Back up the `data` folder: it has every sale, every personal link, and the pictures of sold chapters (`data/pictures`).

### Deploy your host on Vercel

1. Export your novel with the author app, then make the deploy folder:
   ```
   node host/pack.mjs vercel --site ../open-serial-author/workspace/export/my-novel.example \
     --private my-private-folder --out my-novel-host
   ```
   (`my-private-folder` laid out as in [Where your files go](#where-your-files-go).)
2. `cd my-novel-host && vercel deploy` (or push the folder to a **private** Git repository and
   import it in Vercel).
3. In the project: **Storage → connect a Redis store** (Upstash for Redis from the marketplace, or
   Vercel KV). It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
4. Set the environment variables below, add your domain, and redeploy.
5. Each time you publish: export, pack again, deploy again.

How it keeps locked chapters private on Vercel: `vercel.json` sends **every** address to one
function (`rewrites: /(.*) → /api/host`), the static output folder is empty (`outputDirectory:
"public"`), and the site and private folders travel inside the function
(`functions["api/host.mjs"].includeFiles`). So no file is ever served by Vercel's static hosting;
locked text can only come out through the host's personal-link check.

| Variable | Needed | What |
|---|---|---|
| `OPEN_SERIAL_ORIGIN` | yes | The site's address, like `https://my-novel.example` |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | yes | Set by the Redis integration (or use `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`) |
| `OPEN_SERIAL_HOST_SECRET` | yes | 32+ random characters. Protects forms, encrypts stored links, makes tracing marks. Don't change it later: existing personal links keep working, but recovery codes shown before can't be decrypted for the success page and tracing marks change |
| `OPEN_SERIAL_ADMIN_TOKEN` | for the admin API | The token itself (environment variables are secret on Vercel) |
| `OPEN_SERIAL_FEES` | no | JSON, like `{"platform":{"percent":0},"payment":{"percent":2.9,"fixed":{"USD":30}}}` |
| `OPEN_SERIAL_PAYMENTS` | no | JSON, like `{"adapter":"test"}` (default) |
| `OPEN_SERIAL_LEVELS`, `OPEN_SERIAL_SPLITS` | no | JSON: supporter levels, revenue split (see the configuration reference) |
| `OPEN_SERIAL_AUTHOR_EMAILS` | no | Comma-separated: accounts with these emails are marked as the author in comments |
| `OPEN_SERIAL_PUBLIC`, `OPEN_SERIAL_PRIVATE` | no | Folders inside the deploy folder (default `site` and `private`) |
| `OPEN_SERIAL_CONFIG` | no | Instead of all the above: the whole configuration as JSON |

The function trusts Vercel's `X-Forwarded-*` headers. Without a Redis store it refuses to start and
says why (a function's disk is read-only and each copy has its own memory).

## Configuration reference

A JSON file (`--config`), or environment variables (above). Relative paths are from the file's
folder.

| Field | Default | What |
|---|---|---|
| `sites[]` | | One per web address |
| `sites[].origin` | | `https://my-novel.example` (`http://` only for localhost) |
| `sites[].public` | | The export folder for this address |
| `sites[].private` | none | A private folder laid out like the public one (see above) |
| `sites[].novels["/path/novel.json"]` | | Per novel: `locked`, `pictures`, `audio` folders; `splits`; `tracing` (`false`, or `{ "pairs": [["toward","towards"]] }`); `wait_keep` (ISO 8601 duration a waited-for entry stays open, like `"P7D"`; shown on the connect page) |
| `sites[].splits` | 100% to the first author | Revenue split per sale: `[{ "name", "role", "share" }]`, shares add up to 100 |
| `sites[].levels` | Supporter (paid), Subscriber | Supporter levels: `{ "level", "label", "when" }`, `when` = `paid`, `subscriber`, `book`, `tier:N`, `sales:N` |
| `sites[].author_emails` | | Accounts shown as the author in comments |
| `sites[].comments` | open, 5/min, 200/day | `{ "open", "per_minute", "per_day" }` |
| `sites[].gone`, `sites[].moved` | | Paths answered with 410, or 301 to `{ "from", "to" }` (core §13.2–13.3) |
| `sites[].leak_threshold` | 30 | Different network addresses per day before a link is flagged as possibly shared |
| `sites[].admin_token_sha256` | | A token for this site only |
| `admin_token_sha256` | | sha256 (base64url) of the admin token; the token itself is never in the file |
| `numbers_token_sha256`, `sites[].numbers_token_sha256` | none | A second token that can only read [your numbers](#numbers-for-authors), for a statistics tool. `OPEN_SERIAL_NUMBERS_TOKEN` in the environment |
| `listen` | `127.0.0.1:7100` | `{ "host", "port" }` (also `--listen`, `--port`, `PORT`) |
| `data` | `./host-data` | Folder for the JSON-file store |
| `store` | files | `{ "type": "redis", "url", "token_env", "prefix" }`; Redis is also chosen when `KV_REST_API_*` or `UPSTASH_REDIS_REST_*` are set |
| `trust_proxy` | false | Read `X-Forwarded-*` from the proxy in front |
| `payments` | `{ "adapter": "test" }` | `test` or `stripe` (see below) |
| `fees` | none | `{ "platform": { "percent", "fixed": { "USD": 30 } }, "payment": {…}, "minimum": { "USD": 50 } }` |
| `token_ttl_seconds`, `session_ttl_seconds` | 30 days | Comment sign-in tokens, browser sessions on the connect page |
| `scrypt_cost` | 32768 | Password hashing cost |
| `dev` | off | `{}` to add `/sites/<host>/…` and `/dev-sites` for local testing; `"outbound": { "reader.example": "http://127.0.0.1:…" }` fetches client info from a local server |

## For app makers: the addresses and what they answer

Everything is on the novel's own site. JSON errors are `{ "error", "error_description" }`;
`429` comes with `Retry-After`.

**Connect** ([monetization §7](../spec/5-monetization.md)). Open in the system browser:

```
GET /unlock?action=unlock|gift|restore|signin&novel=<public novel address>
           &client_id=<your client info address>&return_to=<listed exactly in your client info>
           &state=<random>&code_challenge=<S256 of your verifier>&code_challenge_method=S256
           [&entry=<id>] [&offer=<id>]
```

`unlock` needs `entry` or `offer` (with `entry`, every way to get it is shown, including free after
waiting; with the wait offer alone, the reader picks the chapter; with both, it goes straight to
that chapter, 7.11); `gift` needs a giftable `offer`. The browser comes back to
`return_to?state=…&code=…`, or `&error=cancelled` (the reader cancelled) or `&error=failed` (the host
can't complete it: a gift already used, a chapter or offer no longer there, payments down; the page
says why first, 7.10). If your client info can't be loaded or doesn't list `return_to`, nothing
goes back to you: the reader sees an error page. Then, within 10 minutes and once:

```
POST /unlock/token        Content-Type: application/x-www-form-urlencoded   (JSON is accepted too, 7.8)
code=…&client_id=…&return_to=…&code_verifier=…[&private=<the personal link you already have>]

→ 200 { "private": "https://my-novel.example/r/<secret>/novel.json" }         unlock, restore
→ 200 { "access_token": "…", "token_type": "Bearer", "expires_in": 2592000 }  signin (this host only)
→ 200 { "gift_link": "https://my-novel.example/unlock?action=unlock&novel=…&gift=…" }   gift
→ 400 { "error": "invalid_grant" | "invalid_request", … }
```

Send `private` when the reader already has a personal link for the novel: the purchase joins it
and you get the same link back (7.4). A gift link opens the connect page; add your `client_id`,
`return_to`, `state` and PKCE parameters to it, and the reader who accepts gets `{ "private" }`.

**Personal links** ([§6](../spec/5-monetization.md)): `GET /r/<secret>/novel.json` is the private
copy (entries the reader may open, each with `content: "<id>.md"`; owned chapters the author
deleted, marked `"removed": true` (6.9), after the others; and `reader` with `level`, `label`,
`since`, `subscription { offer, until }`, `wait_until`). `GET /r/<secret>/<id>.md` is the
text, `…/<id>.pictures.json` a comic chapter's picture list (named in the entry's `pictures`, a draft),
`…/audio/<id>.mp3` the narration, `…/images/…` pictures. A stopped link answers `410
{ "error": "link_stopped" }` (offer Restore); a link that was joined into another answers `301` to
the new one.

**Comments** ([community §2](../spec/4-community.md)), at `<novel folder>/api/comments`:

| Request | Answer |
|---|---|
| `GET ?entry=<id>&after=<cursor>&limit=<1-200>` | `200` comments page (schema `comments`); pinned first on the first page; `next` for more |
| `GET /{id}` | `200` a page with that one comment |
| `POST { entry, paragraph, revision, parent, text, spoiler }` + `Authorization: Bearer <token>` | `201` the comment |
| `DELETE /{id}` (your own) | `204` |
| `POST` / `DELETE /{id}/like` | `200 { "id", "likes", "liked" }` |
| `POST /{id}/report { reason }` | `202 { "reported": true }` |

Text is checked (inline styles only, no links, headings or pictures, at most 10,000 characters).
Replies to replies are attached to the first comment (two levels). Removed comments appear as
`{ "author": { "name": "[removed]" }, "deleted": true }` only while visible replies hang on them.

## The author's API

`Authorization: Bearer <admin token>` on every request; `?novel=<public address>` narrows to one
novel.

| Request | What |
|---|---|
| `GET /admin/api/overview` | Novels (each with `analytics: { url, since }`), locked chapters without text, store, payment adapter, fees |
| `GET /analytics/<novel folder or id>?period=…` | The author's file for a week, a month or the whole time ([what is in it](#numbers-for-authors)). Works from a web page on another address (CORS). `400 invalid_request`: not a period; `404 not_yet`: it hasn't begun, or no week is over yet for `all`; `404 unknown_novel`; `401`: wrong token |
| `GET /admin/api/sales?status=paid` | Every sale: what, gross, fee (platform + payment), net, split, reader, link |
| `GET /admin/api/sales/totals?by=day\|month\|offer` | Totals per group and per currency, with refunds |
| `POST /admin/api/sales/{id}/refund { reason }` | Refund through the adapter; the purchase leaves the private copy |
| `GET /admin/api/supporters?novel=…` | Readers with their level, subscription and number of purchases |
| `GET /admin/api/links` | Personal links, with leak warnings |
| `POST /admin/api/links/{id}/revoke { reason, restorable }` | Stop a link (restorable: the reader can Restore and gets a new one) |
| `POST /admin/api/trace { novel, entry, text }` | Which link a leaked text came from (tracing marks) |
| `GET /admin/api/comments?filter=all\|reported\|hidden` | Comments inbox |
| `POST /admin/api/comments { novel, entry, parent, paragraph, text }` | Reply as the author |
| `POST /admin/api/comments/{id}/hide\|unhide\|pin\|unpin\|delete` | Moderate |
| `POST /admin/api/readers/{id}/block\|unblock` | Block a reader from commenting |
| `GET /admin/api/reported?novel=…` | `reported` numbers for the novel file: `views` are visits to the novel's page, `downloads` are chapter opens (locked chapters join in, rounded, once they have ten) |

## Payments

An adapter is an object with `createCheckout`, `confirm`, `refund` and `verifyWebhook`; [`lib/payments/index.mjs`](lib/payments/index.mjs) says exactly what goes in and out. With a real one, the host never sees a card number.

- **`test`** (default): a pretend card form, marked "Test mode: no real money".
- **`stripe`**: an **untested sketch**. It has never run against Stripe.

Before you take real money: finish an adapter for a service that can split payments, try every path in its test mode (paid, declined, abandoned, refund, dispute, repeated messages), and back up the records. Prices, fees, records and refunds on the host's side are tested. Moving the money is not.

## Numbers for authors

`GET /analytics/<novel folder or id>?period=2026-11` (or `2026-W47`, or `all`) with the admin token, or one that can only read numbers, answers one file for the author. What each number means is in [community §7](../spec/4-community.md#7-author-analytics), and how to read them in [what you can learn](../docs/analytics.md).

If you run a host:

- **A cache in front hides opens.** Only requests that reach the host are counted.
- **Your web server's own log has addresses.** Turn it off or keep it short, or the care taken here is for nothing.
- With files, counters are written every 5 seconds, so a crash can lose the last ones (never a sale).
- Counting belongs to the novel's address. Before you move a novel, download its files.

## Records

With files there is one for each kind of record, written to a temporary file and renamed, so a crash never leaves half of one. One process for each data folder. With Redis, changes that belong together happen in one step.

The keys: `link:` personal links with what was bought · `sale:` · `gift:` · `reader:` accounts · `session:`, `token:`, `flow:`, `code:` (they expire) · `comment:`, `thread:` · `kept:`, `ktext:` chapters that buyers keep · `an:`, `an-<month>:` counters · `rl:`, `seen:` rate limits and leak warnings, with addresses only as hashes whose key changes every day.

## Security

- **Personal links** have 192 bits, are kept as a hash and an encrypted copy, and are never logged. Gift and recovery codes are kept only as hashes, passwords with scrypt.
- **The unlock pages** have no outside scripts, a strict Content Security Policy, and a token in every form. A purchase only goes on in the browser that began it.
- **Codes for apps** work once, for 10 minutes, with PKCE and exactly the return address in the app's own published file. That file is fetched over HTTPS from public addresses only.
- **Rate limits** on everything a stranger can try. The admin token is kept only as a hash.

## Not done yet

- **Real payments**, paying people out, and taxes.
- **Email**: no forgotten passwords and no checks. Recovery codes work for purchases made without an account.
- **A page for the author.** The API is ready for one.
- **How far readers get**: that needs [reports from reading apps](../spec/drafts.md#d1-reading-signals), which are a draft.
- **Beta readers** ([draft](../spec/drafts.md)), narration made by the desk, Cloudflare Workers.

## Tests

`npm run test:host` runs the host's own. `cd interop && npm test` has the whole way: writing desk → host → reading app.
