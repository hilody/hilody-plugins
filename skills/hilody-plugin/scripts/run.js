#!/usr/bin/env node
/**
 * run.js: runs one script of a plugin with the globals the app gives, and says
 * whether the app would accept what it returned.
 *
 *   node run.js <plugin folder> <script> [input JSON] [--config file.json]
 *               [--fake replies.json] [--expect <error kind>] [--json]
 *
 * <script> is a key of "script" in plugin.json. --config holds the settings as
 * the user would save them, e.g. {"apiKey": "k"}. --fake answers fetch from a
 * list instead of the network:
 *   [{"url": "/search", "method": "GET", "status": 200, "headers": {},
 *     "body": {...} or "text", "once": true}, {"url": "/x", "error": "network"}]
 * The first entry whose "url" is part of the requested URL answers; an entry
 * with "once" answers a single time.
 *
 * Exit code: 0 the app takes the whole answer. 1 it does not: the run is
 * refused, something is dropped, the script returns a Response.error (unless
 * --expect names its kind), or the answer to a --fake run is empty. 2 wrong
 * usage. 3 the plugin needs something this tool cannot do like the app (Html,
 * crypto.js).
 *
 * Node is not QuickJS: run only plugins you trust. No packages, Node 20+.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');
const {
  readPackage, valueFits, networkUrl, mediaUrl, localHost, cleanText, Refused, MAX_ID, MAX_LINK, MAX_DURATION_MS,
} = require('./check.js');

const MIB = 1024 * 1024;
const MAX_SENDS = 10;
const MAX_REQUEST_BODY = MIB;
const MAX_PAIRS = 256;
const MAX_PAIRS_BYTES = 256 * 1024;
const MAX_RESPONSE = 4 * MIB;
const MAX_OUTPUT = 2 * MIB;
const STORAGE_QUOTA = 64 * 1024;
const CACHE_QUOTA = 1024 * 1024;
const ERROR_KINDS = ['rateLimited', 'invalidResponse', 'server', 'auth', 'quota', 'unavailable', 'network', 'unsupported', 'restricted', 'live'];
const FORBIDDEN_HEADERS = /^(accept-encoding|host|connection|content-length|transfer-encoding|te|upgrade|keep-alive|trailer|expect|proxy-.*)$/;
const PLAYABLE = [
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'video/mp4', 'audio/webm', 'video/webm',
  'audio/x-matroska', 'audio/flac', 'audio/x-flac', 'audio/ogg', 'application/ogg', 'audio/opus', 'audio/vorbis',
  'application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mpegurl', 'audio/x-mpegurl',
];
const CHAT_CODES = ['key', 'quota', 'rate_limit', 'config', 'bad_request', 'model_not_found', 'context_length', 'too_large', 'blocked', 'empty', 'server'];

// ---------------------------------------------------------------- the cache

/** The app's cacheStorage: when full it forgets what was written longest ago. */
function createCacheStorage(initial = {}, quota = CACHE_QUOTA) {
  const entries = new Map();
  let used = 0;
  const size = (k, v) => Buffer.byteLength(k) + Buffer.byteLength(v);
  const remove = (k) => {
    if (!entries.has(k)) return;
    used -= size(k, entries.get(k));
    entries.delete(k);
  };
  const cache = {
    getItem: (key) => (entries.has(String(key)) ? entries.get(String(key)) : null),
    setItem: (key, value) => {
      const k = String(key);
      const v = String(value);
      if (size(k, v) > quota) {
        throw Object.assign(new Error('the item is larger than cacheStorage'), { name: 'QuotaExceededError' });
      }
      remove(k);
      entries.set(k, v);
      used += size(k, v);
      while (used > quota) remove(entries.keys().next().value);
    },
    removeItem: (key) => remove(String(key)),
    clear: () => {
      entries.clear();
      used = 0;
    },
    bytes: () => used,
    snapshot: () => Object.fromEntries(entries),
  };
  for (const [k, v] of Object.entries(initial)) cache.setItem(k, v);
  return cache;
}

/** The app gives cacheStorage to no package that still has the old script names. */
function hasCacheStorage(pluginDir) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
    return Object.keys(manifest.script || {}).some((key) => key.includes('.'));
  } catch (e) {
    return false;
  }
}

// ------------------------------------------------------------- the network

// Runs in a child process so that fetch can be synchronous, as in the app.
const CHILD = `
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c)).on('end', async () => {
  const q = JSON.parse(Buffer.concat(chunks));
  const out = (o) => process.stdout.write(JSON.stringify(o));
  try {
    const { localAddress } = require(${JSON.stringify(require.resolve('./check.js'))});
    const url = new URL(q.url);
    const http = url.protocol === 'http:';
    const addresses = await require('dns').promises.lookup(q.host, { all: true });
    const found = http ? addresses.filter((a) => localAddress(a.address)) : addresses;
    if (!found.length) return out({ error: 'BlockedHostError' });
    const pinned = (host, options, done) => (options.all ? done(null, found) : done(null, found[0].address, found[0].family));
    const req = (http ? require('http') : require('https')).request(q.url, { method: q.method, headers: q.headers, lookup: pinned, agent: false, signal: AbortSignal.timeout(q.timeout) });
    // The app names itself and unpacks gzip.
    if (!req.hasHeader('user-agent')) req.setHeader('user-agent', 'Hilody (+https://github.com/hilody/hilody)');
    req.setHeader('accept-encoding', 'gzip');
    if (q.body) req.setHeader('content-length', Buffer.byteLength(q.body));
    req.end(q.body || undefined);
    const res = await new Promise((resolve, reject) => req.on('response', resolve).on('error', reject));
    const parts = [];
    let size = 0;
    const gzip = /^gzip$/i.test(res.headers['content-encoding'] || '');
    for await (const part of gzip ? res.pipe(require('zlib').createGunzip()) : res) {
      size += part.length;
      if (size > ${MAX_RESPONSE}) {
        req.destroy();
        return out({ error: 'InvalidResponseError' });
      }
      parts.push(part);
    }
    const headers = {};
    for (const [k, v] of Object.entries(res.headers)) headers[k] = [].concat(v).join(', ');
    out({ status: res.statusCode, headers, body: Buffer.concat(parts).toString('base64') });
  } catch (e) {
    out({ error: 'NetworkError' });
  }
});`;

const MESSAGES = {
  NetworkError: 'network request failed',
  BlockedHostError: 'host is not allowed',
  InvalidRequestError: 'the request was rejected',
  InvalidResponseError: 'the response was refused',
  TooManyRequestsError: 'too many requests in one run',
};

function makeFetch(host) {
  const fail = (name) => ({ error: name, message: MESSAGES[name] });
  return function send(url, options) {
    const method = String(options.method === null || options.method === undefined ? 'GET' : options.method).toUpperCase();
    if (method !== 'GET' && method !== 'POST') return { error: 'TypeError', message: 'method must be GET or POST' };
    for (const list of [options.headers, options.queries]) {
      if (!list || list.reduce((sum, [k, v]) => sum + Buffer.byteLength(k) + Buffer.byteLength(v), 0) > MAX_PAIRS_BYTES) return fail('InvalidRequestError');
    }
    const headers = {};
    const names = {};
    for (const [name, value] of options.headers) {
      if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || !/^[\t\x20-\x7e]*$/.test(value)) return fail('InvalidRequestError');
      const key = name.toLowerCase();
      if (FORBIDDEN_HEADERS.test(key)) continue;
      delete headers[names[key]];
      names[key] = name;
      headers[name] = value;
    }
    let body = options.body;
    if (options.bodyIsJson && !names['content-type']) headers['content-type'] = 'application/json';
    if (method === 'GET' && body) return fail('InvalidRequestError');
    if (body !== null && Buffer.byteLength(body) > MAX_REQUEST_BODY) return fail('InvalidRequestError');
    const parsed = networkUrl(url);
    if (!parsed) {
      const port = Number(/^https?:\/\/(?:\[[^\]]*\]|[^/?#:[\]]*):(\d+)(?=[/?#]|$)/i.exec(url)?.[1] ?? 1);
      if (port < 1 || port > 65535 || (/^[a-z][a-z\d+.-]*:\/\//i.test(url) && (!/^https?:/i.test(url) || /^[^/]+\/\/[^/?#]*@/.test(url)))) {
        return fail('BlockedHostError');
      }
      return fail('InvalidRequestError');
    }
    if (options.queries.length) {
      // Percent-encoded as the app does: a space is %20, never +.
      const encode = (t) => encodeURIComponent(t.toWellFormed()).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
      const query = options.queries.map(([k, v]) => `${encode(k)}=${encode(v)}`).join('&');
      parsed.search = parsed.search ? `${parsed.search.slice(1)}&${query}` : query;
    }
    if (host.sends >= MAX_SENDS) return fail('TooManyRequestsError');
    host.sends++;
    const name = parsed.hostname.replace(/^\[|\]$/g, '');
    if (host.fake && parsed.protocol === 'http:' && !localHost(parsed.hostname)) {
      host.requests.push({ method, url: parsed.href, headers, body, blocked: true });
      return fail('BlockedHostError');
    }
    host.requests.push({ method, url: parsed.href, headers, body });
    if (PRINTED_OBJECT.test(`${parsed.href} ${JSON.stringify(headers)} ${body}`)) host.objectSent = parsed.href;
    const left = Math.max(1, host.deadline - Date.now());
    const timeout = options.timeout >= 1 ? Math.min(Math.trunc(options.timeout), left) : left;
    let reply;
    if (host.fake) {
      const entry = host.fake.find((f) => !f.used && parsed.href.includes(f.url || '') && (!f.method || f.method.toUpperCase() === method));
      if (!entry) {
        host.unanswered.push(`${method} ${parsed.href}`);
        return fail('NetworkError');
      }
      if (entry.once) entry.used = true;
      if (entry.error) return fail('NetworkError');
      const text = typeof entry.body === 'string' ? entry.body : entry.body === undefined ? '' : JSON.stringify(entry.body);
      const lower = {};
      for (const [k, v] of Object.entries(entry.headers || {})) lower[k.toLowerCase()] = String(v);
      reply = { status: entry.status || 200, headers: lower, body: Buffer.from(text).toString('base64') };
    } else {
      try {
        reply = JSON.parse(execFileSync(process.execPath, ['-e', CHILD], {
          input: JSON.stringify({ url: parsed.href, host: name, method, headers, body, timeout }),
          maxBuffer: 8 * MIB,
          timeout: timeout + 2000,
        }));
      } catch (e) {
        return fail('NetworkError');
      }
      if (reply.error === 'BlockedHostError') host.requests.at(-1).blocked = true;
      if (reply.error) return fail(reply.error);
    }
    if (Buffer.from(reply.body, 'base64').length > MAX_RESPONSE) return fail('InvalidResponseError');
    const id = host.bodies.push(Buffer.from(reply.body, 'base64')) - 1;
    return { id, status: reply.status, url: parsed.href, headers: reply.headers, stream: options.stream && host.kind === 'ai-chat' };
  };
}

// An object put into a text: the script took its input for a string.
const PRINTED_OBJECT = /\[object(?: |%20|\+)Object\]|%5Bobject(?:%20|\+)Object%5D/i;

// Printed after every run: where this tool is kinder than the app.
const NOT_CHECKED = `not checked here:
  - the engine is Node, not QuickJS: syntax or built-ins only one of them has
  - memory (the app gives a script 32 MiB) and stack
  - streams: the whole body is read first; the app allows 2 open streams, 16 MiB
    of a stream (here 4 MiB) and stops a stream that goes quiet
  - the pause after a 429, the spacing of requests, retries and the user's consent
  - the addresses a name resolves to, with --fake
  - romanize letters, digits and ruby; lyrics text that parses to no line`;

// ------------------------------------------------------------- the globals

// Evaluated inside the sandbox; `n` are the functions of this process. They
// take and give strings only.
const PRELUDE = `(function (n, streaming) {
  'use strict';
  var parse = JSON.parse, stringify = JSON.stringify;
  function fail(name, message) {
    var e = name === 'TypeError' ? new TypeError(message) : name === 'RangeError' ? new RangeError(message) : new Error(message);
    if (e.name !== name) Object.defineProperty(e, 'name', { value: name, writable: true, configurable: true });
    return e;
  }
  function call(out) {
    var r = parse(out);
    if (r.throws) throw fail(r.throws, r.message);
    return r.value;
  }
  function define(name, value) {
    Object.defineProperty(globalThis, name, { value: value, writable: true, configurable: true, enumerable: false });
  }
  /** Null past the most properties the app takes, null values included. */
  function pairs(object) {
    if (object !== undefined && object !== null && typeof object !== 'object') throw new TypeError('fetch: headers and queries must be objects');
    var out = [], walked = 0;
    for (var key in object || {}) {
      if (++walked > ${MAX_PAIRS}) return null;
      if (object[key] !== null && object[key] !== undefined) out.push([key, String(object[key])]);
    }
    return out;
  }
  define('fetch', function fetch(url, options) {
    options = options || {};
    var body = options.body === undefined || options.body === null ? null : options.body;
    var isObject = body !== null && typeof body === 'object';
    if (body !== null && !isObject && typeof body !== 'string') throw new TypeError('fetch: body must be a string or an object');
    var r = call(n.fetch(String(url), stringify({
      method: options.method, headers: pairs(options.headers), queries: pairs(options.queries),
      body: body === null ? null : isObject ? stringify(body) : String(body), bodyIsJson: isObject,
      timeout: options.timeout, stream: options.stream === true
    })));
    var headers = Object.freeze(r.headers);
    var common = {
      status: r.status, ok: r.status >= 200 && r.status <= 299, url: r.url, headers: headers,
      header: function (name) {
        var key = String(name).toLowerCase();
        return Object.prototype.hasOwnProperty.call(headers, key) ? headers[key] : null;
      }
    };
    if (r.stream) {
      var rest = call(n.body(r.id, '')), closed = false;
      common.readLine = function () {
        if (closed || rest === '') return null;
        var m = /\\r\\n|\\n|\\r/.exec(rest);
        var line = m ? rest.slice(0, m.index) : rest;
        rest = m ? rest.slice(m.index + m[0].length) : '';
        return line;
      };
      common.read = function () {
        if (closed || rest === '') return null;
        var chunk = rest; rest = ''; return chunk;
      };
      common.text = function () { var all = closed ? '' : rest; rest = ''; return all; };
      common.close = function () { closed = true; };
    } else {
      var text, b64;
      common.text = function (charset) {
        if (text === undefined) {
          if (b64 !== undefined) throw new Error('the body was already read as base64');
          text = call(n.body(r.id, charset ? String(charset) : ''));
        }
        return text;
      };
      common.json = function () { return parse(common.text()); };
      common.base64 = function () {
        if (b64 === undefined) {
          if (text !== undefined) throw new Error('the body was already read as text');
          b64 = call(n.base64(r.id));
        }
        return b64;
      };
    }
    return Object.freeze(common);
  });
  define('atob', function atob(text) { return call(n.atob(String(text))); });
  define('btoa', function btoa(text) { return call(n.btoa(String(text))); });
  define('sleep', function sleep(ms) { n.sleep(Number(ms)); });
  define('load', function load(name) { n.load(String(name)); });
  define('localConfig', Object.freeze({
    getItem: function (key) { return parse(n.config(String(key))); }
  }));
  define('localStorage', Object.freeze({
    getItem: function (key) { return call(n.storage('get', String(key), '')); },
    setItem: function (key, value) { call(n.storage('set', String(key), String(value))); },
    removeItem: function (key) { call(n.storage('remove', String(key), '')); },
    clear: function () { call(n.storage('clear', '', '')); }
  }));
  define('cacheStorage', Object.freeze({
    getItem: function (key) { return call(n.cache('get', String(key), '')); },
    setItem: function (key, value) { call(n.cache('set', String(key), String(value))); },
    removeItem: function (key) { call(n.cache('remove', String(key), '')); },
    clear: function () { call(n.cache('clear', '', '')); }
  }));
  define('Html', Object.freeze({ parse: function () { throw new Error(n.cannot('Html.parse (CSS selectors)')); } }));
  if (streaming) {
    define('emit', function emit(value) {
      var text = stringify(value);
      if (typeof text !== 'string') throw new TypeError('emit: the value must be JSON-serialisable');
      call(n.emit(text));
    });
  }
  function format(a) {
    if (typeof a === 'string') return a;
    if (a !== null && typeof a === 'object' && !(a instanceof Error)) {
      try { var s = stringify(a); if (typeof s === 'string') return s; } catch (e) {}
    }
    return String(a);
  }
  function log() { n.log(Array.prototype.map.call(arguments, format).join(' ')); }
  define('console', { log: log, info: log, warn: log, error: log, debug: log });
  define('Log', { log: log });

  var made = new WeakSet();
  function brand(o) { Object.freeze(o); made.add(o); return o; }
  var kinds = ${JSON.stringify(ERROR_KINDS)};
  Object.defineProperty(globalThis, 'Response', { value: Object.freeze({
    success: function (data) { return brand({ ok: true, data: data }); },
    error: function (message, options) {
      var o = options !== null && typeof options === 'object' ? options : {};
      var r = o.retryAfterSec;
      return brand({ ok: false, message: String(message), kind: kinds.indexOf(o.kind) >= 0 ? o.kind : 'server',
        unknownKind: o.kind !== undefined && kinds.indexOf(o.kind) < 0 ? String(o.kind).slice(0, 40) : null,
        retryAfterSec: typeof r === 'number' && isFinite(r) && r >= 0 ? Math.min(Math.floor(r), 4294967295) : null });
    }
  }) });
  define('__run', function (input) {
    if (typeof globalThis.execute !== 'function') throw new Error('the entry script must define a global function execute(input)');
    var out = globalThis.execute(parse(input));
    if (!made.has(out)) throw new Error('execute must return Response.success or Response.error');
    if (out.ok) {
      var data = stringify(out.data);
      return stringify({ ok: true, json: data === undefined ? 'null' : data });
    }
    return stringify({ ok: false, message: out.message.slice(0, 1000), kind: out.kind, retryAfterSec: out.retryAfterSec, unknownKind: out.unknownKind });
  });
})`;

function wallTime(manifest, key) {
  const block = key === 'romanize.lines' ? manifest.root.romanize : manifest.root.translate;
  switch (manifest.kind) {
    case 'lyrics': return 30900;
    case 'metadata': return 30000;
    case 'ai-chat': return 300000;
    case 'streaming': return key === 'music.suggest' ? 5900 : 20900;
    default: return Math.min(90000, ((block && block.timeoutSec) || 15) * 1000 + 900);
  }
}

/** Settings as a script reads them: the saved value, else the manifest default. */
function settings(manifest, saved, notes) {
  const values = {};
  for (const field of manifest.config) {
    const own = Object.prototype.hasOwnProperty.call(saved, field.key) && saved[field.key] !== null;
    let value = own ? saved[field.key] : manifest.root.config[field.key].default;
    if (value === undefined) value = null;
    // A custom select takes what the user typed next to its options.
    const typed = field.mode === 'select' && field.custom && typeof value === 'string' && within(value, 1, 200);
    if (own && !typed && !valueFits(field, value)) {
      notes.push(`config: "${field.key}" does not fit its field, the script reads null`);
      value = null;
    }
    values[field.key] = value;
  }
  for (const key of Object.keys(saved)) {
    if (!manifest.config.some((f) => f.key === key)) notes.push(`config: "${key}" is not a setting of this plugin`);
  }
  const missing = manifest.config.filter((f) => f.required && f.mode !== 'toggle').filter((f) => {
    const v = values[f.key];
    return v === null || (typeof v === 'string' && !v.trim()) || (typeof v === 'object' && !Object.keys(v).length);
  }).map((f) => f.key);
  return { values, missing };
}

// ----------------------------------------------------- what the app accepts
// These mirror the app's Dart readers (online/data/contract, lyrics, song
// lookup and chat). tools/checks/templates/result_verdicts.json holds cases
// with the app's own verdict.

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isSet = (v) => v !== undefined && v !== null;
const runes = (s) => [...s].length;
const clean = (v) => (typeof v === 'string' ? cleanText(v) : '');
const within = (s, min, max) => runes(s) >= min && runes(s) <= max;
const isWhole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const isToken = (v) => typeof v === 'string' && v !== '' && Buffer.byteLength(v) <= 8192;

/** A link a card may carry: https, printable ASCII, no user, no written port. */
function webLink(value, max) {
  if (typeof value !== 'string' || value.length > max || !/^[\x21-\x7e]+$/.test(value) || !/^https:/i.test(value)) return null;
  // A written port is refused, ":443" included.
  if (/^https:\/\/(\[[^\]]*\]|[^/?#:]*):/i.test(value)) return null;
  return networkUrl(value);
}

/** An id is handed back to the plugin untouched: it is checked, never trimmed. */
const badId = (id) => typeof id !== 'string' || !within(id, 1, MAX_ID) || /\p{Cc}/u.test(id) || id === '.' || id === '..'
  || id.includes('://') || id.startsWith('//') || !id.isWellFormed();

/** Why the app drops this card, or null. */
function cardProblem(card) {
  if (!isObject(card)) return 'a card must be an object';
  if (isSet(card.kind) && !['track', 'album', 'playlist', 'artist'].includes(card.kind)) return `unknown kind "${card.kind}"`;
  if (badId(card.id)) return `bad "id" (1 to ${MAX_ID} characters, not a URL)`;
  if (!within(clean(card.title), 1, 300)) return '"title" must be 1 to 300 characters';
  return null;
}

// The shapes of the old contract. The repository's page validator refuses them
// with these same functions.

/** One album, as {id?, title}. */
function albumShapeProblem(card) {
  if (card.albums !== undefined) return '"albums" is gone, send "album": {"id"?, "title"}';
  return isSet(card.album) && !isObject(card.album) ? '"album" must be {"id"?, "title"}' : null;
}

const pageShapeProblem = (data) => (isSet(data.sections) && isSet(data.items) ? 'a page sends "sections" or "items", not both' : null);

const moreShapeProblem = (more) => (isObject(more) && more.filter !== undefined ? '"more.filter" is gone, give the search filter a "kind"' : null);

// What a detail answer carried at the top before its header moved into "info".
const OLD_DETAIL_KEYS = ['kind', 'id', 'title', 'subtitle', 'artist', 'artists', 'artworkUrl', 'webUrl', 'description', 'year', 'trackCount', 'items'];

/** Why an `album`, `playlist` or `artist` answer has not the shape {info, tracks?, sections?, next?}. */
function detailShapeProblem(data, input) {
  const old = OLD_DETAIL_KEYS.filter((key) => data[key] !== undefined);
  if (old.length) return `the answer is {info, tracks?, sections?, next?}: move or remove "${old.join('", "')}"`;
  if (input && isSet(input.next)) return data.info === undefined ? null : 'a later page sends no "info"';
  if (!isObject(data.info)) return '"info" must be an object on the first page';
  if (data.info.kind !== undefined || data.info.id !== undefined) return '"info" has no "kind" or "id"';
  return within(clean(data.info.title), 1, 300) ? null : '"info.title" (1 to 300) is required on the first page';
}

/** Notes the optional fields the app reads as absent. */
function cardFields(card, where, host, out) {
  const drop = (why) => out.dropped.push(`${where}: ${why}`);
  for (const [name, max] of [['subtitle', 300], ['artist', 200]]) {
    if (isSet(card[name]) && (typeof card[name] !== 'string' || runes(clean(card[name])) > max)) drop(`"${name}" is ignored (not a string of at most ${max})`);
  }
  const album = albumShapeProblem(card);
  if (album) out.refused.push(`${where}: ${album}`);
  else if (isSet(card.album) && !within(clean(card.album.title), 1, 300)) drop('"album" is ignored ("title" must be 1 to 300 characters)');
  else if (isSet(card.album?.id) && badId(card.album.id)) drop(`"album.id" is ignored (a string of 1 to ${MAX_ID} characters, not a URL)`);
  if (isSet(card.artists)) {
    if (!Array.isArray(card.artists)) drop('"artists" is ignored (a list of {title, id?})');
    else {
      if (card.artists.length > 10) drop('"artists": only 10 are kept');
      card.artists.slice(0, 10).forEach((a, i) => {
        if (!isObject(a) || !within(clean(a.title), 1, 200)) drop(`"artists" #${i + 1} is ignored ("title" must be 1 to 200 characters)`);
        else if (isSet(a.id) && badId(a.id)) drop(`"artists" #${i + 1}: "id" is ignored (a string, not a URL)`);
      });
    }
  }
  if (isSet(card.plays) && !isWhole(card.plays, 0, 10000000000000)) drop('"plays" is ignored (a whole number from 0)');
  if (isSet(card.durationMs) && !isWhole(card.durationMs, 1, MAX_DURATION_MS)) drop('"durationMs" is ignored (whole milliseconds, 24 h at most)');
  for (const name of ['artworkUrl', 'webUrl']) {
    if (!isSet(card[name]) || card[name] === '') continue;
    if (name === 'artworkUrl') {
      if (!mediaUrl(card[name], true)) drop('"artworkUrl" is ignored (printable ASCII, no user info, http only locally)');
    } else if (!webLink(card[name], MAX_LINK)) drop('"webUrl" is ignored (https, no port, printable ASCII)');
  }
}

function scriptRef(manifest, name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(name) || name === '.' || name === '..') return false;
  const scripts = manifest.scripts;
  let key = name;
  if (!Object.prototype.hasOwnProperty.call(scripts, name)) {
    const keys = Object.keys(scripts).filter((k) => scripts[k] === name);
    if (keys.length !== 1) return false;
    [key] = keys;
  }
  // Names with a dot are the app's, and so are their files.
  return !Object.keys(scripts).some((k) => k.includes('.') && scripts[k] === scripts[key]);
}

/** A `{script, input?}` call the app can run. */
function isCall(manifest, raw) {
  const input = isSet(raw.input) ? raw.input : '';
  return scriptRef(manifest, raw.script) && typeof input === 'string' && Buffer.byteLength(input) <= 8192;
}

/** The cards of a list; returns how many the app keeps. */
function checkList(list, where, ctx, { max = 200, tracksOnly = false } = {}) {
  const seen = new Set();
  list.forEach((card, i) => {
    const at = `${where} card #${i + 1}`;
    const problem = cardProblem(card)
      || (tracksOnly && isSet(card.kind) && card.kind !== 'track' ? 'not a track' : null)
      || (seen.has(card.id) ? 'repeated id' : null);
    if (problem) return ctx.out.dropped.push(`${at}: ${problem}`);
    seen.add(card.id);
    if (seen.size <= max) cardFields(card, at, ctx.host, ctx.out);
    return undefined;
  });
  if (seen.size > max) ctx.out.dropped.push(`${where}: only ${max} cards are kept`);
  return Math.min(seen.size, max);
}

/** The sections of a page; returns how many the app keeps. */
function checkSections(sections, ctx, lazy) {
  if (sections.length > 20) ctx.out.dropped.push('only the first 20 sections are read');
  let kept = 0;
  sections.slice(0, 20).forEach((section, i) => {
    const where = `section #${i + 1}`;
    if (!isObject(section)) return ctx.out.dropped.push(`${where}: not an object`);
    if (isSet(section.more)) {
      const old = moreShapeProblem(section.more);
      if (old) ctx.out.refused.push(`${where}: ${old}`);
      else if (!lazy) ctx.out.dropped.push(`${where}: the app reads no "more" on music.search`);
      else if (!isObject(section.more) || !isCall(ctx.manifest, section.more)) ctx.out.dropped.push(`${where}: "more" needs a "script" of your own and a string "input"`);
    }
    if (!Array.isArray(section.items)) {
      if (lazy && isCall(ctx.manifest, section)) kept++;
      else ctx.out.dropped.push(`${where}: no "items"${lazy ? ' and no usable "script" with a string "input"' : ''}`);
    } else if (checkList(section.items, where, ctx)) {
      kept++;
    } else {
      ctx.out.dropped.push(`${where}: no valid card`);
    }
    return undefined;
  });
  return kept;
}

/** "next": returns false for a type the app refuses. */
function checkNext(data, ctx) {
  const { out, input } = ctx;
  if (!isSet(data.next)) return true;
  if (typeof data.next !== 'string') {
    out.refused.push('"next" must be a string or null');
    return false;
  }
  if (!isToken(data.next) || (input && data.next === input.next)) out.dropped.push('"next" is ignored (empty, too long or the same as before)');
  return true;
}

function checkPage(data, ctx, search) {
  const { out } = ctx;
  if (!isObject(data)) return out.refused.push('the output must be a page object {sections?, items?, next?}');
  for (const name of ['sections', 'items']) {
    if (isSet(data[name]) && !Array.isArray(data[name])) return out.refused.push(`"${name}" must be an array`);
  }
  if (pageShapeProblem(data)) return out.refused.push(pageShapeProblem(data));
  const sections = data.sections && data.sections.length;
  if (!sections && !data.items) return out.refused.push('a page needs non-empty "sections" or an "items" array');
  if (!checkNext(data, ctx)) return undefined;
  const kept = sections ? checkSections(data.sections, ctx, !search) : checkList(data.items, 'items', ctx);
  if (!kept) ctx.empty = true;
  if (search && Array.isArray(data.filters)) {
    data.filters.forEach((f, i) => {
      if (i >= 20 || !isObject(f) || !within(clean(f.title), 1, 50) || !isToken(f.input)) out.dropped.push(`filter #${i + 1}: needs "title" (1-50) and "input"; 20 at most`);
      else if (isSet(f.kind) && !['track', 'album', 'artist', 'playlist'].includes(f.kind)) out.dropped.push(`filter #${i + 1}: unknown "kind" is ignored`);
    });
  }
  return undefined;
}

function checkLyrics(data, ctx) {
  const { out } = ctx;
  if (data === null) return void (ctx.empty = true);
  if (!isObject(data)) return void out.refused.push('lyrics output must be an object or null');
  if (isSet(data.instrumental) && typeof data.instrumental !== 'boolean') return void out.refused.push('"instrumental" must be a boolean');
  if (data.instrumental === true) return;
  if (typeof data.data !== 'string') return void out.refused.push('"data" must be a string');
  if (isSet(data.type) && typeof data.type !== 'string') return void out.refused.push('"type" must be a string');
  if (Buffer.byteLength(data.data) > MIB) return void out.refused.push('"data" is larger than 1 MiB');
  if (!data.data.trim()) {
    ctx.empty = true;
    out.dropped.push('"data" is blank: read as no lyrics');
  }
  for (const name of ['romanized', 'ruby']) {
    if (data[name] !== undefined && Buffer.byteLength(JSON.stringify(data[name])) > MIB / 2) out.dropped.push(`"${name}" is over 512 KiB`);
  }
}

const LYRICS_CONTROLS = /[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g;

function checkLyricsSearch(data, ctx) {
  const { out } = ctx;
  if (!Array.isArray(data)) return void out.refused.push('search output must be an array');
  const label = (v) => (typeof v === 'string' ? v.replace(LYRICS_CONTROLS, '').replace(/\s+/g, ' ').trim() : '');
  const seen = new Set();
  for (let i = 0; i < data.length; i++) {
    if (seen.size >= 20) {
      out.dropped.push('results past the 20th are ignored');
      break;
    }
    const item = data[i];
    const drop = (why) => out.dropped.push(`result #${i + 1}: ${why}`);
    if (!isObject(item)) {
      drop('must be an object');
      continue;
    }
    const id = item.id;
    let problem = null;
    if (typeof id !== 'string' || !id.trim() || runes(id) > MAX_ID || /[\x00-\x1f\x7f]/.test(id)) problem = `"id" must be a string of 1 to ${MAX_ID} characters`;
    else if (!within(label(item.title), 1, 512)) problem = '"title" must be 1 to 512 characters';
    else if (!within(label(item.artist), 1, 512)) problem = '"artist" must be 1 to 512 characters';
    else if (isSet(item.album) && typeof item.album !== 'string') problem = '"album" must be a string';
    else if (isSet(item.durationMs) && !(Number.isSafeInteger(item.durationMs) && item.durationMs > 0)) problem = '"durationMs" must be a whole number above 0';
    else if (isSet(item.lyrics) && (typeof item.lyrics !== 'string' || Buffer.byteLength(item.lyrics) > MIB)) problem = '"lyrics" must be a string of at most 1 MiB';
    else if (seen.has(id)) problem = '"id" repeats an earlier result';
    if (problem) drop(problem);
    else {
      seen.add(id);
      if (item.durationMs > MAX_DURATION_MS) drop('"durationMs" is ignored (24 h at most)');
      if (isSet(item.artworkUrl) && item.artworkUrl !== '' && !mediaUrl(item.artworkUrl, true)) {
        drop('"artworkUrl" is ignored (printable ASCII, no user info, http only locally)');
      }
    }
  }
  if (!data.length) ctx.empty = true;
  else if (!seen.size) out.refused.push('no result is valid');
}

function checkTranslate(data, ctx) {
  const { out, input } = ctx;
  const lines = (input && input.lines) || [];
  if (!Array.isArray(data)) return void out.refused.push('translate output must be an array');
  if (data.length !== lines.length) return void out.refused.push(`${data.length} items for ${lines.length} lines`);
  let empty = 0;
  let full = 0;
  let echo = lines.length > 0;
  for (let i = 0; i < data.length; i++) {
    const item = data[i];
    if (!isObject(item) || typeof item.text !== 'string') return void out.refused.push(`item #${i + 1} has no string "text"`);
    const text = cleanText(item.text.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ').replace(/\t+/g, ' '));
    const source = String(lines[i]);
    if (text.length > 4 * source.length + 200) return void out.refused.push(`item #${i + 1}: "text" is too long`);
    if (source.trim()) {
      full++;
      if (!text) empty++;
    }
    if (text !== source.trim()) echo = false;
  }
  if (empty * 2 > full) out.refused.push('more than half of the lines came back empty');
  // Lines handed back unchanged after a failed request are that failure.
  if (echo) ctx.empty = true;
}

/** A romanized line: a Latin letter, and no letter or digit the source does not hold. */
function latinReading(item, source) {
  if (!isObject(item) || typeof item.text !== 'string' || !item.text.isWellFormed()) return false;
  const text = item.text.replace(/[\r\n\t\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\p{Cc}\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu, '').trim();
  return text.length <= 8 * source.length + 200 && /\p{Script=Latin}/u.test(text);
}

function checkRomanize(data, ctx) {
  const { out, input } = ctx;
  const lines = (input && input.lines) || [];
  if (!Array.isArray(data) || data.length !== lines.length) return void out.refused.push(`romanize output must be an array of ${lines.length} items`);
  let bad = 0;
  data.forEach((item, i) => {
    let why = latinReading(item, String(lines[i])) ? null : '"text" needs Latin letters';
    const segments = why || (input && input.from === 'ko') ? null : item.segments;
    if (isSet(segments) && (!Array.isArray(segments)
      || segments.some((s) => !isObject(s) || typeof s.text !== 'string' || (isSet(s.ruby) && typeof s.ruby !== 'string'))
      || segments.map((s) => s.text).join('') !== lines[i])) why = '"segments" do not join back to the line';
    if (why) {
      bad++;
      out.dropped.push(`item #${i + 1}: ${why}`);
    }
  });
  // A short chunk is never refused for its bad lines.
  if (lines.length >= 4 && bad * 2 > lines.length) out.refused.push('more than half of the lines are unusable');
  if (lines.length && bad === lines.length) ctx.empty = true;
  out.notes.push('romanize: only the shape is checked here, the app also checks letters, digits and ruby');
}

/** The optional fields of a detail header; the app reads a wrong one as absent. */
function checkHeader(info, ctx) {
  const drop = (why) => ctx.out.dropped.push(`info: ${why}`);
  cardFields(info, 'info', ctx.host, ctx.out);
  if (isSet(info.year) && !isWhole(info.year, 1000, 9999)) drop('"year" is ignored (a whole number)');
  if (isSet(info.trackCount) && !isWhole(info.trackCount, 0, 1000000)) drop('"trackCount" is ignored (a whole number from 0)');
  if (isSet(info.description) && (typeof info.description !== 'string' || runes(info.description) > 5000)) {
    drop('"description" is ignored or cut (a string of at most 5000 characters)');
  }
}

function checkDetail(data, ctx) {
  const { out, input } = ctx;
  if (!isObject(data)) return void out.refused.push('the output must be an object {info, tracks?, sections?, next?}');
  const problem = detailShapeProblem(data, input);
  if (problem) return void out.refused.push(problem);
  const { tracks } = data;
  if (isSet(tracks) && !Array.isArray(tracks)) return void out.refused.push('"tracks" must be an array');
  if (isSet(data.sections) && !Array.isArray(data.sections)) return void out.refused.push('"sections" must be an array');
  if (!checkNext(data, ctx)) return;
  if (isObject(data.info) && !isSet(input?.next)) checkHeader(data.info, ctx);
  const kept = tracks ? checkList(tracks, 'tracks', ctx, { max: 500, tracksOnly: true }) : 0;
  const sections = data.sections ? checkSections(data.sections, ctx, true) : 0;
  if (!kept && !sections) ctx.empty = true;
}

function checkHome(data, ctx) {
  const { out, manifest } = ctx;
  if (!Array.isArray(data)) return void out.refused.push('home output must be an array of tabs: send one page as one tab');
  let good = 0;
  data.forEach((tab, i) => {
    if (good < 20 && isObject(tab) && within(clean(tab.title), 1, 50) && isCall(manifest, tab)) good++;
    else out.dropped.push(`tab #${i + 1}: needs "title" (1-50), "script" naming a script of your own and a string "input"; 20 at most`);
  });
  if (!good) out.refused.push('home has no usable tab');
}

function checkGenre(data, ctx) {
  const { out, input } = ctx;
  if (input && input.input !== undefined) return void checkPage(data, ctx, false);
  if (!Array.isArray(data)) return void out.refused.push('the genre list must be an array');
  let good = 0;
  data.forEach((g, i) => {
    if (good < 200 && isObject(g) && within(clean(g.title), 1, 100) && isToken(g.input)) good++;
    else out.dropped.push(`genre #${i + 1}: needs "title" (1-100) and "input"; 200 at most`);
  });
  if (!good) out.refused.push('no genre is valid');
}

const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_VALUE = /^[\t\x20-\x7e]*$/;

function checkStream(data, ctx) {
  const { out, host } = ctx;
  if (!isObject(data)) return void out.refused.push('stream output must be an object');
  if (!isToken(data.url) || !mediaUrl(data.url)) {
    out.refused.push('"url" must be an absolute http or https URL without user info (http only locally)');
  }
  if (isSet(data.headers)) {
    const entries = isObject(data.headers) ? Object.entries(data.headers) : null;
    if (!entries || entries.length > 20 || entries.some(([k, v]) => typeof v !== 'string' || !HEADER_NAME.test(k) || !HEADER_VALUE.test(v))) {
      out.refused.push('"headers" must be at most 20 pairs of a header name and a printable ASCII string');
    }
  }
  const mime = typeof data.mimeType === 'string' && data.mimeType.length <= 200 && !/\p{Cc}/u.test(data.mimeType)
    ? data.mimeType.split(';')[0].trim().toLowerCase() : '';
  if (!/^(audio|video|application)\/[a-z0-9!#$&^_.+-]+$/.test(mime)) out.refused.push('"mimeType" is missing or malformed');
  else if (!PLAYABLE.includes(mime)) out.refused.push(`"${mime}" is a type the app cannot play`);
  if (isSet(data.bitrate) && !isWhole(data.bitrate, 1, Number.MAX_SAFE_INTEGER)) out.dropped.push('"bitrate" is ignored (positive whole number)');
  if (isSet(data.expiresAtMs) && !isWhole(data.expiresAtMs, 1, 8640000000000000)) out.dropped.push('"expiresAtMs" is ignored (UTC milliseconds)');
}

function checkSuggestions(data, ctx) {
  if (!Array.isArray(data)) return void ctx.out.refused.push('autocomplete output must be an array of strings');
  const seen = new Set();
  data.forEach((s, i) => {
    const text = clean(s);
    if (seen.size < 10 && within(text, 1, 200) && !seen.has(text)) seen.add(text);
    else ctx.out.dropped.push(`suggestion #${i + 1}: 1 to 200 characters, no repeats, 10 are kept`);
  });
  if (!seen.size) ctx.empty = true;
}

const SONG_BREAKS = /[\t\n\v\f\r\u0085\u2028\u2029]/g;
const SONG_BLANKS = /[\u034f\u115f\u1160\u2800\u3164\uffa0]/g;

function songClean(raw) {
  const text = raw.replace(SONG_BREAKS, ' ').replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '')
    .replace(SONG_BLANKS, '').replace(/\s+/g, ' ').trim();
  return /^[\ufe00-\ufe0f\u{e0100}-\u{e01ef} ]+$/u.test(text) ? '' : text;
}

function releaseDate(value) {
  const m = typeof value === 'string' && /^(\d{4})(-(\d\d)(-(\d\d))?)?$/.exec(value);
  if (!m || m[1] < 1000 || m[1] > 2100) return false;
  const date = new Date(Date.UTC(m[1], (m[3] || 1) - 1, m[5] || 1));
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function checkSongs(data, ctx, json) {
  const { out, host } = ctx;
  if (Buffer.byteLength(json) > 256 * 1024) return void out.refused.push('song output is over 256 KiB');
  if (!Array.isArray(data)) return void out.refused.push('song output must be an array');
  const text = (v) => (typeof v === 'string' && v.isWellFormed() ? songClean(v) : '');
  const names = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every((a) => within(text(a), 1, 300));
  const tooLong = (name, artists) => Buffer.byteLength(name) + Buffer.byteLength(artists.map(text).join('; ')) > 2048;
  const seen = new Set();
  let kept = 0;
  for (let i = 0; i < data.length; i++) {
    if (kept >= 10) {
      out.dropped.push('candidates after the 10th are dropped');
      break;
    }
    const song = data[i];
    const where = `candidate #${i + 1}`;
    const drop = (why) => out.dropped.push(`${where}: ${why}`);
    if (!isObject(song)) {
      drop('not an object');
    } else if (typeof song.id !== 'string' || !within(song.id, 1, MAX_ID) || /[\p{Cc}\p{Cf}\u2028\u2029]/u.test(song.id) || !song.id.isWellFormed()) {
      drop(`"id" must be 1 to ${MAX_ID} visible characters`);
    } else if (!within(text(song.title), 1, 300) || !names(song.artists)) {
      drop('needs "title" and 1 to 20 "artists" of 1 to 300 characters');
    } else if (tooLong(text(song.title), song.artists)) {
      drop('title and artists are over 2 KiB');
    } else if (isSet(song.version) && (typeof song.version !== 'string' || !song.version.isWellFormed()
      || runes(songClean(song.version)) > 200 || (!songClean(song.version) && song.version.trim()))) {
      drop('"version" must be a string of at most 200 visible characters');
    } else if (seen.has(song.id)) {
      drop('repeated "id"');
    } else {
      seen.add(song.id);
      kept++;
      songExtras(song, where, host, out, { text, names, tooLong });
    }
  }
  if (!data.length) ctx.empty = true;
  else if (!kept) out.refused.push('no candidate is valid');
}

/** The parts of a kept candidate the app drops one by one. */
function songExtras(song, where, host, out, { text, names, tooLong }) {
  const drop = (why) => out.dropped.push(`${where}: ${why}`);
  if (isSet(song.durationMs) && !isWhole(song.durationMs, 1, MAX_DURATION_MS)) drop('"durationMs" is ignored');
  const picture = (url, name) => {
    if (!isSet(url)) return;
    if (typeof url !== 'string' || url.length > MAX_LINK || networkUrl(url)?.protocol !== 'https:') {
      drop(name + ' is not shown (https without user info required)');
    }
  };
  picture(song.artworkUrl, '"artworkUrl"');
  if (isSet(song.releases) && !Array.isArray(song.releases)) return void drop('"releases" must be an array');
  (song.releases || []).forEach((r, k) => {
    const at = `release #${k + 1}`;
    if (k >= 50) return k === 50 && drop('releases past the 50th are ignored');
    if (!isObject(r) || !within(text(r.album), 1, 300)) return drop(`${at}: "album" (1-300) is required`);
    const artists = isSet(r.albumArtists) && names(r.albumArtists) ? r.albumArtists : [];
    if (isSet(r.albumArtists) && !artists.length) drop(`${at}: bad "albumArtists"`);
    if (tooLong(text(r.album), artists)) return drop(`${at}: album and album artists are over 2 KiB`);
    if (isSet(r.date) && !releaseDate(r.date)) drop(`${at}: "date" must be YYYY, YYYY-MM or YYYY-MM-DD`);
    for (const [no, total] of [['trackNo', 'trackTotal'], ['discNo', 'discTotal']]) {
      if (!isSet(r[no]) && !isSet(r[total])) continue;
      if (!isWhole(r[no], 1, 999) || (isSet(r[total]) && (!isWhole(r[total], 1, 999) || r[no] > r[total]))) drop(`${at}: bad "${no}" / "${total}"`);
    }
    picture(r.artworkUrl, `${at}: "artworkUrl"`);
    return undefined;
  });
}

function checkChat(data, ctx) {
  const { out, input } = ctx;
  if (!isObject(data)) return void out.refused.push('chat output must be an object');
  const finish = ['stop', 'tool_calls', 'length', 'blocked'].includes(data.finish);
  if (!finish) out.refused.push('"finish" must be stop, tool_calls, length or blocked');
  if (typeof data.text !== 'string') out.refused.push('"text" must be a string');
  const calls = isSet(data.toolCalls) ? data.toolCalls : [];
  if (!Array.isArray(calls) || calls.length > 8) return void out.refused.push('"toolCalls" must be an array of at most 8');
  // Hidden characters are not text.
  // The app's sanitizeText: these show nothing, so they are not text.
  const hidden = /[\x00-\x08\x0b-\x1f\x7f-\x9f\xad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e00ff}\u{e01f0}-\u{e0fff}]/gu;
  if (typeof data.text === 'string' && !data.text.replace(hidden, '').trim()
    && !calls.length && data.finish !== 'blocked') out.refused.push('empty reply');
  const offered = ((input && input.tools) || []).map((t) => t.name);
  calls.forEach((c, i) => {
    if (!isObject(c) || typeof c.name !== 'string') return out.refused.push(`tool call #${i + 1} has no name`);
    if (!offered.includes(c.name) || c.name.length > 64) out.dropped.push(`tool call #${i + 1}: "${c.name}" was not offered`);
    else if (input.toolChoice === 'none') out.dropped.push(`tool call #${i + 1}: no tools in this round`);
    else if (isSet(c.args) && !isObject(c.args)) out.dropped.push(`tool call #${i + 1}: "args" is not an object`);
    return undefined;
  });
}

function validate(manifest, key, ctx, data, json) {
  const readers = {
    'chat.reply': () => checkChat(data, ctx),
    'info.search': () => checkSongs(data, ctx, json),
    'translate.lines': () => checkTranslate(data, ctx),
    'romanize.lines': () => checkRomanize(data, ctx),
    'lyrics.search': () => checkLyricsSearch(data, ctx),
    'lyrics.get': () => checkLyrics(data, ctx),
    'music.lyrics': () => checkLyrics(data, ctx),
    'music.search': () => checkPage(data, ctx, true),
    'music.stream': () => checkStream(data, ctx),
    'music.suggest': () => checkSuggestions(data, ctx),
    'music.home': () => checkHome(data, ctx),
    'music.genre': () => checkGenre(data, ctx),
    'music.album': () => checkDetail(data, ctx),
    'music.playlist': () => checkDetail(data, ctx),
    'music.artist': () => checkDetail(data, ctx),
    'music.link': () => {
      const problem = cardProblem(data);
      if (problem) ctx.out.refused.push(`music.link: ${problem}`);
      else cardFields(data, 'music.link', ctx.host, ctx.out);
    },
  };
  // A source's own scripts and "music.related" answer with a page.
  if (readers[key]) return readers[key]();
  return manifest.kind === 'streaming' ? checkPage(data, ctx, false) : undefined;
}

// --------------------------------------------------------------------- run

function run(target, key, input, { config = {}, fake = null, libs = {} } = {}) {
  const out = { outcome: 'failed', empty: false, refused: [], dropped: [], notes: [], logs: [], emits: [], requests: [] };
  let pkg;
  try {
    pkg = readPackage(target);
  } catch (e) {
    if (e.code === 'ENOENT') out.refused.push(`${target}: no such folder or file`);
    else if (e instanceof Refused) out.refused.push(`the app refuses this package: ${e.place}: ${e.message}`);
    else if (e instanceof RangeError) out.refused.push('the app refuses this package: zip: truncated record');
    else throw e;
    return out;
  }
  const { manifest, scripts } = pkg;
  const entry = manifest.scripts[key];
  if (!entry) {
    out.refused.push(`plugin.json has no script "${key}" (it has: ${Object.keys(manifest.scripts).join(', ')})`);
    return out;
  }
  if ((key === 'lyrics.get' || key === 'music.lyrics') && !(isObject(input) && typeof input.id === 'string')) {
    out.refused.push(`the app calls "${key}" with {"id": "…"}`);
    return out;
  }
  const { values, missing } = settings(manifest, config, out.notes);
  if (missing.length) {
    out.refused.push(`the app does not run a plugin whose required settings are empty: ${missing.join(', ')}`);
    return out;
  }

  const host = {
    kind: manifest.kind, requests: out.requests, notes: out.notes,
    fake: fake && fake.map((f) => ({ ...f })), unanswered: [], bodies: [], sends: 0,
    deadline: Date.now() + wallTime(manifest, key),
  };
  const context = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
  // Node has these, the app's engine does not.
  new vm.Script('delete globalThis.Intl; delete globalThis.WebAssembly;').runInContext(context);
  const cannot = new Set();
  const value = (v) => JSON.stringify({ value: v === undefined ? null : v });
  const thrown = (name, message) => JSON.stringify({ throws: name, message });
  const storage = new Map();
  const cache = createCacheStorage();
  const loaded = new Set([entry]);
  let emitted = 0;
  const evaluate = (code, filename) => new vm.Script(code, { filename }).runInContext(context, {
    timeout: Math.max(1, host.deadline - Date.now()),
  });
  const send = makeFetch(host);
  const natives = {
    atob: (text) => {
      try {
        return value(atob(text));
      } catch (e) {
        return thrown('InvalidCharacterError', 'atob: not base64');
      }
    },
    btoa: (text) => {
      try {
        return value(btoa(text));
      } catch (e) {
        return thrown('InvalidCharacterError', 'btoa: a character is above U+00FF');
      }
    },
    fetch: (url, options) => {
      const r = send(url, JSON.parse(options));
      if (r.error) {
        if (r.error !== 'TypeError') host.failed = host.failed || r.error;
        return thrown(r.error, r.message);
      }
      if (r.status === 429 || r.status === 503) host.rateSeen = r.status;
      return value(r);
    },
    body: (id, charset) => {
      const request = host.bodies[id];
      try {
        return value(new TextDecoder(charset || 'utf-8').decode(request));
      } catch (e) {
        return thrown('RangeError', 'unknown charset');
      }
    },
    base64: (id) => value(host.bodies[id].toString('base64')),
    sleep: (ms) => {
      const left = host.deadline - Date.now();
      if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.min(ms, left));
    },
    // A nested evaluation: an error of the loaded file reaches the caller.
    load: (name) => {
      if (name === 'crypto.js' && libs['crypto.js']) {
        new vm.Script(libs['crypto.js'], { filename: name }).runInContext(context);
        return;
      }
      if (name === 'crypto.js') {
        cannot.add('load("crypto.js") (the CryptoJS bundled in the app)');
        throw new Error('crypto.js is not available in run.js');
      }
      if (!/^[A-Za-z0-9_.-]+\.js$/.test(name) || !scripts.has(name)) throw new Error(`load: no file named ${name} in src/`);
      if (loaded.has(name)) return;
      loaded.add(name);
      new vm.Script(scripts.get(name), { filename: name }).runInContext(context);
    },
    cannot: (what) => {
      cannot.add(what);
      return `${what} is not available in run.js`;
    },
    config: (name) => JSON.stringify(values[name] === undefined ? null : values[name]),
    storage: (action, name, text) => {
      if (action === 'get') return value(storage.has(name) ? storage.get(name) : null);
      if (action === 'remove') storage.delete(name);
      if (action === 'clear') storage.clear();
      if (action === 'set') {
        const size = [...storage].filter(([k]) => k !== name).concat([[name, text]])
          .reduce((n, [k, v]) => n + Buffer.byteLength(k) + Buffer.byteLength(v), 0);
        if (size > STORAGE_QUOTA) return thrown('QuotaExceededError', 'localStorage is full (64 KiB)');
        storage.set(name, text);
      }
      return value(null);
    },
    cache: (action, name, text) => {
      if (action === 'get') return value(cache.getItem(name));
      if (action === 'remove') cache.removeItem(name);
      if (action === 'clear') cache.clear();
      if (action === 'set') {
        try {
          cache.setItem(name, text);
        } catch (e) {
          return thrown(e.name, e.message);
        }
      }
      return value(null);
    },
    emit: (text) => {
      const size = Buffer.byteLength(text);
      emitted += size;
      if (size > 64 * 1024 || emitted > 8 * MIB) return thrown('RangeError', 'emit is over its size limit');
      out.emits.push(JSON.parse(text));
      return value(null);
    },
    log: (line) => {
      if (out.logs.length === 50) out.logs[49] = '… more lines dropped';
      else out.logs.push(line.slice(0, 500));
    },
  };

  let answer = null;
  try {
    evaluate(PRELUDE, 'runtime')(natives, manifest.kind === 'ai-chat');
    // A stand-in that is a CommonJS file, for the callers that have one.
    if (libs.Html) evaluate(`(function (module) {\n${libs.Html}\n;globalThis.Html = module.exports; })({})`, 'Html');
    evaluate(scripts.get(entry), entry);
    answer = JSON.parse(evaluate(`__run(${JSON.stringify(JSON.stringify(input))})`, 'runtime'));
  } catch (e) {
    out.refused.push(e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
      ? `timeout: over ${wallTime(manifest, key)} ms`
      : `the script failed: ${e && e.name}: ${e && e.message}`);
  }
  for (const request of host.unanswered) out.refused.push(`no reply in --fake matches ${request}`);
  if (host.objectSent) out.refused.push(`an object was sent as text (the script takes its input for a string?): ${host.objectSent}`);
  if (cannot.size) {
    out.outcome = 'cannot';
    for (const what of cannot) out.refused.push(`run.js cannot do ${what}; this run proves nothing, try the plugin in the app`);
    return out;
  }
  if (!answer || out.refused.length) return out;

  if (!answer.ok) {
    out.outcome = 'error';
    out.error = { message: answer.message, kind: answer.kind, retryAfterSec: answer.retryAfterSec };
    if (answer.unknownKind) out.dropped.push(`error kind "${answer.unknownKind}" is unknown: the app reads it as "server"`);
    const code = /^ai:([a-z_]+)$/.exec(answer.message);
    if (manifest.kind === 'ai-chat' && !(code && CHAT_CODES.includes(code[1]))) {
      out.dropped.push('an ai-chat error message must be only "ai:<code>"; the app discards other text');
    }
    return out;
  }
  if (Buffer.byteLength(answer.json) > MAX_OUTPUT) {
    out.refused.push('the output is over 2 MiB');
    return out;
  }
  out.data = JSON.parse(answer.json);
  const ctx = { manifest, input, host, out, empty: false };
  validate(manifest, key, ctx, out.data, answer.json);
  // An empty answer with a failed request behind it is that failure. The
  // metadata reader takes no notice of a 429 or 503 answer.
  const sticky = host.failed || (host.rateSeen && manifest.kind !== 'metadata' ? `HTTP ${host.rateSeen}` : null);
  if (ctx.empty && sticky && !out.refused.length) out.refused.push(`the app reports the failed request (${sticky}), not an empty result`);
  out.empty = ctx.empty;
  out.outcome = out.refused.length ? 'failed' : 'success';
  return out;
}

/**
 * Why a run is not good enough for a plugin that works: `error` is the kind of
 * the Response.error this run must give, `data` says the replies hold something
 * to answer with.
 */
function shortfalls(out, { error = null, data = false } = {}) {
  const found = out.refused.slice();
  if (!found.length && error) {
    if (out.outcome !== 'error') found.push(`expected a Response.error of kind ${error}, the script answered`);
    else if (out.error.kind !== error) found.push(`expected kind ${error}, got ${out.error.kind}: ${out.error.message}`);
  } else if (!found.length && out.outcome === 'error') {
    found.push(`result: error kind=${out.error.kind}: ${out.error.message}`);
  } else if (!found.length && data && out.empty) {
    found.push('the answer is empty');
  }
  return found.concat(out.dropped.map((d) => `dropped by the app: ${d}`));
}

module.exports = { run, shortfalls, validate, wallTime, createCacheStorage, hasCacheStorage, ERROR_KINDS, CHILD,
  albumShapeProblem, pageShapeProblem, moreShapeProblem, detailShapeProblem, };

const USAGE = 'usage: node run.js <folder> <script> [input JSON] [--config file.json] [--fake replies.json] [--expect kind] [--json]';

function main(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') flags.json = true;
    else if (argv[i] === '--help' || argv[i] === '-h') flags.help = true;
    else if (['--config', '--fake', '--expect'].includes(argv[i])) flags[argv[i].slice(2)] = argv[++i];
    else positional.push(argv[i]);
  }
  const [target, key, rawInput = '{}'] = positional;
  if (flags.help) {
    console.log(`${USAGE}\n${NOT_CHECKED}`);
    return 0;
  }
  if (!target || !key || positional.length > 3 || ('expect' in flags && !ERROR_KINDS.includes(flags.expect))) {
    console.error(USAGE);
    return 2;
  }
  let input;
  const options = {};
  try {
    input = JSON.parse(rawInput);
    for (const name of ['config', 'fake']) {
      if (name in flags) options[name] = JSON.parse(fs.readFileSync(flags[name], 'utf8'));
    }
    if (options.fake && !(Array.isArray(options.fake) && options.fake.every((f) => isObject(f) && typeof f.url === 'string'))) {
      throw new Error('--fake is a list of objects that each have a "url", a part of the requested address');
    }
  } catch (e) {
    console.error(`cannot read the input, --config or --fake: ${e.message}`);
    return 2;
  }
  console.error('note: this runs the plugin\'s code in Node, which is no sandbox; run only plugins you trust');
  const out = run(target, key, input, options);
  if (flags.json) {
    console.log(JSON.stringify(out));
  } else {
    for (const r of out.requests) console.log(`request: ${r.method} ${r.url}`);
    for (const line of out.logs) console.log(`log: ${line}`);
    for (const e of out.emits) console.log(`emit: ${JSON.stringify(e)}`);
    for (const note of out.notes) console.log(`note: ${note}`);
    if (out.outcome === 'error') console.log(`result: error kind=${out.error.kind} message=${JSON.stringify(out.error.message)}`);
    if (out.data !== undefined) console.log(`${out.outcome === 'success' ? 'result: success' : 'returned:'} ${JSON.stringify(out.data, null, 2)}`);
    for (const d of out.dropped) console.log(`dropped by the app: ${d}`);
    for (const r of out.refused) console.log(`refused: ${r}`);
    console.log(NOT_CHECKED);
  }
  if (out.outcome === 'cannot') return 3;
  const short = shortfalls(out, { error: flags.expect, data: !!options.fake });
  if (short.length && !flags.json) console.log(`not good enough:\n${short.map((s) => `  ${s}`).join('\n')}`);
  return short.length ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
