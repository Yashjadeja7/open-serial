# 7. Identity, privacy and rights

Pen names and anonymity (§2), copyright and licenses (§4), piracy (§5), AI (§6), and what to do when somebody copies a story (§7). Some of this is rules; much of it is honest guidance, because the law and the real world decide parts of it.

---

## 1. Who knows what

| Who | Knows | Doesn't know |
|---|---|---|
| **Readers** | The author's pen name, profile and novels; that the same person controls them (verification, [core 8.2](1-core.md#8-author-profiles-one-author-many-books)) | The author's legal name, unless the author shares it |
| **The author's host** | Who receives the money. **Which files are fetched and when**: its logs show that some device opened chapter 12 at 21:04. A personal link ties that to one buyer. | Whether anyone read it, how far they got, or anything else they do in their app, unless they agree to [share it](4-community.md#6-reading-signals-from-apps-to-the-author) |
| **The payment service** | Who pays and who receives the money (it's legally required to know) | What anyone reads |
| **The domain registrar** | Who owns the domain, unless the author uses registration privacy | Anything about readers |
| **A reader's account provider** | What that reader follows and reads (private, [readers §9](3-readers.md#9-privacy)) | Who other readers are |
| **Reader apps** | What the reader does in that app | Nothing is sent to others without permission ([readers 9.3](3-readers.md#9-privacy)) |

- **1.1 Hosts forget quickly.** A host MUST NOT use its logs to build a picture of what one person reads, and SHOULD delete or shorten network addresses in them within 30 days. Tracing a leaked chapter (§5.2) is the one exception ([community 7.1.7](4-community.md#71-rules)).
  *Why:* the table should be true, and "who read what" is nobody's business.

---

## 2. Pen names and anonymity

- **2.1** An author profile is a **pen name**. Nothing in Open Serial ever asks for a legal name, a face or a government ID.
- **2.2** An author's identity in Open Serial is their **signing key**, not their legal identity. Pinned keys ([permanence 4.2](6-permanence.md#4-signatures-and-key-pinning)) let readers trust "this is the same author as before" without knowing who that is.
- **2.3 Verified means "same person controls both", never "this is their real name".** Apps MUST NOT describe verification as proof of a real-world identity.
- **2.4 Keeping pen names apart.** Someone who writes under several pen names and doesn't want them linked SHOULD use a separate profile, a separate signing key and, ideally, a separate host for each. A shared key, domain, payment account or profile link connects them.
- **2.5 Things that can reveal an author.** Author tools SHOULD warn about these, and handle them where they can:

| Can reveal | What to do |
|---|---|
| Domain ownership records | Use the registrar's privacy option, or a host's address instead of your own domain |
| **Time zone** in release times (`+05:30`) | Release times MAY be written in UTC (`…Z`). Author tools SHOULD offer "hide my time zone". |
| **Picture metadata** (camera, date, **GPS location**) | Author tools MUST remove metadata from pictures they publish (covers, avatars, chapter pictures, including pictures in locked chapters, which reach every paying reader). Turn the photo upright first, and take care with AVIF: [text 5.8](2-text.md#5-pictures). |
| Profile fields (`location`, links to personal accounts) | All optional. Leave them out. |
| The payment account | Readers never see it. Hosts MUST NOT reveal who receives payments. |
| Writing style, posting habits | Beyond any file format. Worth knowing. |

- **2.6 Anonymous earnings.** An author can earn without readers knowing who they are: the host pays them, and only the host and payment service know their identity. Fully anonymous earning isn't possible through regulated payment services, which must identify who they pay. That's the law, not a limit of this format.
- **2.7 Retiring a pen name.** Stop publishing, set `gone` on the novels ([core 13.3](1-core.md#133-taking-down)), or move the profile with `moved_to`. Signatures made earlier stay valid, so old copies stay checkable.
- **2.8 Planning ahead.** A signing key is the author's continuing identity. Authors SHOULD keep a backup of it somewhere a trusted person can reach (or make a [recovery seal](6-permanence.md#4-signatures-and-key-pinning)), and SHOULD choose a license (§4.2) that says what may happen to their stories later. Otherwise nobody can publish signed updates or permanent copies on their behalf.
- **2.9 A service for pen names.** An account service that publishes for authors ([publishing](9-publishing.md)) may know their email address. It MUST NOT show it, or any link between two accounts, to readers or in answers to reports, except where the law demands it.

---

## 3. Reader privacy (summary)

Reader privacy rules live with the features they protect:

- The Library is private, and not used for advertising ([readers §9](3-readers.md#9-privacy)).
- No reading data goes to third parties without permission ([readers 9.3](3-readers.md#9-privacy)).
- Pictures only come from the author's own host, so no tracking pictures ([text 5.3](2-text.md#5-pictures)).
- Personal links stay secret and are never shared ([monetization §6](5-monetization.md#6-private-copies), [readers 10.1.2](3-readers.md#101-share-links)).
- Popularity numbers are totals only, never below 10 readers, with an opt-out ([community 4.2](4-community.md#42-provider-totals)).
- Authors learn how reading goes only from readers who said yes, and only as totals ([community §6](4-community.md#6-reading-signals-from-apps-to-the-author)).
- Library sync of personal links needs its own permission and is encrypted when stored ([readers 7.3](3-readers.md#7-library-sync)).

---

## 4. Copyright and licensing

**In short:** your story is yours from the moment you write it down. The license field tells honest people what they may do with it. The seal shows that a file is unchanged and comes from the same person as before. When somebody copies your story, §7 says who to contact, and in which order. *(This is general information, not legal advice. Rules differ between countries.)*

| | What it is | Where it comes from | What it can't do |
|---|---|---|---|
| **Copyright** | You own the words you wrote | The law, by itself, in most countries. No registration, no ©. | It doesn't act by itself: you have to complain. |
| **License** (`license`, `rights`) | What you allow others to do | You choose it in your writing tool | It stops nobody. It tells honest people the rules. |
| **Seal** (signature) | A stamp on your files that apps can check | Your writing tool makes it. No office gave it to you. | It doesn't show who wrote the story. A thief can seal a copy too. |

- **4.1 Authors keep their copyright.** Nothing in Open Serial transfers rights, and nothing in it grants or registers them. Hosts, apps and mirrors only do what is needed to store and show the work, and what the author's license allows.
- **4.2 Saying what readers may do.** `rights` says it in the author's words. The optional `license` says it in a form apps understand:

  ```json
  "rights": "© 2026 Tamsin Vale. Licensed CC BY 4.0.",
  "license": { "id": "CC-BY-4.0" },
  "rights_contact": "https://tamsinvale.example/rights"
  ```

  `license.id` is `all-rights-reserved`, a standard license identifier (for example `CC-BY-4.0`, `CC-BY-NC-4.0`, `CC-BY-SA-4.0`, `CC-BY-NC-ND-4.0`, `CC0-1.0`), or `custom` with a `url` to the terms. Apps SHOULD show a plain summary ("You may share this with credit, but not sell it"). Apps that don't recognise an id show `rights` instead.
- **4.2.1 No license means "ask first".** If both `license` and `rights` are missing, apps MUST NOT suggest that anything is allowed.
- **4.2.2 Some licenses are for good.** Whoever got a copy under a Creative Commons license may go on using it that way, even if the author changes the field later. Tools MUST say this before an author picks one, in words like "You can't take this back for copies that are already out there."
- **4.3 Permanent copies are a separate permission.** `copies.allowed` ([permanence 5.1](6-permanence.md#51-permission-and-places)) permits exact copies of the public files. The license governs everything else, such as translations, adaptations and selling.
- **4.4 What shows who was first?** Open Serial leaves three traces: seals ([permanence §4](6-permanence.md#4-signatures-and-key-pinning)), release dates, and the chain of edit fingerprints ([permanence §6](6-permanence.md#6-edit-history)). **All three are made by the author's own tool**, and a thief's tool can make them too, with any date. They become good evidence only together with a date that **someone else** kept:
  - an app, archive or directory that wrote down itself when it first saw the text (`first_seen`, [discovery 10.3.4](8-discovery.md#103-one-place-per-novel));
  - a dated receipt (4.8);
  - an email with the chapter to an editor or a friend, or an entry in a copyright register.

  Old drafts help as well: a thief has only the finished text. None of this is a ruling. Only a court can decide who wrote something.
- **4.5 Copyright complaints.** `rights_contact` (an `https` page or a `mailto:` address, on the novel or the author profile) is where rights holders send complaints or permission requests.
  - It's **public**. Tools MUST say so, and SHOULD advise authors with a pen name not to use a personal address.
  - It reaches whoever published *this* file. If the file itself is the stolen copy, it reaches the thief. So apps that show it SHOULD also show how to report the story to them, or to the list they found it in.
  - Hosts follow the law where they operate (for example notice-and-takedown).
  - Apps and directories MAY hide a novel after a complaint they find valid. They SHOULD tell readers why, and SHOULD let the author respond.
  - This spec doesn't judge disputes: courts and hosts do.
- **4.6 Stolen novels posing as originals.** When the same text turns up twice, directories and hosts MUST NOT decide by the earlier `published`, `signed` or `created` date in the files, because anyone can type any date. They SHOULD compare the dates **they recorded themselves** (when they first saw each one), look at dated receipts, and let a **person** decide. Until then the later arrival waits ([discovery 10.3](8-discovery.md#103-one-place-per-novel)).
- **4.6.1 A changed seal means "needs a look".** If a listed novel suddenly has another seal, and the old seal or a recovery seal didn't sign the new one ([permanence 4.3](6-permanence.md#4-signatures-and-key-pinning)), a service holds it back and asks a person to look, with what was listed and what is there now side by side. It MUST NOT drop the novel silently, and MUST NOT accept the new seal silently.
  *Why:* it's either an author who lost their key, or a thief. A program can't tell which, and both are bad to get wrong.
- **4.7 Fan fiction and other derived works** SHOULD credit the original with `related` and `"rel": "based-on"`, and are only allowed where the original's license or its author permits.
- **4.8 Dated receipts.** An outside service can confirm "this exact file existed on this day". It gets only the fingerprint, never the text. The receipts go in `proof`, on an entry or on the whole novel:

  ```json
  "proof": [ { "type": "rfc3161", "of": "sha256-RZ2d0C98lv+bTn/ibTtl9i+dRedvB31sO0ew58vMM3Y=",
               "url": "https://stamps.example/receipts/8c1f.tsr", "by": "Example Timestamp Service", "at": "2026-11-16T08:55:00+05:30" } ]
  ```

  `type` is `rfc3161` (a signed time stamp), `opentimestamps`, or another word. `of` is the fingerprint of the file it's about: for an entry its text, now or before the last edit (`content_hash` or `revision.previous_hash`). `url` is the receipt itself. `by` and `at` are for people; the receipt is what counts.
  - Tools MUST NOT send the text itself to such a service.
  - Tools SHOULD get the receipt **before** the chapter comes out. Afterwards, a thief could have one from the same day.
  - Apps say "This text existed on 16 November 2026, says Example Timestamp Service". They MUST NOT say it shows who wrote it.

---

## 5. Piracy

### 5.1 The model

Piracy can't be fully stopped, and pretending otherwise hurts honest readers. Open Serial's approach ([monetization §9](5-monetization.md#9-leaks-and-tracing)):

1. **Old chapters spread freely.** That's marketing, and it costs the author nothing.
2. **Money comes from early access**, delivered only through personal links after payment.
3. **Leaks can be traced** to a personal link (§5.2) and **revoked** (§5.3).

### 5.2 Tracing marks

A host can make each reader's copy of a locked chapter very slightly different, invisible in normal reading, so a leaked copy reveals which personal link it came from. The reference implementation is [`tools/lib/tracing.js`](../tools/lib/tracing.js) (tests in `tests/tracing.test.js`):

- It changes only **typographic choices** that don't change meaning: straight or curly apostrophes, `...` or `…`, and author-approved word pairs (like `toward`/`towards`).
- Which choice is made at each spot comes from the host's **secret** plus the reader's personal-link secret, so nobody else can predict or forge it.
- Given a leaked text, even a partial excerpt, it ranks the personal links by how well they match, with a measure of confidence.
- Formatting, scenes and picture lines are untouched, and the text still reads the same.

**How much text it needs:** each mark carries one bit, so a confident answer needs a dozen or more marks in the leaked text. A typical 2,000-word chapter has several dozen (dialogue helps), so even a third of it is usually enough; very short chapters or tiny excerpts are reported as "can't tell" rather than risk a wrong accusation. Author-approved word pairs add more marks.

**Honest limits:** someone who retypes everything, or runs the text through a tool that normalises every apostrophe, ellipsis and word choice, removes the marks. Two leakers who combine their copies blur them. Tracing deters casual leaking; it isn't proof against a determined attacker.

### 5.3 When a leak is found

1. Identify the personal link with the tracing tool.
2. **Revoke** it: the host answers `401`, `403` or `410` ([monetization 9.1](5-monetization.md#9-leaks-and-tracing)).
3. A reader whose link was stolen (not leaked on purpose) can **restore** access with a new link ([monetization 7.6](5-monetization.md#7-the-connect-flow)).
4. Further steps (warnings, refunds, legal action) are the host's and author's choice.

### 5.4 No DRM

Open Serial deliberately has **no copy-prevention technology** (DRM). Apps MUST NOT add restrictions that stop readers from using screen readers, read-aloud, text size or offline reading for chapters they have access to.

*Why:* DRM mostly punishes paying readers and readers with disabilities, while pirates remove it anyway. Early access, tracing and revocation protect income without taking anything away from honest readers.

---

## 6. AI: what the author allows, and how it was made

### 6.1 `ai`: what AI systems may do with the text

```json
"ai": { "training": false, "answers": false, "search": true, "translate": true, "summarize": false }
```

| Name | The question to the author | Matches, in the IETF's draft on AI preferences |
|---|---|---|
| `training` | May someone teach an AI model with your text? | `train-ai` |
| `answers` | May an AI product use your text to answer other people's questions? | `ai-use` |
| `search` | May search engines and directories find your story and show a short extract? | `search` |
| `translate` | May a reading app translate it for its reader? | |
| `summarize` | May a reading app sum it up for its reader ("What happened so far?")? | |

- **6.1.1** Every name is optional: `true`, `false`, or missing. **Missing means "the author hasn't said". Nobody may read it as yes.** Unknown names are ignored.
- **6.1.2** Services that read novels MUST respect a `false`. Reading apps MUST NOT offer a `translate` or `summarize` that sends the text to an AI service when the author said no.
- **6.1.3 Never covered:** screen readers, read-aloud, large text, and anything else a person needs to read at all. Apps MUST NOT take these away because of `ai`. Nor does it cover a reader who looks up a word.
- **6.1.4** The field belongs to the whole novel, and to every text of it, also in private copies.
- **6.1.5** It states a wish, and doesn't take back what a license already allowed: a text under CC0 or CC BY has been given away on those terms. Tools SHOULD point this out when an author chooses both.
- **6.1.6** Programs that collect the web read `robots.txt`, not novel files. So tools SHOULD write the same wish there too, at an address of the author's own.

**Honest limit:** this blocks nobody. It makes the author's wish clear, in a place where honest companies look, so nobody can say later that they didn't know. The IETF's names were still a draft in December 2026. If other names win, a later 1.x version adds them, and these keep working.

### 6.2 `made`: how the story was made

```json
"made": { "text": "human", "cover": "ai-assisted", "note": "Written by hand. The cover began as an AI sketch." }
```

- **6.2.1** `text`, `cover` and `translation` each say `human` (made by people), `ai-assisted` (made by people, with help from AI in the wording or the picture) or `ai` (mostly made by AI). Checking the spelling isn't "assisted". `note` says more, in the author's own words.
- **6.2.2** It's the author's word. Apps show it as **"The author says: written by a person"**. They MUST NOT show it as checked, as a badge of quality, or as proof.
- **6.2.3** Missing means "the author hasn't said". Apps MUST NOT fill it in from a detector.
  *Why:* AI detectors are often wrong, and a wrong label can ruin an honest writer.

---

## 7. When somebody copies a story

Nobody watches the internet for an author. Open Serial can't take a page down: it's a set of rules for files, not an office. But every copy sits somewhere, and somebody runs that place. **Contact them in this order:**

| | Who | What they can do |
|---|---|---|
| 1 | **The person who runs the list or site** where the copy is: a club, a directory, a small website | Take it off, often the same day |
| 2 | **The company that hosts that site**, or the platform's own copyright form | Take the page down. Many have to answer a proper copyright notice by law. |
| 3 | **The search engine** | Take the page out of search. The copy is still there, but hardly anyone finds it. |
| 4 | **A lawyer or a court** | Decide who wrote it, and make someone pay. Nobody else can. |

Before writing to anyone: check that the license or `copies.allowed` doesn't permit it, and save dated pictures of every page.

The full guide for authors, with forms, deadlines, costs and a letter to fill in, is [Copyright and your seal](../docs/copyright.md#someone-copied-my-story).

What the software does to help:

- **7.1** Lists, directories, hosts and services that show other people's stories MUST have a way to report one: no account needed, with a reason, and it reaches a person ([discovery 10.3](8-discovery.md#103-one-place-per-novel), [publishing §7](9-publishing.md#7-when-something-is-wrong-with-a-story)).
- **7.2** They SHOULD name a contact address, and say what happens next and how long it takes.
- **7.3** The person whose story is reported gets to answer, except where the law says it must go at once.
- **7.4** Writing tools SHOULD offer "Someone copied my story": the steps above, and a letter with the title, the address and the dates already filled in. The author signs and sends it. A tool MUST NOT send such letters by itself.
  *Why:* a false copyright notice can cost its sender money. A person has to stand behind it.
- **7.5** A notice usually needs a real name and address, and often reaches the copier. Tools MUST warn authors with a pen name before they send one, and suggest that an agent, a lawyer or a friend signs it.
