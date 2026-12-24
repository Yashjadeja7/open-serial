# The WordPress plugin

Turns a category of posts into a novel every reading app can follow. **How to use it is in [the guide](../docs/wordpress.md).** This page is for people who change it.

[How it works](#how-it-works) · [The one rule](#the-one-rule) · [For other plugins](#for-other-plugins) · [Tests](#tests) · [A new version](#a-new-version) · [Not done yet](#not-done-yet)

## How it works

Nothing is written to the disk. WordPress answers for the files, so a chapter comes out when its post does.

| Address | What it is |
|---|---|
| `/open-serial/<novel>/novel.json` | The novel file, with the newest 100 to 299 chapters |
| `/open-serial/<novel>/archive-001.json` | 200 older chapters each |
| `/open-serial/<novel>/<id>.md` | A chapter. Its post is looked at again at every request |
| `/?open_serial=<novel>/novel.json` | The same for websites without pretty addresses, and for web hosts that answer for everything ending in `.json` themselves |
| `/?open_serial_picture=…` | A picture, without the camera's hidden details. The link is signed: *a picture of a planned chapter can't be asked for by guessing* |

| File | What it does |
|---|---|
| `includes/class-open-serial-text.php` | A post's HTML becomes Serial Markdown. Needs no WordPress |
| `includes/class-open-serial-numbers.php` | Chapter numbers and titles. Needs no WordPress |
| `includes/class-open-serial-pictures.php` | Links to pictures, and the hidden details taken out of them |
| `includes/class-open-serial-novels.php` | What the author decided, and the addresses |
| `includes/class-open-serial-chapters.php` | Posts become chapters, seen through a visitor's eyes |
| `includes/class-open-serial-files.php` | The answers, what is remembered, and the line in each page's `<head>` |
| `includes/class-open-serial-admin.php` | Posts → Reading apps, the box beside a post, the column in the list |

**Ids and numbers never change** once an app has seen them ([core 3.2.2](../spec/1-core.md#3-entries-chapters)). They are kept with the post, so a deleted, moved or copied post changes nobody else's. The novel's name in the address is chosen once, whatever happens to its title.

## The one rule

**An app never gets a word that a visitor who isn't logged in wouldn't get.**

Every post is shown to an imaginary visitor on its own page, with all plugins at work. If any of the post's own words is missing there, or stands somewhere else, or another plugin fails, the text stays on the website and apps open the page. This happens only while answering a visitor: in the dashboard, plugins that protect posts don't do their work.

In doubt a post is closed. *Why: a chapter that is closed by mistake can be opened with one filter. A chapter that got out can't be called back.*

## For other plugins

| Filter | What it is for |
|---|---|
| `open_serial_is_free` `( bool $free, WP_Post $post )` | Close a post this plugin thinks is open |
| `open_serial_novel` `( array $novel, string $slug )` | Add fields to the novel file, such as `offers` |
| `open_serial_post_types` `( array $types )` | Themes that keep chapters in a post type of their own. It needs the ordinary categories |
| `open_serial_reader_link` `( string $link, string $address )` | Another reading app for the link below chapters |

## Tests

`npm test` in the repository's main folder runs the ones that need only PHP. The others need a real WordPress. They install it in a temporary folder with a database in one file, publish, plan, protect and delete posts, and send [the standard's own checker](../tools/check-address.js) over the result:

```sh
curl -sSLO https://wordpress.org/latest.zip && unzip -q latest.zip
curl -sSLO https://downloads.wordpress.org/plugin/sqlite-database-integration.zip && unzip -q sqlite-database-integration.zip
WP_DIR=wordpress WP_SQLITE=sqlite-database-integration npm run test:wordpress
```

Run that in a folder outside this repository, with `npm --prefix <repository>`, or give full paths. Two other small checks:

```sh
composer global require wp-coding-standards/wpcs phpcompatibility/phpcompatibility-wp
phpcs --standard=wordpress/phpcs.xml.dist   # WordPress's coding standards, and nothing newer than PHP 7.4
```

## A new version

1. Change the version in `open-serial.php` (twice) and `readme.txt`, and say in `readme.txt` what is new.
2. Merge it. The website's builder makes [the download](https://yashjadeja7.github.io/open-serial/wordpress/open-serial.zip) by itself. By hand: `node wordpress/pack.mjs`.

## Not done yet

- **On wordpress.org.** The name has to be decided first, because it can't be changed there. Then take the line `Update URI` out of `open-serial.php`: it is only there so that WordPress never mistakes a stranger's plugin for this one.
- **Translations.** Every sentence can be translated. Nobody has done it yet.
- **Volumes, comments and paid chapters in apps.** The standard has them, the plugin doesn't.
