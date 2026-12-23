'use strict';
// The few things the checker asks of Node's Buffer.
class Bytes extends Uint8Array {
  static from(x, as) {
    if (typeof x === 'string') {
      if (as === 'hex') return new Bytes(x.match(/../g).map((h) => parseInt(h, 16)));
      if (as === 'base64' || as === 'base64url') return new Bytes(Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
      return new Bytes(new TextEncoder().encode(x));
    }
    return x instanceof ArrayBuffer ? new Bytes(x) : new Bytes(Array.from(x));
  }
  static concat(list) { const out = new Bytes(list.reduce((n, b) => n + b.length, 0)); let at = 0; for (const b of list) { out.set(b, at); at += b.length; } return out; }
  static byteLength(text) { return new TextEncoder().encode(text).length; }
  toString(as = 'utf8') {
    if (as === 'hex') return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
    if (as === 'base64' || as === 'base64url') {
      let s = ''; for (const b of this) s += String.fromCharCode(b);
      s = btoa(s);
      return as === 'base64' ? s : s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    }
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(this);
  }
}
module.exports = { Buffer: Bytes };
