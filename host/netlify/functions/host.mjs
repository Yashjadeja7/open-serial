// Netlify function: the same handler as the long-running server, through a small adapter from the
// web's Request/Response. Settings come from environment variables; storage is Redis REST (Upstash).
// Made by `node host/pack.mjs netlify`; see host/README.md, "Host it anywhere".
import { fileURLToPath } from 'node:url';
import { webHandler, pickBase } from '../../host/lib/serverless.mjs';

const baseDir = pickBase([fileURLToPath(new URL('../..', import.meta.url)), process.cwd()]);

export default webHandler({ baseDir });

export const config = { path: '/*', preferStatic: false };
