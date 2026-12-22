# 7. Identity, privacy and rights

Pen names and anonymity, what can reveal who you are, copyright and licensing, proving authorship, complaints, and piracy. Some of this is rules; much of it is honest guidance, because the law and the real world decide parts of it.

---

## 1. Who knows what

| Who | Knows | Doesn't know |
|---|---|---|
| **Readers** | The author's pen name, profile and novels; that the same person controls them (verification, [core 8.2](1-core.md#8-author-profiles-one-author-many-books)) | The author's legal name, unless the author shares it |
| **The author's host and payment service** | Who receives the money (payment services are legally required to know) | What readers do in their apps |
| **The domain registrar** | Who owns the domain, unless the author uses registration privacy | Anything about readers |
| **A reader's account provider** | What that reader follows and reads (private, [readers §9](3-readers.md#9-privacy)) | Who other readers are |
| **Reader apps** | What the reader does in that app | Nothing is sent to others without permission ([readers 9.3](3-readers.md#9-privacy)) |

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
| **Picture metadata** (camera, date, **GPS location**) | Author tools MUST remove metadata from pictures they publish (covers, avatars, chapter pictures, including pictures in locked chapters, which reach every paying reader) |
| Profile fields (`location`, links to personal accounts) | All optional. Leave them out. |
| The payment account | Readers never see it. Hosts MUST NOT reveal who receives payments. |
| Writing style, posting habits | Beyond any file format. Worth knowing. |

- **2.6 Anonymous earnings.** An author can earn without readers knowing who they are: the host pays them, and only the host and payment service know their identity. Fully anonymous earning isn't possible through regulated payment services, which must identify who they pay. That's the law, not a limit of this format.
- **2.7 Retiring a pen name.** Stop publishing, set `gone` on the novels ([core 13.3](1-core.md#133-taking-down)), or move the profile with `moved_to`. Signatures made earlier stay valid, so old copies stay checkable.
- **2.8 Planning ahead.** A signing key is the author's continuing identity. Authors SHOULD keep a backup of it somewhere a trusted person can reach, and SHOULD choose a license (§4.2) that says what may happen to their stories later. Otherwise nobody can publish signed updates or permanent copies on their behalf.

---

## 3. Reader privacy (summary)

Reader privacy rules live with the features they protect:

- The Library is private, and not used for advertising ([readers §9](3-readers.md#9-privacy)).
- No reading data goes to third parties without permission ([readers 9.3](3-readers.md#9-privacy)).
- Pictures only come from the author's own host, so no tracking pictures ([text 5.3](2-text.md#5-pictures)).
- Personal links stay secret and are never shared ([monetization §6](5-monetization.md#6-private-copies), [readers 10.1.2](3-readers.md#101-share-links)).
- Popularity numbers are totals only, never below 10 readers, with an opt-out ([community 4.2](4-community.md#42-provider-totals)).
- Library sync of personal links needs its own permission and is encrypted when stored ([readers 7.3](3-readers.md#7-library-sync)).

---

## 4. Copyright and licensing

- **4.1 Authors keep their copyright.** Nothing in Open Serial transfers rights. Hosts, apps and mirrors only do what is needed to store and show the work, and what the author's license allows.
- **4.2 Saying what readers may do.** `rights` says it in the author's words. The optional `license` says it in a form apps understand:

  ```json
  "rights": "© 2026 Tamsin Vale. Licensed CC BY 4.0.",
  "license": { "id": "CC-BY-4.0" },
  "rights_contact": "https://tamsinvale.example/rights"
  ```

  `license.id` is `all-rights-reserved`, a standard license identifier (for example `CC-BY-4.0`, `CC-BY-NC-4.0`, `CC-BY-SA-4.0`, `CC-BY-NC-ND-4.0`, `CC0-1.0`), or `custom` with a `url` to the terms. Apps SHOULD show a plain summary ("You may share this with credit, but not sell it"). Apps that don't recognise an id show `rights` instead.
- **4.3 Permanent copies are a separate permission.** `copies.allowed` ([permanence 5.1](6-permanence.md#51-permission-and-places)) permits exact copies of the public files. The license governs everything else, such as translations, adaptations and selling.
- **4.4 Proving authorship.** Open Serial gives an author three kinds of evidence:
  - signatures by a pinned key ([permanence §4](6-permanence.md#4-signatures-and-key-pinning));
  - first release dates, kept by apps, mirrors and archives;
  - the chain of edit fingerprints ([permanence §6](6-permanence.md#6-edit-history)).

  None of these is a legal ruling, but together they are strong evidence. For an independent "this text existed on this date" proof, authors can use a public timestamping service as an [extension](README.md#built-to-last-versions-and-extensions).
- **4.5 Copyright complaints.** `rights_contact` (an `https` page or a `mailto:` address, on the novel or the author profile) is where rights holders send complaints or permission requests.
  - Hosts follow the law where they operate (for example notice-and-takedown).
  - Apps and directories MAY hide a novel after a complaint they find valid. They SHOULD tell readers why, and SHOULD let the author respond.
  - This spec doesn't judge disputes: courts and hosts do.
- **4.6 Stolen novels posing as originals.** If someone republishes a novel as their own, the original author usually has the earlier signed version and the earlier release dates. Directories SHOULD prefer the earliest signed version when they find the same text twice, and MAY detect copies by comparing text fingerprints.
- **4.7 Fan fiction and other derived works** SHOULD credit the original with `related` and `"rel": "based-on"`, and are only allowed where the original's license or its author permits.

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
