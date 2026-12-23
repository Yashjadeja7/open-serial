'use strict';
// Where does a paragraph comment belong after the author edited the chapter? (spec/4-community.md 2.4.2)
//
// The comment remembers its paragraph's number and `quote`, the first 200 characters of its text.
// paragraphs: the plain text of each paragraph now (number 1 first). Answers a number, or null when the
// paragraph is gone: then the comment is shown at the end of the chapter.
const QUOTE_LENGTH = 200;
const ALIKE = 0.6; // how much of the words must be the same: a fixed typo passes, another paragraph doesn't

const tidy = (s) => s.replace(/\s+/g, ' ').trim();
const quoteOf = (paragraph) => [...tidy(paragraph)].slice(0, QUOTE_LENGTH).join('');
const words = (s) => tidy(s).toLowerCase().split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);

function alike(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return a === b ? 1 : 0;
  const left = new Map();
  for (const w of y) left.set(w, (left.get(w) || 0) + 1);
  let same = 0;
  for (const w of x) if (left.get(w)) { same++; left.set(w, left.get(w) - 1); }
  return (2 * same) / (x.length + y.length);
}

function findParagraph(paragraphs, { paragraph, quote } = {}) {
  if (!quote) return null; // only the number, and numbers shift
  const now = paragraphs.map(quoteOf);
  const near = (i) => Math.abs(i + 1 - (paragraph || 1));
  let best = null;
  now.forEach((text, i) => {
    const score = text === quote ? 2 : alike(quote, text);
    if (score < ALIKE) return;
    if (!best || score > best.score || (score === best.score && near(i) < near(best.i))) best = { i, score };
  });
  return best ? best.i + 1 : null;
}

module.exports = { findParagraph, quoteOf, QUOTE_LENGTH };
