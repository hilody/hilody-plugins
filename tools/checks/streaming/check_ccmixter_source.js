// Live integration & contract check for ccMixter streaming plugin:
// `node tools/checks/streaming/check_ccmixter_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const vm = require('vm');
const { createTests, runLive, validated, checkRange } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/ccmixter/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://ccmixter.org/files/name/71590',
    'http://dig.ccmixter.org/files/name/1',
    'https://ccmixter.org/people/name',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://dig.ccmixter.org/',
    'https://dig.ccmixter.org/dig',
    'https://ccmixter.org/files',
    'https://ccmixter.org/people',
    'https://ccmixter.org/register',
    'https://ccmixter.org/view/media/remix',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}
const {
  validateHome,
  validateTabs,
  validateGenreHome,
  validateGenreAnswer,
  validateSearchFilters,
  validateDetail,
  checkGenres,
  checkPage,
  checkCard,
} = require('../../harness/validate_source_output');

const SLUG = 'ccmixter';
const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', SLUG);
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');

test('1. Manifest, icon, and script files validation', () => {
  const meta = manifest.metadata;
  assert.strictEqual(meta.apiVersion, 1);
  assert.strictEqual(meta.name, 'ccMixter');
  assert.strictEqual(meta.version, 3);
  assert.ok(Array.isArray(meta.languages) && meta.languages.includes('en') && meta.languages.includes('*'));

  const re = new RegExp(meta.regexp);
  assert.ok(re.test('https://ccmixter.org/files/Javolenus/71581'));
  assert.ok(re.test('https://dig.ccmixter.org/files/hisboyelroy/430'));
  assert.ok(re.test('https://ccmixter.org/people/Javolenus'));
  assert.ok(!re.test('https://example.com/files/a/123'));

  const expectedScripts = ['music.home', 'tab', 'music.genre', 'music.search', 'music.artist', 'music.related', 'music.stream', 'music.link'];
  for (const key of expectedScripts) {
    assert.ok(manifest.script && manifest.script[key], `missing script.${key}`);
    const full = path.join(pluginDir, 'src', manifest.script[key]);
    assert.ok(fs.existsSync(full), `missing file ${full}`);
  }
  assert.ok(fs.existsSync(path.join(pluginDir, 'src', 'common.js')));

  const iconPath = path.join(pluginDir, 'icon.png');
  assert.ok(fs.existsSync(iconPath), 'missing icon.png');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length > 0 && iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length}`);
  assert.deepStrictEqual(iconBuf.slice(0, 8), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), 'icon.png must be PNG');
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256 && height > 0 && height <= 256, `icon.png dimensions out of bounds: ${width}x${height}`);
});

test('2. Unit tests: playable audio filtering, URL/avatar/artist sanitization', () => {
  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);

  // FLAC-only upload must be filtered out
  assert.strictEqual(ctx.pickPlayableFile({
    files: [{
      download_url: 'https://ccmixter.org/content/a/a.flac',
      file_format_info: { mime_type: 'audio/x-flac', 'default-ext': 'flac', ps: '3:00' },
    }],
  }), null);

  // ZIP-only / WAV-only upload must be filtered out
  assert.strictEqual(ctx.pickPlayableFile({
    files: [
      { download_url: 'https://ccmixter.org/content/a/a.zip', file_format_info: { mime_type: 'application/zip', 'default-ext': 'zip' } },
      { download_url: 'https://ccmixter.org/content/a/a.wav', file_format_info: { mime_type: 'audio/wav', 'default-ext': 'wav' } },
    ],
  }), null);

  // MP3 preferred over M4A and FLAC
  const picked = ctx.pickPlayableFile({
    files: [
      { file_order: 0, download_url: 'https://ccmixter.org/content/a/a.flac', file_format_info: { mime_type: 'audio/x-flac', 'default-ext': 'flac', ps: '3:00' } },
      { file_order: 1, download_url: 'https://ccmixter.org/content/a/a.m4a', file_format_info: { mime_type: 'audio/mp4', 'default-ext': 'm4a', ps: '3:00' } },
      { file_order: 2, download_url: 'https://ccmixter.org/content/a/a.mp3', file_format_info: { mime_type: 'audio/mpeg', 'default-ext': 'mp3', ps: '3:01', br: '192kbps' } },
    ],
  });
  assert.ok(picked);
  assert.strictEqual(picked.mimeType, 'audio/mpeg');
  assert.strictEqual(picked.durationMs, 181000);
  assert.strictEqual(picked.bitrate, 192000);

  // Spaces in URL percent-encoded; tiff & default gif rejected for avatars; URLs outside ccMixter rejected
  assert.strictEqual(ctx.sanitizeAvatarUrl('https://ccmixter.org/content/stefsax/Foto 2006-10-18.tiff'), '');
  assert.strictEqual(ctx.sanitizeAvatarUrl('https://ccmixter.org/mixter-files/images/mixter-default.gif'), '');
  assert.strictEqual(ctx.sanitizeAvatarUrl('https://evil.example.com/a.png'), '');
  assert.strictEqual(ctx.sanitizeAvatarUrl('https://ccmixter.org/content/u/my avatar.png'), 'https://ccmixter.org/content/u/my%20avatar.png');

  // Bad artist real names fall back to username
  assert.strictEqual(ctx.cleanArtistName('ccMixter', 'cool_user'), 'cool_user');
  assert.strictEqual(ctx.cleanArtistName('https://spam.example.com', 'cool_user'), 'cool_user');
  assert.strictEqual(ctx.cleanArtistName('3:45', 'cool_user'), 'cool_user');
});

test('tab.js: a discover page with nothing on it still carries an items array', () => {
  for (const next of [null, '25']) {
    const res = runScript('tab.js', { input: 'discover', next }, {
      pluginSlug: SLUG,
      mockFetch: () => ({ status: 200, ok: true, json: () => [] }),
    });
    assert.strictEqual(res.result.status, 'ok', res.result.message);
    assert.ok(Array.isArray(res.result.data.items), `no items array for next=${next}`);
  }
});

let sampleTrack = null;
let sampleArtistId = null;

test('3. validateHome("ccmixter") — 0 problems', () => {
  const home = validateHome(SLUG);
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.tabs.length >= 3, `expected >= 3 tabs, got ${home.tabs.length}`);
  console.log(`   tabs: ${home.tabs.map((t) => `${t.title}(${t.input})`).join(', ')}`);

  liveTest('4. validateTabs("ccmixter", home.tabs) — 0 problems', () => {
    const tabs = validated(validateTabs(SLUG, home.tabs, { pages: 2, morePages: 1, deadlineSec: 60 }), 'Tabs');
    for (const line of tabs.summary) console.log(`   ${line}`);
  });
});

test('genre.js returns a valid genre list', () => {
  const gh = validateGenreHome(SLUG, { deadlineSec: 40 });
  assert.ok(!gh.skipped, `genre home skipped: ${gh.skipped}`);
  assert.deepStrictEqual(gh.problems, []);
  assert.ok(gh.genres.length >= 10, `expected >= 10 genres, got ${gh.genres.length}`);

  const rawGenreRun = runScript('genre.js', {}, { pluginSlug: SLUG });
  assert.strictEqual(rawGenreRun.result.status, 'ok');
  const gProblems = [];
  checkGenres(rawGenreRun.result.data, gProblems);
  assert.deepStrictEqual(gProblems, []);
  console.log(`   ${gh.genres.length} genres across groups: ${gh.groups.join(', ')}`);

  liveTest('Live: genre pages pass the app reader rules', () => {
    const ans = validated(validateGenreAnswer(SLUG, gh.genres, { sample: 3, pages: 2, deadlineSec: 60 }), 'GenreAnswer');
    for (const line of ans.summary) console.log(`   ${line}`);
  });
});

const searchSkip = liveTest('6. search.js unfiltered + all filters + pagination — 0 problems', () => {
  const sr = validated(validateSearchFilters(SLUG, 'love', { pages: 2, deadlineSec: 60 }), 'SearchFilters');
  assert.ok(sr.filters.length >= 3, `expected >= 3 search filters, got ${sr.filters.length}`);
  assert.ok(sr.unfiltered.count > 0, 'unfiltered search returned 0 cards');

  const items = sr.unfiltered.data.items;
  assert.ok(Array.isArray(items) && items.length > 0);
  sampleTrack = items[0];
  assert.ok(sampleTrack.artists && sampleTrack.artists[0] && sampleTrack.artists[0].id);
  sampleArtistId = sampleTrack.artists[0].id;
  console.log(`   unfiltered: ${sr.unfiltered.count} cards, filters: ${sr.filters.map((f) => f.title).join(', ')}`);
  for (const r of sr.results) {
    console.log(`   filter [${r.input}]: ${r.pages.map((p, i) => `p${i}=${p.count}(${p.fresh} new)`).join(', ')}`);
  }
});

liveTest('7. artist.js detail + pagination — 0 problems', () => {
  assert.ok(sampleArtistId && sampleArtistId.startsWith('user:'), `unexpected artistId: ${sampleArtistId}`);
  const detail = validated(validateDetail(SLUG, sampleArtistId, { script: 'artist.js', pages: 2, deadlineSec: 60 }), 'Detail');
  assert.ok(detail.data && detail.data.info && detail.data.info.title);
  console.log(`   artist ${sampleArtistId}: "${detail.data.info.title}", ${detail.data.tracks.length} tracks, next=${detail.data.next}`);

  if (detail.data.next) {
    const p2 = runLive(runScript, 'artist.js', { id: sampleArtistId, next: detail.data.next }, { pluginSlug: SLUG, deadlineSec: 40 });
    assert.strictEqual(p2.result.status, 'ok');
    const p2Problems = [];
    const p2Ids = checkPage({ items: p2.result.data.tracks, next: p2.result.data.next }, detail.data.next, 'artist page 1', p2Problems);
    assert.deepStrictEqual(p2Problems, []);
    const p1Set = new Set(detail.data.tracks.map((t) => t.id));
    const fresh = p2Ids.filter((id) => !p1Set.has(id));
    assert.ok(p2Ids.length === 0 || fresh.length > 0, 'artist page 1 repeated page 0 ids');
    console.log(`   artist page 1: ${p2Ids.length} tracks, ${fresh.length} new`);
  }
}, searchSkip);

liveTest('8. related.js page 0 + page 1 — 0 problems', () => {
  const seedId = sampleTrack ? sampleTrack.id : '16626';
  const rel0 = runLive(runScript, 'related.js', { id: seedId }, { pluginSlug: SLUG, deadlineSec: 60 });
  assert.strictEqual(rel0.result.status, 'ok', `related failed: ${rel0.result.message}`);
  const probs0 = [];
  const ids0 = checkPage(rel0.result.data, null, 'related page 0', probs0);
  assert.deepStrictEqual(probs0, []);
  assert.ok(ids0.length > 0, 'related page 0 returned 0 tracks');
  assert.ok(!ids0.includes(seedId), 'related must exclude seed track itself');
  console.log(`   related(${seedId}) p0: ${ids0.length} tracks, next=${rel0.result.data.next}`);

  if (rel0.result.data.next) {
    const rel1 = runLive(runScript, 'related.js', { id: seedId, next: rel0.result.data.next }, { pluginSlug: SLUG, deadlineSec: 60 });
    assert.strictEqual(rel1.result.status, 'ok');
    const probs1 = [];
    const ids1 = checkPage(rel1.result.data, rel0.result.data.next, 'related page 1', probs1);
    assert.deepStrictEqual(probs1, []);
    const s0 = new Set(ids0);
    const fresh = ids1.filter((id) => !s0.has(id));
    assert.ok(ids1.length === 0 || fresh.length > 0, 'related page 1 repeated page 0 ids');
    assert.ok(!ids1.includes(seedId), 'related page 1 must exclude seed track itself');
    console.log(`   related(${seedId}) p1: ${ids1.length} tracks, ${fresh.length} new`);
  }
});

test('resolve.js rejects an unsupported URL', () => {
  const rBad = runScript('resolve.js', { url: 'https://ccmixter.org/about' }, { pluginSlug: SLUG, deadlineSec: 20 });
  assert.strictEqual(rBad.result.status, 'scriptError');
});

liveTest('9. resolve.js track (ccmixter + dig.ccmixter) and artist URLs — 0 problems', () => {
  const trackUrl = (sampleTrack && sampleTrack.webUrl) || 'https://ccmixter.org/files/Javolenus/71581';
  const rTrack = runLive(runScript, 'resolve.js', { url: trackUrl }, { pluginSlug: SLUG, deadlineSec: 40 });
  assert.strictEqual(rTrack.result.status, 'ok', `resolve track failed: ${rTrack.result.message}`);
  const tProbs = [];
  checkCard(rTrack.result.data, 'resolve track', tProbs);
  assert.deepStrictEqual(tProbs, []);
  assert.strictEqual(rTrack.result.data.kind, 'track');
  console.log(`   resolved track: ${rTrack.result.data.id} "${rTrack.result.data.title}" by ${rTrack.result.data.artist}`);

  const digUrl = trackUrl.replace('https://ccmixter.org/', 'https://dig.ccmixter.org/');
  const rDig = runLive(runScript, 'resolve.js', { url: digUrl }, { pluginSlug: SLUG, deadlineSec: 40 });
  assert.strictEqual(rDig.result.status, 'ok');
  assert.strictEqual(rDig.result.data.id, rTrack.result.data.id);

  const userName = sampleArtistId.replace(/^user:/, '');
  const artistUrl = `https://ccmixter.org/people/${userName}`;
  const rArtist = runLive(runScript, 'resolve.js', { url: artistUrl }, { pluginSlug: SLUG, deadlineSec: 40 });
  assert.strictEqual(rArtist.result.status, 'ok', `resolve artist failed: ${rArtist.result.message}`);
  const aProbs = [];
  checkCard(rArtist.result.data, 'resolve artist', aProbs);
  assert.deepStrictEqual(aProbs, []);
  assert.strictEqual(rArtist.result.data.kind, 'artist');
  assert.strictEqual(rArtist.result.data.id, `user:${userName}`);
  console.log(`   resolved artist: ${rArtist.result.data.id} "${rArtist.result.data.title}"`);
}, searchSkip);

liveTest('10. stream.js + real HTTP Range (bytes=0-1023) returns 200/206 audio/mpeg', () => {
  const trackId = sampleTrack ? sampleTrack.id : '71581';
  const sRun = runLive(runScript, 'stream.js', { id: trackId }, { pluginSlug: SLUG, deadlineSec: 40 });
  assert.strictEqual(sRun.result.status, 'ok', `stream failed: ${sRun.result.message}`);
  const stream = sRun.result.data;
  assert.ok(typeof stream.url === 'string' && stream.url.startsWith('https://ccmixter.org/'), `unexpected stream url: ${stream.url}`);
  assert.strictEqual(stream.mimeType, 'audio/mpeg');
  assert.ok(Number.isInteger(stream.bitrate) && stream.bitrate > 0, `invalid bitrate: ${stream.bitrate}`);
  assert.ok(stream.headers && stream.headers.Referer === 'https://ccmixter.org/', 'missing Referer header');

  const curlArgs = ['-sS', '-D', '-', '-o', '/dev/null', '--max-time', '20', '-r', '0-1023'];
  for (const [k, v] of Object.entries(stream.headers || {})) {
    curlArgs.push('-H', `${k}: ${v}`);
  }
  curlArgs.push(stream.url);
  const res = cp.spawnSync('curl', curlArgs, { encoding: 'utf8' });
  checkRange(res);
  const headersText = res.stdout;
  const statusMatch = headersText.match(/^HTTP\/[\d.]+\s+(\d{3})/m);
  assert.ok(statusMatch, `no HTTP status line in:\n${headersText}`);
  const httpStatus = parseInt(statusMatch[1], 10);
  assert.ok(httpStatus === 200 || httpStatus === 206, `expected HTTP 200/206, got ${httpStatus}\n${headersText}`);
  const ctMatch = headersText.match(/^content-type:\s*([^\r\n]+)/im);
  assert.ok(ctMatch && ctMatch[1].toLowerCase().includes('audio/mpeg'), `expected audio/mpeg, got ${ctMatch && ctMatch[1]}`);
  console.log(`   stream(${trackId}): HTTP ${httpStatus}, ${ctMatch[1].trim()}, bitrate=${stream.bitrate}, url=${stream.url}`);
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/ccmixter', 'search.js', { query: 'zzqx' },
    () => ({ json: [] }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/ccmixter/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/ccmixter', 'stream.js',
    { ...sample.input, fresh }, answer, { globals: { cacheStorage } });
  const replies = sample.fake.slice();
  const first = play(false, () => {
    const { status, body, headers } = replies.shift();
    return { status, headers, text: typeof body === 'string' ? body : JSON.stringify(body) };
  });
  assert.strictEqual(first.result.ok, true);
  const offline = () => ({ status: 500 });
  assert.strictEqual(play(false, offline).calls.length, 0);
  assert.strictEqual(play(true, offline).result.ok, false);
  assert.strictEqual(play(false, offline).result.ok, false);
});

summary(passed => `\nAll ${passed} ccMixter checks passed with 0 problems.`);
