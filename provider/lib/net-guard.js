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
  ['::', 128], ['::1', 128], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 23],
  ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
]) blocked.addSubnet(a, p, 'ipv6');

function isPublicAddress(ip) {
  const family = net.isIP(ip);
  if (!family) return false;
  if (family === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip); // an IPv4 address written as IPv6
    if (mapped) return isPublicAddress(mapped[1]);
  }
  return !blocked.check(ip, family === 4 ? 'ipv4' : 'ipv6');
}

const isLoopback = (ip) => ip === '::1' || /^127\./.test(ip) || ip === '::ffff:127.0.0.1';

// GET a small file. Resolves to { status, body } or rejects with a plain reason.
// allowLoopback: development only, lets http://localhost apps be used.
function guardedGet(address, { maxBytes = 64 * 1024, timeoutMs = 5000, allowLoopback = false, accept = 'application/json' } = {}) {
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
    const req = lib.request(u, { method: 'GET', lookup, headers: { Accept: accept, 'User-Agent': 'OpenSerial-Provider/1.0' }, timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); return reject(new Error('redirects are not followed')); }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(); reject(new Error('the file is too large')); } else chunks.push(c);
      });
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('no answer in time')));
    req.on('error', reject);
    req.end();
  });
}

module.exports = { guardedGet, isPublicAddress };
