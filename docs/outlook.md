# Outlook: comics and Mastodon

Two bigger things we want to do next to the [next steps](next-steps.md), without holding them up: **comics** (manga, webtoons, web comics) and **following novels from Mastodon** and the other apps it talks to. This page is the plan, written so that anyone can pick it up later without asking.

**None of this is part of the standard yet.** Both are written down as drafts, [comics](../spec/drafts.md#d10-comics) and [following from Mastodon](../spec/drafts.md#d11-following-from-mastodon), and both are built. What is left needs a decision by the owner, or a try with real phones, real storage and real Mastodon servers.

*Last updated: 31 December 2026.*

## The plan in short

| Order | What | Waits for |
|---|---|---|
| 1 | [A lasting name and web address](next-steps.md#1-a-lasting-name-and-web-address) | The owner's decision |
| 2 | [Comics that scroll](#step-1-comics-that-scroll) (webtoons) | Nothing. It can start before the name is chosen |
| 3 | [Comics with pages](#step-2-comics-with-pages) (manga) | Comics that scroll |
| 4 | [Room for the pictures](#step-3-room-for-the-pictures) | [Accounts](next-steps.md#2-accounts). Not needed by authors with a website of their own |
| 5 | [The bridge to Mastodon](#the-bridge-to-mastodon) | The name: followers are tied to the address |

[Payments](next-steps.md#4-real-payments) can go on beside all of this. Comics are sold in the same way as novels, so they need nothing of their own.

## Comics

### What already works for them

Chapters, volumes, release dates, following, clubs, prices and personal links don't care what is inside a chapter. A chapter can already be nothing but pictures ([text §5](../spec/2-text.md#5-pictures)). Pictures count as paragraphs, so readers can comment on a single one, and in a locked chapter only buyers get them.

### What was missing

All of this is solved now, for both kinds of comic.

| Before | Why it hurts a comic |
|---|---|
| Serial Reader leaves a gap between pictures, and makes tall ones smaller (at most 70% of the screen, and never above 36rem) | A webtoon is one long drawing cut into slices. It must fill the width, with no gap |
| A picture's size is known only once it has loaded | The page jumps while reading |
| `direction` is about the text | English manga is written left to right, but its pages go right to left |
| The [seal](../spec/6-permanence.md#4-signatures-and-key-pinning) doesn't cover pictures (4.7) | In a comic, the pictures are the story. Somebody could swap one and the seal would still look fine |
| The desk adds one picture at a time | A chapter has 20 to 100 |
| Every picture needs a description | Nobody writes 60 of them, and "Picture 14" helps no one |
| Pictures saved for offline are stored as text, which makes them a third bigger | Comics are big already |

### How it should look in the files

```json
{
  "spec": "1.0",
  "kind": "novel",
  "layout": "pages",
  "page_direction": "rtl",
  "entries": [
    { "id": "ch-1", "number": 1, "access": "free",
      "content": "chapters/001.md", "content_hash": "sha256-…",
      "pictures": { "url": "chapters/001.pictures.json", "hash": "sha256-…" } }
  ]
}
```

| Idea | Why this way |
|---|---|
| `kind` stays `novel` | Apps skip a file whose `kind` they don't know. A new word such as `comic` would hide every comic from older apps. This way they show it as a chapter with pictures |
| `layout` is `strip` (scroll) or `pages` (turn). Missing: a text, as today | One new word tells an app how to show it |
| `page_direction` is a field of its own, `ltr` or `rtl` | `direction: "rtl"` would also turn English sentences around |
| The chapter's text still lists the pictures, one per line | Older apps, comments and highlights go on working |
| Sizes and fingerprints are in a small file for each chapter, and the novel file holds only that file's fingerprint | A novel file must stay under 1 MB. 200 chapters with 60 pictures would be 12,000 lines in it. The seal then covers the pictures too: novel file → picture list → picture |
| A **transcript** for each chapter: who says what, picture by picture | One text serves blind readers, read-aloud, search and translation. The desk can take the picture descriptions from it |

### Step 1: Comics that scroll

- [ ] An issue that says what goes wrong today, as [contributing](../CONTRIBUTING.md) asks
- [x] A draft in [`spec/drafts.md`](../spec/drafts.md#d10-comics): `layout`, `pictures`, the transcript. Schemas, test cases and [one small example comic](../examples/tamsin-vale/star-that-slipped/) that we have the rights to
- [x] **Reader:** pictures edge to edge without gaps, space kept from the known sizes, the next few loaded early, the saved place right after coming back
- [x] **Reader:** saved for offline as real picture files, with the size shown before saving a whole comic
- [x] **Reader:** hide what is meant for text (letters, line spacing) in a comic
- [x] **Desk:** "Start a comic". Drop many pictures at once, sort them by file name, move them by dragging
- [x] **Desk:** cut long pictures into slices of at most 4096 px and 2 MB, and write sizes, fingerprints and the transcript file
- [x] **Host:** the picture list of a locked chapter goes only to its buyers, like its text. The account service has no part in this: it only keeps public files and doesn't sell chapters
- [x] [An end-to-end test](../interop/ui/comics.test.mjs): made in the desk, read in the reader, one locked chapter included

**Done when** a chapter with 60 slices, made in the desk, scrolls on an ordinary phone without a gap or a jump, and an older app still opens it.

### Step 2: Comics with pages

- [x] The [draft](../spec/drafts.md#d10-comics): `page_direction`, and which pages face each other. Test cases, and [a small example manga](../examples/tamsin-vale/soot-borrows-an-umbrella/)
- [x] **Reader:** taps, swipes and arrow keys follow `page_direction`
- [x] **Reader:** one page on a phone, two side by side on a wide screen. A cover stands alone, and a drawing over two pages is never split
- [x] **Reader:** zoom with two fingers and by double tap
- [x] **Desk:** import a comic from a ZIP or CBZ file, and see which pages face each other
- [x] [An end-to-end test](../interop/ui/comics.test.mjs), one locked chapter included
- [ ] A try on real phones, by people who read manga

**Done when** an English manga reads right to left, with its text and the app's buttons still left to right.

### Step 3: Room for the pictures

A novel's texts are tiny. A comic isn't. WEBTOON lets authors upload [up to 20 MB at a time](https://webtoons-static.pstatic.net/creator101/en/pdf/Creators-Resource-Handbook-Updated.pdf). At that size, the 200 MB an account has today would hold 10 chapters.

- [x] The account service can [keep big files in file storage](../provider/README.md) instead of its database. Off until it's set up, and tried only with pretend storage so far
- [ ] **To decide:** which storage. [Cloudflare R2](https://developers.cloudflare.com/r2/pricing/) is one choice: about $0.015 for each GB a month, and nothing for downloads. 100 chapters of 20 MB are 2 GB, about 3 cents a month
- [x] **Desk:** take out pictures that no chapter uses any more (novel details, *More options*), and don't keep every picture in the browser's memory. Publishing still needs them all at once for a moment, so a very big comic is better made in the desk on a computer
- [x] **Host:** [keeps the pictures of a deleted chapter](../host/lib/kept-pictures.mjs) for those who bought it. Not yet where the records are in Redis: there it needs the same file storage
- [ ] **To decide:** more room for comic authors (one setting, `OPENSERIAL_SPACE_MB`), and who pays for it
- [ ] **To decide:** who answers reports. The [form and the list](../provider/README.md#moderation) are there, and an author's address can be stopped. Stolen and forbidden pictures are a bigger risk than texts

### Who to win first

Independent artists: they own their work and can decide by themselves. Big publishers usually hold the rights to their titles, so they come later, if at all. The promise is the same as for novels: your readers and your income stay yours, wherever you move. Scanned or translated copies without the artist's permission have no place here.

## The bridge to Mastodon

Mastodon and the apps it talks to (together: the fediverse) use a language called ActivityPub. The standard [leaves it out](../spec/README.md#questions-this-standard-gets) because every author would need a running server, and that stays true. So **one shared service does it for everybody who wants it**, like the [club service](../clubs/README.md). The standard doesn't change, and anyone can run a bridge of their own.

### How it works

1. The author switches it on in the desk. The desk writes that into the novel file, in `extensions`. Only the author can change that file, so nobody can put somebody else's novel on Mastodon.
2. The novel gets an address, such as `@salt-lantern@bridge.example`. Anyone on Mastodon can follow it.
3. The bridge checks the novel file at the usual pace ([core 12.3](../spec/1-core.md#123-checking-for-updates)).
4. For a new chapter, it sends followers a short post: title, teaser, cover, link.

### Rules it must keep

- **Off until the author says yes.** Never for a novel that is `unlisted`, `private` or `gone`.
- **Never the text of a locked chapter.** Only the title and teaser.
- **Short posts with a link, not whole chapters.** Mastodon [often shortens or garbles long texts](https://socialwebfoundation.org/2025/05/01/steps-forward-in-long-form-text/).
- **No flood.** Switching it on doesn't post 300 old chapters.
- **Adult novels and warnings** go behind Mastodon's own content warning.
- **Say it before switching on:** a post that has reached other servers can be asked back, but nobody can make them delete it.
- **Few traces.** It keeps the list of followers it needs for sending, and nothing else about them.

### Steps

- [ ] The lasting address. A new one later means losing every follower. The [name of the extension](../spec/drafts.md#d11-following-from-mastodon) still has the placeholder `openserial.example` in it too, so it changes at the same time (`EXTENSION` in `bridge/lib/bridge.mjs` and in `lib/bridge.js` of the desk)
- [ ] Try the easy way first: a WordPress site with [its ActivityPub plugin](https://wordpress.org/plugins/activitypub/), beside [our plugin](next-steps.md#3-a-wordpress-plugin). It has followers and brings replies back as comments. If that works, those authors need no bridge
- [x] [A small bridge](../bridge/README.md): a novel's address can be found, followed and unfollowed, and a new chapter arrives. Tried only with a pretend Mastodon so far, which [checks names and signatures](../interop/ui/bridge.test.mjs) the same way
- [ ] Tried on real Mastodon, then on at least one other app
- [x] Sending to many servers without getting stuck on one that doesn't answer
- [x] Blocking servers and people, and a contact address for complaints
- [x] The switch in the desk, on the Publish page. It isn't shown until the desk has a bridge in its settings (`BRIDGE_URL`)
- [ ] **To decide:** where it runs. It needs a server that is always on, or one that is woken every few minutes, and one file or a Postgres database
- [x] The answers to "Why not ActivityPub?" in the [spec](../spec/README.md#questions-this-standard-gets) and the [FAQ](faq.md) mention the bridge

**Done when** somebody on Mastodon follows a novel, sees Sunday's chapter in their timeline, and lands on it with one tap.

### Later, maybe

- **Replies as comments.** They would need the author's yes, a way to hide and block, and a rule for links, which our comments don't allow.
- **Reviews** shared with book apps in the fediverse, such as BookWyrm. Nobody has looked into it yet.
- **Other networks.** Only once the bridge has proved useful.

## Still to decide

| Question | Our leaning |
|---|---|
| The names of the new fields | Settled in the drafts for [comics](../spec/drafts.md#d10-comics) and [the bridge](../spec/drafts.md#d11-following-from-mastodon). They become part of the standard once two programs, written separately, use them together |
| Do apps say "novel" for a comic? | No: "comic". The word comes from `layout` |
| Where does a transcript live? | Decided: in the chapter's picture list, so there is one file less |
| Is a comic its own shelf in Discover? | Yes, once there are enough of them |
| Who runs the bridge, and who answers complaints? | Whoever runs the account service |
| Who pays for storage? | Open. Free up to a limit, then the author, is the simplest |

## Where to start when you pick this up

Everything that could be built without a decision is built. Next, in this order:

1. [The lasting name and address](next-steps.md#1-a-lasting-name-and-web-address). The bridge can't start without it.
2. A try on real phones: a long webtoon, and a manga read by people who read manga.
3. The bridge on a real server, with one test novel, followed from a real Mastodon account.
4. The storage for pictures, who pays for it, and who answers reports.

These are the places in the code:

| What | Where |
|---|---|
| How the reader draws a picture | `buildBlocks` in `app/js/text-view.js` (reader) |
| A comic's pictures: loading, checking, no gaps | `app/js/picture-loader.js`, and `.strip` in `app/styles.css` (reader) |
| Which pictures a chapter has, with their sizes and words | `tools/lib/pictures.js`, and its test cases in `tests/vectors/pictures.json` |
| Turning pages, right to left too | `app/js/comic-pager.js` for comics, `app/js/pager.js` for text (reader) |
| Which pages face each other | `sheetsOf` in `tools/lib/pictures.js`, and its test cases in `tests/vectors/comic-pages.json` |
| Pictures kept for offline | `keepPictures` in `app/js/service.js` (reader) |
| A comic's chapter in the desk: adding, cutting, arranging, words | `public/comic.js` and `lib/strip.js` (desk) |
| Writing the picture lists | `pictureList` in `lib/build.js` (desk) |
| Removing hidden details from pictures | `lib/images.js` (desk) |
| Pictures of locked chapters, and their list | `lockedList` in `host/lib/novels.mjs`, `personalLink` in `host/lib/host.mjs`, tests in `host/tests/comics.test.mjs` |
| Pictures of a deleted chapter, kept for its buyers | `host/lib/kept-pictures.mjs` |
| Pictures no chapter uses any more | `lib/unused.js` (desk) |
| Big files in file storage | `provider/lib/store-bucket.js` |
| Room for each account | `space` in `provider/lib/config.js` |
| The bridge: what it decides, what it posts, how it signs | `bridge/lib/bridge.mjs`, `words.mjs` and `signatures.mjs` |
| The switch for the bridge | `public/bridge.js` and `lib/bridge.js` (desk) |
| Everything clicked through in a browser | `interop/ui/comics.test.mjs`, `web-desk.test.mjs` and `bridge.test.mjs` |

For comics, [Readium's Divina](https://readium.org/webpub-manifest/profiles/divina) is worth reading first. It is an existing format for finished comics, manga and webtoons, and it already has words for scrolling and for reading direction.
