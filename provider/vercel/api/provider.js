// Vercel function: every address is rewritten here (vercel.json) and handled by the same code as
// the long-lived server. Settings come from environment variables; storage is Redis REST
// (Vercel KV / Upstash). See provider/README.md, "Host it anywhere".
const { nodeHandler } = require('../../lib/serverless');

module.exports = nodeHandler();
