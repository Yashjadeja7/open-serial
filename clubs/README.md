# Clubs

A small service where **anyone can start a shared list of stories and others join it with a six-digit code, a link or a QR code**. The rules are in [discovery §10](../spec/8-discovery.md#10-clubs-lists-anyone-can-start-and-join). The public one is at <https://serialclubs.vercel.app/>.

- **Start one:** type a name in Serial Reader (Discover → Clubs → Start one). No account.
- **Join one:** type the code, open the link or point a camera at the QR code, then tap *Join*. The club's stories show up on Home, in Discover and in search like any others.
- **Put a story in:** from the story's own page in Serial Reader, or on the Publish page of the Writing desk.
- **The main club**, code `100000`, is the public list behind Discover. An author gets in with one switch on the Publish page.

A club is an ordinary directory and an ordinary catalog, so any Open Serial app can use one, and a club can move to another service. Nothing here is needed to read or publish.

## Run your own

```sh
CLUBS_OWNER_KEY=<a long secret> CLUBS_FILE=clubs-data/clubs.json npm run clubs     # http://localhost:7300
```

Node 20 or newer, no packages. Point Serial Reader at it with `CLUBS_URL`, and the Writing desk with `CLUBS_URL` too.

**On Vercel:** make a project from this repository with the root folder `clubs/vercel`, connect a Postgres database (Neon has a free plan) and set the variables below. It makes its own tables. A daily visit from Vercel's scheduler reads every novel again.

| Setting | Meaning |
|---|---|
| `CLUBS_URL` | The public address. It is part of every code, link and QR code, so choose it once |
| `CLUBS_OWNER_KEY` | The owner's secret for the main club. Without it there is no main club |
| `CLUBS_MAIN_CODE`, `CLUBS_MAIN_NAME`, `CLUBS_MAIN_ABOUT` | The main club's code (`100000`), name and line |
| `CLUBS_CONTACT` | Where people can write to you **privately**: an email address or a page with a form. Shown on the policy page, in every club's info file and to anyone who reports something. Not a public issue list: people send their names and phone numbers here |
| `READER_URL` | The reader app that invite pages open |
| `DATABASE_URL` or `POSTGRES_URL` | Postgres, asked over HTTPS the way Neon does. Without it, clubs are kept in `CLUBS_FILE`, or in memory |
| `CRON_SECRET` | Protects `/cron`, which reads the novels again |
| `CLUBS_TRUST_PROXY=1` | Behind your own proxy: count visitors by the last address in `X-Forwarded-For` |
| `CLUBS_ALLOW_LOCALHOST=1` | Testing only: novels on `http://localhost` may be added |

## What it answers

| Request | What it does |
|---|---|
| `GET /<code>` | The invite page, with the discovery tag |
| `GET /c/<code>/` | About the club (`directory.schema.json`) |
| `GET /c/<code>/catalog.json`, `/search?q=`, `/lists/<name>`, `/qr.svg` | Its stories, searching them, the standard lists, the QR code |
| `POST /clubs` `{name, about, adding}` | Starts one: `{club, address, owner_key}`. The key is given once and only its hash is kept |
| `POST /c/<code>/add` `{novel}` | `{state: "listed"}`, or `{state: "waiting", why}` |
| `POST /report` `{novel, reason, note, original, contact}` | Something is wrong with a novel. Tells the owner of every club here that lists it, and whoever runs the service. Only `novel` is required; the [reasons](#reports) are below. Answers `{ok, clubs, discover, operator, again, contact}`: who got it |
| `POST /c/<code>/report` | The same, about one club's list |
| `GET /c/<code>/manage`, `POST …/decide` `{novel, keep}`, `PATCH` and `DELETE /c/<code>/` | For the owner: `Authorization: Bearer <owner key>` |
| `GET /.well-known/openserial-directory.json`, `/policy`, `/healthz` | The main club, the rules in plain words, whether it's up |

Errors are `{error, message}`; the message can be shown to people as it is. Every answer, errors included, may be read by a web page on any address (`Access-Control-Allow-Origin: *`).

## Duplicates, copies and claims

Handled without anyone doing anything, except where only a person can tell ([the full table](../spec/8-discovery.md#103-one-place-per-novel)):

- The same story twice, a mirror of it, or its web page instead of its file: one entry.
- A story that moved: the entry follows it, if the same seal signed both.
- Somebody using another story's id: refused.
- The same title and author, or the same first chapter, without the same seal: waits, and the owner sees both side by side. In the main club that is whoever runs the service.
- **The seal changed** at an address that's already listed: the story waits in the owner's *Needs a look* list, with what was listed and what is there now, side by side. If the old seal vouches for the new one, nothing needs doing. If the old seal comes back, so does the listing. An owner who says "it's still the same author" speaks for their own club only: every other club that lists it looks for itself.
- A story its owner took off stays off.
- `"unlisted": true` in the novel file keeps it out of every club.

## Reports

`reason` is one of `copied` (somebody else's story), `rating` (the age rating is wrong), `illegal` (illegal or abusive), `broken` (it doesn't work), `spam`, `other`. `note` is up to 1,000 characters, `original` a link to the original, `contact` how to reach the person.

- **Who reads them:** the owner of every club here that lists the novel, and whoever runs the service (the main club's owner key). A club's owner sees the reason, the note and the link. **Only whoever runs the service sees `contact`.**
- **Where:** in Serial Reader, open the club and choose *Needs a look*. To see everything as the person who runs the service, open this link once in your own browser: `<reader>#/club?a=<this service>/c/100000/catalog.json&via=<this service>/100000&k=<CLUBS_OWNER_KEY>`. From then on that browser runs the main club, so keep the link to yourself. It also lists reports about novels that Discover doesn't have. Nobody is sent an email, so look now and then.
- **What they can do:** `POST /c/<code>/decide` `{novel, keep}` keeps it or takes it off that list. With the main club's key and `"everywhere": true` it's off every club here and can't be added again. Nobody here can remove a page from the website it's on.
- One report counts per person, novel, list and day. Reports are deleted once decided, and after a year at the latest.

`first_seen` on every novel in a list is the day it was added there. It's a date kept by somebody other than the author. It doesn't prove who wrote the story.

## Limits

500 novels in a club, 5,000 in the main one. Per visitor and hour: 10 clubs started, 60 novels added, 60 wrong codes, 20 reports. The main club takes only novels with a seal, an age rating and a chapter to read. A code is an invitation, not a password.

## The code

`lib/clubs.js` decides, `lib/read-novel.js` reads a novel from the author's site (never from private networks), `lib/app.js` answers requests, `lib/pages.js` has the few pages people see, `lib/qr.js` draws QR codes, `lib/store-*.js` keep things in memory, a file or Postgres. `npm test` runs `tests/clubs.test.js` on both kinds of storage; `interop/ui/clubs.test.mjs` runs both apps against it in a real browser.

## Not done yet

Peers (§5), several owners for one club, moving a club between services, and an email to the owner when a report arrives.
