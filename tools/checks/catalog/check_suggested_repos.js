#!/usr/bin/env node
/**
 * suggested-repos.json is written by hand and read by every installed app. An entry the app cannot
 * read is dropped there without a word, and the list must never lead to music sources.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const FILE = 'suggested-repos.json';
const HOME = 'https://raw.githubusercontent.com/hilody/hilody-plugins/main/';
const ALL = `${HOME}plugins.json`;
const MAX_BYTES = 64 * 1024;
/** A number address, or a name the app takes for the user's own network. */
const LOCAL = /^[\d.]+$|^\[|(^|\.)(localhost|local|lan|home\.arpa|internal|localdomain)\.?$/;

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Why the app would not take [text], or null. */
function textProblem(text, max) {
  if (typeof text !== 'string') return 'is not a string';
  if (text === '') return 'is empty';
  if ([...text].length > max) return `is longer than ${max} characters`;
  if (text !== text.trim()) return 'has spaces around it';
  if (/[\p{Cc}\p{Cf}]/u.test(text)) return 'holds a control or format character';
  return null;
}

/** Why [address] is not written the way the app compares it, or null. */
function addressProblem(address) {
  if (typeof address !== 'string') return 'is not a string';
  if ([...address].length > 300) return 'is longer than 300 characters';
  let u;
  try {
    u = new URL(address);
  } catch {
    return 'is not an address';
  }
  if (u.protocol !== 'https:') return 'is not https';
  if (u.username || u.password) return 'holds user info';
  if (u.port) return 'holds a port';
  if (LOCAL.test(u.hostname)) return 'is not a public name';
  if (address.includes('#')) return 'holds a fragment';
  if (u.href !== address) return `is not in normal form (${u.href})`;
  return null;
}

/** [catalog] gives the entries (`data`) of a root file of this repository, or null when there is no such file. */
function problems(json, catalog) {
  const found = [];
  const top = isObject(json) ? json : {};
  if (top.version !== 1) found.push('version is not 1');
  if (!Array.isArray(top.repos)) return [...found, 'repos is not an array'];
  if (top.repos.length < 1 || top.repos.length > 20) found.push('repos does not hold 1 to 20 entries');
  const urls = new Set();
  top.repos.forEach((entry, i) => {
    if (!isObject(entry)) return found.push(`#${i}: not an object`);
    const { name, description, contains, url, coveredBy } = entry;
    const label = textProblem(name, 80) ? `#${i}` : name;
    const bad = (message) => found.push(`${label}: ${message}`);

    const nameWhy = textProblem(name, 80);
    if (nameWhy) bad(`name ${nameWhy}`);
    if (!isObject(description)) bad('description is not an object');
    else {
      for (const lang of ['vi', 'en']) {
        const why = textProblem(description[lang], 200);
        if (why) bad(`description.${lang} ${why}`);
      }
    }
    if (!Array.isArray(contains) || !contains.length) bad('contains is not a non-empty array');
    else {
      if (contains.some((v) => !['plugin', 'skin', 'skill'].includes(v))) bad('contains holds a value other than plugin, skin and skill');
      if (new Set(contains).size !== contains.length) bad('contains holds a value twice');
    }

    const urlWhy = addressProblem(url);
    if (urlWhy) bad(`url ${urlWhy}`);
    if (urls.has(url)) bad('url is already listed');
    urls.add(url);
    if (coveredBy !== undefined) {
      if (!Array.isArray(coveredBy) || !coveredBy.length) bad('coveredBy is not a non-empty array');
      else {
        for (const other of coveredBy) {
          const why = addressProblem(other);
          if (why) bad(`coveredBy item ${why}`);
        }
        if (coveredBy.includes(url)) bad('url is in its own coveredBy');
      }
    }

    if (typeof url !== 'string') return;
    if (!url.startsWith(HOME)) {
      // Another spelling of this repository (refs/heads/main, HEAD, github.com) would skip the rules below.
      if (/\/hilody\/hilody-plugins\//i.test(url)) bad(`url of this repository must start with ${HOME}`);
      return;
    }
    const file = url.slice(HOME.length);
    const data = catalog(file);
    if (!data) return bad(`this repository has no catalogue ${file}`);
    if (data.some((e) => e.type === 'streaming')) bad(`${file} holds music sources`);
    // A catalogue without plugins shares nothing with plugins.json.
    if (data.length && file !== 'plugins.json' && !(Array.isArray(coveredBy) && coveredBy.includes(ALL))) bad('coveredBy must hold the address of plugins.json');
  });
  return found;
}

function selfTest() {
  const files = { 'plugins-basic.json': [{ type: 'lyrics' }], 'plugins.json': [{ type: 'streaming' }], 'skills.json': [] };
  const catalog = (f) => files[f] ?? null;
  const skin = { name: 'S', description: { vi: 'a', en: 'b' }, contains: ['skin'], url: 'https://example.com/skins.json' };
  const own = { ...skin, name: 'P', contains: ['plugin'], url: `${HOME}plugins-basic.json`, coveredBy: [ALL] };
  const good = { version: 1, repos: [skin, own] };
  assert.deepStrictEqual(problems(good, catalog), []);
  assert.deepStrictEqual(problems({ version: 1, repos: [{ ...skin, contains: ['skill'], url: `${HOME}skills.json` }] }, catalog), []);
  // 80 and 200 code points are 160 and 400 UTF-16 units: still allowed.
  assert.deepStrictEqual(problems({ version: 1, repos: [{ ...skin, name: '🎵'.repeat(80), description: { vi: '🎵'.repeat(200), en: 'b' } }] }, catalog), []);

  const check = (json, message) => {
    const found = problems(json, catalog);
    assert(found.some((line) => message.test(line)), `self-test: expected ${message}, got ${found}`);
  };
  const withSkin = (change) => ({ version: 1, repos: [{ ...skin, ...change }] });
  const withOwn = (change) => ({ version: 1, repos: [{ ...own, ...change }] });

  check(null, /repos is not an array/);
  check({ ...good, version: 2 }, /version is not 1/);
  check({ ...good, repos: {} }, /repos is not an array/);
  check({ ...good, repos: [] }, /1 to 20/);
  check({ ...good, repos: Array(21).fill(skin) }, /1 to 20/);
  check({ ...good, repos: [null] }, /#0: not an object/);

  check(withSkin({ name: 5 }), /#0: name is not a string/);
  check(withSkin({ name: '' }), /name is empty/);
  check(withSkin({ name: 'x'.repeat(81) }), /name is longer than 80/);
  check(withSkin({ name: ' S' }), /name has spaces/);
  check(withSkin({ name: 'S\u200bS' }), /name holds a control or format/);
  check(withSkin({ name: 'S\u0001S' }), /name holds a control or format/);

  check(withSkin({ description: 'a' }), /description is not an object/);
  check(withSkin({ description: { en: 'b' } }), /description\.vi is not a string/);
  check(withSkin({ description: { vi: 'a' } }), /description\.en is not a string/);
  check(withSkin({ description: { vi: '', en: 'b' } }), /description\.vi is empty/);
  check(withSkin({ description: { vi: 'x'.repeat(201), en: 'b' } }), /description\.vi is longer than 200/);
  check(withSkin({ description: { vi: 'a ', en: 'b' } }), /description\.vi has spaces/);
  check(withSkin({ description: { vi: 'a\nb', en: 'b' } }), /description\.vi holds a control/);

  check(withSkin({ contains: 'skin' }), /contains is not a non-empty array/);
  check(withSkin({ contains: [] }), /contains is not a non-empty array/);
  check(withSkin({ contains: ['theme'] }), /other than plugin, skin and skill/);
  check(withSkin({ contains: ['skin', 'skin'] }), /contains holds a value twice/);

  check(withSkin({ url: 5 }), /url is not a string/);
  check(withSkin({ url: `https://example.com/${'x'.repeat(300)}` }), /url is longer than 300/);
  check(withSkin({ url: 'skins.json' }), /url is not an address/);
  check(withSkin({ url: 'http://example.com/a' }), /url is not https/);
  check(withSkin({ url: 'https://u@example.com/a' }), /url holds user info/);
  check(withSkin({ url: 'https://:p@example.com/a' }), /url holds user info/);
  check(withSkin({ url: 'https://example.com:8443/a' }), /url holds a port/);
  check(withSkin({ url: 'https://example.com/a#' }), /url holds a fragment/);
  for (const host of ['192.168.1.5', '[::1]', 'localhost', 'nas.lan', 'nas.home.arpa', 'nas.local.']) {
    check(withSkin({ url: `https://${host}/a` }), /url is not a public name/);
  }
  check(withSkin({ url: 'https://EXAMPLE.com/a' }), /url is not in normal form/);
  check(withSkin({ coveredBy: ['http://example.com/a'] }), /coveredBy item is not https/);
  check(withSkin({ coveredBy: [5] }), /coveredBy item is not a string/);

  check({ version: 1, repos: [skin, skin] }, /url is already listed/);
  check(withSkin({ coveredBy: [skin.url] }), /url is in its own coveredBy/);
  check(withSkin({ coveredBy: [] }), /coveredBy is not a non-empty array/);
  check(withSkin({ coveredBy: ALL }), /coveredBy is not a non-empty array/);

  for (const other of [
    'https://raw.githubusercontent.com/hilody/hilody-plugins/refs/heads/main/plugins.json',
    'https://raw.githubusercontent.com/Hilody/hilody-plugins/main/plugins.json',
    'https://github.com/hilody/hilody-plugins/raw/main/plugins.json',
  ]) {
    check(withSkin({ url: other }), /url of this repository must start with/);
  }
  check(withOwn({ url: `${HOME}nothing.json` }), /has no catalogue nothing\.json/);
  check(withOwn({ url: ALL, coveredBy: undefined }), /plugins\.json holds music sources/);
  check(withOwn({ coveredBy: undefined }), /coveredBy must hold/);
  check(withOwn({ coveredBy: ['https://example.com/a'] }), /coveredBy must hold/);
}

/** The entries of a catalogue at the repository root or of the skin catalogue, or null. */
function rootCatalog(name) {
  if (name !== path.basename(name) && name !== 'skins/skins.json') return null;
  try {
    const { data } = JSON.parse(fs.readFileSync(path.join(ROOT, name), 'utf8'));
    return Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

selfTest();
const bytes = fs.readFileSync(path.join(ROOT, FILE));
const json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
const found = problems(json, rootCatalog);
if (bytes.length > MAX_BYTES) found.push(`${FILE} is larger than 64 KiB`);
if (found.length) {
  console.error(`Suggested repositories check failed (${FILE}):\n  ${found.join('\n  ')}`);
  process.exit(1);
}
for (const { name, url } of json.repos) {
  if (!url.startsWith(HOME)) console.log(`note ${name}: check by hand that ${url} has no music sources`);
}
console.log(`ok   suggested repositories: ${json.repos.length}`);
