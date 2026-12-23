# What you can learn about your readers

You want to know whether anyone reads you, where people stop, and whether an ad was worth the money. Readers want to read without being watched. This page says how both can be true, and what works today.

## Who counts what

| Kind of number | Who counts it | Does the reader have to agree? |
|---|---|---|
| **Opens**: how often a chapter, your novel's page or an unlock page was opened | The website your story is on | No. It counts chapters, not people |
| **Sales, refunds and comments** | The website your story is on | No. They happen there anyway |
| **Readers**: how many people started, finished or came back | The reading app, and only after the reader said yes | **Yes** |
| **Followers across apps** | The account services readers use | Readers can turn it off |

The four are never added together, because the same person can be in all of them.

## Questions you can answer

| Your question | An answer looks like this | Counted from |
|---|---|---|
| Which chapter loses people? | "Chapter 2 is opened 68 times for every 100 opens of chapter 1" | Opens |
| When should I release? | "Your readers open chapters most between 6:30 and 10:30 in the evening" | Opens |
| Which chapter turns readers into supporters? | "The unlock page for chapter 4 was opened 299 times. About 130 sales began there" | Opens and sales |
| What earns the most? | "Memberships earned ₹6,519.10 of ₹9,248.14 this month, after fees" | Sales |
| Did my ad work? | "The November ad brought 1,690 visits" | Links with a tag |
| What do people react to? | "Paragraph 20 of chapter 1 got 31 comments" | Comments |
| Where exactly do people stop reading? | "More readers leave chapter 1 in its first quarter than anywhere else" | Readers who agreed |
| Do they come back? | "4 in 10 came back the week after chapter 2" | Readers who agreed |

The numbers in this table come from the [example files](../examples/) of the standard, not from a real novel.

### Links with a tag

Add `?from=newsletter` to the address of your novel before you put it in a newsletter, or `?from=november-ad` before you pay for an ad. The visits are counted under that word. A tag names a campaign, never a person: only the words you listed in your novel's file count, and that list is public.

## What works today

| | Today |
|---|---|
| Money, sales and comments, on [an author host](../host/README.md) | Works, in *Readers & money* on the writing desk. Payments are test payments |
| Opens for each chapter, when people read, links with a tag, on an author host or in an author's account | Works, in *Numbers* on the writing desk. <!-- accounts:off -->You need your own author host for now, because no public account service runs yet<!-- accounts:on With an account there is nothing to set up --> |
| Novels on a plain website | Your website's own visitor numbers. The standard adds nothing there, because nobody is counting |
| Reading apps telling you how far readers got | Written down in the standard, [marked as new](../spec/4-community.md#6-reading-signals-from-apps-to-the-author). No app does it yet |

## What is never collected

- **Who read what.** No name, no reader number, no address of their device is kept with any count.
- **Exact counts of small groups.** Under 10 readers you see "fewer than 10", and other reader counts are rounded to the nearest 5. Numbers that could point at a buyer, such as opens of a locked chapter, are rounded the same way and only appear when the week or month is over.
- **What somebody reads elsewhere.** You see your own novels and nothing else.
- **Anything from readers who said no.** The app sends nothing, and it doesn't tell you that they said no. You only see the share of readers who said yes.
- **Drafts, private copies and test readers.**

## How to read the numbers

- **Opens aren't people.** One reader who opens a chapter three times is three opens. An app that saves chapters for offline reading opens them all at once.
- **Small numbers jump around.** With 100 readers, a chapter that 80 in 100 really finish can easily show 72 or 88. Don't rewrite a good chapter because of last week.
- **Numbers say what happened, not why.** Fewer people opened chapter 6. That may be chapter 5, the holidays, or a new season of something on television.
- **Readers who agree to share are probably your keener ones.** So trust a share, like "76 in 100 finish", more than a count.
- **A finished month stays finished.** Its numbers are final 8 days after it ends. A refund counts on the day the money goes back, not in the month of the sale.

## The rules behind this

The exact rules are in [community §6 and §7](../spec/4-community.md#7-author-analytics), and what an author's file of numbers holds is listed [field by field](../schema/analytics.schema.json). Your file belongs to you: it has the same shape at every host, so you can take it along.
