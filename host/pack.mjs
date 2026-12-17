#!/usr/bin/env node
// Makes a folder ready to deploy: the host's code, the novel's public files and its private
// folder, and the files the hosting service needs. Nothing in the folder is a secret; settings and
// keys are set as environment variables on the service.
//
//   node host/pack.mjs vercel  --site <export folder> [--private <folder>] [--out <folder>]
//   node host/pack.mjs netlify --site <export folder> [--private <folder>] [--out <folder>]
//   node host/pack.mjs docker  --site <export folder> [--private <folder>] [--out <folder>]
//
// --site     the author app's export for one web address (workspace/export/<host>/)
// --private  locked chapters, laid out like the public folder:
//              <novel folder>/texts/<entry id>.md, <novel folder>/images/…, <novel folder>/audio/<entry id>.mp3
// --out      where to make the folder (default ./open-serial-host-<target>); an earlier pack there
//            is replaced, any other non-empty folder is refused
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOST = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HOST);
const MARKER = '.open-serial-host-pack';
export const TARGETS = ['vercel', 'netlify', 'docker'];

const isInside = (child, parent) => child === parent || child.startsWith(parent + path.sep);

// Copy a folder, leaving out dotfiles and symbolic links (a link could lead to private files).
function copyTree(src, dst, { only = null } = {}) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    if (name.startsWith('.')) continue;
    const from = path.join(src, name);
    const st = fs.lstatSync(from);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) copyTree(from, path.join(dst, name), { only });
    else if (st.isFile() && (!only || only(name))) fs.copyFileSync(from, path.join(dst, name));
  }
}

// The files of tools/lib the host's code imports, and what they require in turn.
function toolsNeeded() {
  const need = new Set();
  const scan = (file) => {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/from '\.\.\/\.\.\/tools\/lib\/([\w-]+\.js)'/g)) need.add(m[1]);
  };
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const p = path.join(dir, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.mjs')) scan(p);
    }
  };
  walk(path.join(HOST, 'lib'));
  const queue = [...need];
  while (queue.length) {
    const f = queue.pop();
    const text = fs.readFileSync(path.join(ROOT, 'tools', 'lib', f), 'utf8');
    for (const m of text.matchAll(/require\('\.\/([\w-]+)(?:\.js)?'\)/g)) {
      const dep = `${m[1]}.js`;
      if (!need.has(dep)) {
        need.add(dep);
        queue.push(dep);
      }
    }
  }
  return [...need].sort();
}

export function pack({ target, site, privateDir = null, out = null, log = () => {} }) {
  if (!TARGETS.includes(target)) throw new Error(`Say where to deploy: ${TARGETS.join(', ')}`);
  if (!site) throw new Error('Give the novel site\'s public folder: --site <export folder>');
  const pub = path.resolve(site);
  if (!fs.existsSync(pub) || !fs.statSync(pub).isDirectory()) throw new Error(`${pub} is not a folder`);
  if (!fs.readdirSync(pub).some((n) => n === 'novel.json') && !fs.readdirSync(pub).some((n) => fs.existsSync(path.join(pub, n, 'novel.json')))) log(`Note: ${pub} has no novel.json; is it the export for one web address?`);
  for (const name of ['private', 'texts', 'locked']) {
    if (fs.existsSync(path.join(pub, name))) log(`Warning: ${path.join(pub, name)} is inside the public folder, so everything in it is served to everyone. Locked chapters belong in --private.`);
  }
  const priv = privateDir ? path.resolve(privateDir) : null;
  if (priv && !fs.existsSync(priv)) throw new Error(`${priv} doesn't exist`);
  if (priv && (isInside(priv, pub) || isInside(pub, priv))) throw new Error('The private folder must not be inside the public folder (or the other way round)');
  const dest = path.resolve(out || `open-serial-host-${target}`);
  if (isInside(dest, pub) || (priv && isInside(dest, priv))) throw new Error('Make the folder outside the site and private folders');
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
    if (!fs.existsSync(path.join(dest, MARKER))) throw new Error(`${dest} is not empty; choose another --out`);
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(dest, { recursive: true });

  copyTree(path.join(HOST, 'lib'), path.join(dest, 'host', 'lib'), { only: (n) => n.endsWith('.mjs') });
  fs.mkdirSync(path.join(dest, 'tools', 'lib'), { recursive: true });
  for (const f of toolsNeeded()) fs.copyFileSync(path.join(ROOT, 'tools', 'lib', f), path.join(dest, 'tools', 'lib', f));
  copyTree(pub, path.join(dest, 'site'));
  if (priv) copyTree(priv, path.join(dest, 'private'));
  else fs.mkdirSync(path.join(dest, 'private'), { recursive: true });

  if (target === 'vercel') {
    fs.copyFileSync(path.join(HOST, 'vercel', 'vercel.json'), path.join(dest, 'vercel.json'));
    fs.copyFileSync(path.join(HOST, 'vercel', 'package.json'), path.join(dest, 'package.json'));
    copyTree(path.join(HOST, 'vercel', 'api'), path.join(dest, 'api'));
  } else if (target === 'netlify') {
    fs.copyFileSync(path.join(HOST, 'netlify', 'netlify.toml'), path.join(dest, 'netlify.toml'));
    fs.copyFileSync(path.join(HOST, 'vercel', 'package.json'), path.join(dest, 'package.json'));
    copyTree(path.join(HOST, 'netlify', 'functions'), path.join(dest, 'netlify', 'functions'));
  } else {
    fs.copyFileSync(path.join(HOST, 'server.mjs'), path.join(dest, 'host', 'server.mjs'));
    fs.copyFileSync(path.join(HOST, 'docker', 'Dockerfile'), path.join(dest, 'Dockerfile'));
    fs.writeFileSync(path.join(dest, '.dockerignore'), 'data\n.git\n');
  }
  // Records and keys never go in the folder; this keeps them out of version control too.
  fs.writeFileSync(path.join(dest, '.gitignore'), 'data/\nhost-data/\n.env\n.env.*\n.vercel/\n.netlify/\nnode_modules/\n');
  fs.writeFileSync(path.join(dest, MARKER), `Made by node host/pack.mjs ${target}. Packing again replaces this folder.\n`);
  return dest;
}

const NEXT = {
  vercel: (d) => `Next:
  cd ${d}
  vercel deploy            (or push the folder to a private Git repository and import it in Vercel)
Then, in the project's settings:
  - connect a Redis store (Storage > Upstash for Redis, or Vercel KV): it sets KV_REST_API_URL and KV_REST_API_TOKEN
  - set OPEN_SERIAL_ORIGIN (https://your-novel.example), OPEN_SERIAL_HOST_SECRET (32+ random characters)
    and OPEN_SERIAL_ADMIN_TOKEN; see host/README.md for the rest
  - add your domain, and redeploy`,
  netlify: (d) => `Next:
  cd ${d}
  netlify deploy --prod    (or push the folder to a private Git repository and import it in Netlify)
Then set the environment variables in host/README.md ("Host it anywhere"), with an Upstash Redis store.`,
  docker: (d) => `Next:
  cd ${d}
  docker build -t my-novel-host .
  docker run -p 7100:7100 -e OPEN_SERIAL_ORIGIN=https://your-novel.example -e OPEN_SERIAL_HOST_SECRET=... \\
    -e OPEN_SERIAL_ADMIN_TOKEN=... -v my-novel-data:/data my-novel-host
Keep the image private: it contains your locked chapters. Fly, Render and Railway build this folder as it is.`,
};

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    process.stdout.write('Usage: node host/pack.mjs <vercel|netlify|docker> --site <export folder> [--private <folder>] [--out <folder>]\n');
    process.exit(args.length ? 0 : 2);
  }
  try {
    const dest = pack({ target: args[0], site: flag('--site'), privateDir: flag('--private'), out: flag('--out'), log: (m) => process.stderr.write(`${m}\n`) });
    process.stdout.write(`Made ${dest}\n${NEXT[args[0]](path.relative(process.cwd(), dest) || '.')}\n`);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    process.exit(2);
  }
}
