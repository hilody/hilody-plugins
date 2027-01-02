#!/usr/bin/env node
/**
 * check.js: says what would make Hilody refuse a plugin package, or make a
 * script fail later.
 *
 *   node check.js <plugin folder | plugin.zip>
 *
 * Exit code 1 when there is an error, 0 with only warnings (or nothing).
 * Needs Node 20 or newer and no packages. The manifest and zip rules mirror
 * the app's parser (lib/src/plugins/domain in the Hilody repository).
 */
'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');

const KIB = 1024;
const MIB = 1024 * 1024;
const LIMITS = {
  zip: 5 * MIB,
  entries: 50,
  unpacked: 5 * MIB,
  script: MIB,
  manifest: 64 * KIB,
  icon: 64 * KIB,
  iconSide: 256,
};
// The limits shared by every reader, in code points, characters and milliseconds.
const MAX_ID = 256;
const MAX_LINK = 2048;
const MAX_DURATION_MS = 24 * 60 * 60 * 1000;
// A script named "role.verb" is the app's; a name without a dot is the plugin's own.
const ROLE_SCRIPTS = {
  music: ['search', 'stream', 'home', 'genre', 'album', 'artist', 'playlist', 'related', 'suggest', 'link', 'lyrics'],
  lyrics: ['search', 'get'],
  info: ['search'],
  translate: ['lines'],
  romanize: ['lines'],
  chat: ['reply'],
};
const REQUIRED = {
  music: ['music.search'], // without `music.stream` it is a view-only source
  lyrics: ['lyrics.search', 'lyrics.get'],
  info: ['info.search'],
  translate: ['translate.lines'],
  romanize: ['romanize.lines'],
  chat: ['chat.reply'],
};
// The names scripts had before roles. As a plugin's own name one of them is almost
// surely a script that was not renamed, which the app would never run.
const OLD_NAMES = ['search', 'stream', 'lyrics', 'song', 'autocomplete', 'resolve', 'translate', 'romanize', 'chat', 'home', 'genre', 'album', 'playlist', 'artist', 'related'];
// What `metadata.features` may ask of this app version: nothing yet.
const KNOWN_FEATURES = [];

const roleOf = (key) => key.slice(0, key.indexOf('.'));
const isRoleScript = (key) => {
  const verbs = ROLE_SCRIPTS[roleOf(key)];
  return key.includes('.') && !!verbs && verbs.includes(key.slice(key.indexOf('.') + 1));
};
/** The roles of a package: only scripts the app knows give one. */
const rolesOf = (keys) => [...new Set(keys.filter(isRoleScript).map(roleOf))].sort();

/** The one place a package's kind comes from: its script names and `usesAi`. Null: this app cannot run it. */
function pluginKindOf(keys, usesAi) {
  const roles = rolesOf(keys).join('+');
  if (roles === 'chat') return 'ai-chat';
  if (roles === 'translate') return usesAi ? 'ai-translate' : 'translate';
  if (usesAi) return roles === 'romanize+translate' ? 'ai-translate' : null;
  return { music: 'streaming', lyrics: 'lyrics', info: 'metadata' }[roles] || null;
}
const TRANSLATE_LANGUAGES = [
  'vi', 'en', 'ja', 'ko', 'zh-Hans', 'zh-Hant', 'fr', 'de', 'es', 'it',
  'ru', 'pt', 'th', 'id', 'hi', 'ar', 'nl', 'sv', 'pl', 'tr', 'uk', 'cs',
  'el', 'fa', 'ro', 'ms', 'he', 'fi', 'da', 'no', 'hu', 'cy', 'sk', 'sq',
  'hy', 'eu', 'my', 'ka', 'is', 'mk', 'mi',
];
const ROMANIZE_LANGUAGES = ['ja', 'zh', 'ko'];
const LOCAL_SUFFIXES = [
  '.localhost', '.local', '.internal', '.lan', '.home.arpa', '.localdomain',
  '.invalid', '.example', '.onion', '.corp', '.home', '.intranet',
];

// ---------------------------------------------------------------- manifest

class Refused extends Error {
  constructor(place, what) {
    super(what);
    this.place = place;
  }
}
const refuse = (place, what) => {
  throw new Refused(place, what);
};

/** A JSON number written with a fraction or exponent: the app reads no integer from it. */
class Dbl {
  constructor(value) {
    this.value = value;
  }
}
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Dbl);
const isInt = (v) => typeof v === 'number';
const numberOf = (v) => (v instanceof Dbl ? v.value : typeof v === 'number' ? v : null);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const get = (o, k) => (has(o, k) ? o[k] : null);

function parseJson(text) {
  JSON.parse(text); // strict grammar first; the rewrite below needs valid JSON
  const marked = text.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (m) =>
    m[0] !== '"' && (/[.eE]/.test(m) || m === '-0' || Math.abs(Number(m)) >= 2 ** 63) ? `{"\\u0000d":${m}}` : m);
  return JSON.parse(marked, (k, v) =>
    v !== null && typeof v === 'object' && has(v, '\u0000d') ? new Dbl(v['\u0000d']) : v);
}

const trim = (s) => s.replace(/^[\s\u0085]+|[\s\u0085]+$/g, '');
const runes = (s) => [...s].length;
const cleanText = (s, keepNewlines) =>
  trim(s.replace(keepNewlines ? /(?!\n)\p{Cc}|[\p{Cf}\u2028\u2029]/gu : /[\p{Cc}\p{Cf}\u2028\u2029]/gu, ''));

function readText(value, place, { min = 0, max, optional = false, keepNewlines = false }) {
  if (value === null && optional) return '';
  if (typeof value !== 'string') refuse(place, `must be a string of ${min} to ${max} characters`);
  const cleaned = cleanText(value, keepNewlines);
  const length = runes(cleaned);
  if (length < min || length > max) refuse(place, `must be ${min} to ${max} characters, is ${length}`);
  return cleaned;
}

function readInt(raw, attr, place, min, max) {
  const value = get(raw, attr);
  if (value === null) return null;
  if (!isInt(value) || value < min || value > max) refuse(`${place}.${attr}`, `must be a whole number ${min} to ${max}`);
  return value;
}

function readBool(raw, attr, place) {
  const value = get(raw, attr);
  if (value === null) return false;
  if (typeof value !== 'boolean') refuse(`${place}.${attr}`, 'must be true or false');
  return value;
}

function publicHostProblem(host) {
  if (host.endsWith('.test')) return 'local name';
  if (!/^[a-z0-9.-]+$/.test(host)) return 'not a plain host name (no scheme, port or path)';
  const labels = host.split('.');
  if (host.length > 253) return 'host name too long';
  if (labels.length < 2) return 'single-label host';
  if (labels.some((l) => l.length > 63)) return 'label too long';
  if (labels.some((l) => !l || l.startsWith('-') || l.endsWith('-'))) return 'malformed label';
  const last = labels[labels.length - 1];
  if (/^\d+$/.test(last)) return 'IP address';
  if (!/^[a-z]/.test(last)) return 'numeric top label';
  if (LOCAL_SUFFIXES.some((s) => host.endsWith(s))) return 'local name';
  return null;
}

// HTTP is decided on resolved addresses. Node's BlockList also matches
// IPv4-mapped IPv6 addresses against the IPv4 subnets, but not NAT64 ones.
const local = new net.BlockList();
for (const [address, bits] of [
  ['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16],
  ['169.254.0.0', 16], ['100.64.0.0', 10],
]) {
  local.addSubnet(address, bits);
  local.addSubnet(`64:ff9b::${address}`, 96 + bits, 'ipv6');
}
local.addAddress('::1', 'ipv6');
local.addSubnet('fc00::', 7, 'ipv6');
local.addSubnet('fe80::', 10, 'ipv6');
local.addSubnet('fec0::', 10, 'ipv6');

function localAddress(address) {
  return local.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4');
}

// Offline checks have no DNS. Only localhost and local literals are known
// local when no resolver is available.
function localHost(name) {
  return name === 'localhost' || localAddress(name.replace(/^\[|\]$/g, ''));
}

// The app reads URLs with Dart's Uri, which takes any printable ASCII host name
// and drops an empty user info. A name outside ASCII stays percent-encoded there,
// so no lookup finds it: refused here, as is a written "%".
function networkUrl(value) {
  if (typeof value !== 'string') return null;
  const m = /^(https?:\/\/)@?([^/?#]+)(.*)$/is.exec(value);
  if (!m || !/^[\x21-\x7e]+$/.test(m[2]) || /[@\\%]/.test(m[2])) return null;
  try {
    const u = parseUrl(m);
    return u.username || u.password || u.port === '0' ? null : u;
  } catch {
    return null;
  }
}

// Node reads a name that ends in a number (foo.123) as a broken IPv4 address;
// Dart takes it as a name. Parse it under another last label and give it back.
function parseUrl([value, scheme, authority, rest]) {
  try {
    return new URL(value);
  } catch (e) {
    const name = authority.replace(/:\d*$/, '').toLowerCase();
    if (!/[a-z]/.test(name) || !/\.\d+\.?$/.test(name)) throw e;
    const u = new URL(`${scheme}${name}.x${authority.slice(name.length)}${rest}`);
    return {
      protocol: u.protocol,
      hostname: name,
      port: u.port,
      get search() { return u.search; },
      set search(query) { u.search = query; },
      get href() { return u.href.replace(`${name}.x`, name); },
    };
  }
}

function mediaUrl(value, artwork = false) {
  if (artwork && (typeof value !== 'string' || value.length > MAX_LINK || !/^[\x21-\x7e]+$/.test(value))) return null;
  const u = networkUrl(value);
  return u && (u.protocol === 'https:' || localHost(u.hostname)) ? u : null;
}

function webPageFits(value) {
  if (typeof value !== 'string' || value.length > MAX_LINK || value.includes('\\')) return false;
  const authority = /^https:\/\/([^/?#]+)/i.exec(value)?.[1].toLowerCase();
  return !!authority && !publicHostProblem(authority);
}

function readScripts(value) {
  if (!isObject(value) || Object.keys(value).length > 50) refuse('script', 'must be an object with at most 50 entries');
  for (const [key, file] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(key) || typeof file !== 'string' || !/^[A-Za-z0-9_.-]{1,100}\.js$/.test(file)) {
      refuse(`script.${key}`, 'key is letters, digits, _ . - (64 at most), value is a file name ending in .js');
    }
  }
  if (!Object.keys(value).some((key) => key.includes('.'))) {
    refuse('script', `no "role.verb" name such as "music.search" (roles: ${Object.keys(ROLE_SCRIPTS).join(', ')})`);
  }
  return value;
}

function readKind(scripts, usesAi) {
  const keys = Object.keys(scripts);
  const kind = pluginKindOf(keys, usesAi);
  if (!kind) {
    const roles = rolesOf(keys);
    refuse('script', roles.length
      ? `needs a newer Hilody: it cannot run ${roles.join(' with ')}${usesAi ? ' with "usesAi"' : ''}`
      : 'needs a newer Hilody: no script has a role and verb this version knows');
  }
  for (const key of rolesOf(keys).flatMap((role) => REQUIRED[role])) {
    if (!has(scripts, key)) refuse(`script.${key}`, `a plugin with this role needs this script`);
  }
  return kind;
}

/** Read before every other field: a package for a newer app may hold anything else. */
function readFeatures(value) {
  if (value === null) return;
  const place = 'metadata.features';
  if (!Array.isArray(value) || value.length > 8 || value.some((name) => typeof name !== 'string' || runes(name) < 1 || runes(name) > 40)) {
    refuse(place, 'must list at most 8 names of 1 to 40 characters');
  }
  const unknown = value.find((name) => !KNOWN_FEATURES.includes(name));
  if (unknown !== undefined) refuse(place, `needs a newer Hilody: this version has no "${unknown}"`);
}

function readTranslateBlock(value, block, allowed) {
  if (!isObject(value)) refuse(block, 'must be an object with "languages"');
  const raw = get(value, 'languages');
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 200 || raw.some((x) => typeof x !== 'string')) {
    refuse(`${block}.languages`, 'must list 1 to 200 language codes');
  }
  if (!raw.some((x) => allowed.includes(x))) refuse(`${block}.languages`, `needs one of: ${allowed.join(' ')}`);
  readInt(value, 'timeoutSec', block, 1, 600);
  readInt(value, 'maxLines', block, 10, 200);
  readInt(value, 'maxChars', block, 1000, 20000);
}

function readChat(value) {
  if (!isObject(value)) refuse('chat', 'an ai-chat plugin needs a "chat" object');
  const models = get(value, 'models');
  if (models !== null) {
    if (!Array.isArray(models) || models.length > 50) refuse('chat.models', 'must be a list of at most 50 models');
    const seen = new Set();
    for (const model of models) {
      if (!isObject(model)) refuse('chat.models', 'every model must be an object');
      const id = get(model, 'id');
      if (typeof id !== 'string' || !/^[A-Za-z0-9._:/@-]{1,120}$/.test(id)) refuse('chat.models.id', 'must be 1 to 120 of A-Z a-z 0-9 . _ : / @ -');
      if (get(model, 'title') !== null) readText(get(model, 'title'), 'chat.models.title', { min: 1, max: 80 });
      readBool(model, 'tools', 'chat.models');
      readBool(model, 'vision', 'chat.models');
      readInt(model, 'context', 'chat.models', 1024, 10000000);
      if (seen.has(id)) refuse('chat.models.id', `"${id}" is listed twice`);
      seen.add(id);
    }
  }
  const keyField = get(value, 'keyField');
  if (keyField !== null && (typeof keyField !== 'string' || !keyField)) refuse('chat.keyField', 'must name a config field');
  const custom = get(value, 'custom');
  if (custom !== null) {
    if (!isObject(custom)) refuse('chat.custom', 'must be an object');
    readBool(custom, 'tools', 'chat.custom');
    readBool(custom, 'vision', 'chat.custom');
    readInt(custom, 'context', 'chat.custom', 1024, 10000000);
  }
  readInt(value, 'idleTimeoutSec', 'chat', 1, 90);
  return { keyField };
}

// ------------------------------------------------------------------ config

// A "url" setting also takes http to the user's own network: a local address, or
// a name, which is judged by what it resolves to when the request is made.
function urlFits(value) {
  if (runes(value) > 2000 || /\s/.test(value) || value !== cleanText(value)) return false;
  const m = /^(https?):\/\/([^/?#]*)([^#]*)(#[^#]*)?$/i.exec(value);
  if (!m || m[2].includes('@')) return false;
  const host = /^(\[[^\]]*\]|[^[\]:]*)(:\d*)?$/.exec(m[2]);
  if (!host || !host[1]) return false;
  const address = host[1].replace(/^\[|\]$/g, '');
  if (host[1][0] === '[' && !net.isIPv6(address)) return false;
  return m[1].toLowerCase() === 'https' || !net.isIP(address) || localAddress(address);
}

function mapKeyFits(key) {
  return key.length > 0 && runes(key) <= 100 && key === cleanText(key) && key !== '__proto__';
}

const NUMBER_TEXT = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;

function countFits(count, min, max, cap) {
  return count >= (min === null ? 0 : min) && count <= Math.min(max === null ? cap : max, cap);
}

/** Whether `value` is legal for `field` (the rule for defaults and saved values). */
function valueFits(field, value) {
  const text = (v) => typeof v === 'string';
  switch (field.mode) {
    case 'toggle':
      return typeof value === 'boolean';
    case 'select': {
      const option = (v) => field.options.includes(v);
      if (field.format === 'single') return text(value) && option(value);
      return Array.isArray(value) && value.every((v) => text(v) && option(v)) && new Set(value).size === value.length
        && countFits(value.length, field.minItems, field.maxItems, field.options.length);
    }
    case 'list':
      if (!Array.isArray(value) || !countFits(value.length, field.minItems, field.maxItems, 50)) return false;
      return value.every((v) => {
        if (field.format === 'text') return text(v) && trim(v) !== '' && runes(v) <= 2000;
        if (field.format === 'url') return text(v) && urlFits(v);
        const n = numberOf(v);
        if (field.format === 'number') return n !== null && Number.isFinite(n);
        return isInt(v) && Number.isSafeInteger(v);
      });
    case 'map':
      return isObject(value) && Object.keys(value).length <= (field.maxItems === null ? 50 : field.maxItems)
        && Object.entries(value).every(([k, v]) => mapKeyFits(k) && text(v) && runes(v) <= 2000);
    default: {
      if (field.format === 'number' || field.format === 'integer') {
        const n = numberOf(value);
        if (n === null || !Number.isFinite(n) || (field.format === 'integer' && !isInt(value))) return false;
        if (isInt(value) && !Number.isSafeInteger(value)) return false;
        return (field.min === null || n >= field.min) && (field.max === null || n <= field.max);
      }
      if (field.format === 'url') return text(value) && urlFits(value);
      return text(value) && runes(value) >= (field.minLength || 0)
        && runes(value) <= (field.maxLength === null ? 2000 : field.maxLength);
    }
  }
}

function readSubtitle(value, place) {
  if (value === null) return;
  if (typeof value !== 'string' || runes(cleanText(value, true)) > 300) refuse(place, 'must be a string of at most 300 characters');
}

function readPlaceholder(raw, place) {
  const value = get(raw, 'placeholder');
  if (value === null) return;
  if (typeof value !== 'string' || runes(cleanText(value)) > 200) refuse(`${place}.placeholder`, 'must be a string of at most 200 characters');
}

function readFormat(raw, place, allowed) {
  const format = get(raw, 'format');
  if (format === null) return allowed[0];
  if (!allowed.includes(format)) refuse(`${place}.format`, allowed.length ? `must be one of: ${allowed.join(', ')}` : 'a toggle takes no format');
  return format;
}

function readItemBounds(raw, place, cap) {
  const minItems = readInt(raw, 'minItems', place, 0, cap);
  const maxItems = readInt(raw, 'maxItems', place, 1, cap);
  if (minItems !== null && maxItems !== null && minItems > maxItems) refuse(`${place}.minItems`, 'is larger than maxItems');
  return { minItems, maxItems };
}

function readOptions(value, place, allowEmpty) {
  if (allowEmpty && value === null) return [];
  const what = 'must be 1 to 50 {value, title} objects with unique non-empty values of at most 200 characters';
  if (!Array.isArray(value) || (!value.length && !allowEmpty) || value.length > 50) refuse(place, what);
  const seen = new Set();
  for (const item of value) {
    const v = isObject(item) ? get(item, 'value') : null;
    if (typeof v !== 'string' || !v || runes(v) > 200 || seen.has(v)) refuse(place, what);
    seen.add(v);
    readText(get(item, 'title'), `${place}.title`, { min: 1, max: 80 });
    readSubtitle(get(item, 'subtitle'), `${place}.subtitle`);
  }
  return [...seen];
}

function readField(key, raw) {
  const place = `config.${key}`;
  if (!/^[A-Za-z0-9_]{1,40}$/.test(key)) refuse(place, 'a key is letters, digits and _ (40 at most)');
  if (!isObject(raw)) refuse(place, 'must be an object');
  const mode = get(raw, 'mode');
  if (get(raw, 'custom') !== null && mode !== 'select') refuse(`${place}.custom`, 'only a select may have "custom"');
  readText(get(raw, 'title'), `${place}.title`, { min: 1, max: 80 });
  readSubtitle(get(raw, 'subtitle'), `${place}.subtitle`);
  const field = { key, mode, required: readBool(raw, 'required', place), default: get(raw, 'default') };
  if (mode === 'input') {
    field.format = readFormat(raw, place, ['text', 'multiline', 'number', 'integer', 'url']);
    if (field.format === 'text' || field.format === 'multiline') {
      field.minLength = readInt(raw, 'minLength', place, 0, 2000);
      field.maxLength = readInt(raw, 'maxLength', place, 1, 2000);
      if (field.minLength !== null && field.maxLength !== null && field.minLength > field.maxLength) refuse(`${place}.minLength`, 'is larger than maxLength');
    }
    if (field.format === 'number' || field.format === 'integer') {
      const bound = (attr) => {
        const v = get(raw, attr);
        if (v === null) return null;
        const n = numberOf(v);
        const whole = field.format === 'integer';
        if (n === null || !Number.isFinite(n) || (whole && (!isInt(v) || !Number.isSafeInteger(v)))) {
          refuse(`${place}.${attr}`, `must be a ${whole ? 'whole ' : ''}number`);
        }
        return n;
      };
      field.min = bound('min');
      field.max = bound('max');
      if (field.min !== null && field.max !== null && field.min > field.max) refuse(`${place}.min`, 'is larger than max');
      const step = bound('step');
      if (step !== null && step <= 0) refuse(`${place}.step`, 'must be above 0');
    }
    if (field.format === 'text' || field.format === 'url') readPlaceholder(raw, place);
    if (field.format === 'multiline') readInt(raw, 'rows', place, 1, 10);
    if (field.format === 'number' && typeof field.default === 'string' && NUMBER_TEXT.test(field.default)) {
      const n = Number(field.default);
      field.default = /[.eE]/.test(field.default) ? new Dbl(n) : n;
    }
  } else if (mode === 'select') {
    field.format = readFormat(raw, place, ['single', 'multiple']);
    field.custom = readBool(raw, 'custom', place);
    if (field.custom && field.format === 'multiple') refuse(`${place}.custom`, 'a multiple select cannot be custom');
    field.options = readOptions(get(raw, 'options'), `${place}.options`, field.custom);
    if (field.format === 'multiple') Object.assign(field, readItemBounds(raw, place, field.options.length));
  } else if (mode === 'list') {
    field.format = readFormat(raw, place, ['text', 'number', 'integer', 'url']);
    Object.assign(field, readItemBounds(raw, place, 50));
    readPlaceholder(raw, place);
  } else if (mode === 'map') {
    field.format = readFormat(raw, place, ['text']);
    field.maxItems = readInt(raw, 'maxItems', place, 1, 50);
  } else if (mode === 'toggle') {
    if (get(raw, 'format') !== null) refuse(`${place}.format`, 'a toggle takes no format');
  } else {
    refuse(`${place}.mode`, 'must be input, select, toggle, list or map');
  }
  if (field.default !== null && !valueFits(field, field.default)) refuse(`${place}.default`, 'does not fit the rules of this field');
  return field;
}

function readConfig(value) {
  if (value === null) return [];
  if (!isObject(value) || Object.keys(value).length > 20) refuse('config', 'must be an object with at most 20 fields');
  return Object.entries(value).map(([key, raw]) => readField(key, raw));
}

/**
 * Reads the text of a plugin.json the way the app does. Throws `Refused` at the
 * first problem. `upgrade` rewrites the parsed JSON first (for the repository's tests).
 */
function parseManifest(text, upgrade = (root) => root) {
  let root;
  try {
    root = upgrade(parseJson(text.startsWith('\uFEFF') ? text.slice(1) : text));
  } catch (e) {
    refuse('plugin.json', `is not valid JSON (${e.message})`);
  }
  if (!isObject(root)) refuse('plugin.json', 'must be a JSON object');
  const metadata = get(root, 'metadata');
  if (!isObject(metadata)) refuse('metadata', 'must be an object');
  const apiVersion = get(metadata, 'apiVersion');
  if (!isInt(apiVersion) || apiVersion < 1) refuse('metadata.apiVersion', 'must be the whole number 1');
  if (apiVersion > 1) refuse('metadata.apiVersion', 'the app only understands 1');
  readFeatures(get(metadata, 'features'));
  readText(get(metadata, 'name'), 'metadata.name', { min: 1, max: 80 });
  const version = get(metadata, 'version');
  if (!isInt(version) || version < 1 || version > 1000000) refuse('metadata.version', 'must be a whole number 1 to 1000000');
  if (has(metadata, 'webPage') && !webPageFits(metadata.webPage)) {
    refuse('metadata.webPage', 'expected an https URL on a public DNS name without user info or a port');
  }
  readText(get(metadata, 'author'), 'metadata.author', { max: 80, optional: true });
  readText(get(metadata, 'description'), 'metadata.description', { max: 500, optional: true, keepNewlines: true });
  const regexp = get(metadata, 'regexp');
  if (regexp !== null) {
    if (typeof regexp !== 'string' || runes(regexp) > 500) refuse('metadata.regexp', 'must be a string of at most 500 characters');
    try {
      new RegExp(regexp);
    } catch (e) {
      refuse('metadata.regexp', 'is not a valid regular expression');
    }
  }
  const usesAiRaw = readBool(metadata, 'usesAi', 'metadata');
  const scripts = readScripts(get(root, 'script'));
  const kind = readKind(scripts, usesAiRaw);
  // A chat always sends to an AI, declared or not.
  const usesAi = usesAiRaw || kind === 'ai-chat';
  const lyrics = get(root, 'lyrics');
  if (lyrics !== null) {
    if (!(has(scripts, 'lyrics.get') || has(scripts, 'music.lyrics'))) refuse('lyrics', 'only with a "lyrics.get" or "music.lyrics" script');
    if (!isObject(lyrics)) refuse('lyrics', 'must be an object');
    readBool(lyrics, 'romanized', 'lyrics');
    readBool(lyrics, 'synced', 'lyrics');
    readBool(lyrics, 'wordTimed', 'lyrics');
  }
  const translation = kind === 'translate' || kind === 'ai-translate';
  if (translation) readTranslateBlock(get(root, 'translate'), 'translate', TRANSLATE_LANGUAGES);
  const romanize = get(root, 'romanize');
  if (romanize !== null) {
    if (kind !== 'ai-translate') refuse('romanize', 'only ai-translate plugins may romanize');
    if (!isObject(romanize)) refuse('romanize', 'must be an object');
    if (!has(scripts, 'romanize.lines')) refuse('script.romanize.lines', 'the "romanize" block needs this script');
    readBool(romanize, 'ruby', 'romanize');
    readTranslateBlock(romanize, 'romanize', ROMANIZE_LANGUAGES);
  }
  const chatBlock = get(root, 'chat');
  if (kind !== 'ai-chat' && chatBlock !== null) refuse('chat', 'only ai-chat plugins have a "chat" block');
  const chat = kind === 'ai-chat' ? readChat(chatBlock) : null;
  const config = readConfig(get(root, 'config'));
  const find = (key) => config.find((f) => f.key === key);
  const single = (f) => f && f.mode === 'select' && f.format === 'single' && (f.options.length > 0 || f.custom);
  if (kind === 'ai-translate') {
    for (const key of ['model', 'style']) {
      if (!single(find(key))) refuse(`config.${key}`, 'ai-translate needs a single select with options or "custom": true');
    }
    if (find('model').custom && !find('model').required) refuse('config.model.required', 'a custom model must have "required": true');
    const note = find('customInstruction');
    if (!note || note.mode !== 'input' || note.format !== 'text') refuse('config.customInstruction', 'ai-translate needs a "text" input with this key');
  }
  if (chat) {
    if (!single(find('model'))) refuse('config.model', 'ai-chat needs a single select with options or "custom": true');
    if (chat.keyField !== null) {
      const key = find(chat.keyField);
      if (!key || !key.required || (key.mode !== 'input' && key.mode !== 'list')) refuse('chat.keyField', 'must name a required input or list field');
    }
  }
  return { kind, usesAi, scripts, config, regexp, root, metadata };
}

// ----------------------------------------------------------------- package

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data) {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** The entries of a zip as `{name, size, read()}`, refusing what the app refuses. */
function zipEntries(bytes) {
  const bad = (why) => refuse('zip', `not a zip the app accepts: ${why}`);
  if (bytes.length > LIMITS.zip) refuse('zip', 'the package is over 5 MiB');
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) {
      if (i + 22 + bytes.readUInt16LE(i + 20) !== bytes.length) bad('data after the end record');
      end = i;
      break;
    }
  }
  if (end < 0) bad('no end record');
  if (end >= 20 && bytes.readUInt32LE(end - 20) === 0x07064b50) bad('zip64');
  const total = bytes.readUInt16LE(end + 10);
  const size = bytes.readUInt32LE(end + 12);
  let at = bytes.readUInt32LE(end + 16);
  if (total === 0xffff || size === 0xffffffff || at === 0xffffffff) bad('zip64');
  if (bytes.readUInt16LE(end + 4) || bytes.readUInt16LE(end + 6) || bytes.readUInt16LE(end + 8) !== total) bad('multi-disk');
  if (total > LIMITS.entries) refuse('zip', `over ${LIMITS.entries} entries`);
  if (at + size > end) bad('directory out of range');
  const directory = at;
  const stop = at + size;
  const entries = [];
  const ranges = [];
  while (at < stop) {
    if (at + 46 > stop || bytes.readUInt32LE(at) !== 0x02014b50) bad('bad central record');
    const flags = bytes.readUInt16LE(at + 8);
    const method = bytes.readUInt16LE(at + 10);
    const crc = bytes.readUInt32LE(at + 16);
    const compressed = bytes.readUInt32LE(at + 20);
    const declared = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const extra = bytes.readUInt16LE(at + 30);
    const comment = bytes.readUInt16LE(at + 32);
    const mode = bytes.readUInt32LE(at + 38) >>> 16;
    const local = bytes.readUInt32LE(at + 42);
    const rawName = bytes.subarray(at + 46, at + 46 + nameLength);
    let name;
    try {
      name = new TextDecoder('utf-8', { fatal: true }).decode(rawName);
    } catch (e) {
      name = rawName.toString('latin1'); // two different names stay different
    }
    if (nameLength > 1024 || extra > 1024 || comment > 1024) bad('over-long record field');
    if (local + 30 > directory || bytes.readUInt32LE(local) !== 0x04034b50) bad('bad local header');
    if (compressed === 0xffffffff || declared === 0xffffffff || local === 0xffffffff) bad('zip64');
    const localName = bytes.readUInt16LE(local + 26);
    if (bytes.readUInt16LE(local + 28) > 1024) bad('over-long record field');
    const start = local + 30 + localName + bytes.readUInt16LE(local + 28);
    if (localName !== nameLength || (bytes.readUInt16LE(local + 6) & ~8) !== (flags & ~8)
      || bytes.readUInt16LE(local + 8) !== method
      || !bytes.subarray(local + 30, local + 30 + localName).equals(bytes.subarray(at + 46, at + 46 + nameLength))) {
      bad('local header differs from the directory');
    }
    ranges.push([local, start + compressed]);
    if (!name || name.includes('\0') || name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name)
      || name.split('/').includes('..') || (mode & 0xf000) === 0xa000) {
      refuse(`zip entry ${name}`, 'unsafe entry (absolute path, "..", backslash or symlink)');
    }
    entries.push({
      name,
      size: declared,
      read() {
        if (flags & 1) bad(`encrypted: ${name}`);
        if (method !== 0 && method !== 8) bad(`compression method ${method}: ${name}`);
        let data = bytes.subarray(start, start + compressed);
        if (method === 8) {
          try {
            data = zlib.inflateRawSync(data, { maxOutputLength: declared + 1 });
          } catch (e) {
            bad(`cannot inflate ${name}`);
          }
        }
        if (data.length !== declared || crc32(data) !== crc) bad(`wrong size or checksum: ${name}`);
        return data;
      },
    });
    at += 46 + nameLength + extra + comment;
  }
  if (at !== stop || entries.length !== total) bad('directory does not match the end record');
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some((r, i) => r[1] > (i + 1 < ranges.length ? ranges[i + 1][0] : directory))) bad('overlapping entries');
  return entries;
}

/** The files a folder would be zipped from (every file but an old plugin.zip). */
function folderEntries(dir) {
  const out = [];
  const walk = (sub) => {
    for (const entry of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const name = sub ? `${sub}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(name);
      else if (entry.isSymbolicLink()) refuse(name, 'a symlink cannot be packaged');
      else if (entry.name !== 'plugin.zip') {
        const file = path.join(dir, name);
        out.push({ name, size: fs.statSync(file).size, read: () => fs.readFileSync(file) });
      }
    }
  };
  walk('');
  return out;
}

function iconProblem(data) {
  if (data.length < 24 || data.readUInt32BE(0) !== 0x89504e47 || data.readUInt32BE(4) !== 0x0d0a1a0a
    || data.readUInt32BE(8) !== 13 || data.readUInt32BE(12) !== 0x49484452) return 'is not a PNG';
  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  if (width < 1 || height < 1 || width > LIMITS.iconSide || height > LIMITS.iconSide) return `must be at most ${LIMITS.iconSide}x${LIMITS.iconSide}`;
  return null;
}

/** Reads a folder or zip into `{manifest, scripts}`; `warnings` collects what the app silently drops. */
function readPackage(target, warnings = []) {
  const isDir = fs.statSync(target).isDirectory();
  const entries = isDir ? folderEntries(target) : zipEntries(fs.readFileSync(target));
  if (entries.length > LIMITS.entries) refuse('package', `over ${LIMITS.entries} files`);
  const seen = new Set();
  let declared = 0;
  for (const e of entries) {
    const key = e.name.replace(/\/$/, '').toLowerCase();
    if (seen.has(key)) refuse(`zip entry ${e.name}`, 'two entries with the same name (case does not count)');
    seen.add(key);
    declared += e.size;
    if (declared > LIMITS.unpacked) refuse(e.name, 'the unpacked package is over 5 MiB');
  }
  const finder = (n) => n.startsWith('__MACOSX/') || n === '.DS_Store' || n.endsWith('/.DS_Store');
  const names = entries.map((e) => e.name);
  let prefix = '';
  if (!names.includes('plugin.json')) {
    prefix = names.filter((n) => /^[^/]+\/plugin\.json$/.test(n))
      .map((n) => n.slice(0, n.indexOf('/') + 1))
      .find((dir) => names.every((n) => finder(n) || n.startsWith(dir))) || '';
  }
  let manifestBytes = null;
  const files = new Map();
  for (const e of entries) {
    if (finder(e.name)) continue;
    const name = e.name.slice(prefix.length);
    const script = /^src\/([A-Za-z0-9_.-]+\.js)$/.exec(name);
    if (name === 'icon.png') {
      let problem;
      try {
        problem = e.size > LIMITS.icon ? 'is over 64 KiB' : iconProblem(e.read());
      } catch (error) {
        // A broken icon is dropped like any bad one.
        if (!(error instanceof Refused)) throw error;
        problem = 'cannot be read';
      }
      if (problem) warnings.push(['icon.png', `${problem}; the app drops it`]);
    } else if (name === 'plugin.json') {
      if (e.size > LIMITS.manifest) refuse(name, 'is over 64 KiB');
      manifestBytes = e.read();
    } else if (script) {
      if (e.size > LIMITS.script) refuse(name, 'is over 1 MiB');
      files.set(script[1], e.read());
    }
  }
  if (!manifestBytes) refuse('plugin.json', 'is missing (it belongs at the top of the zip)');
  if (isDir && entries.reduce((sum, e) => sum + zlib.deflateRawSync(e.read()).length, 0) > LIMITS.zip) {
    refuse('package', 'the zip would be over 5 MiB');
  }
  const utf8 = (data, name) => {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(data);
    } catch (e) {
      return refuse(name, 'is not UTF-8');
    }
  };
  const manifest = parseManifest(utf8(manifestBytes, 'plugin.json'));
  const scripts = new Map();
  for (const [name, data] of files) scripts.set(name, utf8(data, `src/${name}`));
  for (const [key, file] of Object.entries(manifest.scripts)) {
    if (!scripts.has(file)) refuse(`script.${key}`, `src/${file} is missing`);
  }
  return { manifest, scripts };
}

// ----------------------------------------------------------------- scripts

/**
 * Splits code into `code` (comments blanked), `bare` (comments, strings and
 * regexps blanked) and the string literals.
 */
function lex(source) {
  const code = source.split('');
  const bare = source.split('');
  const strings = [];
  const blank = (arr, from, to) => {
    for (let i = from; i < to; i++) if (arr[i] !== '\n') arr[i] = ' ';
  };
  let last = ''; // last significant character or word, to tell a regexp from a division
  for (let i = 0; i < source.length;) {
    const c = source[i];
    const two = source.substr(i, 2);
    if (two === '//' || two === '/*') {
      const found = source.indexOf(two === '//' ? '\n' : '*/', i + 2);
      const end = found < 0 ? source.length : found + (two === '//' ? 0 : 2);
      blank(code, i, end);
      blank(bare, i, end);
      i = end;
    } else if (c === '"' || c === "'" || c === '`' || (c === '/' && /^$|^[(,=:[!&|?{};+\-*%<>~^]$|^(return|typeof|case|in|of)$/.test(last))) {
      let j = i + 1;
      let inClass = false;
      for (; j < source.length; j++) {
        if (source[j] === '\\') j++;
        else if (c === '/' && source[j] === '[') inClass = true;
        else if (c === '/' && source[j] === ']') inClass = false;
        else if (source[j] === c && !inClass) break;
        else if (source[j] === '\n' && c !== '`') break;
      }
      if (c !== '/') strings.push({ value: source.slice(i + 1, j), at: i });
      blank(bare, i + 1, j);
      i = j + 1;
      last = 'x';
    } else if (/[A-Za-z0-9_$]/.test(c)) {
      const word = /^[A-Za-z0-9_$]+/.exec(source.slice(i, i + 200))[0];
      last = word;
      i += word.length;
    } else {
      if (!/\s/.test(c)) last = c;
      i++;
    }
  }
  return { code: code.join(''), bare: bare.join(''), strings };
}

// Names a script may expect from a browser or Node which the app's engine lacks.
const MISSING = /(?<![.\w$])(require|setTimeout|setInterval|XMLHttpRequest|WebSocket|eval|Function|URL|URLSearchParams|TextEncoder|TextDecoder|Intl|Buffer|process|structuredClone|Headers|AbortController)(?![\w$])/g;

/** Whether the code declares `word` itself (or asks with typeof before it uses it). */
function declares(bare, word) {
  const w = `${word}(?![\\w$])`;
  return new RegExp([
    `typeof\\s+${w}`,
    `(?<![\\w$])(function|var|let|const|class)\\s+${w}`,
    `(?<![\\w$])function\\b[^()]*\\([^()]*(?<![.\\w$])${w}[^()]*\\)`,
    `\\([^()]*(?<![.\\w$])${w}[^()]*\\)\\s*=>|(?<![.\\w$])${w}\\s*=>`,
    `catch\\s*\\(\\s*${w}`,
    `(?<![.\\w$])${w}\\s*\\([^()]*\\)\\s*\\{`, // a method
    `(?<![.\\w$])${w}\\s*=(?!=)`,
  ].join('|')).test(bare);
}

/** Whether `word execute;` after the code is a redeclaration. It is only compiled, never run. */
function clashes(source, word) {
  try {
    new vm.Script(`${source}\n;${word} execute;`);
    return false;
  } catch (e) {
    return true;
  }
}

/** How a file defines `execute`: the app finds only a property of the global object. */
function executeIn(source, { code, bare }) {
  if (clashes(source, 'var')) return 'lexical'; // const, let or class
  if (clashes(source, 'let')) return 'global'; // var or function
  const set = /(?<![\w$])execute\s*=(?![=>])|(?<![\w$])function\s+execute(?![\w$])|(?<![\w$])assign\s*\([^)]*(?<![\w$])execute(?![\w$])/;
  return set.test(bare) || /\[\s*(['"])execute\1\s*\]\s*=|defineProperty\s*\([^)]*(['"])execute\2/.test(code) ? 'maybe' : 'none';
}

function checkScripts({ manifest, scripts }, error, warn) {
  const lexed = new Map();
  for (const [name, source] of scripts) {
    try {
      new vm.Script(source, { filename: name });
    } catch (e) {
      const line = new RegExp(`${name.replace(/\./g, '\\.')}:(\\d+)`).exec(e.stack || '');
      error(`src/${name}${line ? `:${line[1]}` : ''}`, `syntax error: ${e.message}`);
      continue;
    }
    lexed.set(name, lex(source));
  }
  const at = (name, text, index) => `src/${name}:${text.slice(0, index).split('\n').length}`;
  const loadsOf = new Map();
  const dynamicLoad = new Set();
  const read = new Set();
  let dynamicRead = false;
  const literals = new Set();
  const config = manifest.config.map((f) => f.key);
  const allBare = [...lexed.values()].map((f) => f.bare).join('\n');
  const checkUrl = (literal, name, file) => {
    const found = /^([a-z][a-z\d+.-]*):\/\/([^/?#\s]*)/i.exec(literal.value);
    if (!found || !found[2] || found[2].includes('${')) return;
    const before = file.code.slice(Math.max(0, literal.at - 40), literal.at);
    // A Referer or Origin header names a site, it requests nothing from it.
    if (/(?<![\w$])(referer|origin)(['"]?\s*:|['"]\s*\]\s*=)\s*$/i.test(before)) return;
    // Only a URL written straight into fetch() is certain to be requested.
    const fetched = /(?<![\w$])fetch\s*\(\s*$/.test(before);
    if (!fetched && !/^https?$/i.test(found[1])) return;
    const report = fetched ? error : warn;
    const where = at(name, file.code, literal.at);
    if (found[2].includes('@')) return report(where, 'a URL with a user or password is blocked');
    const url = networkUrl(found[0]);
    if (!url) return report(where, 'invalid URL');
    if (fetched && url.protocol === 'http:' && !localHost(url.hostname)) {
      const ip = net.isIP(url.hostname.replace(/^\[|\]$/g, ''));
      (ip ? error : warn)(where, 'http requires a local address after DNS lookup, use https for public addresses');
    }
  };
  for (const [name, file] of lexed) {
    loadsOf.set(name, []);
    // A match inside a string or a comment is not code.
    const calls = (regexp) => [...file.code.matchAll(regexp)].filter((m) => file.bare[m.index] !== ' ');
    for (const m of calls(/(?<![.\w$])load\s*\(\s*(?:(['"])([^'"\\]*)\1\s*\))?/g)) {
      if (m[2] === undefined) dynamicLoad.add(name);
      else if (m[2] === 'crypto.js') continue;
      else if (scripts.has(m[2])) loadsOf.get(name).push(m[2]);
      else error(at(name, file.code, m.index), `load("${m[2]}"): there is no src/${m[2]}`);
    }
    for (const m of calls(/localConfig\s*\.\s*getItem\s*\(\s*(?:(['"])([^'"\\]*)\1\s*\))?/g)) {
      if (m[2] === undefined) {
        dynamicRead = true;
      } else {
        read.add(m[2]);
        if (!config.includes(m[2])) warn(at(name, file.code, m.index), `reads the setting "${m[2]}", which "config" does not declare`);
      }
    }
    for (const literal of file.strings) {
      literals.add(literal.value);
      checkUrl(literal, name, file);
    }
    for (const m of file.bare.matchAll(MISSING)) {
      const word = m[1];
      const after = file.bare.slice(m.index + m[0].length);
      const called = /^\s*\(/.test(after);
      const member = /^\s*\./.test(after);
      const constructed = /(?<![\w$])new\s+$/.test(file.bare.slice(Math.max(0, m.index - 20), m.index));
      if (!(called || member || constructed) || declares(allBare, word)) continue;
      error(at(name, file.bare, m.index), `${word} does not exist in the app's script engine`);
    }
    for (const m of file.bare.matchAll(/\.\s*(then|finally)\s*\(/g)) {
      warn(at(name, file.bare, m.index), `what is passed to .${m[1]}() never runs in the app: host calls are synchronous, use their result directly`);
    }
    const asyncExecute = /async\s+function\s+execute\b|(?<![.\w$])(?:globalThis\s*\.\s*)?execute\s*=\s*async\b/.exec(file.bare);
    if (asyncExecute) error(at(name, file.bare, asyncExecute.index), 'execute must not be async: a promise is not a result');
  }
  for (const [key, entry] of Object.entries(manifest.scripts)) {
    if (!lexed.has(entry)) continue;
    const reached = new Set([entry]);
    for (const name of reached) for (const next of loadsOf.get(name) || []) reached.add(next);
    const found = [...reached].filter((n) => lexed.has(n)).map((n) => ({ name: n, how: executeIn(scripts.get(n), lexed.get(n)) }));
    if (found.some((f) => f.how === 'global')) continue;
    const lexical = found.find((f) => f.how === 'lexical');
    if (lexical) {
      error(`src/${lexical.name}`, 'a const or let "execute" (or a class) is not a global: declare it with "function execute(input)"');
    } else if (found.some((f) => f.how === 'maybe')) {
      warn(`script.${key}`, 'not checked here: "execute" is only set while the script runs; it must be a global by the time the app calls it');
    } else if ([...reached].some((n) => dynamicLoad.has(n))) {
      warn(`script.${key}`, 'not checked here: no "execute" in the files loaded by a literal name');
    } else {
      error(`script.${key}`, `src/${entry} defines no global function execute(input)`);
    }
  }
  for (const key of config) {
    // A helper such as readText(key) passes the name on: any literal of it counts.
    if (!read.has(key) && !(dynamicRead && literals.has(key))) warn(`config.${key}`, 'is declared but no script reads it');
  }
  if (manifest.kind === 'streaming') {
    if (!has(manifest.scripts, 'music.stream')) warn('script.music.stream', 'is missing: the app takes this as a view-only source, which plays nothing');
    const link = has(manifest.scripts, 'music.link');
    if (manifest.regexp !== null && !link) warn('metadata.regexp', 'does nothing without a "music.link" script');
    if (manifest.regexp === null && link) warn('script.music.link', 'is never called without metadata.regexp');
  }
}

/** What the app accepts and then ignores, which a plugin never means to write. */
function checkContract({ manifest }, error, warn) {
  const { root, metadata, scripts } = manifest;
  const roles = rolesOf(Object.keys(scripts));
  for (const key of Object.keys(scripts)) {
    if (isRoleScript(key)) continue;
    if (!key.includes('.')) {
      if (OLD_NAMES.includes(key)) error(`script.${key}`, 'is an old script name: the app never runs it, use the "role.verb" name');
    } else if (has(ROLE_SCRIPTS, roleOf(key))) {
      error(`script.${key}`, `Hilody has no such script (${roleOf(key)}.${ROLE_SCRIPTS[roleOf(key)].join(`, ${roleOf(key)}.`)}); a name of your own takes no dot`);
    } else {
      warn(`script.${key}`, 'this Hilody does not know the role and ignores the script');
    }
  }
  if (roles.includes('chat') && get(metadata, 'usesAi') !== true) error('metadata.usesAi', 'must be true: a chat sends what the user writes to an AI');
  if (get(root, 'translate') !== null && !has(scripts, 'translate.lines')) error('translate', 'does nothing without a "translate.lines" script');
  if (has(scripts, 'romanize.lines') && get(root, 'romanize') === null) warn('script.romanize.lines', 'is never called without the "romanize" block');
  for (const key of ['type', 'hosts']) {
    if (has(metadata, key)) warn(`metadata.${key}`, 'is from the old contract and ignored: remove it');
  }
}

/** Every problem of a plugin folder or zip, as `{level, place, what}`. */
function check(target) {
  const problems = [];
  const add = (level) => (place, what) => problems.push({ level, place, what });
  const error = add('error');
  const warn = add('warning');
  try {
    const dropped = [];
    const pkg = readPackage(target, dropped);
    for (const [place, what] of dropped) warn(place, what);
    checkContract(pkg, error, warn);
    checkScripts(pkg, error, warn);
  } catch (e) {
    if (e instanceof Refused) error(e.place, e.message);
    else if (e.code === 'ENOENT') error(target, 'no such folder or file');
    else if (e instanceof RangeError) error('zip', 'not a zip the app accepts: truncated record');
    else throw e;
  }
  return problems;
}

module.exports = {
  check, parseManifest, readPackage, valueFits, localAddress, localHost, networkUrl, mediaUrl, webPageFits, publicHostProblem, urlFits, cleanText, lex, Refused, Dbl, MAX_ID, MAX_LINK, MAX_DURATION_MS, pluginKindOf, isRoleScript,
};

if (require.main === module) {
  const usage = 'usage: node check.js <plugin folder | plugin.zip>';
  if (/^(--help|-h)$/.test(process.argv[2])) {
    console.log(usage);
    process.exit(0);
  }
  if (process.argv.length !== 3) {
    console.error(usage);
    process.exit(2);
  }
  const problems = check(process.argv[2]);
  for (const p of problems) console.log(`${p.level}: ${p.place}: ${p.what}`);
  const errors = problems.filter((p) => p.level === 'error').length;
  console.log(`${errors} error(s), ${problems.length - errors} warning(s)`);
  process.exit(errors ? 1 : 0);
}
