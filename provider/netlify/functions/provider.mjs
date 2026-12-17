// Netlify function: the same handler as the long-lived server, through a small adapter from the
// web's Request/Response. Settings come from environment variables; storage is Redis REST (Upstash).
// See provider/README.md, "Host it anywhere".
import serverless from '../../lib/serverless.js';

export default serverless.webHandler();

export const config = { path: '/*' };
