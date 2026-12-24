# 7. Names, rights and AI

A companion to the standard: a few fields that say what an author allows, and rules for tools and services that deal with pen names, licenses and copied stories. The guide for authors, with forms, costs and letters, is [Copyright and your seal](../docs/copyright.md). *(General information, not legal advice.)*

## 1. Who knows what

| Who | Knows | Doesn't know |
|---|---|---|
| **Readers** | The author's pen name, profile and novels | The author's legal name |
| **The author's host** | Who receives the money, and **which files are fetched**. A personal link ties that to one buyer. | What a reader does in their app |
| **The payment service** | Who pays and who is paid (the law wants that) | What anyone reads |
| **A reader's account provider** | What that reader follows and reads | Who other readers are |
| **Reader apps** | What the reader does in that app | Nothing leaves without permission ([readers 9.3](3-readers.md#9-privacy)) |

- **1.1 Hosts forget quickly.** A host MUST NOT use its logs to build a picture of what one person reads, and SHOULD delete or shorten network addresses in them within 30 days. Tracing a leaked chapter is the one exception ([monetization 9.2](5-monetization.md#9-leaks-and-tracing)).

---

## 2. Pen names and anonymity

- **2.1** An author profile is a pen name. Nothing in Open Serial asks for a legal name, a face or a government ID.
- **2.3 "Verified" means the same person controls both** the novel and the profile ([core 8.2](1-core.md#8-author-profiles-one-author-many-books)). Apps MUST NOT describe it as a real-world identity.
- **2.4** Someone with several pen names that shouldn't be linked needs a separate profile, seal and, ideally, host for each. A shared key, domain or payment account connects them. Tools SHOULD say so.
- **2.5 Things that give an author away.** Tools MUST remove the hidden data in pictures they publish (camera, date, **GPS location**), also in pictures of locked chapters ([text 5.8](2-text.md#5-pictures) says how). They SHOULD offer release times in UTC, because `+05:30` says where someone lives, and SHOULD warn about domain ownership records and links to personal accounts. Hosts MUST NOT reveal who receives payments.
- **2.6** An author can earn without readers knowing who they are, but not without the payment service knowing. That's the law, not a limit of this format.
- **2.9** A service that publishes for authors ([publishing](9-publishing.md)) MUST NOT show an author's email address, or that two accounts belong together, to readers or in answers to reports, except where the law demands it.

---

## 4. Copyright and licensing

| | What it is | Where it comes from | What it can't do |
|---|---|---|---|
| **Copyright** | You own the words you wrote | The law, by itself, in most countries | It doesn't act by itself: you have to complain. |
| **License** (`license`, `rights`) | What you allow others to do | You choose it in your writing tool | It stops nobody. It tells honest people the rules. |
| **Seal** ([permanence](6-permanence.md)) | A stamp on your files that apps can check | Your writing tool makes it | It doesn't show who wrote the story. A thief can seal a copy too. |

```json
"rights": "© 2026 Tamsin Vale. Licensed CC BY 4.0.",
"license": { "id": "CC-BY-4.0" },
"rights_contact": "https://tamsinvale.example/rights"
```

- **4.1** Authors keep their copyright. Nothing in Open Serial transfers, grants or registers rights.
- **4.2** `rights` says in the author's words what readers may do. `license.id` says it for apps: `all-rights-reserved`, a standard identifier ([SPDX](https://spdx.org/licenses/): `CC-BY-4.0`, `CC-BY-NC-4.0`, `CC0-1.0`…), or `custom` with a `url`. Apps SHOULD show a plain summary ("You may share this with credit, but not sell it"), and `rights` for an id they don't know.
- **4.2.1 No license means "ask first".** If both are missing, apps MUST NOT suggest that anything is allowed.
- **4.2.2** Whoever got a copy under a Creative Commons license may go on using it that way for good. Tools MUST say this before an author picks one.
- **4.3** `copies.allowed` ([permanence 5.1](6-permanence.md#51-permission-and-places)) is a separate permission for exact copies.
- **4.4 Who was first?** Seals, release dates and edit histories are all made by the author's own tool. A thief's tool can make them too, with any date. Only a date that **somebody else** kept says something: a list that wrote down when it first saw the novel ([discovery 10.3.4](8-discovery.md#103-one-place-per-novel)), an email to an editor, a copyright register. Even then, only a court decides.
- **4.5** `rights_contact` (an `https` page or `mailto:`, on the novel or the profile) is where rights holders write. It's public: tools MUST say so, and SHOULD advise pen names against a personal address. If the file itself is the stolen copy, it reaches the thief. So apps that show it SHOULD also show how to report the story to them, or to the list they found it in.
- **4.6 The same text twice.** Lists and hosts MUST NOT decide by the dates in the files. They compare when **they** first saw each one, and let a **person** decide. Until then the later one waits ([discovery 10.3](8-discovery.md#103-one-place-per-novel)).
- **4.6.1 A changed seal means "needs a look".** If a listed novel suddenly has another seal that the old one didn't approve ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)), the service asks a person. It neither drops the novel nor accepts the new seal silently. *Why:* it's either an author who lost their key or a thief, and a program can't tell which.
- **4.7** Fan fiction and other derived works SHOULD name the original with `related` and `"rel": "based-on"`, and need its author's permission.

---

## 5. No copy protection

Apps MUST NOT stop readers from using screen readers, read-aloud, text size or offline reading for chapters they have access to. Open Serial has no DRM, on purpose: it mostly punishes readers who paid, and readers with disabilities, while pirates remove it anyway. What it has instead: early access, tracing marks and links that can be revoked ([monetization §9](5-monetization.md#9-leaks-and-tracing)).

---

## 6. AI: what the author allows, and how it was made

```json
"ai": { "training": false, "answers": false, "translate": true, "summarize": false },
"made": { "text": "human", "cover": "ai-assisted", "note": "Written by hand. The cover began as an AI sketch." }
```

| `ai` | The question to the author |
|---|---|
| `training` | May someone teach an AI model with your text? |
| `answers` | May an AI product use your text to answer other people's questions? |
| `translate` | May a reading app translate it for its reader? |
| `summarize` | May a reading app sum it up for its reader ("What happened so far?")? |

- **6.1.1** Each is `true`, `false` or missing. **Missing means "the author hasn't said". Nobody may read it as yes.**
- **6.1.2** Services that read novels MUST respect a `false`. Reading apps MUST NOT offer a `translate` or `summarize` that sends the text to an AI service when the author said no.
- **6.1.3 Never covered:** screen readers, read-aloud, large text, looking up a word, and anything else a person needs to read at all.
- **6.1.5** It's a wish, and doesn't take back what a license already gave away. Tools SHOULD point that out when an author chooses both.
- **6.1.6** Programs that collect the web read `robots.txt`, not novel files. Tools SHOULD write the same wish there too, where they can. (Being found in search is a separate matter: [discovery 10.4](8-discovery.md#104-authors-who-dont-want-to-be-listed).)
- **6.2.1** In `made`, `text`, `cover` and `translation` each say `human`, `ai-assisted` (people made it, with help from AI in the wording or the picture) or `ai` (mostly made by AI). Checking the spelling isn't "assisted".
- **6.2.2** It's the author's word. Apps show it as **"The author says: written by a person"**, never as checked or as proof, and MUST NOT fill it in from a detector. *Why:* AI detectors are often wrong, and a wrong label can ruin an honest writer.

**Honest limit:** this blocks nobody. It makes the author's wish clear where honest companies look, so nobody can say later that they didn't know.

---

## 7. When somebody copies a story

Open Serial can't take a page down: it's a set of rules for files, not an office. But every copy sits somewhere, and somebody runs that place. An author contacts, in this order: whoever runs the list or site, the company that hosts it, the search engines, a lawyer. [The guide](../docs/copyright.md#someone-copied-my-story) goes through it step by step. What software has to do:

- **7.1** Lists, directories, hosts and services that show other people's stories MUST have a way to report one: no account needed, with a reason, and it reaches a person.
- **7.2** They SHOULD name a contact address, and say what happens next and how long it takes.
- **7.3** The person whose story is reported gets to answer, except where the law says it must go at once.
- **7.4** Writing tools SHOULD offer "Someone copied my story": the steps, and a letter with the title, the address and the dates filled in. A tool MUST NOT send such letters by itself. *Why:* a false notice can cost its sender money, so a person has to stand behind it.
- **7.5** A notice usually needs a real name, and often reaches the copier. Tools MUST warn authors with a pen name before they send one.
