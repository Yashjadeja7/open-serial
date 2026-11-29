# Contributing to Open Serial

Thank you for helping. Open Serial is meant to belong to the whole web-novel community: authors, readers, app makers and hosts.

## Ways to help

- **Build something** on the standard (a reader app, an author tool, a host, a directory) and tell us where the spec was unclear. That is the most valuable contribution of all.
- **Report a problem** in the spec: something ambiguous, contradictory, unsafe, or missing for a real situation. Please open an issue and describe the situation in plain words.
- **Propose a change** with an issue first, then a pull request.
- **Translate** the guides or the website.

## How the spec changes

The spec follows its own [versioning rules](spec/README.md#built-to-last-versions-and-extensions):

- Within 1.x, changes may only **add** things (new optional fields, new values in open lists). Nothing may break files or apps that follow 1.0.
- New features that aren't ready for everyone can start life as an **extension** (named by a web address), outside the spec.
- Every rule needs a reason, written in plain words ("Why: …").

## Every change needs

1. **Plain words.** Write for authors and readers, not only programmers. Explain any technical term, or add it to [terms](spec/terms.md).
2. **A test.** New rules go into the [schemas](schema/), the [reference tools](tools/) and the [tests](tests/). If a rule can only be tested in a running app, mark its row "Spec only" in the [edge cases](spec/edge-cases.md).
3. **An edge-case row** in [`spec/edge-cases.md`](spec/edge-cases.md): the situation, what should happen, the rule, and the test.
4. **Examples kept valid:** `node tools/validate.js examples` must report no errors.
5. **Neutral wording.** The standard doesn't name or favour any company, app or platform. Open standards (like OpenID Connect) may be named.

## Running the tests

```
npm install
npm test                          # the spec: schemas, text rules, rules, signatures, money, metrics
node tools/validate.js examples   # the example files
```

End-to-end tests between the reader and author apps live in [`interop/`](interop/README.md).

## Licenses

By contributing you agree that your contribution is shared under the project's licenses: [CC BY 4.0](LICENSE-SPEC) for the spec and docs, [Apache 2.0](LICENSE) for code. See [LICENSING.md](LICENSING.md).

## Be kind

Disagree about ideas, never about people. This project comes from a love of stories; let's keep it a friendly place.
