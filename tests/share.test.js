'use strict';
// Sharing novels, chapters and reading lists (spec/3-readers.md, "Sharing").
const test = require('node:test');
const assert = require('node:assert/strict');
const { shareLink, parseShareLink, followLink, parseFollowLink, quoteAllowed } = require('../tools/lib/share');
const { validate } = require('../tools/lib/schemas');
const { readJson } = require('./helpers');

const pub = readJson('the-salt-lantern/novel.json');
const priv = readJson('the-salt-lantern/private/novel.reader-copy.json');

test('share a novel: the public web page', () => {
  assert.equal(shareLink(pub), 'https://saltlantern.example/');
});

test('share a chapter and a paragraph', () => {
  const link = shareLink(pub, { entry: 'second-path', paragraph: 12 });
  assert.equal(link, 'https://saltlantern.example/#entry=second-path&paragraph=12');
  assert.deepEqual(parseShareLink(link), { address: 'https://saltlantern.example/', entry: 'second-path', paragraph: 12 });
});

test('sharing from a private copy never leaks the private address', () => {
  const link = shareLink(priv, { entry: 'drowned-bell' });
  assert.ok(!link.includes('/r/'), link);
  const noPage = { ...priv, page: undefined };
  assert.equal(shareLink(noPage), 'https://saltlantern.example/novel.json');
});

test('a novel without a web page shares its public file', () => {
  assert.equal(shareLink({ ...pub, page: undefined }), 'https://saltlantern.example/novel.json');
});

test('share links ignore odd or unknown fragments', () => {
  assert.deepEqual(parseShareLink('https://saltlantern.example/#about'), { address: 'https://saltlantern.example/', entry: undefined, paragraph: undefined });
  assert.equal(parseShareLink('https://saltlantern.example/#entry=x&paragraph=-3').paragraph, undefined);
  assert.equal(parseShareLink('https://saltlantern.example/#entry=x&paragraph=abc').paragraph, undefined);
});

test('chapter ids with unusual characters survive a round trip', () => {
  const link = shareLink(pub, { entry: 'ch_1.5-final' });
  assert.equal(parseShareLink(link).entry, 'ch_1.5-final');
});

test('Follow links for author pages', () => {
  const link = followLink('https://saltlantern.example/novel.json');
  assert.equal(link, 'web+openserial:https://saltlantern.example/novel.json');
  assert.equal(parseFollowLink(link), 'https://saltlantern.example/novel.json');
  assert.equal(parseFollowLink('web+openserial:' + encodeURIComponent('https://saltlantern.example/')), 'https://saltlantern.example/');
  assert.equal(parseFollowLink('web+openserial:javascript:alert(1)'), null);
  assert.equal(parseFollowLink('https://saltlantern.example/'), null);
});

test('quotes from locked chapters are limited to 300 characters', () => {
  const lockedEntry = { access: 'locked' };
  assert.equal(quoteAllowed('x'.repeat(300), lockedEntry), true);
  assert.equal(quoteAllowed('x'.repeat(301), lockedEntry), false);
  assert.equal(quoteAllowed('x'.repeat(5000), { access: 'free' }), true);
  assert.equal(quoteAllowed('🔔'.repeat(300), lockedEntry), true);
});

test('reading lists: the example is valid; private links and progress are not part of the format', () => {
  const list = readJson('reading-list.json');
  assert.deepEqual(validate(list), []);
  assert.notDeepEqual(validate({ ...list, items: [{ title: 'no address' }] }), []);
  assert.notDeepEqual(validate({ ...list, title: '' }), []);
});
