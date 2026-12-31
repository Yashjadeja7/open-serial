# Next steps

What to do next, in this order. When a step is done, it leaves this page and [what works today](status.md) says so.

*Last updated: 24 December 2026.*

| Step | Why now | Waits for |
|---|---|---|
| 1. [A lasting name and web address](#1-a-lasting-name-and-web-address) | Everything after it carries the address | The owner's decision |
| 2. [Accounts](#2-accounts) | Sign in, save online, publish with one button | Step 1, and somebody who answers for the service |
| 3. [A WordPress plugin](#3-a-wordpress-plugin) | Brings more stories than any new app | Nothing |
| 4. [Real payments](#4-real-payments) | Selling only works with test cards | An account with a payment service |
| 5. [The apps in more languages](#5-the-apps-in-more-languages) | Stories in any language open, the buttons are English | Nothing |
| 6. [Version 1.0](#6-version-10) | People build on a promise, not on a candidate | Steps 1 and 3 |

## 1. A lasting name and web address

Decide on the name, buy a domain, and write down on one page who decides about changes to the standard.

This comes first because moving later hurts:

- **An account service can't change its address.** Apps and followed novels hold it.
- **Without an account, everything is saved in the browser, under the app's address.** On a new address both apps start empty, and people have to bring their work over with the backup file.
- The published schemas still name a placeholder, `openserial.example`.

To do:

- [ ] The name and the domain
- [ ] Addresses for the website, both apps, the clubs and the accounts
- [ ] The real address in `schema/*.json` instead of `openserial.example`
- [ ] A page on how changes are proposed and decided

## 2. Accounts

The program is written and tested. Someone has to run it, and whoever does is the person people write to about what is published there.

- [ ] A contact address that may be public
- [ ] The service itself: a new project and database, [step by step](../provider/README.md#deploy-on-vercel)
- [ ] `ACCOUNTS_URL` in the settings of [both](https://github.com/Yashjadeja7/open-serial-author#accounts) [apps](https://github.com/Yashjadeja7/open-serial-reader#readme), then deploy them again
- [ ] `accounts` set to `true` in `site/site.json`, so this website describes them
- [ ] A try with a new author: sign in, publish, read it in Serial Reader, sign in on a second device
- [ ] Email for people who lost their recovery code (optional)

The free database holds about half a gigabyte. That's enough to start, not for many authors with pictures.

## 3. A WordPress plugin

One button that turns a WordPress site into a novel every app can follow. [What it has to do](publish-from-your-site.md) fits on one page, and [the checker](https://yashjadeja7.github.io/open-serial/check/) says whether it works.

- [ ] Posts in one category become chapters, and `novel.json` is made from them
- [ ] A scheduled post stays out of the file until its time
- [ ] Listed on wordpress.org

## 4. Real payments

- [ ] Connect the [author host](../host/README.md) to one payment service, in its test mode first
- [ ] Refunds and failed payments tried for real, with small amounts
- [ ] Someone who knows the tax rules has read [how money works](earning.md)

Coins that work with every author need legal advice first, so they aren't in this list.

## 5. The apps in more languages

- [ ] The texts of both apps in one file for each language
- [ ] The first two languages, checked by people who speak them

## 6. Version 1.0

- [ ] At least one app or tool made by somebody else, using only the spec
- [ ] What they stumbled over is fixed
- [ ] The words "release candidate" go, and from then on nothing that works may break

## Smaller things

- [ ] A button in the writing desk for moving a novel to a new address. The standard and Serial Reader can do it already
- [ ] Quote pictures keep paragraphs apart
- [ ] The Back button after signing in to an account service
- [ ] Try the set-ups for Netlify, Cloudflare Pages and Docker on the real services
- [ ] Run the W3C's e-book checker on every change

Two bigger things are in the [outlook](outlook.md): comics, and following novels from Mastodon. Both are built and wait for tries with real phones and servers. Ideas with no date are in [ideas for later](ideas.md). What success would break is in [what if it succeeds](when-it-works.md).
