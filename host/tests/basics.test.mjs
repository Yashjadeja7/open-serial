// Small rules on their own: secrets and PKCE, passwords, recovery codes, money and fees, durations,
// comment text, client info, configuration.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as S from '../lib/secure.mjs';
import * as M from '../lib/money.mjs';
import * as D from '../lib/durations.mjs';
import { checkCommentText, MAX_TEXT } from '../lib/comments.mjs';
import { checkClientInfo, acceptableReturnTo, isPublicAddress } from '../lib/clients.mjs';
import { normalizeConfig, configFromEnv } from '../lib/config.mjs';
import { CLIENT_INFO, CLIENT_ID, tmp, makeSite } from './helpers.mjs';

test('PKCE S256: the RFC 7636 example, and wrong or malformed verifiers fail', () => {
  // RFC 7636 appendix B
  const verifier = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
  assert.equal(S.pkceChallenge(verifier), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.ok(S.verifyPkce(verifier, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'));
  assert.ok(!S.verifyPkce(verifier.slice(0, -1) + 'Y', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'));
  assert.ok(!S.verifyPkce('short', S.pkceChallenge('short')), 'verifiers must be 43-128 characters');
  assert.ok(!S.verifyPkce(verifier, undefined));
});

test('secrets: personal-link-sized randomness, constant-time compare, sealing', () => {
  const a = S.randomSecret();
  assert.match(a, /^[A-Za-z0-9_-]{32}$/); // 24 bytes = 192 bits
  assert.notEqual(a, S.randomSecret());
  assert.ok(S.safeEqual('abc', 'abc'));
  assert.ok(!S.safeEqual('abc', 'abd'));
  assert.ok(!S.safeEqual('abc', 'abcd'));
  const sealed = S.seal('host-secret-host-secret-host-secret', 'personal-link', 'hello');
  assert.equal(S.unseal('host-secret-host-secret-host-secret', 'personal-link', sealed), 'hello');
  assert.throws(() => S.unseal('host-secret-host-secret-host-secret', 'recovery', sealed), 'a sealed value is bound to its purpose');
  assert.throws(() => S.unseal('another-secret-another-secret-xx', 'personal-link', sealed));
});

test('passwords: scrypt with salt; right and wrong passwords', async () => {
  const stored = await S.hashPassword('correct horse battery', 1024);
  assert.match(stored, /^scrypt\$1024\$8\$1\$/);
  assert.notEqual(stored, await S.hashPassword('correct horse battery', 1024), 'salted');
  assert.ok(await S.checkPassword('correct horse battery', stored));
  assert.ok(!(await S.checkPassword('correct horse batterY', stored)));
  assert.ok(!(await S.checkPasswordOrDummy('anything at all', null, 1024)), 'unknown accounts take as long and fail');
});

test('recovery codes: 16 characters in groups, forgiving when typed back', () => {
  const code = S.newRecoveryCode();
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
  assert.equal(S.normalizeRecoveryCode(code.toLowerCase().replace(/-/g, ' ')), S.normalizeRecoveryCode(code));
  assert.equal(S.normalizeRecoveryCode('O0IL-1111-2222-3333'), S.normalizeRecoveryCode('0011-1111-2222-3333'));
});

test('prices: sale price until the sale ends, the usual price after; coins left out', () => {
  const price = [
    { amount: 400, currency: 'USD', was: 500, until: '2026-12-31T00:00:00Z' },
    { amount: 10, currency: 'coins', issuer: 'https://wallet.example' },
  ];
  const before = M.priceIn(price, 'USD', Date.parse('2026-12-01T00:00:00Z'));
  assert.equal(before.charge, 400);
  assert.ok(before.sale);
  const after = M.priceIn(price, 'USD', Date.parse('2027-01-01T00:00:00Z'));
  assert.equal(after.charge, 500, 'a stale sale price is never charged');
  assert.ok(!after.sale);
  assert.deepEqual(M.currenciesOf([price], Date.now()), ['USD']);
  const regional = [
    { amount: 300, currency: 'USD' },
    { amount: 150, currency: 'USD', region: 'IN' },
  ];
  assert.equal(M.priceIn(regional, 'USD', Date.now(), 'IN').charge, 150);
  assert.equal(M.priceIn(regional, 'USD', Date.now()).charge, 300);
});

test('fees (§11): platform and payment parts, gross = fee + net; revenue splits (§12)', () => {
  const fees = { platform: { percent: 5 }, payment: { percent: 3, fixed: { USD: 30 } } };
  const f = M.feeFor(1500, 'USD', fees);
  assert.deepEqual(f, { gross: 1500, platform: 75, payment: 75, fee: 150, net: 1350 });
  const tiny = M.feeFor(20, 'USD', fees);
  assert.ok(tiny.net >= 0 && tiny.fee <= 20, 'the fee never exceeds the price');
  assert.ok(M.belowMinimum(500, 'INR', { minimum: { INR: 1000 } }));
  assert.ok(!M.belowMinimum(500, 'USD', { minimum: { INR: 1000 } }));
  const split = M.splitNet(1001, [
    { name: 'Ada', role: 'author', share: 70 },
    { name: 'Ben', role: 'translator', share: 30 },
  ]);
  assert.deepEqual(
    split.map((s) => s.amount),
    [701, 300],
  );
  assert.equal(split.reduce((t, s) => t + s.amount, 0), 1001, 'nothing is lost to rounding');
  assert.throws(() => M.checkSplits([{ name: 'A', share: 60 }, { name: 'B', share: 30 }], 'x'), /100/);
});

test('amounts typed by readers (flexible prices, tips)', () => {
  assert.equal(M.parseAmount('2.50', 'USD'), 250);
  assert.equal(M.parseAmount('2', 'USD'), 200);
  assert.equal(M.parseAmount('1,000', 'INR'), 100000);
  assert.equal(M.parseAmount('500', 'JPY'), 500);
  assert.equal(M.parseAmount('2.555', 'USD'), null);
  assert.equal(M.parseAmount('-3', 'USD'), null);
  assert.equal(M.parseAmount('abc', 'USD'), null);
  assert.equal(M.formatMoney(1350, 'USD'), '$13.50');
});

test('durations: ISO 8601, calendar months, periods', () => {
  assert.equal(D.addDuration('2026-01-31T00:00:00Z', 'P1D'), Date.parse('2026-02-01T00:00:00Z'));
  assert.equal(D.addDuration('2026-01-01T00:00:00Z', 'PT23H'), Date.parse('2026-01-01T23:00:00Z'));
  assert.equal(D.addPeriod('2026-01-15T00:00:00Z', 'month'), Date.parse('2026-02-15T00:00:00Z'));
  assert.equal(D.addPeriod('2026-01-15T00:00:00Z', 'week'), Date.parse('2026-01-22T00:00:00Z'));
  assert.equal(D.addPeriod('2026-01-15T00:00:00Z', 'year'), Date.parse('2027-01-15T00:00:00Z'));
  assert.equal(D.parseDuration('nonsense'), null);
  assert.equal(D.iso(Date.parse('2026-01-01T00:00:00.123Z')), '2026-01-01T00:00:00Z');
});

test('comment text (community 2.5.1): inline styles only, no links, at most 10,000 characters', () => {
  assert.deepEqual(checkCommentText('  **Bold** and _italic_ are fine.\r\n'), { text: '**Bold** and _italic_ are fine.' });
  for (const bad of ['see https://x.example', 'go to www.example.com', '[here](x)', 'mail mailto:a@b', '<a href=x>x</a>', '![pic](a.png)', '# Big heading', '', '   ', 'bell\u0007']) {
    assert.ok(checkCommentText(bad).error, `should refuse ${JSON.stringify(bad)}`);
  }
  assert.ok(checkCommentText('x'.repeat(MAX_TEXT)).text);
  assert.ok(checkCommentText('x'.repeat(MAX_TEXT + 1)).error);
  assert.ok(checkCommentText('😀'.repeat(MAX_TEXT)).text, 'counted in characters, not bytes');
  assert.equal(checkCommentText('a\u202Eb').text, 'ab', 'direction overrides are removed');
});

test('client info (7.1): must describe itself, list exact return addresses', () => {
  assert.equal(checkClientInfo(CLIENT_INFO, CLIENT_ID), null);
  assert.ok(checkClientInfo({ ...CLIENT_INFO, client_id: 'https://other.example/c.json' }, CLIENT_ID));
  assert.ok(checkClientInfo({ ...CLIENT_INFO, kind: 'novel' }, CLIENT_ID));
  assert.ok(checkClientInfo({ ...CLIENT_INFO, return_to: [] }, CLIENT_ID));
  assert.ok(checkClientInfo({ ...CLIENT_INFO, return_to: ['http://reader.example/back'] }, CLIENT_ID), 'plain http only for localhost in test mode');
  assert.ok(acceptableReturnTo('https://reader.example/back'));
  assert.ok(acceptableReturnTo('examplereader://unlocked'));
  assert.ok(!acceptableReturnTo('javascript:alert(1)'));
  assert.ok(!acceptableReturnTo('data:text/html,x'));
  assert.ok(!acceptableReturnTo('https://reader.example/back#frag'));
  assert.ok(isPublicAddress('93.184.216.34'));
  for (const a of ['127.0.0.1', '10.1.2.3', '192.168.0.1', '169.254.169.254', '::1', 'fd00::1', '100.64.0.1']) assert.ok(!isPublicAddress(a), a);
});

test('configuration: refuses unsafe settings', () => {
  const site = makeSite();
  const base = { sites: [{ origin: 'https://vell.example', public: site.pub }] };
  assert.ok(normalizeConfig(base, site.root, { env: {} }));
  assert.throws(() => normalizeConfig({ ...base, admin_token: 'plain' }, site.root, { env: {} }), /admin_token_sha256/);
  assert.throws(() => normalizeConfig({ sites: [{ origin: 'http://vell.example', public: site.pub }] }, site.root, { env: {} }), /https/);
  assert.throws(() => normalizeConfig({ sites: [{ origin: 'https://vell.example/novel', public: site.pub }] }, site.root, { env: {} }), /just the scheme and host/);
  assert.throws(() => normalizeConfig({ sites: [{ origin: 'https://vell.example', public: path.join(site.root, 'nope') }] }, site.root, { env: {} }), /doesn't exist/);
  assert.throws(() => normalizeConfig({ sites: [{ origin: 'https://vell.example', public: site.pub, private: path.join(site.pub, 'private') }] }, site.root, { env: {} }), /inside the public folder/);
  assert.throws(() => normalizeConfig({ sites: [{ origin: 'https://vell.example', public: site.pub, novels: { '/novel.json': { locked: path.join(site.pub, 'chapters') } } }] }, site.root, { env: {} }), /inside the public folder/);
  assert.throws(() => normalizeConfig({ sites: [base.sites[0], base.sites[0]] }, site.root, { env: {} }), /twice/);
  assert.ok(normalizeConfig({ sites: [{ origin: 'http://localhost:7100', public: site.pub }] }, site.root, { env: {} }), 'http only for localhost');
});

test('configuration from environment variables (function hosts)', () => {
  const site = makeSite();
  const env = {
    OPEN_SERIAL_ORIGIN: 'https://vell.example',
    OPEN_SERIAL_PUBLIC: path.relative(site.root, site.pub),
    OPEN_SERIAL_PRIVATE: 'private',
    OPEN_SERIAL_ADMIN_TOKEN: 'an-admin-token-for-testing-only-1234',
    OPEN_SERIAL_FEES: '{"platform":{"percent":5}}',
    OPEN_SERIAL_AUTHOR_EMAILS: 'ada@vell.example, ben@vell.example',
  };
  const c = configFromEnv(env, site.root);
  assert.equal(c.sites[0].origin, 'https://vell.example');
  assert.equal(c.sites[0].public, site.pub);
  assert.equal(c.adminTokenHash, S.sha256(env.OPEN_SERIAL_ADMIN_TOKEN));
  assert.deepEqual(c.sites[0].authorEmails, ['ada@vell.example', 'ben@vell.example']);
  assert.equal(c.fees.platform.percent, 5);
  // The private folder is laid out like the public one: <novel folder>/texts/<entry>.md
  const s = c.sites[0].settingsFor('/novel.json');
  assert.equal(s.locked, path.join(site.priv, 'texts'));
  assert.equal(s.audio, path.join(site.priv, 'audio'));
  const whole = configFromEnv({ OPEN_SERIAL_CONFIG: JSON.stringify({ sites: [{ origin: 'https://vell.example', public: site.pub }] }) }, site.root);
  assert.equal(whole.sites.length, 1);
  assert.throws(() => configFromEnv({}, site.root), /OPEN_SERIAL_ORIGIN/);
  const file = path.join(tmp(), 'host.config.json');
  fs.writeFileSync(file, JSON.stringify({ sites: [{ origin: 'https://vell.example', public: site.pub }] }));
  assert.equal(configFromEnv({ OPEN_SERIAL_CONFIG_FILE: file }, '/').sites[0].host, 'vell.example');
});
