// Vercel function: every address is rewritten here (vercel.json) and answered by the same code as
// the long-running server. Nothing is served as a static file, so locked chapters in private/ can
// only be reached through a reader's personal link.
//
// Settings come from environment variables; storage is Redis REST (Vercel KV / Upstash).
// Made by `node host/pack.mjs vercel`; see host/README.md, "Deploy your host on Vercel".
import { fileURLToPath } from 'node:url';
import { nodeHandler, pickBase } from '../host/lib/serverless.mjs';

const baseDir = pickBase([fileURLToPath(new URL('..', import.meta.url)), process.cwd()]);

export default nodeHandler({ baseDir });
