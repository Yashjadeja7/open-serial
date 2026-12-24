// Vercel function: every address is sent here (vercel.json) and answered by the same code as the
// long-lived server. See clubs/README.md.
const { fromEnv } = require('../../lib/config');

// Vercel keeps a function alive for work handed to it here after the answer has gone out.
const background = (promise) => {
  const quiet = promise.catch((err) => console.error(err)); // eslint-disable-line no-console
  const context = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (context?.waitUntil) context.waitUntil(quiet);
};

let app = null;
module.exports = async (req, res) => {
  const u = new URL(req.url || '/', 'http://x');
  if (u.searchParams.has('__path')) {
    const path = u.searchParams.get('__path');
    u.searchParams.delete('__path');
    req.url = `/${path.replace(/^\/+/, '')}${u.searchParams.size ? `?${u.searchParams}` : ''}`;
  }
  try {
    app = app || fromEnv(process.env, { background, log: (err) => console.error(err) }); // eslint-disable-line no-console
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.end(JSON.stringify({ error: 'not-set-up', message: `Clubs are not set up yet: ${err.message}` }));
  }
  return app.handle(req, res);
};
