# Contributing to Open Serial

Thank you for helping. Open Serial is meant to belong to the whole web-novel community: authors, readers, app makers and hosts.

## Ways to help

- **Build something** on the standard (a reader app, an author tool, a host, a directory) and tell us where the spec was unclear. That is the most valuable contribution of all.
- **Report a problem** in the spec: something ambiguous, contradictory, unsafe, or missing for a real situation. Please open an issue and describe the situation in plain words.
- **Propose a change** with an issue first, then a pull request.
- **Translate** the guides or the website.

## How the spec changes, and who decides

- **Today** the project owner decides, after talking in the open: every change starts as an issue that says what goes wrong today. Two weeks for objections, then a decision with its reason written down.
- **After 1.0 is final**, the five parts of [the standard](spec/README.md#the-documents) only get additions ([versions](spec/README.md#versions-and-extensions)). A new field needs two programs by different people that already use it with each other. Until then it lives in [drafts](spec/drafts.md) or in an extension.
- **As soon as two apps or services by other people follow the standard**, their makers decide together with the owner. If the project is ever abandoned, anyone may carry it on: the licenses allow it.
- **Patents:** whoever contributes gives everyone the right to implement their contribution for free, for good. Please don't propose something you know somebody holds a patent on.

## Every change needs

1. **Plain words**, and a reason ("Why: …"). Explain technical terms, or add them to [terms](spec/terms.md).
2. **A test**, in the [schemas](schema/), the [reference tools](tools/) or the [test cases for any language](tests/vectors/), and a row in the [edge cases](tests/edge-cases.md).
3. **Something to take away.** Ask which existing rule the new one replaces. A standard that only grows stops being read.
4. **Examples that stay valid:** `node tools/validate.js examples` reports no errors.
5. **Neutral wording.** The standard doesn't favour any company, app or platform.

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
