#!/usr/bin/env node
/**
 * run.js: runs one script of a plugin with the globals the app gives, and says
 * whether the app would accept what it returned.
 *
 *   node run.js <plugin folder> <script> [input JSON] [--config file.json]
 *               [--fake replies.json] [--json]
 *
 * <script> is a key of "script" in plugin.json. --config holds the settings as
 * the user would save them, e.g. {"apiKey": "k"}. --fake answers fetch from a
 * list instead of the network:
 *   [{"url": "/search", "method": "GET", "status": 200, "headers": {},
 *     "body": {...} or "text", "once": true}, {"url": "/x", "error": "network"}]
 * The first entry whose "url" is part of the requested URL answers; an entry
 * with "once" answers a single time.
 *
 * Exit code: 0 the app accepts the answer (a Response.error is an answer),
 * 1 it does not, 2 wrong usage, 3 the plugin needs something this tool cannot
 * do like the app (Html, crypto.js).
 *
 * Node is not QuickJS: run only plugins you trust. No packages, Node 20+.
 */
'use strict';

const fs = require('fs');
const vm = require('vm');
const { execFileSync } = require('child_process');
const {
  readPackage, valueFits, hostAllowed, urlFits, cleanText, Refused,
} = require('./check.js');

const MIB = 1024 * 1024;
const MAX_SENDS = 10;
const MAX_REQUEST_BODY = MIB;
const MAX_RESPONSE = 4 * MIB;
const MAX_OUTPUT = 2 * MIB;
const STORAGE_QUOTA = 64 * 1024;
const FORBIDDEN_HEADERS = /^(accept-encoding|host|connection|content-length|transfer-encoding|te|upgrade|keep-alive|trailer|expect|proxy-.*)$/;
const PLAYABLE = [
  'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'video/mp4', 'audio/webm', 'video/webm',
  'audio/x-matroska', 'application/vnd.apple.mpegurl', 'application/x-mpegurl', 'audio/mpegurl', 'audio/x-mpegurl',
];
const CHAT_CODES = ['key', 'quota', 'rate_limit', 'config', 'bad_request', 'model_not_found', 'context_length', 'too_large', 'blocked', 'empty', 'server'];
const FIXED_SCRIPTS = ['search', 'stream', 'autocomplete', 'lyrics', 'home', 'genre', 'album', 'playlist', 'artist', 'related', 'resolve'];

// ------------------------------------------------------------- the network

// Runs in a child process so that fetch can be synchronous, as in the app.
const CHILD = `
const chunks = [];
process.stdin.on('data', (c) => chunks.push(c)).on('end', async () => {
  const q = JSON.parse(Buffer.concat(chunks));
  const out = (o) => process.stdout.write(JSON.stringify(o));
  try {
    const found = await require('dns').promises.lookup(q.host, { all: true });
    const net = require('net');
    const blocked = new net.BlockList();
    for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) blocked.addSubnet(a, p, 'ipv4');
    for (const [a, p] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) blocked.addSubnet(a, p, 'ipv6');
    if (found.some((f) => blocked.check(f.address, f.family === 6 ? 'ipv6' : 'ipv4'))) return out({ error: 'BlockedHostError' });
    const res = await fetch(q.url, { method: q.method, headers: q.headers, body: q.body || undefined, redirect: 'manual', signal: AbortSignal.timeout(q.timeout) });
    const parts = [];
    let size = 0;
    for await (const part of res.body || []) {
      size += part.length;
      if (size > ${MAX_RESPONSE}) return out({ error: 'InvalidResponseError' });
      parts.push(part);
    }
    const headers = {};
    res.headers.forEach((v, k) => { headers[k] = k in headers ? headers[k] + ', ' + v : v; });
    out({ status: res.status, headers, body: Buffer.concat(parts).toString('base64') });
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
    const method = String(options.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'POST') return { error: 'TypeError', message: 'method must be GET or POST' };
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
    let parsed;
    try {
      parsed = new URL(url);
    } catch (e) {
      return fail('InvalidRequestError');
    }
    for (const [name, value] of options.queries) parsed.searchParams.append(name, value);
    if (host.sends >= MAX_SENDS) return fail('TooManyRequestsError');
    host.sends++;
    const name = parsed.hostname;
    const port = parsed.port || '443';
    const userUrl = host.userUrls.some((u) => u.hostname === name && (u.port || '443') === port);
    const ip = /^\[|^\d+\.\d+\.\d+\.\d+$/.test(name);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || ip
      || !(userUrl || (!parsed.port && hostAllowed(name, host.hosts)))) {
      host.requests.push({ method, url: parsed.href, headers, body, blocked: true });
      host.notes.push(`blocked: ${parsed.protocol}//${parsed.host} is not allowed (https, a host in metadata.hosts, no port)`);
      return fail('BlockedHostError');
    }
    host.requests.push({ method, url: parsed.href, headers, body });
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
      if (reply.error) return fail(reply.error);
    }
    if (Buffer.from(reply.body, 'base64').length > MAX_RESPONSE) return fail('InvalidResponseError');
    const id = host.bodies.push(Buffer.from(reply.body, 'base64')) - 1;
    return { id, status: reply.status, url: parsed.href, headers: reply.headers, stream: options.stream && host.kind === 'ai-chat' };
  };
}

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
  function pairs(object) {
    var out = [];
    for (var key in object || {}) {
      if (object[key] !== null && object[key] !== undefined) out.push([key, String(object[key])]);
    }
    return out;
  }
  define('fetch', function fetch(url, options) {
    options = options || {};
    var body = options.body === undefined || options.body === null ? null : options.body;
    var isObject = body !== null && typeof body === 'object';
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
  var kinds = ['rateLimited', 'invalidResponse', 'server', 'auth', 'quota', 'unavailable', 'network', 'unsupported'];
  Object.defineProperty(globalThis, 'Response', { value: Object.freeze({
    success: function (data) { return brand({ ok: true, data: data }); },
    error: function (message, options) {
      var o = options !== null && typeof options === 'object' ? options : {};
      var r = o.retryAfterSec;
      return brand({ ok: false, message: String(message), kind: kinds.indexOf(o.kind) >= 0 ? o.kind : 'server',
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
    return stringify({ ok: false, message: out.message.slice(0, 1000), kind: out.kind, retryAfterSec: out.retryAfterSec });
  });
})`;

function wallTime(manifest, key) {
  const block = key === 'romanize' ? manifest.root.romanize : manifest.root.translate;
  switch (manifest.kind) {
    case 'lyrics': return 30900;
    case 'metadata': return 30000;
    case 'ai-chat': return 300000;
    case 'streaming': return key === 'autocomplete' ? 5900 : 20900;
    default: return Math.min(90000, ((block && block.timeoutSec) || 15) * 1000 + 900);
  }
}

/** Settings as a script reads them: the saved value, else the manifest default. */
function settings(manifest, saved, notes) {
  const values = {};
  const userUrls = [];
  for (const field of manifest.config) {
    const own = Object.prototype.hasOwnProperty.call(saved, field.key) && saved[field.key] !== null;
    let value = own ? saved[field.key] : manifest.root.config[field.key].default;
    if (value === undefined) value = null;
    if (own && !valueFits(field, value)) {
      notes.push(`config: "${field.key}" does not fit its field, the script reads null`);
      value = null;
    }
    values[field.key] = value;
    if (own && field.format === 'url') {
      for (const u of [].concat(value)) if (typeof u === 'string' && urlFits(u)) userUrls.push(new URL(u));
    }
  }
  for (const key of Object.keys(saved)) {
    if (!manifest.config.some((f) => f.key === key)) notes.push(`config: "${key}" is not a setting of this plugin`);
  }
  const missing = manifest.config.filter((f) => f.required && f.mode !== 'toggle').filter((f) => {
    const v = values[f.key];
    return v === null || (typeof v === 'string' && !v.trim()) || (typeof v === 'object' && !Object.keys(v).length);
  }).map((f) => f.key);
  return { values, userUrls, missing };
}

// ----------------------------------------------------- what the app accepts

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const runes = (s) => [...s].length;
const clean = (v) => (typeof v === 'string' ? cleanText(v) : '');
const within = (s, min, max) => runes(s) >= min && runes(s) <= max;
const isWhole = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

function webLink(value, max) {
  if (typeof value !== 'string' || value.length > max || !/^[\x21-\x7e]+$/.test(value) || !urlFits(value)) return null;
  // A written port is refused, ":443" included.
  if (/^https:\/\/(\[[^\]]*\]|[^/?#:]*):/i.test(value)) return null;
  return new URL(value);
}

function checkCard(card, where, host, out) {
  const drop = (why) => out.dropped.push(`${where}: ${why}`);
  if (!isObject(card)) return drop('a card must be an object');
  const kind = card.kind === undefined || card.kind === null ? 'track' : card.kind;
  if (!['track', 'album', 'playlist', 'artist'].includes(kind)) return drop(`unknown kind "${kind}"`);
  const id = card.id;
  if (typeof id !== 'string' || !within(id, 1, 200) || /[\x00-\x1f\x7f]/.test(id) || id === '.' || id === '..'
    || id.includes('://') || id.startsWith('//') || !id.isWellFormed()) return drop('bad "id" (1 to 200 characters, not a URL)');
  if (!within(clean(card.title), 1, 300)) return drop('"title" must be 1 to 300 characters');
  for (const [name, max] of [['subtitle', 300], ['artist', 200]]) {
    if (card[name] !== undefined && card[name] !== null && !within(clean(card[name]), 0, max)) drop(`"${name}" is ignored (not a string of at most ${max})`);
  }
  if (card.durationMs !== undefined && card.durationMs !== null && !isWhole(card.durationMs, 1, 86400000)) drop('"durationMs" is ignored (whole milliseconds, 24 h at most)');
  for (const name of ['artworkUrl', 'webUrl']) {
    if (!card[name]) continue;
    const url = webLink(card[name], 2000);
    if (!url) drop(`"${name}" is ignored (https, no port, printable ASCII)`);
    else if (name === 'artworkUrl' && !hostAllowed(url.hostname, host.hosts)) drop(`"artworkUrl" is ignored: ${url.hostname} is not in metadata.hosts`);
  }
  return true;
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
  return !FIXED_SCRIPTS.includes(key) && !FIXED_SCRIPTS.some((k) => scripts[k] === scripts[key]);
}

function checkList(list, where, ctx, max) {
  if (list.length > max) ctx.out.dropped.push(`${where}: only the first ${max} are read`);
  const seen = new Set();
  list.slice(0, max).forEach((card, i) => {
    if (checkCard(card, `${where} card #${i + 1}`, ctx.host, ctx.out)) {
      if (seen.has(card.id)) ctx.out.dropped.push(`${where} card #${i + 1}: repeated id`);
      seen.add(card.id);
    }
  });
}

function checkPage(data, ctx, search) {
  const { out, manifest, input } = ctx;
  if (!isObject(data)) return out.refused.push('the output must be a page object {sections?, items?, next?}');
  for (const name of ['sections', 'items']) {
    if (data[name] !== undefined && data[name] !== null && !Array.isArray(data[name])) return out.refused.push(`"${name}" must be an array`);
  }
  if (!(data.sections && data.sections.length) && !data.items) return out.refused.push('a page needs non-empty "sections" or an "items" array');
  if (data.next !== undefined && data.next !== null) {
    if (typeof data.next !== 'string') return out.refused.push('"next" must be a string or null');
    if (!data.next || Buffer.byteLength(data.next) > 8192 || (input && data.next === input.next)) out.dropped.push('"next" is ignored (empty, too long or the same as before)');
  }
  if (data.sections && data.sections.length) {
    if (data.sections.length > 20) out.dropped.push('only the first 20 sections are read');
    data.sections.slice(0, 20).forEach((section, i) => {
      const where = `section #${i + 1}`;
      if (!isObject(section)) return out.dropped.push(`${where}: not an object`);
      if (section.items === undefined || section.items === null) {
        if (search || !scriptRef(manifest, section.script)) out.dropped.push(`${where}: no "items"${search ? '' : ' and no usable "script"'}`);
      } else if (!Array.isArray(section.items) || (search && !section.items.length)) {
        out.dropped.push(`${where}: "items" is empty or not an array`);
      } else {
        checkList(section.items, where, ctx, 200);
      }
      return undefined;
    });
  } else {
    checkList(data.items, 'items', ctx, 200);
  }
  if (search && Array.isArray(data.filters)) {
    data.filters.forEach((f, i) => {
      if (i >= 20 || !isObject(f) || !within(clean(f.title), 1, 50) || typeof f.input !== 'string' || !f.input) out.dropped.push(`filter #${i + 1}: needs "title" (1-50) and "input"; 20 at most`);
    });
  }
  return undefined;
}

function checkLyrics(data, ctx) {
  const { out } = ctx;
  if (data === null) return;
  if (!isObject(data)) return void out.refused.push('lyrics output must be an object or null');
  if (data.instrumental !== undefined && data.instrumental !== null && typeof data.instrumental !== 'boolean') return void out.refused.push('"instrumental" must be a boolean');
  if (data.instrumental === true) return;
  if (typeof data.data !== 'string') return void out.refused.push('"data" must be a string');
  if (data.type !== undefined && data.type !== null && typeof data.type !== 'string') return void out.refused.push('"type" must be a string');
  if (Buffer.byteLength(data.data) > MIB) return void out.refused.push('"data" is larger than 1 MiB');
  if (!data.data.trim()) out.dropped.push('"data" is blank: read as no lyrics');
  for (const name of ['romanized', 'ruby']) {
    if (data[name] !== undefined && Buffer.byteLength(JSON.stringify(data[name])) > MIB / 2) out.dropped.push(`"${name}" is over 512 KiB`);
  }
}

function checkLyricsSearch(data, ctx) {
  const { out } = ctx;
  if (!Array.isArray(data)) return void out.refused.push('search output must be an array');
  if (data.length > 20) out.dropped.push('results past the 20th are ignored');
  const seen = new Set();
  data.slice(0, 20).forEach((item, i) => {
    const drop = (why) => out.dropped.push(`result #${i + 1}: ${why}`);
    if (!isObject(item)) return drop('must be an object');
    const id = item.id;
    if (typeof id !== 'string' || !id.trim() || runes(id) > 256 || /[\x00-\x1f\x7f]/.test(id)) return drop('"id" must be a string of 1 to 256 characters');
    for (const name of ['title', 'artist']) {
      if (!within(clean(item[name]), 1, 512)) return drop(`"${name}" must be 1 to 512 characters`);
    }
    if (item.album !== undefined && item.album !== null && typeof item.album !== 'string') return drop('"album" must be a string');
    if (seen.has(id)) return drop('"id" repeats an earlier result');
    seen.add(id);
    return undefined;
  });
  if (data.length && !seen.size) out.refused.push('no result is valid');
}

function checkTranslate(data, ctx) {
  const { out, input } = ctx;
  const lines = (input && input.lines) || [];
  if (!Array.isArray(data)) return void out.refused.push('translate output must be an array');
  if (data.length !== lines.length) return void out.refused.push(`${data.length} items for ${lines.length} lines`);
  let empty = 0;
  let full = 0;
  data.forEach((item, i) => {
    if (!isObject(item) || typeof item.text !== 'string') return out.refused.push(`item #${i + 1} has no string "text"`);
    const text = cleanText(item.text.replace(/[\r\n\t\u0085\u2028\u2029]+/g, ' '));
    if (text.length > 4 * String(lines[i]).length + 200) out.refused.push(`item #${i + 1}: "text" is too long`);
    if (String(lines[i]).trim()) {
      full++;
      if (!text) empty++;
    }
    return undefined;
  });
  if (empty * 2 > full) out.refused.push('more than half of the lines came back empty');
}

function checkRomanize(data, ctx) {
  const { out, input } = ctx;
  const lines = (input && input.lines) || [];
  if (!Array.isArray(data) || data.length !== lines.length) return void out.refused.push(`romanize output must be an array of ${lines.length} items`);
  data.forEach((item, i) => {
    if (!isObject(item) || typeof item.text !== 'string' || !/\p{Script=Latin}/u.test(item.text)) out.dropped.push(`item #${i + 1}: "text" needs Latin letters`);
    else if (item.segments && (!Array.isArray(item.segments) || item.segments.map((s) => s && s.text).join('') !== lines[i])) out.dropped.push(`item #${i + 1}: "segments" do not join back to the line`);
  });
  out.notes.push('romanize: only the shape is checked here, the app also checks letters, digits and ruby');
}

function checkDetail(data, ctx) {
  const { out, input } = ctx;
  if (!isObject(data)) return void out.refused.push('the output must be an object');
  if (data.next !== undefined && data.next !== null && typeof data.next !== 'string') return void out.refused.push('"next" must be a string or null');
  const info = isObject(data.info) ? data.info : data;
  if (!(input && input.next) && !within(clean(info.title), 1, 300)) out.refused.push('"title" (1 to 300) is required on the first page');
  const tracks = data.tracks || data.items;
  if (Array.isArray(tracks)) checkList(tracks, 'tracks', ctx, 500);
  if (Array.isArray(data.sections)) data.sections.forEach((s, i) => Array.isArray(s && s.items) && checkList(s.items, `section #${i + 1}`, ctx, 200));
}

function checkHome(data, ctx) {
  const { out, manifest } = ctx;
  if (!Array.isArray(data)) return void checkPage(data, ctx, false);
  let good = 0;
  data.forEach((tab, i) => {
    if (i < 20 && isObject(tab) && within(clean(tab.title), 1, 50) && scriptRef(manifest, tab.script)) good++;
    else out.dropped.push(`tab #${i + 1}: needs "title" (1-50) and "script" naming a script of your own; 20 at most`);
  });
  if (!good) out.refused.push('home has no usable tab');
}

function checkGenre(data, ctx) {
  const { out, input } = ctx;
  if (input && input.input !== undefined) return void checkPage(data, ctx, false);
  if (!Array.isArray(data)) return void out.refused.push('the genre list must be an array');
  let good = 0;
  data.slice(0, 200).forEach((g, i) => {
    if (isObject(g) && within(clean(g.title), 1, 100) && typeof g.input === 'string' && g.input) good++;
    else out.dropped.push(`genre #${i + 1}: needs "title" (1-100) and "input"`);
  });
  if (!good) out.refused.push('no genre is valid');
}

function checkStream(data, ctx) {
  const { out, host } = ctx;
  if (!isObject(data)) return void out.refused.push('stream output must be an object');
  const url = webLink(data.url, 8192);
  if (!url) out.refused.push('"url" must be an absolute https URL without a port or user');
  else if (!hostAllowed(url.hostname, host.hosts)) out.refused.push(`"url": ${url.hostname} is not in metadata.hosts`);
  if (data.headers !== undefined && data.headers !== null) {
    const entries = isObject(data.headers) ? Object.entries(data.headers) : null;
    if (!entries || entries.length > 20 || entries.some(([, v]) => typeof v !== 'string')) out.refused.push('"headers" must be at most 20 string pairs');
  }
  const mime = typeof data.mimeType === 'string' && data.mimeType.length <= 200 ? data.mimeType.split(';')[0].trim().toLowerCase() : '';
  if (!/^(audio|video|application)\/[a-z0-9!#$&^_.+-]+$/.test(mime)) out.refused.push('"mimeType" is missing or malformed');
  else if (!PLAYABLE.includes(mime)) out.refused.push(`"${mime}" is a type the app cannot play`);
  if (data.bitrate !== undefined && data.bitrate !== null && !isWhole(data.bitrate, 1, Number.MAX_SAFE_INTEGER)) out.dropped.push('"bitrate" is ignored (positive whole number)');
  if (data.expiresAtMs !== undefined && data.expiresAtMs !== null && !isWhole(data.expiresAtMs, 1, 8640000000000000)) out.dropped.push('"expiresAtMs" is ignored (UTC milliseconds)');
}

function checkSuggestions(data, ctx) {
  if (!Array.isArray(data)) return void ctx.out.refused.push('autocomplete output must be an array of strings');
  data.forEach((s, i) => {
    if (i >= 10 || !within(clean(s), 1, 200)) ctx.out.dropped.push(`suggestion #${i + 1}: 1 to 200 characters, 10 are kept`);
  });
}

function checkSongs(data, ctx, json) {
  const { out, host } = ctx;
  if (!Array.isArray(data) || Buffer.byteLength(json) > 256 * 1024) return void out.refused.push('song output must be an array of at most 256 KiB');
  const text = (v) => (typeof v === 'string' ? cleanText(v).replace(/\s+/g, ' ') : '');
  const names = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every((a) => within(text(a), 1, 300));
  const absent = (v) => v === undefined || v === null;
  if (data.length > 10) out.dropped.push('candidates after the 10th are dropped');
  const seen = new Set();
  data.slice(0, 10).forEach((song, i) => {
    const where = `candidate #${i + 1}`;
    const drop = (why) => out.dropped.push(`${where}: ${why}`);
    if (!isObject(song)) return drop('not an object');
    if (typeof song.id !== 'string' || !within(song.id, 1, 256) || /\p{Cc}/u.test(song.id)) return drop('"id" must be 1 to 256 characters');
    if (!within(text(song.title), 1, 300) || !names(song.artists)) return drop('needs "title" and 1 to 20 "artists" of 1 to 300 characters');
    if (Buffer.byteLength(text(song.title) + song.artists.map(text).join('')) > 2048) return drop('title and artists are over 2 KiB');
    if (!absent(song.version) && (typeof song.version !== 'string' || runes(text(song.version)) > 200)) return drop('"version" must be a string of at most 200');
    if (seen.has(song.id)) return drop('repeated "id"');
    seen.add(song.id);
    if (!absent(song.durationMs) && !isWhole(song.durationMs, 1, 86399999)) drop('"durationMs" is ignored');
    const picture = (url, name) => {
      if (absent(url)) return;
      const parsed = typeof url === 'string' && url.length <= 2048 && urlFits(url) ? new URL(url) : null;
      if (!parsed || parsed.port || !hostAllowed(parsed.hostname, host.hosts)) drop(`${name} is not shown (https on a host in metadata.hosts)`);
    };
    picture(song.artworkUrl, '"artworkUrl"');
    const releases = absent(song.releases) ? [] : Array.isArray(song.releases) ? song.releases : null;
    if (!releases) return drop('"releases" must be an array');
    releases.slice(0, 50).forEach((r, k) => {
      const at = `release #${k + 1}`;
      if (!isObject(r) || !within(text(r.album), 1, 300)) return drop(`${at}: "album" (1-300) is required`);
      if (!absent(r.albumArtists) && !names(r.albumArtists)) drop(`${at}: bad "albumArtists"`);
      if (!absent(r.date)) {
        const m = /^(\d{4})(-(\d\d)(-(\d\d))?)?$/.exec(r.date);
        const real = m && m[1] >= 1000 && m[1] <= 2100 && new Date(Date.UTC(m[1], (m[3] || 1) - 1, m[5] || 1)).toISOString().startsWith(r.date);
        if (!real) drop(`${at}: "date" must be YYYY, YYYY-MM or YYYY-MM-DD`);
      }
      for (const [no, total] of [['trackNo', 'trackTotal'], ['discNo', 'discTotal']]) {
        const bad = [r[no], r[total]].some((v) => !absent(v) && !isWhole(v, 1, 999))
          || (!absent(r[total]) && (absent(r[no]) || r[no] > r[total]));
        if (bad) drop(`${at}: bad "${no}" / "${total}"`);
      }
      picture(r.artworkUrl, `${at}: "artworkUrl"`);
      return undefined;
    });
    return undefined;
  });
  if (data.length && !seen.size) out.refused.push('no candidate is valid');
}

function checkChat(data, ctx) {
  const { out, input } = ctx;
  if (!isObject(data)) return void out.refused.push('chat output must be an object');
  if (!['stop', 'tool_calls', 'length', 'blocked'].includes(data.finish)) out.refused.push('"finish" must be stop, tool_calls, length or blocked');
  if (typeof data.text !== 'string') out.refused.push('"text" must be a string');
  const calls = data.toolCalls === undefined || data.toolCalls === null ? [] : data.toolCalls;
  if (!Array.isArray(calls) || calls.length > 8) return void out.refused.push('"toolCalls" must be an array of at most 8');
  if (typeof data.text === 'string' && !data.text.trim() && !calls.length && data.finish !== 'blocked') out.refused.push('empty reply');
  const offered = ((input && input.tools) || []).map((t) => t.name);
  calls.forEach((c, i) => {
    if (!isObject(c) || typeof c.name !== 'string') return out.refused.push(`tool call #${i + 1} has no name`);
    if (!offered.includes(c.name)) out.dropped.push(`tool call #${i + 1}: "${c.name}" was not offered`);
    else if (input.toolChoice === 'none') out.dropped.push(`tool call #${i + 1}: no tools in this round`);
    else if (c.args !== undefined && c.args !== null && !isObject(c.args)) out.dropped.push(`tool call #${i + 1}: "args" is not an object`);
    return undefined;
  });
}

function validate(manifest, key, ctx, data, json) {
  const kind = manifest.kind;
  if (kind === 'ai-chat') return checkChat(data, ctx);
  if (kind === 'metadata') return checkSongs(data, ctx, json);
  if (kind === 'translate' || kind === 'ai-translate') return key === 'romanize' ? checkRomanize(data, ctx) : checkTranslate(data, ctx);
  if (key === 'lyrics') return checkLyrics(data, ctx);
  if (kind === 'lyrics') return key === 'search' ? checkLyricsSearch(data, ctx) : undefined;
  const readers = {
    search: () => checkPage(data, ctx, true),
    stream: () => checkStream(data, ctx),
    autocomplete: () => checkSuggestions(data, ctx),
    home: () => checkHome(data, ctx),
    genre: () => checkGenre(data, ctx),
    album: () => checkDetail(data, ctx),
    playlist: () => checkDetail(data, ctx),
    artist: () => checkDetail(data, ctx),
    resolve: () => checkCard(data, 'resolve', ctx.host, { dropped: ctx.out.refused }),
  };
  return (readers[key] || (() => checkPage(data, ctx, false)))();
}

// --------------------------------------------------------------------- run

function run(target, key, input, { config = {}, fake = null } = {}) {
  const out = { outcome: 'failed', refused: [], dropped: [], notes: [], logs: [], emits: [], requests: [] };
  let pkg;
  try {
    pkg = readPackage(target);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    out.refused.push(`the app refuses this package: ${e.place}: ${e.message}`);
    return out;
  }
  const { manifest, scripts } = pkg;
  const entry = manifest.scripts[key];
  if (!entry) {
    out.refused.push(`plugin.json has no script "${key}" (it has: ${Object.keys(manifest.scripts).join(', ')})`);
    return out;
  }
  const { values, userUrls, missing } = settings(manifest, config, out.notes);
  if (missing.length) {
    out.refused.push(`the app does not run a plugin whose required settings are empty: ${missing.join(', ')}`);
    return out;
  }

  const host = {
    kind: manifest.kind, hosts: manifest.hosts, userUrls, requests: out.requests, notes: out.notes,
    fake: fake && fake.map((f) => ({ ...f })), unanswered: [], bodies: [], sends: 0,
    deadline: Date.now() + wallTime(manifest, key),
  };
  const context = vm.createContext({}, { codeGeneration: { strings: false, wasm: false } });
  const cannot = new Set();
  const value = (v) => JSON.stringify({ value: v === undefined ? null : v });
  const thrown = (name, message) => JSON.stringify({ throws: name, message });
  const storage = new Map();
  const loaded = new Set([entry]);
  let emitted = 0;
  const evaluate = (code, filename) => new vm.Script(code, { filename }).runInContext(context, {
    timeout: Math.max(1, host.deadline - Date.now()),
  });
  const send = makeFetch(host);
  const natives = {
    fetch: (url, options) => {
      const r = send(url, JSON.parse(options));
      return r.error ? thrown(r.error, r.message) : value(r);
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
    evaluate(scripts.get(entry), entry);
    answer = JSON.parse(evaluate(`__run(${JSON.stringify(JSON.stringify(input))})`, 'runtime'));
  } catch (e) {
    out.refused.push(e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT'
      ? `timeout: over ${wallTime(manifest, key)} ms`
      : `the script failed: ${e && e.name}: ${e && e.message}`);
  }
  for (const request of host.unanswered) out.refused.push(`no reply in --fake matches ${request}`);
  if (cannot.size) {
    out.outcome = 'cannot';
    for (const what of cannot) out.refused.push(`run.js cannot do ${what}; this run proves nothing, try the plugin in the app`);
    return out;
  }
  if (!answer || out.refused.length) return out;

  if (!answer.ok) {
    out.outcome = 'error';
    out.error = { message: answer.message, kind: answer.kind, retryAfterSec: answer.retryAfterSec };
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
  validate(manifest, key, { manifest, input, host, out }, out.data, answer.json);
  out.outcome = out.refused.length ? 'failed' : 'success';
  return out;
}

module.exports = { run };

function main(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') flags.json = true;
    else if (argv[i] === '--config' || argv[i] === '--fake') flags[argv[i].slice(2)] = argv[++i];
    else positional.push(argv[i]);
  }
  const [target, key, rawInput = '{}'] = positional;
  if (!target || !key || positional.length > 3) {
    console.error('usage: node run.js <folder> <script> [input JSON] [--config file.json] [--fake replies.json] [--json]');
    return 2;
  }
  let input;
  const options = {};
  try {
    input = JSON.parse(rawInput);
    for (const name of ['config', 'fake']) {
      if (name in flags) options[name] = JSON.parse(fs.readFileSync(flags[name], 'utf8'));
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
    if (out.data !== undefined) console.log(`result: success ${JSON.stringify(out.data, null, 2)}`);
    for (const d of out.dropped) console.log(`dropped by the app: ${d}`);
    for (const r of out.refused) console.log(`refused: ${r}`);
  }
  return out.outcome === 'cannot' ? 3 : out.outcome === 'failed' ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
