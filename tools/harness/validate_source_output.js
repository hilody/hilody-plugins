#!/usr/bin/env node
/**
 * validate_source_output.js
 *
 * Checks a streaming plugin's `home` and `tab` output against the rules the
 * Hilody app applies when it reads them (lib/src/online/data/contract).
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
 * CLI: `node tools/harness/validate_source_output.js <slug> [<slug> ...]`
 * `<slug>:genre` checks the genre home (shape A) and one genre answer.
 * Exits 1 when a plugin breaks a rule, 2 when the network could not be
 * reached (printed as SKIPPED: the run proves nothing, so it does not pass).
 */

const fs = require('fs');
const path = require('path');
const { runScript } = require('./source_harness');
const scriptRunner = require('./script_runner');
// The rules of the contract come from the skill's two tools; what is only this
// repository's (subtitles, artist text, genres, paging) is below.
const {
  ERROR_KINDS, albumShapeProblem, pageShapeProblem, moreShapeProblem, detailShapeProblem,
} = require('../../skills/hilody-plugin/scripts/run');
const { mediaUrl, MAX_ID: MAX_ID_RUNES, MAX_DURATION_MS } = require('../../skills/hilody-plugin/scripts/check');

const SRC_ROOT = path.join(__dirname, '..', '..', 'src');

const SCRIPT_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
// The app's names in a manifest not yet on role.verb names.
const OLD_SCRIPTS = ['search', 'stream', 'lyrics', 'autocomplete', 'home', 'genre', 'album', 'playlist',
  'artist', 'related', 'resolve'];
/** Such a manifest still sends the earlier answer forms. */
const isOld = (manifest) => !Object.keys(manifest.script || {}).some((k) => k.includes('.'));

// As the app's readers count them.
const MAX_PAGE_CARDS = 200;
const MAX_TITLE_RUNES = 300;
const MAX_SECTIONS = 20;
const MAX_TABS = 20;
const MAX_TAB_TITLE_RUNES = 50;
const MAX_FILTERS = 20;
const MAX_FILTER_TITLE_RUNES = 50;
const MAX_TOKEN_BYTES = 8 * 1024;
const MAX_GENRES = 200;
const MAX_GENRE_GROUPS = 30;
const MAX_GENRE_TITLE_RUNES = 100;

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
  activeSlug = slug;
  const manifest = JSON.parse(
    fs.readFileSync(path.join(pluginDirForSlug(slug), 'plugin.json'), 'utf8'),
  );
  const meta = manifest.metadata || {};
  activeSource = String(meta.name || manifest.name || '');
  activeOld = isOld(manifest);
  return manifest;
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
  // Names with a dot are the app's, and so are their files.
  const apps = (k) => (isOld(manifest) ? OLD_SCRIPTS.includes(k) : k.includes('.'));
  if (Object.keys(scripts).some((k) => apps(k) && scripts[k] === scripts[key])) return null;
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


const KIND_WORDS = 'nghệ sĩ|album|playlist|danh sách phát|đĩa nhạc|đĩa đơn|single|ep|bài hát|track|song|video|artist|thể loại|genre';
const KIND_ONLY = new RegExp(`^(${KIND_WORDS})(\\s*\\(\\d+\\s*(bài hát|bài|tracks?|songs?)\\))?$`, 'i');
const KIND_PHRASE = new RegExp(`^(${KIND_WORDS}) (trên|của) `, 'i');
const COUNT_ONLY = /^\d[\d.,\s]*\s*(bài hát|bài|đài phát sóng|đài phát|đài|tracks?|songs?|stations?)$/i;
const ARTIST_DURATION = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const ARTIST_COMPACT_COUNT = /^\d[\d.,]*\s*(?:K|M|B|T|N|Tr|Tỉ)$/i;
const ARTIST_METRIC_COUNT = /^\d[\d.,\s]*(?:K|M|B|T|N|Tr|Tỉ)?\s*(?:views?|plays?|subscribers?|subs?|watching|videos?|bài hát|bài|tracks?|songs?|stations?|lượt\s*xem|lượt\s*phát|lượt\s*nghe|người\s*đăng\s*ký|đang\s*xem)$/i;
const ARTIST_METRIC_WORD = /^(?:no\s+views?|không\s+có\s+lượt\s+xem|views?|plays?|lượt\s*xem|lượt\s*phát|lượt\s*nghe)$/i;
const ARTIST_RELATIVE_DATE = /^(?:(?:streamed|premiered|updated)\s+)?\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|month|months|y|yr|yrs|year|years)\s*ago$|^(?:(?:phát\s+trực\s+tiếp|công\s+chiếu|cập\s+nhật)\s+)?\d+\s*(?:giây|phút|giờ|ngày|tuần|tháng|năm)\s*trước$|^(?:today|yesterday|just\s+now|hôm\s+nay|hôm\s+qua|vừa\s+xong)$/i;

const ARTIST_KIND_WORD = /^(?:bài hát|track|song|video|videos|album|single|ep|playlist|danh sách phát|đĩa nhạc|đĩa đơn|thể loại|genre)$/i;

/** Problem text when an artist field looks like a count, duration, date, kind word, description, malformed join, or the source name. */
function artistProblem(artist, sourceName) {
  const s = String(artist || '').trim().replace(/\u00a0/g, ' ');
  if (!s) return null;
  const sourceLower = String(sourceName || '').trim().toLowerCase();
  if (sourceLower && s.toLowerCase() === sourceLower) {
    return `artist "${s}" equals source name "${sourceName}"`;
  }
  if (ARTIST_DURATION.test(s)) return `artist "${s}" looks like a duration`;
  if (ARTIST_COMPACT_COUNT.test(s) || ARTIST_METRIC_COUNT.test(s) || ARTIST_METRIC_WORD.test(s) || COUNT_ONLY.test(s)) {
    return `artist "${s}" looks like a count`;
  }
  if (ARTIST_RELATIVE_DATE.test(s)) return `artist "${s}" looks like a date`;
  if (ARTIST_KIND_WORD.test(s)) return `artist "${s}" looks like a kind word`;
  if (/[,&]\s*$/.test(s)) return `artist "${s}" has a trailing separator`;
  if (/,\s{2,}|,\s*&/.test(s)) return `artist "${s}" has a malformed artist separator`;
  if (/https?:\/\/|\bwww\./i.test(s)) return `artist "${s}" looks like a description (contains URL)`;
  const segs = s.split(/\s*(?:,|&|\band\b|\bvà\b|\bft\.?|\bfeat\.?)\s*/i);
  if (s.length > 100 || segs.some((seg) => seg.trim().length > 60)) {
    return `artist "${s}" is too long (looks like a description)`;
  }
  const clean = s.replace(/\b(?:ft|feat|mr|mrs|ms|dr|jr|sr|st|vs|vol|no|inc|ltd|co|prod|edv)\./gi, '');
  if (clean.length > 25 && (/[a-z\u00C0-\u024F]{3,}\.\s+\S/i.test(clean) || /\s\S+.*\s\S+\.$/.test(clean))) {
    return `artist "${s}" looks like a description sentence`;
  }
  return null;
}
/** The app links each `artists[].title` by finding it in `artist`, in order; one miss drops every link. */
function artistListProblem(card) {
  if (typeof card.artist !== 'string' || !card.artist || !Array.isArray(card.artists)) return null;
  let from = 0;
  for (const a of card.artists) {
    const title = a && typeof a.title === 'string' ? a.title : '';
    const at = title ? card.artist.indexOf(title, from) : -1;
    if (at < 0) return `artists title ${JSON.stringify(title)} is not in artist ${JSON.stringify(card.artist)} (in order)`;
    from = at + title.length;
  }
  return null;
}
let activeSource = '';
// Sources where some records really have no creator (the app falls back to "Không rõ nghệ sĩ"):
// upstream omits it, or the user's own files lack the tag.
const MISSING_ARTIST_OPT_OUT = new Set(['archive-source', 'jellyfin']);
let activeSlug = '';
let activeOld = false;

function artworkHostProblem(url) {
  return mediaUrl(url, true) ? null : 'invalid artworkUrl (printable ASCII, no user info, http only locally)';
}

/** Problem text for a subtitle that repeats what the app shows itself, else null. */
function subtitleProblem(sub, sourceName) {
  const source = String(sourceName || '').trim().toLowerCase();
  for (const raw of String(sub).split(' · ')) {
    const seg = raw.trim();
    if (!seg) return `subtitle "${sub}" has an empty part`;
    if (KIND_ONLY.test(seg)) return `subtitle "${sub}" names the kind "${seg}" (the app shows it itself)`;
    if (KIND_PHRASE.test(seg)) return `subtitle "${sub}" has a kind + source phrase "${seg}"`;
    if (COUNT_ONLY.test(seg)) return `subtitle "${sub}" is/has a count "${seg}" (do not put track/station counts in subtitle)`;
    if (source && seg.toLowerCase() === source) return `subtitle "${sub}" names the source "${sourceName}" (the app shows it itself)`;
  }
  return null;
}

/** A detail header subtitle that is only a count repeats the app's own count line. */
function detailCountProblem(sub) {
  return COUNT_ONLY.test(String(sub).trim()) ? `subtitle "${sub}" is only a count (the app shows the track count itself)` : null;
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
  if (card.artworkUrl) {
    const hp = artworkHostProblem(card.artworkUrl);
    if (hp) problems.push(`${where}: ${hp}`);
  }
  if (card.durationMs != null) {
    const ok = Number.isInteger(card.durationMs) && card.durationMs > 0 && card.durationMs <= MAX_DURATION_MS;
    if (!ok) problems.push(`${where}: durationMs is not a positive integer of 24 h at most (${card.durationMs})`);
  }
  if (card.plays != null) {
    const ok = Number.isInteger(card.plays) && card.plays >= 0;
    if (!ok) problems.push(`${where}: plays is not a non-negative integer (${card.plays})`);
  }
  const isTrack = card.kind == null || card.kind === 'track';
  if (card.hasLyrics !== undefined) {
    if (card.hasLyrics !== true) {
      problems.push(`${where}: hasLyrics must be true when present (never false)`);
    } else if (!isTrack) {
      problems.push(`${where}: hasLyrics is only valid on track cards`);
    }
  }
  const artist = typeof card.artist === 'string' ? card.artist.trim() : '';
  if (isTrack && !artist && !MISSING_ARTIST_OPT_OUT.has(activeSlug || scriptRunner.lastSlug)) {
    problems.push(`${where}: track card missing artist`);
  }
  if (artist) {
    const ap = artistProblem(artist, activeSource);
    if (ap) problems.push(`${where}: ${ap}`);
  }
  const lp = artistListProblem(card);
  if (lp) problems.push(`${where}: ${lp}`);
  const album = !activeOld && albumShapeProblem(card);
  if (album) problems.push(`${where}: ${album}`);
  if (card.subtitle != null) {
    const sub = typeof card.subtitle === 'string' ? card.subtitle.trim() : '';
    // The old forms are reported below; their names are still compared with the subtitle.
    const albumNames = [card.album, ...(Array.isArray(card.albums) ? card.albums : [])]
      .map((a) => (typeof a === 'string' ? a : a && typeof a.title === 'string' ? a.title : '').trim())
      .filter(Boolean);
    const albumDup = sub
      ? albumNames.find((a) => {
          const al = a.toLowerCase();
          return sub.toLowerCase() === al || sub.split(' · ').some((seg) => seg.trim().toLowerCase() === al);
        })
      : null;
    const artistParts = artist
      ? [artist, ...artist.split(/\s*(?:,|&|\band\b|\bvà\b|\bx\b|\u00d7)\s*/i)]
          .map((x) => x.trim().toLowerCase())
          .filter((x) => x.length >= 2)
      : [];
    const artistDup = sub && artistParts.length
      ? sub.split(' · ').map((seg) => seg.trim()).find((seg) => artistParts.includes(seg.toLowerCase()))
      : null;
    if (sub && artist && sub.toLowerCase() === artist.toLowerCase()) {
      problems.push(`${where}: subtitle "${sub}" equals artist`);
    } else if (sub && artistDup) {
      problems.push(`${where}: subtitle "${sub}" duplicates artist "${artistDup}"`);
    } else if (sub && albumDup) {
      problems.push(`${where}: subtitle "${sub}" duplicates album "${albumDup}"`);
    } else if (sub && /^(?:và\s+|,\s*)/i.test(sub)) {
      problems.push(`${where}: subtitle "${sub}" starts with an artist fragment`);
    } else if (sub) {
      const bad = subtitleProblem(sub, activeSource);
      if (bad) problems.push(`${where}: ${bad}`);
    }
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

// The card a filter's run returns, when it returns only one.
const FILTER_KINDS = ['track', 'album', 'artist', 'playlist'];

function checkFilters(filters, where, problems) {
  if (filters == null) return [];
  if (!Array.isArray(filters)) {
    problems.push(`${where}: filters must be an array`);
    return [];
  }
  if (filters.length > MAX_FILTERS) {
    problems.push(`${where}: ${filters.length} filters, limit ${MAX_FILTERS}`);
  }
  const out = [];
  const seen = new Set();
  for (let i = 0; i < filters.length; i++) {
    const f = filters[i];
    const loc = `${where} filter #${i + 1}`;
    if (!f || typeof f !== 'object' || Array.isArray(f)) {
      problems.push(`${loc}: must be an object`);
      continue;
    }
    const title = typeof f.title === 'string' ? f.title.trim() : '';
    let ok = true;
    if (!title || runes(title) > MAX_FILTER_TITLE_RUNES) {
      problems.push(`${loc}: title must be 1 to ${MAX_FILTER_TITLE_RUNES} characters`);
      ok = false;
    }
    if (typeof f.input !== 'string' || f.input.length === 0) {
      problems.push(`${loc} (${title || '?'}): input must be a non-empty string`);
      ok = false;
    } else if (bytes(f.input) > MAX_TOKEN_BYTES) {
      problems.push(`${loc} (${title || '?'}): input is over ${MAX_TOKEN_BYTES} bytes`);
      ok = false;
    } else if (seen.has(f.input)) {
      problems.push(`${loc} (${title || '?'}): duplicate input ${JSON.stringify(f.input)}`);
      ok = false;
    }
    if (f.kind != null && !FILTER_KINDS.includes(f.kind)) {
      problems.push(`${loc} (${title || '?'}): unknown kind ${JSON.stringify(f.kind)}`);
      ok = false;
    }
    if (ok) {
      seen.add(f.input);
      out.push({ title, input: f.input, kind: f.kind });
    }
  }
  return out;
}

/** One page object; returns the ids it shows. */
/** `detail` is set for the "sections" and "tracks" of a detail answer, which may hold both. */
function checkPage(page, inputNext, pageLabel, problems, { detail = false } = {}) {
  if (!page || typeof page !== 'object' || Array.isArray(page)) {
    problems.push(`${pageLabel}: page must be an object`);
    return [];
  }
  if (page.filters != null) {
    checkFilters(page.filters, pageLabel, problems);
  }
  const sections = page.sections;
  const items = page.items;
  if (!detail && !activeOld && pageShapeProblem(page)) problems.push(`${pageLabel}: ${pageShapeProblem(page)}`);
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
      const more = !activeOld && moreShapeProblem(s.more);
      if (more) problems.push(`${pageLabel} section ${i + 1}: ${more}`);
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
 * (the app keeps it per plugin), and reports what the app would drop.
 */
function validateTabs(slug, tabs, opts = {}) {
  const pages = opts.pages || 3;
  const morePages = opts.morePages || 2;
  const deadlineSec = opts.deadlineSec || 40;
  const manifest = readManifest(slug);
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
    const tabMores = [];
    for (let p = 0; p < pages; p++) {
      const label = `${tab.title} page ${p}`;
      let result;
      try {
        result = runScript(
          tab.script,
          next ? { input: tab.input, next } : { input: tab.input },
          { pluginSlug: slug, deadlineSec, initialStorage: storage},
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
        if (kind === 'network' || kind === 'server') networkErrors++;
        break;
      }
      pagesRead++;
      const ids = checkPage(res.data, next, label, problems);
      if (p === 0 && opts.requireFirstPage && ids.length === 0) problems.push(`${label}: first page has 0 cards (dead entry)`);
      if (p === 0 && Array.isArray(res.data.sections)) {
        for (let si = 0; si < res.data.sections.length; si++) {
          const s = res.data.sections[si];
          if (!s || !s.more) continue;
          const key = resolveScript(manifest, s.more.script);
          if (!key) {
            problems.push(`${label} section ${si + 1}: more.script ${JSON.stringify(s.more.script)} does not resolve to a non-fixed script`);
            continue;
          }
          const mInput = s.more.input == null ? '' : s.more.input;
          if (typeof mInput !== 'string' || bytes(mInput) > MAX_TOKEN_BYTES) {
            problems.push(`${label} section ${si + 1}: more.input is not a string of at most ${MAX_TOKEN_BYTES} bytes`);
            continue;
          }
          tabMores.push({ title: s.title || `section ${si + 1}`, script: manifest.script[key], input: mInput });
        }
      }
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
    for (const m of tabMores) {
      let mNext = null;
      const mSeen = new Set();
      const mLine = [];
      for (let mp = 0; mp < morePages; mp++) {
        const mLabel = `${tab.title} more "${m.title}" page ${mp}`;
        let mRes;
        try {
          mRes = runScript(
            m.script,
            mNext ? { input: m.input, next: mNext } : { input: m.input },
            { pluginSlug: slug, deadlineSec},
          ).result;
        } catch (err) {
          problems.push(`${mLabel}: threw ${err.message}`);
          break;
        }
        if (!mRes || mRes.status !== 'ok') {
          problems.push(`${mLabel}: error ${mRes && mRes.message}`);
          break;
        }
        const got = checkPage(mRes.data, mNext, mLabel, problems);
        const fresh = got.filter((x) => !mSeen.has(x));
        got.forEach((x) => mSeen.add(x));
        mLine.push(`${got.length} cards, ${fresh.length} new, next=${mRes.data.next ? 'yes' : 'no'}`);
        if (mp > 0 && got.length > 0 && fresh.length === 0) {
          problems.push(`${mLabel}: no new id (the app would show the same rows again)`);
        }
        if (!mRes.data.next) break;
        mNext = mRes.data.next;
      }
      summary.push(`  more "${m.title}": ${mLine.join(' | ')}`);
    }
  }

  if (pagesRead === 0 && networkErrors > 0) {
    skipped = `${networkErrors} network error(s) and no page read`;
  }
  return { problems, summary, skipped, pagesRead };
}

/**
 * Reads `artist.js` (or `album.js` / `playlist.js` via opts.script) for one id as
 * the app does: header title, sections (items, layouts), each section's
 * `more` script call, and up to `pages` pages of every `more`.
 */
function validateDetail(slug, id, opts = {}) {
  const script = opts.script || 'artist.js';
  const pages = opts.pages || 2;
  const deadlineSec = opts.deadlineSec || 60;
  const problems = [];
  const manifest = readManifest(slug);
  let page;
  try {
    const run = runScript(script, { id }, { pluginSlug: slug, deadlineSec});
    page = run.result;
  } catch (err) {
    return { problems: [`${script} threw: ${err.message}`], skipped: err.message };
  }
  if (!page || page.status !== 'ok') {
    return { problems: [`${script} failed: ${page && page.message}`], data: null };
  }
  const data = page.data;
  const shape = !activeOld && detailShapeProblem(data, null);
  if (shape) problems.push(`${script}: ${shape}`);
  // The earlier form may be flat: the header at the top, the list in "items".
  const header = data.info || (activeOld ? data : {});
  const title = typeof header.title === 'string' ? header.title.trim() : '';
  if (!title || runes(title) > MAX_TITLE_RUNES) problems.push(`${script}: header title must be 1 to ${MAX_TITLE_RUNES} characters`);
  if (header.subtitle != null) {
    const sub = typeof header.subtitle === 'string' ? header.subtitle.trim() : '';
    if (!sub) problems.push(`${script}: subtitle is empty (omit it instead)`);
    else {
      const bad = detailCountProblem(sub) || subtitleProblem(sub, activeSource);
      if (bad) problems.push(`${script}: ${bad}`);
    }
  }
  if (header.artworkUrl) {
    const hp = artworkHostProblem(header.artworkUrl);
    if (hp) problems.push(`${script}: ${hp}`);
  }
  if (typeof header.description === 'string' && runes(header.description) > 5000) problems.push(`${script}: description over 5000 characters (the app cuts it)`);
  const ids = checkPage({ sections: data.sections || [], items: data.tracks ?? (activeOld ? data.items : undefined) }, null, script, problems, { detail: true });
  if (!ids.length) problems.push(`${script}: no card`);

  const mores = [];
  for (const [i, s] of (data.sections || []).entries()) {
    if (!s.more) continue;
    const key = resolveScript(manifest, s.more.script);
    if (!key) {
      problems.push(`${script} section ${i + 1}: more.script ${JSON.stringify(s.more.script)} does not resolve to a non-fixed script`);
      continue;
    }
    const input = s.more.input == null ? '' : s.more.input;
    if (typeof input !== 'string' || bytes(input) > MAX_TOKEN_BYTES) {
      problems.push(`${script} section ${i + 1}: more.input is not a string of at most ${MAX_TOKEN_BYTES} bytes`);
      continue;
    }
    mores.push({ title: s.title, script: manifest.script[key], input });
  }
  const summary = [];
  for (const m of mores) {
    let next = null;
    const seen = new Set();
    const line = [];
    for (let p = 0; p < pages; p++) {
      const label = `${script} more "${m.title}" page ${p}`;
      let res;
      try {
        res = runScript(m.script, next ? { input: m.input, next } : { input: m.input }, { pluginSlug: slug, deadlineSec}).result;
      } catch (err) {
        problems.push(`${label}: threw ${err.message}`);
        break;
      }
      if (!res || res.status !== 'ok') {
        problems.push(`${label}: error ${res && res.message}`);
        break;
      }
      const got = checkPage(res.data, next, label, problems);
      const fresh = got.filter((x) => !seen.has(x));
      got.forEach((x) => seen.add(x));
      line.push(`${got.length} cards, ${fresh.length} new, next=${res.data.next ? 'yes' : 'no'}`);
      if (p > 0 && got.length > 0 && fresh.length === 0) problems.push(`${label}: no new id (the app would show the same rows again)`);
      if (!res.data.next) break;
      next = res.data.next;
    }
    summary.push(`more "${m.title}": ${line.join(' | ')}`);
  }
  return { problems, data, summary };
}

/**
 * Validates a shape A genre array (`[{title, input, group?, script?}]`).
 * A `color` field is an error: the app picks genre tile colours from the name.
 */
function checkGenres(rawList, problems) {
  const genres = [];
  const groups = new Set();
  const inputs = new Set();
  if (!Array.isArray(rawList)) {
    problems.push('genre home must be an array (shape A), got ' + typeof rawList);
    return { genres, groups: [] };
  }
  if (rawList.length > MAX_GENRES) problems.push(`${rawList.length} genres, the app keeps ${MAX_GENRES}`);
  rawList.forEach((raw, i) => {
    const where = `genre #${i + 1}`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      problems.push(`${where}: must be an object`);
      return;
    }
    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title || runes(title) > MAX_GENRE_TITLE_RUNES) {
      problems.push(`${where}: title must be 1 to ${MAX_GENRE_TITLE_RUNES} characters`);
      return;
    }
    if (typeof raw.input !== 'string' || !raw.input || bytes(raw.input) > MAX_TOKEN_BYTES) {
      problems.push(`${where} (${title}): input must be a non-empty string of at most ${MAX_TOKEN_BYTES} bytes`);
      return;
    }
    if (inputs.has(raw.input)) problems.push(`${where} (${title}): input ${JSON.stringify(raw.input)} repeated`);
    inputs.add(raw.input);
    if (raw.group != null) {
      if (typeof raw.group !== 'string' || !raw.group.trim()) problems.push(`${where} (${title}): group must be a non-empty string`);
      else {
        if (runes(raw.group.trim()) > MAX_GENRE_TITLE_RUNES) problems.push(`${where} (${title}): group over ${MAX_GENRE_TITLE_RUNES} characters (cut)`);
        groups.add(raw.group.trim());
      }
    }
    if (Object.prototype.hasOwnProperty.call(raw, 'color')) {
      problems.push(`${where} (${title}): color field is no longer part of the contract (the app picks genre tile colours)`);
    }
    if (raw.script != null && raw.script !== 'genre.js') problems.push(`${where} (${title}): script must be "genre.js" when present`);
    genres.push({ title, input: raw.input, group: raw.group || null });
  });
  if (groups.size > MAX_GENRE_GROUPS) problems.push(`${groups.size} groups, the app keeps ${MAX_GENRE_GROUPS}`);
  if (genres.length === 0) problems.push('genre home has no usable genre');
  return { genres, groups: [...groups] };
}

/**
 * Reads `genre.js` with no input as the app does (genre_reader.dart): an
 * array of `{title, input, group?, script?}`. Returns the usable genres.
 */
function validateGenreHome(slug, opts = {}) {
  const problems = [];
  readManifest(slug);
  let run;
  try {
    run = runScript('genre.js', {}, { pluginSlug: slug, deadlineSec: opts.deadlineSec || 40});
  } catch (err) {
    return { genres: [], problems: [`genre.js threw: ${err.message}`], skipped: err.message };
  }
  const res = run.result;
  if (!res) return { genres: [], problems: ['genre.js returned nothing'] };
  if (res.status !== 'ok') {
    const net = res.opts && res.opts.kind === 'network';
    return { genres: [], problems: [`genre.js failed: ${res.message}`], skipped: net ? res.message : null };
  }
  const checked = checkGenres(res.data, problems);
  return { genres: checked.genres, groups: checked.groups, problems, skipped: null };
}

/** Up to `n` genres spread evenly over the list (first and last included). */
function sampleGenres(genres, n = 5) {
  if (genres.length <= n) return genres.slice();
  const out = [];
  for (let i = 0; i < n; i++) out.push(genres[Math.round((i * (genres.length - 1)) / (n - 1))]);
  return out;
}

/**
 * Reads genre answers (`genre.js` with `input`) for up to `pages` pages.
 * `genre` is one genre or a list (a spread sample of 5 is opened). Page 1 with
 * 0 cards is a problem: the home offers a dead entry.
 */
function validateGenreAnswer(slug, genre, opts = {}) {
  const list = Array.isArray(genre) ? sampleGenres(genre, opts.sample || 5) : [genre];
  const tabs = list.map((g) => ({ title: g.title, script: 'genre.js', input: g.input }));
  return validateTabs(slug, tabs, { pages: opts.pages || 3, deadlineSec: opts.deadlineSec, requireFirstPage: true });
}

function validateSearch(slug, query, opts = {}) {
  const deadlineSec = opts.deadlineSec || 40;
  const problems = [];
  readManifest(slug);
  const input = { query: query };
  if (opts.filter) input.filter = opts.filter;
  if (opts.next) input.next = opts.next;
  let run;
  try {
    run = runScript('search.js', input, {
      pluginSlug: slug,
      deadlineSec,
      config: opts.config,
      initialStorage: opts.initialStorage,
    });
  } catch (err) {
    return { problems: [`search.js threw: ${err.message}`], skipped: err.message, data: null };
  }
  const res = run.result;
  if (!res) return { problems: ['search.js returned nothing'], data: null };
  if (res.status !== 'ok') {
    const net = res.opts && res.opts.kind === 'network';
    return { problems: [`search.js failed: ${res.message}`], skipped: net ? res.message : null, data: null };
  }
  const label = opts.filter ? `search "${query}" [${opts.filter}]` : `search "${query}"`;
  const ids = checkPage(res.data, opts.next || null, label, problems);
  if (!ids.length && !opts.allowEmpty) problems.push(`${label}: 0 cards`);
  return { problems, data: res.data, count: ids.length, ids, storage: run.storage, skipped: null };
}

/**
 * Runs `search.js` unfiltered, reads `filters`, then runs each filter for up to
 * `pages` pages (default 2) and validates every response with `checkPage`.
 */
function validateSearchFilters(slug, query, opts = {}) {
  const pages = opts.pages || 2;
  const deadlineSec = opts.deadlineSec || 40;
  const problems = [];
  const results = [];
  const base = validateSearch(slug, query, {
    deadlineSec,
    config: opts.config,
    initialStorage: opts.initialStorage,
    allowEmpty: opts.allowEmpty,
  });
  if (base.skipped) {
    return { problems: base.problems, filters: [], unfiltered: base, results, skipped: base.skipped };
  }
  problems.push(...base.problems);
  const filters = checkFilters((base.data && base.data.filters) || [], `search "${query}"`, []);
  let storage = base.storage || opts.initialStorage || {};
  let networkErrors = 0;
  let pagesRead = 1;

  for (const f of filters) {
    const seen = new Set();
    let next = null;
    const chipPages = [];
    for (let p = 0; p < pages; p++) {
      const label = `search "${query}" [${f.input}] page ${p}`;
      const input = next ? { query, filter: f.input, next } : { query, filter: f.input };
      let run;
      try {
        run = runScript('search.js', input, {
          pluginSlug: slug,
          deadlineSec,
          config: opts.config,
          initialStorage: storage,
        });
      } catch (err) {
        problems.push(`${label}: threw ${err.message}`);
        networkErrors++;
        break;
      }
      storage = run.storage || storage;
      const res = run.result;
      if (!res) {
        problems.push(`${label}: returned nothing`);
        break;
      }
      if (res.status !== 'ok') {
        const kind = res.opts && res.opts.kind;
        problems.push(`${label}: error ${res.message} (kind ${kind || 'none'})`);
        if (kind === 'network' || kind === 'server') networkErrors++;
        break;
      }
      pagesRead++;
      const ids = checkPage(res.data, next, label, problems);
      const fresh = ids.filter((id) => !seen.has(id));
      for (const id of ids) seen.add(id);
      chipPages.push({ count: ids.length, fresh: fresh.length, next: res.data.next || null, data: res.data });
      if (p > 0 && ids.length > 0 && fresh.length === 0) {
        problems.push(`${label}: no new id on page ${p}`);
      }
      if (p > 0 && ids.length === 0 && res.data.next) {
        problems.push(`${label}: empty page but next is set`);
      }
      if (!res.data.next) break;
      next = res.data.next;
    }
    results.push({ title: f.title, input: f.input, pages: chipPages });
  }
  const skipped = (pagesRead === 0 && networkErrors > 0) ? `${networkErrors} network error(s)` : null;
  return { problems, filters, unfiltered: base, results, skipped };
}

const LYRICS_MAX_BYTES = 1024 * 1024;
const LYRICS_TYPES = ['lrc', 'txt'];

/** Check one lyrics script payload against the source-lyrics contract. */
function checkLyricsResult(data, where, problems) {
  if (data === null) return { kind: 'null' };
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    problems.push(`${where}: lyrics result must be null or an object (got ${typeof data})`);
    return { kind: 'invalid' };
  }
  const keys = Object.keys(data);
  if (data.instrumental === true) {
    const extra = keys.filter((k) => k !== 'instrumental');
    if (extra.length) {
      problems.push(`${where}: instrumental result has unexpected keys: ${extra.join(', ')}`);
    }
    return { kind: 'instrumental' };
  }
  if ('instrumental' in data) {
    problems.push(`${where}: instrumental must be true when present (got ${JSON.stringify(data.instrumental)})`);
  }
  const extra = keys.filter((k) => k !== 'data' && k !== 'type');
  if (extra.length) {
    problems.push(`${where}: lyrics result has unexpected keys: ${extra.join(', ')}`);
  }
  if (typeof data.data !== 'string' || !data.data.trim()) {
    problems.push(`${where}: lyrics data must be a non-empty string`);
    return { kind: 'invalid' };
  }
  if (bytes(data.data) > LYRICS_MAX_BYTES) {
    problems.push(`${where}: lyrics data exceeds 1 MiB (${bytes(data.data)} bytes)`);
  }
  if (data.data.charCodeAt(0) === 0xFEFF) {
    problems.push(`${where}: lyrics data still has a leading UTF-8 BOM`);
  }
  if (data.data.includes('\r')) {
    problems.push(`${where}: lyrics data contains CR (\\r) line endings`);
  }
  if (data.type !== undefined && !LYRICS_TYPES.includes(data.type)) {
    problems.push(`${where}: lyrics type must be "lrc" or "txt" (got ${JSON.stringify(data.type)})`);
  }
  if (data.type === 'lrc' && !/\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(data.data)) {
    problems.push(`${where}: type is "lrc" but data has no [mm:ss.xx] timestamps`);
  }
  return { kind: data.type || 'txt', bytes: bytes(data.data), lines: data.data.split('\n').length };
}

/** Run `lyrics` for one track id and validate its output shape. */
function validateLyrics(slug, trackId, opts = {}) {
  const deadlineSec = opts.deadlineSec || 30;
  const manifest = readManifest(slug);
  const scriptFile = manifest.script && manifest.script[activeOld ? 'lyrics' : 'music.lyrics'];
  const problems = [];
  if (!scriptFile) {
    problems.push(`${slug}: manifest script "music.lyrics" is not declared`);
    return { problems, result: null, data: null, skipped: null };
  }
  const label = `${slug} lyrics(${trackId})`;
  let run;
  try {
    run = runScript(scriptFile, { id: trackId }, {
      pluginSlug: slug,
      deadlineSec,
      config: opts.config,
      initialStorage: opts.storage,
    });
  } catch (err) {
    problems.push(`${label}: threw ${err.message}`);
    const isNetErr = err && err.name === 'NetworkError';
    return { problems, result: null, data: null, skipped: isNetErr ? err.message : null };
  }
  const res = run.result;
  if (!res) {
    problems.push(`${label}: returned nothing`);
    return { problems, result: null, data: null, skipped: null };
  }
  if (res.status !== 'ok') {
    const kind = res.opts && res.opts.kind;
    if (kind && !ERROR_KINDS.includes(kind)) {
      problems.push(`${label}: unknown error kind ${JSON.stringify(kind)}`);
    }
    problems.push(`${label}: error ${res.message} (kind ${kind || 'none'})`);
    const msg = String(res.message || '');
    const isOutage = kind === 'network' && (
      /\bHTTP\s*0\b/i.test(msg)
      || /NetworkError|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|Failed to connect|Network error/i.test(msg)
    );
    return { problems, result: res, data: null, skipped: isOutage ? res.message : null };
  }
  const shape = checkLyricsResult(res.data, label, problems);
  return { problems, result: res, data: res.data, shape, skipped: null };
}

function main(argv) {
  const slugs = argv.slice(2);
  if (!slugs.length) {
    console.error('usage: node tools/harness/validate_source_output.js <slug> [<slug> ...]');
    process.exit(2);
  }
  let failed = false;
  let skippedAll = true;
  for (const arg of slugs) {
    const lyricsMatch = arg.match(/^([^:]+):lyrics=(.+)$/);
    if (lyricsMatch) {
      const res = validateLyrics(lyricsMatch[1], lyricsMatch[2]);
      console.log(`=== ${lyricsMatch[1]} lyrics ${lyricsMatch[2]}${res.skipped ? ' (SKIPPED: ' + res.skipped + ')' : ''}`);
      if (res.shape) console.log(`  shape: ${JSON.stringify(res.shape)}`);
      console.log(`  problems: ${res.problems.length ? '\n   - ' + res.problems.join('\n   - ') : 'none'}`);
      if (res.problems.length && !res.skipped) failed = true;
      if (!res.skipped) skippedAll = false;
      continue;
    }
    const searchMatch = arg.match(/^([^:]+):search=(.+)$/);
    if (searchMatch) {
      const res = validateSearch(searchMatch[1], searchMatch[2]);
      console.log(`=== ${searchMatch[1]} search "${searchMatch[2]}"${res.skipped ? ' (SKIPPED: ' + res.skipped + ')' : ''}`);
      if (res.count != null) console.log(`  ${res.count} cards`);
      console.log(`  problems: ${res.problems.length ? '\n   - ' + res.problems.join('\n   - ') : 'none'}`);
      if (res.problems.length && !res.skipped) failed = true;
      if (!res.skipped) skippedAll = false;
      continue;
    }
    // `<slug>` checks home + tabs; `<slug>:<script>=<id>` checks one detail page.
    const detail = arg.match(/^([^:]+):(artist|album|playlist)=(.+)$/);
    if (detail) {
      const res = validateDetail(detail[1], detail[3], { script: `${detail[2]}.js` });
      console.log(`=== ${detail[1]} ${detail[2]} ${detail[3]}${res.skipped ? ' (SKIPPED: ' + res.skipped + ')' : ''}`);
      for (const line of res.summary || []) console.log(`  ${line}`);
      console.log(`  problems: ${res.problems.length ? '\n   - ' + res.problems.join('\n   - ') : 'none'}`);
      if (res.problems.length) failed = true;
      if (!res.skipped) skippedAll = false;
      continue;
    }
    if (arg.endsWith(':genre')) {
      const slug = arg.slice(0, -':genre'.length);
      const gh = validateGenreHome(slug);
      const problems = [...gh.problems];
      let skipped = gh.skipped;
      console.log(`=== ${slug} genre home${skipped ? ' (SKIPPED: ' + skipped + ')' : ''}`);
      if (gh.genres.length) {
        console.log(`  ${gh.genres.length} genres, groups: ${JSON.stringify(gh.groups)}`);
        const ans = validateGenreAnswer(slug, gh.genres);
        for (const line of ans.summary) console.log(`  ${line}`);
        problems.push(...ans.problems);
        if (ans.skipped) skipped = ans.skipped;
      }
      console.log(`  problems: ${problems.length ? '\n   - ' + problems.join('\n   - ') : 'none'}`);
      if (problems.length && !skipped) failed = true;
      if (!skipped) skippedAll = false;
      continue;
    }
    const slug = arg;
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

module.exports = { sampleGenres, subtitleProblem, detailCountProblem, artistProblem, artworkHostProblem, checkGenres, checkLyricsResult, validateLyrics, validateGenreHome, validateGenreAnswer, validateHome, validateTabs, validateDetail, validateSearch, validateSearchFilters, resolveScript, checkCard, checkFilters, checkPage };
