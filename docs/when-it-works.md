# What if it succeeds?

Suppose one day this standard is a success. What does that look like, and what would break first? We walked through six pictures of it, and fixed what we could while nobody depends on the old way yet.

*Last updated: 24 December 2026.*

## Six pictures

### 1. One author, a million readers

A weekly novel on a cheap web host. A million apps ask "anything new?".

| What would hold it back | What we did |
|---|---|
| Asked every 15 minutes, that is 1,100 questions a second, day and night | Apps follow the novel's rhythm: six times fewer questions for a weekly novel, a hundred times fewer for a finished one. An app with a server may ask once for all its readers ([core 12.3](../spec/1-core.md#123-checking-for-updates)) |
| Every new chapter makes each app load the whole list again | The main file holds about the newest 200 chapters: 11 KB on the way. Older ones are in files that hardly ever change ([core §5](../spec/1-core.md#5-long-novels)) |
| Every question reaches the author's server | They are plain files. A cache in front that keeps them for a minute turns a million readers into one question a minute |

### 2. A novel with 3,000 chapters

| What would hold it back | What we did |
|---|---|
| Publishing one chapter sent the list of every file again | Only what changed is sent, for publishing and for the saved desk ([publishing](../spec/9-publishing.md)) |
| The writing desk took longer with every chapter | With 2,000 chapters it publishes in 2 seconds on a slow computer. With 500 it used to take 7 |

### 3. A platform with 100,000 novels joins

It lives from people visiting its site, so it won't hand over the texts. Until now it had to say no.

| What would hold it back | What we did |
|---|---|
| A chapter that couldn't be bought in an app wasn't allowed | Lists alone are enough to join. A chapter can have a `page`, and apps say "Read it on example.com". Readers follow the novel in their app and hear about new chapters; the platform gets the visit ([monetization 2.3](../spec/5-monetization.md#23-every-locked-entry-must-be-obtainable)) |
| Many authors on one address could speak for each other | Each author has a folder with an `@`, and apps treat it as a border ([core 13.1.6](../spec/1-core.md#131-hosting)) |

### 4. Somebody shares a link with a friend who has no app

| What would hold it back | What we did |
|---|---|
| The friend had to open an app first | Every free chapter is also an ordinary web page. The writing desk makes them by itself |
| Search engines never saw the text, so a novel could only be found by its title | They find pages. Now there is one for each free chapter ([discovery §7](../spec/8-discovery.md#7-the-novels-web-page)) |

### 5. Japan and China

Web novels are biggest there. [One Japanese site](https://en.wikipedia.org/wiki/Sh%C5%8Dsetsuka_ni_Nar%C5%8D) alone has about a million of them.

| What would hold it back | What we did |
|---|---|
| No small readings above characters (`{漢字\|かんじ}`), which Japanese novels can't do without | They are part of the text format, they are kept when a manuscript is imported, and read-aloud says them ([text 6.5](../spec/2-text.md#65-readings-above-characters)) |
| A chapter counted as "12 words", because these languages have no spaces | Characters are counted, so reading times and lengths are right |
| Broken lines left gaps in the middle of a sentence | They join without a space |

### 6. The apps are in the phone stores

| What would hold it back | What we did |
|---|---|
| Stores limit buttons that lead to a payment on a website. [The rules](https://developer.apple.com/support/reader-apps/) differ by country and keep changing | An app may leave out prices and the button where it has to, and still follows the standard. Chapters bought on the author's site open everywhere ([monetization 7.12](../spec/5-monetization.md#7-the-connect-flow)) |

## What nobody can fix in a file format

- **Finding a good story among a million.** The rules keep lists honest and let anyone run one. Good lists still need people who care.
- **Paying ten authors means ten checkouts.** That is the price of having no company in the middle. Authors can share a host, and a host can remember a reader's card for all of them. One wallet for everybody needs a company that may hold other people's money.
- **Stolen stories, illegal stories, age checks.** The author's host answers, as for any website. Every app can report a story, and every list says who runs it. Laws about age checks differ by country, and the standard only carries the rating.
- **The apps speak English only.** Stories in any language open today. The buttons around them don't change yet.
- **Trust in the project itself.** A standard that many people build on shouldn't hang on one person or one web address. Before a real 1.0 it needs a lasting name, a domain of its own, and a written way to decide on changes. Those are open.

## The strongest next step

**The WordPress plugin, where people look for plugins.** Many authors already have a site there. [The plugin](wordpress.md) turns it into a novel every app can follow, and that can bring more stories than any new app. It works, but people have to know about it: it isn't listed on wordpress.org yet, because the name has to be decided first.
