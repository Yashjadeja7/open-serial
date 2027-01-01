'use strict';
// Fetching an address someone else gave us (an app's client info) without being tricked into
// reaching our own private network: https only, public internet addresses only (checked on the
// address actually connected to, so DNS tricks don't help), no redirects, small answers, short waits.
const https = require('https');
const http = require('http');
const dns = require('dns');
const net = require('net');

const blocked = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(a, p, 'ipv4');
for (const [a, p] of [
  ['::', 128], ['::1', 128], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blocked.addSubnet(a, p, 'ipv6');

// An IPv4 address written as IPv6 (::ffff:1.2.3.4 or ::ffff:102:304) is judged as IPv4.
// (Node's BlockList already compares IPv4 addresses with mapped IPv6 rules, so that range isn't listed.)
function mappedIpv4(ip) {
  const m = /^(?:0{0,4}:){0,5}:?ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(ip);
  if (!m) return null;
  if (m[1]) return m[1];
  const hi = parseInt(m[2], 16);
  const lo = parseInt(m[3], 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.');
}

function isPublicAddress(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  if (family === 6 && mappedIpv4(ip)) return isPublicAddress(mappedIpv4(ip));
  return !blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

const isLoopback = (ip) => ip === '::1' || /^127\./.test(ip) || ip === '::ffff:127.0.0.1';

// GET a small file, or send one (method and send). Resolves to { status, body, bytes, headers } or rejects with a
// plain reason. timeoutMs: the longest silence. totalMs: the longest it may take altogether, so a server that sends one
// byte now and then can't keep us waiting. allowLoopback: development only, lets http://localhost apps be used.
function guardedGet(address, { method = 'GET', headers = {}, send = null, maxBytes = 64 * 1024, timeoutMs = 5000, totalMs = timeoutMs * 3, allowLoopback = false, accept = 'application/json', agent = 'OpenSerial-Provider/1.0' } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(address); } catch { return reject(new Error('not a web address')); }
    const local = allowLoopback && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return reject(new Error('only https addresses can be fetched'));
    if (u.username || u.password) return reject(new Error('addresses with passwords are not allowed'));
    const allowed = (ip) => isPublicAddress(ip) || (local && isLoopback(ip));
    const host = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host) && !allowed(host)) return reject(new Error('that address is on a private network'));
    const lookup = (hostname, options, cb) => {
      dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return cb(err);
        const bad = addresses.find((a) => !allowed(a.address));
        if (bad || !addresses.length) return cb(new Error('that address is on a private network'));
        if (options && options.all) return cb(null, addresses);
        return cb(null, addresses[0].address, addresses[0].family);
      });
    };
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method, lookup, headers: { Accept: accept, 'User-Agent': agent, ...(send ? { 'Content-Length': send.length } : {}), ...headers }, timeout: timeoutMs }, (res) => {
      // 304 isn't a redirect: it says that nothing has changed.
      if (res.statusCode >= 300 && res.statusCode < 400 && res.statusCode !== 304) { reject(new Error('redirects are not followed')); return req.destroy(); }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(); reject(new Error('the file is too large')); } else chunks.push(c);
      });
      res.on('end', () => { const bytes = Buffer.concat(chunks); resolve({ status: res.statusCode, body: bytes.toString('utf8'), bytes, headers: res.headers }); });
      res.on('error', reject);
    });
    const late = setTimeout(() => { reject(new Error('no answer in time')); req.destroy(); }, totalMs);
    req.on('close', () => clearTimeout(late));
    req.on('timeout', () => req.destroy(new Error('no answer in time')));
    req.on('error', reject);
    req.end(send || undefined);
  });
}

module.exports = { guardedGet, isPublicAddress };
