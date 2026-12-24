#!/usr/bin/env node
// Makes the file people upload to their WordPress:  node wordpress/pack.mjs [open-serial.zip]
// The website's builder uses it too, so the download is always the newest version. The same files make the same
// bytes, whenever and wherever it runs.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { crc32 } = createRequire(import.meta.url)('../tools/lib/epub.js');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN = path.join(HERE, 'open-serial');

// The version is written in three places, because WordPress wants it so.
export function version() {
  const read = (f) => fs.readFileSync(path.join(PLUGIN, f), 'utf8');
  const main = read('open-serial.php');
  const found = [/^ \* Version:\s+(\S+)$/m.exec(main), /'OPEN_SERIAL_VERSION', '([^']+)'/.exec(main), /^Stable tag: (\S+)$/m.exec(read('readme.txt'))].map((m) => m && m[1]);
  if (!found[0] || new Set(found).size > 1) throw new Error(`The plugin's version isn't the same everywhere: ${found.join(', ')} (open-serial.php twice, readme.txt)`);
  return found[0];
}

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((d) => !d.name.startsWith('.')).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));

export function pack() {
  version();
  const files = walk(PLUGIN).map((f) => [`open-serial/${path.relative(PLUGIN, f).split(path.sep).join('/')}`, fs.readFileSync(f)]);
  files.push(['open-serial/LICENSE', fs.readFileSync(path.join(HERE, '../LICENSE'))]);
  files.sort(([a], [b]) => (a < b ? -1 : 1));
  const body = [];
  const list = [];
  let at = 0;
  for (const [name, bytes] of files) {
    const small = zlib.deflateRawSync(bytes, { level: 9 });
    const title = Buffer.from(name);
    const about = Buffer.alloc(26); // what both places say about a file: version, UTF-8 names, deflate, 1 January 1980, sum, sizes
    about.writeUInt16LE(20, 0); about.writeUInt16LE(0x0800, 2); about.writeUInt16LE(8, 4); about.writeUInt16LE(0x21, 8);
    about.writeUInt32LE(crc32(bytes), 10); about.writeUInt32LE(small.length, 14); about.writeUInt32LE(bytes.length, 18); about.writeUInt16LE(title.length, 22);
    const rest = Buffer.alloc(14);
    rest.writeUInt32LE(at, 10);
    const entry = [Buffer.from('PK\x03\x04', 'latin1'), about, title, small];
    body.push(...entry);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), about, rest, title);
    at += entry.reduce((n, b) => n + b.length, 0);
  }
  const index = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...body, index, end]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const to = process.argv[2] || 'open-serial.zip';
  fs.writeFileSync(to, pack());
  console.log(`${to}: version ${version()}. In WordPress: Plugins → Add New Plugin → Upload Plugin.`);
}
