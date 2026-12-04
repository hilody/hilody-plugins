#!/usr/bin/env node
/**
 * validate_source_output.js
 *
 * Checks a streaming plugin's `home` and `tab` output against the rules the
 * Kanaru app applies when it reads them (lib/src/online/data/contract).
 * Runs the real scripts through source_harness.js, so everything it reports
 * is what the app would drop, on top of what the plugin itself promised.
 *
 * Library use, from a plugin's own check script:
 *
 *   const { validateHome, validateTabs } = require('./validate_source_output');
 *   const home = validateHome('bandcamp-source');
 *   assert.deepStrictEqual(home.problems, []);
 *   const tabs = validateTabs('bandcamp-source', home.tabs, { pages: 3 });
 *   assert.deepStrictEqual(tabs.problems, []);
 *
 * CLI: `node tools/validate_source_output.js <slug> [<slug> ...]`
 * Exits 1 when a plugin breaks a rule, 2 when the network could not be
 * reached (printed as SKIPPED: the run proves nothing, so it does not pass).
 */

const fs = require('fs');
const path = require('path');
const { runScript } = require('./source_harness');

const SRC_ROOT = path.join(__dirname, '..', 'src');

// Mirrors lib/src/online/domain/contract/declared_scripts.dart
const FIXED_SCRIPTS = [
  'search',
  'stream',
  'autocomplete',
  'home',
  'genre',
  'album',
  'playlist',
  'artist',
  'related',
  'resolve',
];
const SCRIPT_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

// Mirrors lib/src/online/domain/contract/contract_limits.dart
const MAX_PAGE_CARDS = 200;
const MAX_ID_RUNES = 200;
const MAX_TITLE_RUNES = 300;
const MAX_SECTIONS = 20;
const MAX_TABS = 20;
const MAX_TAB_TITLE_RUNES = 50;
const MAX_TOKEN_BYTES = 8 * 1024;

// The app's OnlineCardKind.
const KINDS = ['track', 'album', 'playlist', 'artist'];
const LAYOUTS = ['top', 'list', 'shelf'];
const CONTROL = /[\x00-\x1f\x7f]/;
const URL_SHAPED = /^[a-z][a-z0-9+.-]*:\/\//i;

const runes = (s) => Array.from(s).length;
const bytes = (s) => Buffer.byteLength(s, 'utf8');

function pluginDirForSlug(slug) {
  for (const type of fs.readdirSync(SRC_ROOT)) {
    const dir = path.join(SRC_ROOT, type, slug);
    if (fs.existsSync(path.join(dir, 'plugin.json'))) return dir;
  }
  throw new Error(`plugin not found in src/<type>/: ${slug}`);
}

function readManifest(slug) {
  return JSON.parse(
    fs.readFileSync(path.join(pluginDirForSlug(slug), 'plugin.json'), 'utf8'),
  );
}

/** Mirrors DeclaredScripts.resolve: the manifest key a tab may name. */
function resolveScript(manifest, name) {
  if (typeof name !== 'string' || !SCRIPT_NAME.test(name)) return null;
  if (name === '.' || name === '..') return null;
  const scripts = manifest.script || {};
  let key;
  if (Object.prototype.hasOwnProperty.call(scripts, name)) {
    key = name;
  } else {
    const keys = Object.keys(scripts).filter((k) => scripts[k] === name);
    if (keys.length !== 1) return null;
    key = keys[0];
  }
  if (FIXED_SCRIPTS.includes(key)) return null;
  const fixedFiles = FIXED_SCRIPTS.map((k) => scripts[k]).filter(Boolean);
  if (fixedFiles.includes(scripts[key])) return null;
  return key;
}

function checkId(id, where, problems) {
  if (typeof id !== 'string' || id.length === 0) {
    problems.push(`${where}: id must be 1 to ${MAX_ID_RUNES} characters`);
    return false;
  }
  if (runes(id) > MAX_ID_RUNES) {
    problems.push(`${where}: id is longer than ${MAX_ID_RUNES} characters`);
    return false;
  }
  if (CONTROL.test(id)) {
    problems.push(`${where}: id has a control character`);
    return false;
  }
  if (id === '.' || id === '..') {
    problems.push(`${where}: id must not be "." or ".."`);
    return false;
  }
  if (URL_SHAPED.test(id) || id.startsWith('//')) {
    problems.push(`${where}: id looks like a URL (${JSON.stringify(id)})`);
    return false;
  }
  return true;
}

/** One card as the app reads it; returns its id when the card is kept. */
function checkCard(card, where, problems) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) {
    problems.push(`${where}: card must be an object`);
    return null;
  }
  if (card.kind != null && !KINDS.includes(card.kind)) {
    problems.push(`${where}: unknown kind ${JSON.stringify(card.kind)}`);
    return null;
  }
  if (!checkId(card.id, where, problems)) return null;
  const title = typeof card.title === 'string' ? card.title.trim() : '';
  if (!title || runes(title) > MAX_TITLE_RUNES) {
    problems.push(`${where}: title must be 1 to ${MAX_TITLE_RUNES} characters`);
    return null;
  }
  if (card.artworkUrl && !/^https:\/\//i.test(card.artworkUrl)) {
    problems.push(`${where}: artworkUrl is not https (${card.artworkUrl.slice(0, 60)})`);
  }
  if (card.durationMs != null) {
    const ok = Number.isInteger(card.durationMs) && card.durationMs > 0;
    if (!ok) problems.push(`${where}: durationMs is not a positive integer (${card.durationMs})`);
  }
  return card.id;
}

function checkCardList(list, where, problems) {
  const ids = [];
  const seen = new Set();
  for (let i = 0; i < list.length; i++) {
    const id = checkCard(list[i], `${where} #${i + 1}`, problems);
    if (id == null) continue;
    if (seen.has(id)) problems.push(`${where} #${i + 1}: repeated id ${id}`);
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/** One page object; returns the ids it shows. */
function checkPage(page, inputNext, pageLabel, problems) {
  if (!page || typeof page !== 'object' || Array.isArray(page)) {
    problems.push(`${pageLabel}: page must be an object`);
    return [];
  }
  const sections = page.sections;
  const items = page.items;
  if (sections != null && !Array.isArray(sections)) {
    problems.push(`${pageLabel}: sections must be an array`);
    return [];
  }
  if (items != null && !Array.isArray(items)) {
    problems.push(`${pageLabel}: items must be an array`);
    return [];
  }
  const hasSections = Array.isArray(sections) && sections.length > 0;
  if (!hasSections && !Array.isArray(items)) {
    problems.push(`${pageLabel}: neither sections nor items`);
    return [];
  }

  const ids = [];
  let count = 0;
  if (hasSections) {
    if (sections.length > MAX_SECTIONS) {
      problems.push(`${pageLabel}: ${sections.length} sections, limit ${MAX_SECTIONS}`);
    }
    for (let i = 0; i < Math.min(sections.length, MAX_SECTIONS); i++) {
      const s = sections[i];
      if (!s || typeof s !== 'object') {
        problems.push(`${pageLabel} section ${i + 1}: not an object`);
        continue;
      }
      if (!LAYOUTS.includes(s.layout)) {
        problems.push(`${pageLabel} section ${i + 1}: layout ${JSON.stringify(s.layout)}`);
      }
      if (!Array.isArray(s.items)) {
        problems.push(`${pageLabel} section ${i + 1}: no items (lazy sections are not checked here)`);
        continue;
      }
      const part = checkCardList(s.items, `${pageLabel} section ${i + 1}`, problems);
      ids.push(...part);
      count += part.length;
    }
    if (page.rank) problems.push(`${pageLabel}: rank is ignored with sections`);
  } else {
    const part = checkCardList(items, pageLabel, problems);
    ids.push(...part);
    count += part.length;
    if (page.rank != null && typeof page.rank !== 'boolean') {
      problems.push(`${pageLabel}: rank must be true or false`);
    }
  }
  if (count > MAX_PAGE_CARDS) {
    problems.push(`${pageLabel}: ${count} cards over the limit of ${MAX_PAGE_CARDS}`);
  }

  const next = page.next;
  if (next != null && typeof next !== 'string') {
    problems.push(`${pageLabel}: next must be a string or null`);
  } else if (typeof next === 'string') {
    if (next.length === 0) problems.push(`${pageLabel}: next is an empty string`);
    if (next === inputNext) problems.push(`${pageLabel}: next equals the input next (the app stops paging)`);
    if (bytes(next) > MAX_TOKEN_BYTES) problems.push(`${pageLabel}: next is over ${MAX_TOKEN_BYTES} bytes`);
  }
  return ids;
}

/** Reads `home.js`: no network, 1 to 20 usable tabs. */
function validateHome(slug, opts = {}) {
  const problems = [];
  const manifest = readManifest(slug);
  const tabs = [];
  let skipped = null;
  let result;
  try {
    result = runScript('home.js', {}, { pluginSlug: slug, deadlineSec: opts.deadlineSec || 30 });
  } catch (err) {
    return { tabs, problems: [`home.js threw: ${err.message}`], skipped: err.message };
  }
  if (result.metrics.sends > 0) {
    problems.push(`home.js made ${result.metrics.sends} network request(s); it must not fetch`);
  }
  const res = result.result;
  if (!res) return { tabs, problems: [...problems, 'home.js returned nothing'], skipped };
  if (res.status !== 'ok') return { tabs, problems: [...problems, `home.js failed: ${res.message}`], skipped };
  if (!Array.isArray(res.data)) return { tabs, problems: [...problems, 'home.js did not return an array'], skipped };
  if (res.data.length > MAX_TABS) problems.push(`home.js returned ${res.data.length} tabs, limit ${MAX_TABS}`);

  for (let i = 0; i < res.data.length; i++) {
    const raw = res.data[i];
    const where = `home tab #${i + 1}`;
    if (!raw || typeof raw !== 'object') {
      problems.push(`${where}: must be an object`);
      continue;
    }
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title || runes(title) > MAX_TAB_TITLE_RUNES) {
      problems.push(`${where}: title must be 1 to ${MAX_TAB_TITLE_RUNES} characters`);
      continue;
    }
    const key = resolveScript(manifest, raw.script);
    if (!key) {
      problems.push(`${where} (${title}): script ${JSON.stringify(raw.script)} does not resolve to a non-fixed script`);
      continue;
    }
    const input = raw.input == null ? '' : raw.input;
    if (typeof input !== 'string') {
      problems.push(`${where} (${title}): input is not a string`);
      continue;
    }
    if (bytes(input) > MAX_TOKEN_BYTES) {
      problems.push(`${where} (${title}): input is over ${MAX_TOKEN_BYTES} bytes`);
      continue;
    }
    tabs.push({ title, script: manifest.script[key], key, input });
  }
  if (tabs.length === 0) problems.push('home.js has no usable tab');
  return { tabs, problems, skipped };
}

/**
 * Reads each tab for up to `pages` pages, carrying localStorage across calls
 * (the app keeps it per plugin) and without cacheStorage (the app has none),
 * and reports what the app would drop.
 */
function validateTabs(slug, tabs, opts = {}) {
  const pages = opts.pages || 3;
  const deadlineSec = opts.deadlineSec || 40;
  const problems = [];
  const summary = [];
  let networkErrors = 0;
  let pagesRead = 0;
  let skipped = null;

  let storage = {};
  for (const tab of tabs) {
    const seen = new Set();
    let next = null;
    const line = [];
    for (let p = 0; p < pages; p++) {
      const label = `${tab.title} page ${p}`;
      let result;
      try {
        result = runScript(
          tab.script,
          next ? { input: tab.input, next } : { input: tab.input },
          { pluginSlug: slug, deadlineSec, initialStorage: storage, disableCacheStorage: true },
        );
      } catch (err) {
        problems.push(`${label}: threw ${err.message}`);
        networkErrors++;
        break;
      }
      storage = result.storage || storage;
      const res = result.result;
      if (!res) {
        problems.push(`${label}: returned nothing`);
        break;
      }
      if (res.status !== 'ok') {
        const kind = res.opts && res.opts.kind;
        problems.push(`${label}: error ${res.message} (kind ${kind || 'none'})`);
        if (kind === 'network') networkErrors++;
        break;
      }
      pagesRead++;
      const ids = checkPage(res.data, next, label, problems);
      const fresh = ids.filter((id) => !seen.has(id));
      for (const id of ids) seen.add(id);
      line.push(`${ids.length} cards, ${fresh.length} new, next=${JSON.stringify(res.data.next)}`);
      if (p > 0 && ids.length > 0 && fresh.length === 0) {
        problems.push(`${label}: no id this page was not already shown (the app would show the same rows again)`);
      }
      if (p > 0 && fresh.length === 0 && ids.length === 0 && res.data.next) {
        problems.push(`${label}: empty page but next is set (paging never ends)`);
      }
      if (!res.data.next) break;
      next = res.data.next;
    }
    summary.push(`${tab.title} [${tab.input}]: ${line.join(' | ')}`);
  }

  if (pagesRead === 0 && networkErrors > 0) {
    skipped = `${networkErrors} network error(s) and no page read`;
  }
  return { problems, summary, skipped, pagesRead };
}

function main(argv) {
  const slugs = argv.slice(2);
  if (!slugs.length) {
    console.error('usage: node tools/validate_source_output.js <slug> [<slug> ...]');
    process.exit(2);
  }
  let failed = false;
  let skippedAll = true;
  for (const slug of slugs) {
    const home = validateHome(slug);
    const tabs = validateTabs(slug, home.tabs);
    const problems = [...home.problems, ...tabs.problems];
    console.log(`=== ${slug}${tabs.skipped ? ' (SKIPPED: ' + tabs.skipped + ')' : ''}`);
    for (const line of tabs.summary) console.log(`  ${line}`);
    console.log(`  problems: ${problems.length ? '\n   - ' + problems.join('\n   - ') : 'none'}`);
    if (problems.length) failed = true;
    if (!tabs.skipped) skippedAll = false;
  }
  if (failed) process.exit(1);
  if (skippedAll) process.exit(2);
}

if (require.main === module) main(process.argv);

module.exports = { validateHome, validateTabs, resolveScript, checkPage };
