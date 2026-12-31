#!/usr/bin/env node
// Runs the bridge to Mastodon as a long-lived server. What it knows is kept in one file.
//   BRIDGE_URL=https://bridge.example BRIDGE_FILE=data/bridge.json node bridge/server.mjs [--port 7400]
import http from 'node:http';
import { fromEnv } from './lib/config.mjs';

const at = process.argv.indexOf('--port');
const port = Number(at > 0 ? process.argv[at + 1] : process.env.PORT || 7400);
const log = (err) => process.stderr.write(`${err.stack || err}\n`);
const { handle, bridge } = fromEnv(process.env, { port, log });
http.createServer({ requestTimeout: 30000 }, handle).listen(port, () => process.stdout.write(`The bridge is running at http://localhost:${port}/\n`));
// Novels are looked at when they are due, and messages go out as soon as they are written.
setInterval(() => bridge.refreshDue().then(() => bridge.deliverDue()).catch(log), 60e3).unref();
setInterval(() => bridge.tidy().catch(log), 6 * 3600e3).unref();
