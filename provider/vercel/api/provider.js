// Vercel function: every address is rewritten here (vercel.json) and handled by the same code as
// the long-lived server. Settings come from environment variables; storage is a Neon Postgres database
// (DATABASE_URL). See provider/README.md, "Deploy your provider on Vercel".
const { nodeHandler } = require('../../lib/serverless');

module.exports = nodeHandler();
