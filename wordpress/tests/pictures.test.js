'use strict';
// Pictures lose what cameras and programs wrote into them, and nothing else.
const test = require('node:test');
const assert = require('node:assert/strict');
const { php, hasPhp } = require('./helpers');

const skip = hasPhp ? false : 'PHP is not installed';
const clean = (...pictures) => php(pictures.map((p) => ({ picture: p.toString('base64') }))).map((a) => a && Buffer.from(a, 'base64'));
const latin = (s) => Buffer.from(s, 'latin1');
const SECRET = 'GPS 12.9716';

const seg = (marker, body) => { const head = Buffer.from([0xff, marker, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, body]); };
const exif = (turn, small) => {
  const t = Buffer.alloc(26);
  const u16 = (v, o) => (small ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o));
  const u32 = (v, o) => (small ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  t.write(small ? 'II' : 'MM', 0); u16(42, 2); u32(8, 4); u16(1, 8); u16(0x0112, 10); u16(3, 12); u32(1, 14); u16(turn, 18);
  return seg(0xe1, Buffer.concat([latin('Exif\0\0'), t, latin(SECRET)]));
};
const START = Buffer.from([0xff, 0xd8]);
const END = Buffer.from([0xff, 0xd9]);
const JFIF = seg(0xe0, latin('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'));
const COLOURS = seg(0xe2, latin('ICC_PROFILE\0\x01\x01colours'));
const TABLE = seg(0xdb, Buffer.alloc(65, 1));
// Two scans, as in pictures that load blurry first. FF 00 and FF D0 belong to the picture.
const SCANS = Buffer.concat([seg(0xda, latin('one')), Buffer.from([1, 0xff, 0, 2, 0xff, 0xd0, 3]), TABLE, seg(0xda, latin('two')), Buffer.from([4, 0xff, 0, 0xff, 0xd7, 5])]);
const photo = (turn, small) => Buffer.concat([START, JFIF, exif(turn, small), seg(0xe1, latin(`http://ns.adobe.com/xap/1.0/\0${SECRET}`)), seg(0xe2, latin(`MPF\0${SECRET}`)), COLOURS, seg(0xed, latin(SECRET)), seg(0xfe, latin(SECRET)), TABLE, SCANS, END]);

test('pictures: a photo keeps its colours and its picture, and loses where it was taken', { skip }, () => {
  const [upright] = clean(photo(1));
  assert.deepEqual(upright, Buffer.concat([START, JFIF, COLOURS, TABLE, SCANS, END]));
});

test('pictures: a photo taken sideways still says so, and nothing more', { skip }, () => {
  for (const small of [false, true]) {
    const [got] = clean(photo(6, small));
    assert.ok(!got.includes(SECRET));
    const at = got.indexOf('Exif\0\0');
    assert.equal(got.readUInt16BE(at + 6 + 10), 0x0112);
    assert.equal(got.readUInt16BE(at + 6 + 18), 6);
    assert.deepEqual(got.subarray(at - 2 + got.readUInt16BE(at - 2)), Buffer.concat([JFIF, COLOURS, TABLE, SCANS, END]));
    assert.deepEqual(clean(got)[0], got, 'cleaning it again changes nothing');
  }
});

test('pictures: the second picture and the film behind a phone photo are gone', { skip }, () => {
  const [got] = clean(Buffer.concat([photo(1), photo(1), latin(`ftypmp42 ${SECRET}`)]));
  assert.deepEqual(got, Buffer.concat([START, JFIF, COLOURS, TABLE, SCANS, END]));
});

test('pictures: PNG, WebP and GIF', { skip }, () => {
  const chunk = (type, data) => { const n = Buffer.alloc(4); n.writeUInt32BE(data.length); return Buffer.concat([n, latin(type), data, Buffer.alloc(4, 7)]); };
  const sign = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const [head, colours, data, end] = [chunk('IHDR', Buffer.alloc(13, 1)), chunk('iCCP', latin('colours')), chunk('IDAT', latin('picture')), chunk('IEND', Buffer.alloc(0))];
  const png = Buffer.concat([sign, head, colours, ...['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME'].map((t) => chunk(t, latin(SECRET))), data, end, latin(SECRET)]);

  const riff = (type, body) => { const n = Buffer.alloc(4); n.writeUInt32LE(body.length); return Buffer.concat([latin(type), n, body, Buffer.alloc(body.length % 2)]); };
  const webp = (flags, ...parts) => { const body = Buffer.concat([latin('WEBP'), riff('VP8X', Buffer.from([flags, 0, 0, 0, 1, 0, 0, 1, 0, 0])), ...parts]); const n = Buffer.alloc(4); n.writeUInt32LE(body.length); return Buffer.concat([latin('RIFF'), n, body]); };
  const frame = riff('VP8 ', latin('odd'));

  const block = (s) => Buffer.concat([Buffer.from([s.length]), latin(s)]);
  const gifHead = Buffer.concat([latin('GIF89a'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0]), Buffer.alloc(6, 9)]);
  const loop = Buffer.concat([latin('!\xff'), block('NETSCAPE2.0'), block('\x01\0\0'), Buffer.from([0])]);
  const gifFrame = Buffer.concat([latin(','), Buffer.alloc(8), Buffer.from([0x80]), Buffer.alloc(6, 3), Buffer.from([2]), block('data'), Buffer.from([0])]);
  const gif = Buffer.concat([gifHead, loop, latin('!\xfe'), block(SECRET), Buffer.from([0]), latin('!\xff'), block('XMP DataXMP'), block(SECRET), Buffer.from([0]), gifFrame, gifFrame, latin(';'), latin(SECRET)]);

  assert.deepEqual(clean(png, webp(0x3c, frame, riff('EXIF', latin(SECRET)), riff('XMP ', latin(SECRET))), gif), [
    Buffer.concat([sign, head, colours, data, end]), webp(0x30, frame), Buffer.concat([gifHead, loop, gifFrame, gifFrame, latin(';')]),
  ]);
});

test('pictures: what isn’t one is refused, and broken ones stop nothing', { skip }, () => {
  assert.deepEqual(clean(latin('<svg xmlns="http://www.w3.org/2000/svg"/>'), latin('<?php'), Buffer.alloc(0)), [null, null, null]);
  const whole = [photo(6), latin('GIF89a\x01\0\x01\0\0\0\0,'), latin('RIFF\x40\0\0\0WEBPVP8 '), Buffer.from('89504e470d0a1a0a0000ffff49484452', 'hex')];
  const cut = whole.flatMap((p) => Array.from({ length: p.length }, (_, n) => p.subarray(0, n)));
  for (const got of clean(...cut)) assert.ok(got === null || !got.includes(SECRET));
});
