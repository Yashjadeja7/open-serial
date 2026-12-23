'use strict';
// Writes a ZIP file as it goes, one file in memory at a time, so an author's whole desk can be
// downloaded from a small server. Files are stored as they are (most are pictures or short texts).
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// `files` gives [path, bytes] one by one; `out` is a response (or anything with write, once and end).
async function writeZip(out, files, date = new Date()) {
  const write = (bytes) => (out.write(bytes) === false && out.once ? new Promise((r) => { out.once('drain', r); out.once('close', r); }) : null);
  const time = (date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1);
  const day = ((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate();
  const directory = [];
  let offset = 0;
  for await (const [path, bytes] of files) {
    const name = Buffer.from(path, 'utf8');
    const facts = Buffer.alloc(26); // the part both headers share: version, "names are UTF-8", stored, when, crc, sizes, name length
    facts.writeUInt16LE(20, 0);
    facts.writeUInt16LE(0x0800, 2);
    facts.writeUInt16LE(time, 6);
    facts.writeUInt16LE(day, 8);
    facts.writeUInt32LE(crc32(bytes), 10);
    facts.writeUInt32LE(bytes.length, 14);
    facts.writeUInt32LE(bytes.length, 18);
    facts.writeUInt16LE(name.length, 22);
    await write(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), facts, name, bytes]));
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(offset, 10);
    directory.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), facts, rest, name]));
    offset += 30 + name.length + bytes.length;
  }
  const end = Buffer.alloc(18);
  end.writeUInt16LE(directory.length, 4);
  end.writeUInt16LE(directory.length, 6);
  end.writeUInt32LE(directory.reduce((n, d) => n + d.length, 0), 8);
  end.writeUInt32LE(offset, 12);
  await write(Buffer.concat([...directory, Buffer.from('PK\x05\x06', 'latin1'), end]));
  out.end();
}

module.exports = { writeZip, crc32 };
