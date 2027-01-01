# The bridge to Mastodon

A small service that lets people on Mastodon, and in the apps it talks to, **follow a novel**. When a chapter comes out they get a short post: the title, the teaser, the cover and a link to the author's own page. The rules are in [draft D11](../spec/drafts.md#d11-following-from-mastodon).

One bridge serves many authors, so none of them needs a server. Nothing here is needed to read or publish, and anyone can run a bridge.

**It isn't running in public yet, and it hasn't been tried with a real Mastodon server**, only with a pretend one that checks names and signatures the way Mastodon does.

## What happens

1. The author switches it on in the Writing desk (Publish, *Let people follow it from Mastodon*) and publishes. That puts two lines into the novel file. Nobody else can change that file, so nobody can put somebody else's novel here.
2. The novel gets an address, such as `@salt-lantern@bridge.example`.
3. The bridge looks at the novel file at the usual pace ([core 12.3](../spec/1-core.md#123-checking-for-updates)), and at once when the desk tells it that something was published.
4. A new chapter becomes one post, sent once to each server where somebody follows.

Switched off, hidden from lists or taken down: the account goes, and every server that has its posts is asked to delete them. If the novel was sealed, the file that says so needs the same seal. So nobody can delete an account and its followers by getting hold of the novel's address.

If the novel loses its rating, new chapters wait until it has one again.

## Run your own

```sh
BRIDGE_URL=https://bridge.example BRIDGE_FILE=bridge-data/bridge.json BRIDGE_OWNER_KEY=<a long secret> npm run bridge     # http://localhost:7400
```

Node 20 or newer, no packages. Then point the Writing desk at it with `BRIDGE_URL`. Without that setting, the desk doesn't show the switch.

**Choose the address for good.** It is part of every novel's name on Mastodon, and followers can't be moved to another one. It has to be a whole domain, such as `bridge.example`, not a folder of one.

| Setting | Meaning |
|---|---|
| `BRIDGE_URL` | The public address |
| `BRIDGE_OWNER_KEY` | Your secret, for reports and blocking. Without it nobody can see or block anything |
| `BRIDGE_CONTACT` | Where people can write to you: an email address or a page. Shown on the policy page |
| `BRIDGE_FILE` | Where everything is kept. **Back it up and keep it private:** each account's own key is in it, and without the keys the accounts are lost |
| `DATABASE_URL` or `POSTGRES_URL` | Postgres instead of a file, asked over HTTPS the way Neon does |
| `CRON_SECRET` | Protects `/cron`, which looks at novels and sends what is due. Only for hosts without a clock of their own; call it every few minutes |
| `READER_URL` | The reader app for novels without a web page of their own |
| `BRIDGE_TRUST_PROXY=1` | Behind your own proxy: count visitors by the last address in `X-Forwarded-For` |
| `BRIDGE_ALLOW_LOCALHOST=1` | Testing only: novels and servers on `http://localhost` |

Run one copy of the server for each file. With a database, several can run side by side.

## What it answers

| Request | What it does |
|---|---|
| `POST /novels` `{novel}` | Looks at the novel now: `{state: "on", handle, name, page, followers}`, or an error such as `switched-off`, `name-taken`, `bad-name`, `no-rating`, `unlisted`, `other-seal` or `not-reachable` |
| `GET /@<name>` | The novel's page, for people |
| `GET /policy` | How it works, what is kept, and where to complain |
| `GET /.well-known/webfinger`, `/novels/<id>`, `…/outbox`, `…/followers`, `…/posts/<id>` | For other servers (ActivityPub). `followers` is a number, never a list |
| `POST /novels/<id>/inbox`, `POST /inbox` | Messages from other servers. Only following, unfollowing, blocking, reports and deleted accounts count |
| `GET`, `POST` and `DELETE /admin/blocks` `{what}` | `Authorization: Bearer <owner key>`. `what` is a server (`spam.example`) or the web address of a profile |
| `GET /admin/reports`, `DELETE /admin/reports` `{novel}` | What people reported in their own apps, and how many messages are waiting |

## If a server doesn't answer

Messages for one server wait together, and everybody else gets theirs. The wait grows from a minute to half a day, or to what the server asks for. A message is given up after eight tries or a week. A server that hasn't answered for a month has no followers here any more.

No server can hold up the others: one that takes longer than 30 seconds is set aside for a minute, and its messages wait.

## Very long novels

The bridge reads all archives of a novel, up to 100 files and 40 MB together, and loads one again only when its fingerprint changed. What is beyond that is left out: new chapters are still posted, but a chapter deleted there keeps its post.

## What is kept about people

For each follower: the address of the profile and of the server that takes the messages. It's deleted when they unfollow. Likes, boosts and replies are neither read nor kept.

## The code

`lib/bridge.mjs` decides, `lib/words.mjs` writes profiles and posts, `lib/signatures.mjs` signs and checks messages, `lib/app.mjs` answers requests, `lib/pages.mjs` has the pages people see, `lib/store-*.mjs` keep things in memory, a file or Postgres. Novels are read with the [club service's](../clubs/README.md) reader, and nothing here can be made to reach a private network. Tests: `node --test bridge/tests/*.test.mjs`.

## Not done yet

A try with real servers, replies as comments, blocking by an author (only whoever runs the bridge can), and moving an account to another bridge.
