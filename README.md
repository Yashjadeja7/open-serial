# Open Serial

**An open standard for web novels.** Writers keep their stories on a page of their own and are paid directly. Readers follow them from any app, and keep one Library.

It works like podcasts. The writer puts files on a website, any app can follow them, and either side can change apps without losing the other. ("Open Serial" is a working name.)

| You want to | Go to |
|---|---|
| **Read** | [Serial Reader](https://serial-reader-woad.vercel.app/): opens in your browser, no account |
| **Write** | [The writing desk](https://writing-desk-iota.vercel.app/): opens in your browser, free |
| **Build** | [The spec, as pages you can read](https://yashjadeja7.github.io/open-serial/spec/), and [a reading app in one page of code](https://yashjadeja7.github.io/open-serial/guides/build-a-reader/) |
| **Look around** | [The website](https://yashjadeja7.github.io/open-serial/), with stories to open |

**Status:** 1.0 release candidate. It is safe to build on: from here, changes only add things. Selling chapters works with test cards only. [What works today, and what doesn't yet](docs/status.md).

## The smallest novel

Two files on any website. This is `novel.json`:

```json
{
  "spec": "1.0",
  "kind": "novel",
  "self": "https://my-novel.example/novel.json",
  "title": "My Novel",
  "rating": "all",
  "entries": [
    { "id": "one", "number": 1, "title": "Chapter One", "published": "2026-11-01T18:00:00Z", "access": "free", "content": "1.md" }
  ]
}
```

`1.md` is the chapter, as plain text. That is a whole novel: [open it in an app](https://serial-reader-woad.vercel.app/#/open?link=https%3A%2F%2Fyashjadeja7.github.io%2Fopen-serial%2Fsmallest%2F). Everything else in the standard is optional.

Made your own? [Check it](https://yashjadeja7.github.io/open-serial/check/).

## Why this exists

This project is my way of giving back to the web novel community.

Web novels are where I had my greatest adventures, where I found my calling, and the medium that has brought me the most joy. I want their future to be open and solid: a thriving ecosystem, not something locked inside a few apps until it fades away.

The goal is simple:
- **Anyone can create** and find readers easily.
- **Creators earn fairly**, in the best way possible, without predatory contracts.
- **The stories outlast us.** The adventures we all love should never disappear because a platform shut down.

It all comes from a place of love, and nothing else.

## Guides

| For writers | For builders | About the project |
|---|---|---|
| [Publishing a novel](docs/authors.md) | [Build a reader in one page of code](docs/build-a-reader.md) | [What works today](docs/status.md) |
| [Publish from your own website](docs/publish-from-your-site.md) | [Building a reader app, the whole path](docs/app-makers.md) | [Questions](docs/faq.md) |
| [Copyright and your seal](docs/copyright.md) | [How the two apps work together](docs/connected-apps.md) | [What we learned](docs/learnings.md) |
| [How money works](docs/earning.md) | | [**Next steps**](docs/next-steps.md) · [Outlook: comics and Mastodon](docs/outlook.md) · [Ideas for later](docs/ideas.md) |
| [What you can learn about your readers](docs/analytics.md) | | [What if it succeeds?](docs/when-it-works.md) |

## What's in this repository

| | Folder | Inside |
|---|---|---|
| **The standard** | [`spec/`](spec/README.md) | The rules |
| | [`schema/`](schema/) | The same rules in a form programs can check, one file for each kind |
| | [`examples/`](examples/) | The [smallest novel](examples/smallest/), a complete one with everything in it, an author with three novels and two comics ([to scroll](examples/tamsin-vale/star-that-slipped/), [with pages](examples/tamsin-vale/soot-borrows-an-umbrella/)), a Library, and more |
| | [`tools/`](tools/) | Two checkers (a folder, and a live address), the sealing tool, and [code to use or to read](tools/lib/) |
| | [`tests/`](tests/) | [Test cases for apps in any language](tests/vectors/), and the tests |
| **Servers you can run** | [`host/`](host/README.md) | An author's own website that sells chapters and takes comments |
| | [`provider/`](provider/README.md) | An account service: one sign-in for apps, a synced Library, a saved desk, publishing, reviews |
| | [`clubs/`](clubs/README.md) | Lists of stories that anyone starts and shares with a code. The main one is behind Discover |
| | [`bridge/`](bridge/README.md) | Lets people follow a novel from Mastodon, if its author switches that on. Not running in public yet |
| **The website** | [`docs/`](docs/), [`site/`](site/) | The guides, and what turns them and the spec into pages |
| **Everything together** | [`interop/`](interop/README.md) | Both apps and all the servers, clicked through by a script |

**Building your own app? You only need the first group,** and mostly just `spec/`.

**How it fits together.** Everything depends on the standard, and the standard depends on nothing: no server, no app, no company. Novels are plain files, so an app needs none of these servers to read one. Each server does one optional job and can be swapped for another that follows the same rules. The apps have their own repositories, [Serial Reader](https://github.com/Yashjadeja7/open-serial-reader) and the [writing desk](https://github.com/Yashjadeja7/open-serial-author), and carry copies of `tools/lib/`; their tests fail when a copy is out of date. More in [how the apps work together](docs/connected-apps.md).

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
npm install
npm test                                         # every test
node tools/validate.js examples                  # check novels in a folder
node tools/check-address.js https://you.example/ # check one that is online
npm run clubs                                    # a club service (clubs/README.md)
npm run bridge                                   # a bridge to Mastodon (bridge/README.md)
npm run host -- --config host.config.json        # an author host (host/README.md)
OPENSERIAL_ISSUER=http://localhost:7200 OPENSERIAL_DEV_LOCALHOST=1 npm run provider   # an account service (provider/README.md)
node site/build.mjs --serve                      # this website, at http://localhost:4173/open-serial/
```

## Contributing

Ideas, problems and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Found a rule that is unclear? Every rule has a number, so you can point straight at it.

## License

Free and open: code under [Apache 2.0](LICENSE), spec and docs under [CC BY 4.0](LICENSE-SPEC). Anyone may implement the standard, with no permission or payment needed. Authors always keep the rights to their own novels. Details: [LICENSING.md](LICENSING.md).
