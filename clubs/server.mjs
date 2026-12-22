#!/usr/bin/env node
// Runs the club service as a long-lived server. Clubs are kept in one file.
//   CLUBS_URL=https://clubs.example CLUBS_FILE=data/clubs.json node clubs/server.mjs [--port 7300]
import http from 'node:http';
import { createRequire } from 'node:module';

const { fromEnv } = createRequire(import.meta.url)('./lib/config.js');
const at = process.argv.indexOf('--port');
const port = Number(at > 0 ? process.argv[at + 1] : process.env.PORT || 7300);
const log = (err) => process.stderr.write(`${err.stack || err}\n`);
const { handle, clubs } = fromEnv(process.env, { port, log });
http.createServer({ requestTimeout: 30000 }, handle).listen(port, () => process.stdout.write(`Clubs are running at http://localhost:${port}/\n`));
// Every novel is read again a few times a day, whether or not anyone looks.
setInterval(() => clubs.refreshStale({ limit: 10, olderThan: 6 * 3600e3 }).then(() => clubs.tidy()).catch(log), 10 * 60e3).unref();
