// Makes the program behind /check/ ("Check my novel") out of the repository's own checker: tools/check-address.js
// and the files it needs run unchanged, with small stand-ins (site/lib/browser/) for what only Node has. So the
// page and the command line always give the same answers, also after the checker gets new rules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STANDINS = { crypto: 'crypto.js', 'ajv/dist/2020': 'ajv.js', buffer: 'buffer.js' };

export function checkBundle(root) {
  const modules = new Map();
  const add = (name, code) => modules.set(name, code);
  for (const [name, file] of Object.entries(STANDINS)) add(name, fs.readFileSync(path.join(HERE, 'browser', file), 'utf8'));
  add('ajv-formats', 'module.exports = () => {};');
  add('path', "module.exports = { join: (...p) => p[p.length - 1], basename: (p) => p.split('/').pop() };");
  add('fs', 'module.exports = { readdirSync: () => Object.keys(SCHEMAS), readFileSync: (f) => JSON.stringify(SCHEMAS[f]) };');
  const read = (file) => {
    const id = path.relative(root, file);
    if (modules.has(id)) return id;
    add(id, ''); // so files that need each other don't go round forever
    const code = fs.readFileSync(file, 'utf8').replace(/^#!.*/, '').replace(/require\((['"])(.+?)\1\)/g, (all, _, name) => {
      if (name.startsWith('.')) return `require(${JSON.stringify(read(path.resolve(path.dirname(file), /\.js(on)?$/.test(name) ? name : `${name}.js`)))})`;
      if (!modules.has(name)) throw new Error(`${id} needs "${name}", and the page /check/ has no stand-in for it (site/lib/check-bundle.mjs)`);
      return all;
    });
    add(id, code);
    return id;
  };
  const main = read(path.join(root, 'tools/check-address.js'));
  const bare = (x, isMap) => (Array.isArray(x) ? x.map((y) => bare(y)) : x && typeof x === 'object'
    ? Object.fromEntries(Object.entries(x).filter(([k]) => isMap || !['description', 'title', 'examples'].includes(k)).map(([k, v]) => [k, bare(v, !isMap && ['properties', '$defs', 'dependentRequired'].includes(k))])) : x);
  const schemas = Object.fromEntries(fs.readdirSync(path.join(root, 'schema')).filter((f) => f.endsWith('.json')).map((f) => [f, bare(JSON.parse(fs.readFileSync(path.join(root, 'schema', f), 'utf8')))]));
  return `// Made by site/lib/check-bundle.mjs from tools/check-address.js. Don't edit.
const SCHEMAS = ${JSON.stringify(schemas)};
const files = {
${[...modules].map(([name, code]) => `${JSON.stringify(name)}(module, exports, require, Buffer, __dirname) {\n${code}\n}`).join(',\n')}
};
const loaded = {};
function need(name) {
  if (!loaded[name]) {
    const module = loaded[name] = { exports: {} };
    files[name](module, module.exports, need, name === 'buffer' ? undefined : need('buffer').Buffer, '');
  }
  return loaded[name].exports;
}
export const { checkAddress } = need(${JSON.stringify(main)});
export const inside = need;
`;
}
