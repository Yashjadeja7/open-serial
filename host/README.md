# Open Serial author host (reference)

A small server that runs **"Patreon + Webnovel comments" on an author's own domain**. It serves the
novel the author app exports, sells locked chapters, subscriptions and the rest through the connect
flow, gives each paying reader a private copy, and runs the comments. Reader apps talk to it with
the open formats in the spec; nothing in it is specific to one app.

It is a **reference implementation**: complete enough to run and to wire apps to, tested end to
end, written with Node.js 20+ and nothing else. Payments run in **test mode** (pretend money) unless
you finish and test a real payment adapter (see [Real money](#real-money)).

| What | Spec | Where |
|---|---|---|
| The author's public files: content types, CORS, ETag/304, HEAD, ranges, gone/moved, no dotfiles, nothing outside the folder | [core §13](../spec/1-core.md) | `lib/static.mjs` |
| The connect flow: unlock, gift, restore, sign in; client info, exact `return_to`, PKCE S256, single-use 10-minute codes, the token address | [monetization §7](../spec/5-monetization.md) | `lib/connect.mjs` |
| Every way to pay: single entries, bundles, whole book, subscription tiers, passes, free after waiting, tips, gifts, sale prices, author-wide memberships | [monetization §2–§4](../spec/5-monetization.md) | `lib/access.mjs`, `lib/sales.mjs` |
| Fees shown before paying; gross, fee and net recorded per sale; revenue splits | [monetization §11](../spec/5-monetization.md) | `lib/money.mjs` |
| Personal links and private copies; owned vs borrowed; refunds; `free_on`; owned chapters kept when the author deletes or moves them | [monetization §6, §8, 2.1.3a, 6.9](../spec/5-monetization.md) | `lib/links.mjs` |
| Stopping a leaked link, Restore, recovery codes, tracing marks, leak warnings | [monetization §9](../spec/5-monetization.md), [identity §5](../spec/7-identity-and-rights.md) | `lib/links.mjs`, `lib/admin.mjs` |
| Comments: paging, paragraph comments, two-level threads, spoilers, likes, reports, supporter levels, moderation | [community §2](../spec/4-community.md) | `lib/comments.mjs` |
| Author-reported numbers | [community §4.3](../spec/4-community.md) | `lib/admin.mjs` |
| Analytics for the author, without identifying readers ([below](#analytics-for-authors)) | [community §7](../spec/4-community.md), [schema](../schema/analytics.schema.json) | `lib/analytics.mjs` (the counting rules), `lib/author-analytics.mjs` |
| Payment adapters: test (default), Stripe (untested skeleton) | | `lib/payments/` |
| Storage: JSON files, or Redis REST (Vercel KV, Upstash) | | `lib/store.mjs` |

## Try it in five minutes

```
node host/server.mjs --new-admin-token          # prints a token and its sha256
cp host/host.config.example.json host.config.json
# edit host.config.json: your site address, the export folder, the locked-text folder, the sha256
npm run host -- --config host.config.json
```

To try it on your own computer before you have a domain, add `"dev": {}` to the configuration:
every site is then also reachable at `http://127.0.0.1:7100/sites/<host>/…`, which is how the reader
app's test mode addresses pretend hosts (`/dev-sites` lists them). Payments are in test mode: the
card **4242 4242 4242 4242** pays, **4000 0000 0000 0002** is declined.

## Where your files go

The host serves **one folder per web address**, exactly what the author app writes to
`workspace/export/<host>/`. Point `public` at it. The host never serves dotfiles (like the author
app's `.open-serial-author-export` marker) or anything outside the folder.

**Locked chapters are never in the export** (the author app leaves them out on purpose). The host
reads them from a private folder you give it, and serves them only through a reader's personal link:

The easiest way: in the author app, open a novel's **Readers & money** tab and give the host's
address. From then on, publishing also writes the released locked chapters, with their pictures
already cleaned of hidden details, to `workspace/private/<host>/`, laid out exactly as the host
expects (in the web version, a second ZIP). Point the site's `private` at that folder. The author
app refuses a private folder inside the export (or one that holds it).

| What | Where the host looks | Written by the author app to |
|---|---|---|
| Locked chapter text | `private/<novel folder>/texts/<entry id>.md` | `workspace/private/<host>/<novel folder>/texts/` |
| Pictures in locked chapters (`![…](images/x.png)`) | `private/<novel folder>/images/x.png` | `workspace/private/<host>/<novel folder>/images/` |
| Paid narration (`extras.narration` with `access: "locked"`) | `private/<novel folder>/audio/<entry id>.mp3` (or `.m4a`, `.ogg`, `.opus`) | not made by the author app yet |

For a novel at `/novel.json` the novel folder is empty: `private/texts/…`. You can also set the
folders per novel in `novels` (see the example configuration), for example to read straight from
`workspace/novels/<slug>/texts/` and `files/`; pictures there are not cleaned, so prefer the
`private` folder above. A private folder inside the public one is refused. Pictures in locked
chapters are served only to readers who may open a chapter that uses them.

`GET /admin/api/overview` lists locked chapters the host has no text for.

The author app empties the private folder on each publish, so a chapter you delete loses its text
there too. The host keeps its own copy of every locked chapter someone has bought (its entry and
text, in the store), so its owners keep it (see [Notes for Release Candidate 2](#notes-for-release-candidate-2)).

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

## Analytics for authors

The host counts what helps you decide what to write next and where to advertise, and nothing about
who your readers are. Your writing app can fetch it as one file per week, per month, or for the
whole time:

```
GET https://my-novel.example/analytics/<novel folder or id>?period=2026-11      a month
                                                           ?period=2026-W47     a week, Monday to Sunday
                                                           ?period=all          everything up to last Sunday
Authorization: Bearer <admin token>
```

For a novel at the top of the site, use `/analytics/` or `/analytics/<id>`. The admin overview gives
each novel's address, and the day counting began (`analytics: { url, since }`). All days are UTC.

| In the file | What it is | Exact? |
|---|---|---|
| `page_visits` | Times the novel's page was opened | yes |
| `chapters[].opens` | Times a chapter's text was fetched, in any app or browser. One person can count more than once: it's opens, not readers | free chapters: yes. Locked chapters (also if they were locked for only part of the time): to the nearest 5, and not under 10 |
| `opens_by_hour` | When free chapters are opened: seven weekdays from Monday, 24 hours each. Leaves out a chapter's first 7 days (those only show when you published), and needs 200 opens | yes |
| `unlocks[]` | Per chapter: times its unlock page was opened (`opened_unlock`), and sales that began there (`bought`), whatever was bought in the end | unlock page: yes. `bought`: to the nearest 5, not under 10, and only once the week or month is over |
| `money[]` | Per currency: sales, money taken, fees, what's left, refunds, and the same per chapter and offer. A refund counts on the day you paid it back | yes |
| `campaigns[]` | Visits per link you put in an ad or a newsletter: add `?from=<tag>` to your novel page's address and list the tag in the novel's `campaigns` (everyone can see that list). A tag that isn't listed is not counted or kept | yes |
| `paragraphs[]` | The paragraphs with the most comments | yes |

How to read it:

- **`few`** lists numbers that are too small to show: fewer than 10, possibly none. The host knows
  who bought a locked chapter, so a small exact number could tell you what one reader did.
- **A number that isn't there wasn't counted.** It doesn't mean zero. For the time before counting
  began there are only sales and comments.
- **`final: false`** means that the numbers can still change. A week or month becomes final 8 days
  after it ends, and its file never changes after that, even if you later refund a sale or delete a
  chapter. Opens of locked chapters are only given once the week or month is over.
- The first week and month are partial if counting began in the middle of them.
- This host doesn't know how many *readers* you have, how far they read, or who came back. That
  needs reading apps to report it, with the reader's agreement (community §6), which this host
  doesn't take yet.

Not counted: programs that say they are robots or link previews, `HEAD` requests, parts of files, and
notices. A program that pretends to be a browser is counted. Chapters that an app or a service in
between keeps a copy of are opened without the host noticing.

**If you run a host:** counters only ever say "one more": no network address, account, personal link
or exact time goes with them.
Until a sale is paid or fails, its record says which chapter's unlock page it began on; then that is
removed. Finished files are made once a day by the long-running server, and on function hosts when
the author first asks. Keep in mind:

- The JSON-file store writes counters about 5 seconds late, all together, so a crash can lose the last
  few seconds of counting (never sales). Redis gets each one at once: one command per counted page.
- Only pages that reach the host are counted. A cache in front of it hides opens.
- A web server in front has its own access log, with addresses. Turn it off or keep it short, or the
  care taken here is for nothing.
- Counting is tied to the novel's address. Before you move or remove a novel, fetch its files.

## Host it anywhere

The whole host is one function, `handle(req, res)`, with Node's request and response. It does not
start a server itself, so the same code runs as a long-running server or as a serverless function.
Everything it remembers (sales, links, accounts, sessions, codes, rate limits) is in a small
key-value store: JSON files for one server, or Redis REST when many copies run at once.

| Where | How | Store | Status |
|---|---|---|---|
| Your computer, a VPS, any Node host | `node host/server.mjs --config host.config.json` behind HTTPS | JSON files | tested |
| Docker | `docker build -f host/Dockerfile .` (mount the novel), or `node host/pack.mjs docker` (novel inside the image) | JSON files on a volume | image not built here (no Docker daemon); the server it runs is tested |
| **Vercel** | `node host/pack.mjs vercel …`, then `vercel deploy` | Redis REST (Vercel KV / Upstash) | function tested locally over a fake Redis REST server; not deployed |
| Netlify Functions | `node host/pack.mjs netlify …`, then `netlify deploy` | Redis REST (Upstash) | function tested locally with web Requests; not deployed |
| Fly.io | `fly launch` in a `pack docker` folder, with a volume at `/data` | JSON files | uses the Docker image |
| Render | New Web Service from a repository with the `pack docker` folder, disk at `/data` | JSON files | uses the Docker image |
| Railway | Deploy the `pack docker` folder, volume at `/data` | JSON files | uses the Docker image |
| Cloudflare Workers | not supported yet (needs a Workers adapter and file access through KV/R2) | | |

`node host/pack.mjs <vercel|netlify|docker> --site <export folder> --private <folder> --out <folder>`
makes a folder ready to deploy: the host's code, the parts of `tools/lib` it uses, the site and the
private folder, and the service's own files. It leaves out dotfiles and symbolic links and contains
no secrets; settings and keys are environment variables on the service. **Keep that folder (and any
image or repository made from it) private: it contains your locked chapters.**

### Deploy behind HTTPS

The connect flow, cookies and personal links need HTTPS. On a VPS, run the host on `127.0.0.1:7100`
and put a web server in front, for example Caddy:

```
my-novel.example {
  reverse_proxy 127.0.0.1:7100
}
```

Set `"trust_proxy": true` so the host reads the reader's address and `https` from the proxy's
`X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host` (only when the proxy is the only way
in). Back up the `data` folder: it holds every sale and personal link.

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

**Honest note on real money:** on Vercel, as anywhere, the host takes only test payments until a
real payment adapter is finished and tested. The Stripe adapter in `lib/payments/stripe-adapter.mjs`
is an untested sketch. Payment webhooks arrive at `/unlock/webhook`; a function may be stopped
after 10 seconds, so the host completes sales in steps that are safe to repeat.

### Netlify

`node host/pack.mjs netlify …` makes a folder with `netlify.toml` (empty publish folder, every
address to one function, the site and private folders as `included_files`) and
`netlify/functions/host.mjs`, which wraps the same handler for the web's `Request`/`Response`. Set
the same environment variables as for Vercel, with `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` from an Upstash database. Not deployed to Netlify yet: if its build
refuses `node_bundler = "none"`, remove that line (the host's imports are static, so a bundler
finds them).

### Docker

```
docker build -f host/Dockerfile -t open-serial-host .
docker run -p 7100:7100 \
  -v /path/to/workspace/export/my-novel.example:/site:ro -v /path/to/private:/private:ro \
  -v open-serial-data:/data \
  -e OPEN_SERIAL_ORIGIN=https://my-novel.example -e OPEN_SERIAL_HOST_SECRET=… -e OPEN_SERIAL_ADMIN_TOKEN=… \
  open-serial-host
```

The image runs as an unprivileged user, keeps records on the `/data` volume, trusts the proxy in
front of it, and answers `/healthz`. `node host/pack.mjs docker …` makes a folder whose Dockerfile
bakes the novel into the image instead (what Fly, Render and Railway build).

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
text, `…/audio/<id>.mp3` the narration, `…/images/…` pictures. A stopped link answers `410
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
| `GET /analytics/<novel folder or id>?period=…` | The author's file for a week, a month or the whole time ([what's in it](#analytics-for-authors)). Works from a web page on another address (CORS). `400 invalid_request`: not a period; `404 not_yet`: it hasn't begun, or no week is over yet for `all`; `404 unknown_novel`; `401`: wrong token |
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

## Payment adapters

An adapter is an object with `createCheckout({ sale, description, returnUrl, cancelUrl })`,
`confirm({ sale, params })`, `refund({ sale })` and `verifyWebhook({ headers, rawBody })`; the
comments at the top of `lib/payments/index.mjs` give the exact shapes. The host never sees card
numbers with a real adapter.

- **`test`** (default): a pretend card form on the host's own page, marked "Test mode: no real
  money". Webhooks with `payments.test.webhook_secret` (HMAC in `X-Test-Signature`), for tests.
- **`stripe`**: an **untested sketch** of Stripe Checkout with Connect (the author's connected
  account gets the money, the host's fee is an application fee). Keys come from environment
  variables named in the configuration. It has never run against Stripe.

### Real money

Before taking real money: finish an adapter for a payment service that supports split payments,
test every path in its test mode (paid, declined, abandoned, refund, dispute, webhook retries),
check the service's current API, and run the host only behind HTTPS with backups of its records.
The host's own part (prices, fees shown, records, grants, refunds) is tested; the money movement is
not.

## Records

Keys in the store (values are JSON): `link:<id>` personal links with their grants and purchases
(bundles and books list the entries they covered),
`lsec:<sha256 of secret>` and `lacct:…` to find them, `lrec:<sha256 of recovery code>`,
`sale:<id>`, `sco:`/`spay:` payment ids, `gift:<sha256 of code>`, `reader:<id>` accounts,
`email:<site>:<sha256 of email>`, `session:`/`token:`/`flow:`/`code:` (expire by themselves),
`comment:<id>`, `thread:<novel>:<entry>`, `rl:` rate limits (addresses only as keyed hashes) and
`rlday:` the secret of the day they are made with, `an:<novel>` when counting began, `an-<month>:<novel>:…`
that month's counters, its totals once folded, and the author's finished files (no reader or address is
recorded), `cnt:` daily counts from before that (read, no longer written), `seen:` keyed hashes of network addresses per link and day, kept two
days (for leak warnings), `kept:<novel>` the owned locked entries as last published and
`ktext:<novel>:<entry>` their text (so owners keep chapters the author deletes; no reader data).

The JSON-file store keeps one file per key prefix in the data folder, writes a temporary file and
renames it (a crash leaves the old or the new file, never half), and writes each file one at a
time. Only one server process may use a data folder. The Redis REST store uses Lua scripts for
compare-and-swap and counters, so many function copies can run at once.

Analytics has one key prefix per month, so with files a busy month never rewrites the older ones. Once a
month is final, its daily counters are folded into totals per week and deleted.

## Security notes

- Personal link secrets have 192 bits and are stored as sha256 plus an encrypted copy (so the
  same link can be given back on Restore). Recovery codes (80 bits) and gift codes are stored only
  as sha256. Passwords use scrypt with a salt; comparisons take constant time.
- Connect pages: no outside scripts, a strict Content-Security-Policy with a per-page nonce,
  `frame-ancestors 'none'`, no-store, no referrer. Every form has a per-browser token, cookies are
  `SameSite=Lax` (and `__Host-`, `Secure` on HTTPS), and the Origin is checked. A flow only
  continues in the browser that started it.
- Codes travel in the address only as one-time codes; the personal link itself only in the token
  reply. Codes expire after 10 minutes, are single-use (the first try uses them up) and need the
  PKCE verifier, the same `client_id` and `return_to`.
- `return_to` must match the app's client info exactly; client info is fetched over HTTPS only from
  public addresses (no redirects, 32 KB, 5 seconds), and cached for 10 minutes.
- Rate limits on the connect page, sign-in (per address and per email), account creation, recovery
  codes, the token address, personal links, comments, likes, reports and the admin API. The address or
  email is kept only as a hash with a random secret that changes every day (and `OPEN_SERIAL_HOST_SECRET`),
  so it can't be found by trying every address.
- The admin token is never stored, only its sha256. Personal link addresses are never logged.
- Locked text never sits in a public folder; a private folder inside the public one is refused.

## Notes for Release Candidate 2

What changed in the host for [RC2](../spec/CHANGES.md), with the tests that check it:

- **Deleted chapters stay with their owners (monetization 6.9, §8).** When a chapter someone bought
  (on its own, or in a bundle or the whole book) leaves the public copy, it stays in their private
  copy marked `"removed": true`, with its fields as last published and its `content` link, and its
  text keeps working (with that reader's tracing marks). Borrowed chapters (subscriptions, passes,
  waiting) leave with it; a refund takes it away like any other purchase. The host keeps the text
  from the moment a chapter is bought or first opened by an owner. Public files never say
  `removed`. Tests: `owned`.
- **Bundles keep what they covered (2.1.3a).** A volume bundle covers chapters added to the volume
  later; chapters it covered stay owned if the author moves them to another volume. New buyers get
  what the volume holds now. Tests: `owned`.
- **Free after waiting (2.1.7, 7.11).** Before the reader picks a chapter, the page says that
  chapters opened this way stay open only while the author offers it, and for how long when
  `wait_keep` is set. The wait offer alone lets the reader pick the chapter. Tests: `connect`.
- **`error=failed` (7.10).** See the connect section above. A declined card still stays on the page.
  Tests: `connect`.
- **The token request is a form (7.8).** The tests, including the end-to-end one, send a form; JSON
  still works. Tests: `connect`, `interop/tests/host.test.mjs`.
- **Locked text from the author app.** The author app now writes `connect`, `comments` and `reported`
  into `novel.json`, and the locked chapters, with cleaned pictures, into `workspace/private/<host>/`
  ([Where your files go](#where-your-files-go)).

Limits: the host keeps a removed chapter's text, not its pictures, which are served only while
they are still in the private folder. A chapter added to a bundle's volume and then moved or deleted
before its owner's app fetched the private copy isn't remembered for that owner.

## Not done yet

- **Real payments**: the Stripe adapter is an untested sketch (see above). No coin wallet.
- **Beta readers and private feedback** ([drafts D4](../spec/drafts.md)): drafts in beta readers' private copies,
  and a comments API only the author sees.
- **Email**: no password reset or email checks yet (an account is an email and a password); a reader
  who forgets their password can still use a recovery code for purchases made without signing in.
- **Payouts and taxes**: the host records gross, fees, net and splits; paying people is the payment
  service's job.
- **A dashboard page**: the admin API and the analytics file are ready for the author app or any tool
  to show.
- **Reading reports from apps** (community §6): the host doesn't take them, so it can't say how many
  readers there are, how far they read, or which campaign link led to sales.
- **Narration upload**: the host serves paid narration from the `audio` folder; the author app does
  not make those files yet.
- Cloudflare Workers.

## Tests

```
npm run test:host                    # unit and HTTP tests (also part of npm test)
cd interop && npm test               # includes tests/host.test.mjs: author app → host → reader app
```
