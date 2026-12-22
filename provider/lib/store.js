'use strict';
// Where the provider keeps everything. Two interchangeable stores share one small interface, so the
// same code runs as one long-lived server (JSON files) or as many short-lived functions (Redis REST).
//
//   get(key) / getMany(keys) / put(key, value, { ttl }) / del(key)
//   add(key, value, { ttl })            set only if absent; true if it was set
//   take(key)                           read and delete at once (single-use codes)
//   incr(key, ttl)                      a counter that starts at 1 and resets after ttl seconds
//   getVersioned(key)                   { value, version }
//   putIfVersion(key, expected, value, version)   compare-and-swap; expected null = must be absent
//   delVersioned(key)
//   setAdd / setRemove / setMembers     small sets of strings (indexes)
//   batch([[op, key, …args], …])        many setAdd / setRemove / put / del at once (not atomic as a whole)
//
// Values are anything JSON can hold. ttl is in seconds.
const { FileStore } = require('./store-file');
const { RedisRestStore } = require('./store-redis');

function openStore(config, { fetch } = {}) {
  const s = config.store;
  if (s.type === 'redis') return new RedisRestStore({ url: s.url, token: s.token, prefix: s.prefix, fetch });
  return new FileStore(s.dir);
}

module.exports = { openStore, FileStore, RedisRestStore };
