'use strict';
// Where the provider keeps everything. Three interchangeable stores share one small interface, so the
// same code runs as one long-lived server (files on disk) or as many short-lived functions (Postgres
// or Redis, both over HTTPS).
//
//   get(key) / getMany(keys) / put(key, value, { ttl }) / del(key)
//   add(key, value, { ttl })            set only if absent; true if it was set
//   take(key)                           read and delete at once (single-use codes)
//   incr(key, ttl)                      a counter that starts at 1 and resets after ttl seconds
//   count(key, { name: by, … })         many counters under one key, all added to at once; true if one of them is new
//   counts(key)                         those counters, { name: number } ({} if there are none); del(key) removes them
//   getVersioned(key)                   { value, version }
//   putIfVersion(key, expected, value, version)   compare-and-swap; expected null = must be absent
//   delVersioned(key)
//   setAdd / setRemove / setMembers     small sets of strings (indexes)
//   batch([[op, key, …args], …])        many setAdd / setRemove / put / del at once (not atomic as a whole)
//
// Files (an author's drafts, pictures and published novels), kept per account, named by fingerprint:
//   putBlob(owner, name, bytes, { size, at, max })   'new', 'kept' (already there) or 'full' (over max bytes)
//   getBlob(owner, name)                bytes, or null
//   holdBlobs(owner, names, { at, stale })   Map of name -> size for those that are there; ones last held
//                                       before `stale` are marked as held `at`, so delBlobs leaves them alone
//   delBlobs(owner, { before, keep })   removes files last held before `before` that aren't in `keep`;
//                                       with neither, everything the account has. { small: n } answers with the
//                                       bytes of the removed ones up to n long (store-bucket.js)
//   blobSpace(owner)                    bytes in use
//
// Values are anything JSON can hold. ttl is in seconds.
const { FileStore } = require('./store-file');
const { RedisRestStore } = require('./store-redis');
const { SqlStore, neonQuery } = require('./store-sql');
const { withBucket, Bucket } = require('./store-bucket');

function openStore(config, { fetch, log } = {}) {
  const store = openRecords(config, { fetch });
  return config.bucket ? withBucket(store, new Bucket({ ...config.bucket, fetch }), { log }) : store;
}

function openRecords(config, { fetch }) {
  const s = config.store;
  if (s.type === 'redis') return new RedisRestStore({ url: s.url, token: s.token, prefix: s.prefix, fetch });
  if (s.type === 'postgres') return new SqlStore(neonQuery(s.url, { fetch }));
  return new FileStore(s.dir);
}

module.exports = { openStore, FileStore, RedisRestStore, SqlStore };
