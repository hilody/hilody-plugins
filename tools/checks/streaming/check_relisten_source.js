// Smoke test and live integration check for Relisten live concerts source plugin:
// `node tools/checks/streaming/check_relisten_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/relisten/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://relisten.net/grateful-dead',
    'https://relisten.net/grateful-dead/1977',
    'https://relisten.net/grateful-dead/1977/05/08',
    'https://relisten.net/grateful-dead/1977/05/08/scarlet-begonias?source=1',
    'https://relisten.net/phish/1997-11-17',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://relisten.net/',
    'https://relisten.net/live',
    'https://relisten.net/today',
    'https://relisten.net/recently-performed',
    'https://relisten.net/about',
    'https://relisten.net/chat',
    'https://relisten.net/search?q=a',
    'https://relisten.net/app',
    'https://relisten.net/blog',
    'https://relisten.net/blog/a-post',
    'https://relisten.net/recently-played',
    'https://relisten.net/embed/x',
    'https://relisten.net/embed-track/x',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}
const {
  validateHome,
  validateTabs,
  validateGenreHome,
  validateGenreAnswer,
  validateSearch,
  validateSearchFilters,
  validateDetail,
  checkCard,
} = require('../../harness/validate_source_output');

const SLUG = 'relisten';
const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', SLUG);
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');

let passed = 0;
// Each search filter declares the card its run returns.
{
  const { runScript } = require('../../harness/script_runner');
  const answer = () => ({ json: { Artists: [{ slug: 'gd', name: 'GD' }], Shows: [{ display_date: '1977-05-08', slim_artist: { slug: 'gd' } }] } });
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { artists: 'artist', shows: 'album' },
    (filter) => runScript('streaming/relisten', 'search.js', { query: 'a', filter }, answer).result.data);
  console.log('✓ each search filter declares the card it returns');
}

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}:`, err);
    throw err;
  }
}

function rangeCheck(url, headers = {}) {
  const args = [
    '-s', '-S', '-L',
    '-o', '/dev/null',
    '-w', '%{http_code}\n%{content_type}\n%{size_download}\n%{url_effective}',
    '-H', 'Range: bytes=0-1023',
    '--max-time', '20',
  ];
  for (const [k, v] of Object.entries(headers)) {
    args.push('-H', `${k}: ${v}`);
  }
  args.push(url);
  const res = cp.spawnSync('curl', args, { encoding: 'utf8' });
  if (res.error) throw res.error;
  const lines = res.stdout.trim().split('\n');
  return {
    status: parseInt(lines[0], 10) || 0,
    contentType: (lines[1] || '').toLowerCase(),
    sizeDownload: parseInt(lines[2], 10) || 0,
    finalUrl: lines[3] || url,
  };
}

test('1. Manifest, icon, and common.js unit tests', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'streaming');
  assert.strictEqual(manifest.metadata.name, 'Relisten');
  assert.strictEqual(manifest.metadata.version, 3);
  assert.deepStrictEqual(manifest.metadata.languages, ['en', '*']);

  for (const host of ['api.relisten.net', 'audio.relisten.net', 'relisten.net', 'archive.org', '*.archive.org', 'phish.in']) {
    assert.ok(manifest.metadata.hosts.includes(host), `missing host ${host}`);
  }
  for (const key of ['home', 'tab', 'genre', 'search', 'artist', 'album', 'stream', 'resolve']) {
    assert.ok(manifest.script[key], `missing script.${key}`);
    assert.ok(fs.existsSync(path.join(pluginDir, 'src', manifest.script[key])), `missing file ${manifest.script[key]}`);
  }

  const iconPath = path.join(pluginDir, 'icon.png');
  assert.ok(fs.existsSync(iconPath), 'icon.png must exist');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length} bytes`);
  assert.strictEqual(iconBuf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'icon.png must be a valid PNG');
  const w = iconBuf.readUInt32BE(16);
  const h = iconBuf.readUInt32BE(20);
  assert.ok(w <= 256 && h <= 256, `icon.png dimensions ${w}x${h} exceed 256x256`);

  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);

  // URL sanitization encodes spaces & upgrades http -> https without double-encoding
  assert.strictEqual(
    ctx.sanitizeHttpsUrl('http://audio.relisten.net/trey/2001-10-21 - Seattle/I 01 Track.mp3', true),
    'https://audio.relisten.net/trey/2001-10-21%20-%20Seattle/I%2001%20Track.mp3',
  );
  assert.strictEqual(
    ctx.sanitizeHttpsUrl('https://archive.org/download/test/Track%201%20[Live].mp3', true),
    'https://archive.org/download/test/Track%201%20%5BLive%5D.mp3',
  );
  // Reject FLAC
  assert.strictEqual(ctx.isValidMp3Url('https://archive.org/download/x/track.flac'), '');
  // Accept MP3 on allowed hosts
  assert.ok(ctx.isValidMp3Url('https://phish.in/blob/abc123.mp3').startsWith('https://'));
  // Subtitle never duplicates artist, album, source name, or kind words
  assert.strictEqual(
    ctx.buildSafeSubtitle(['Grateful Dead', 'Relisten', 'Album', 'Ithaca, NY', 'Soundboard'], 'Grateful Dead', '1977-05-08'),
    'Ithaca, NY · Soundboard',
  );
});

test('home.js passes the app reader rules', () => {
  const home = validateHome(SLUG);
  assert.deepStrictEqual(home.problems, [], `home problems: ${home.problems.join('; ')}`);
  assert.strictEqual(home.tabs.length, 4, 'expected 4 home tabs');

  if (process.env.LIVE === '1') test('2. Live tab.js validation (0 problems)', () => {
    const tabs = validateTabs(SLUG, home.tabs, { pages: 3, morePages: 1 });
    assert.ok(!tabs.skipped, `tabs skipped: ${tabs.skipped}`);
    assert.deepStrictEqual(tabs.problems, [], `tab problems: ${tabs.problems.join('; ')}`);
    console.log('   ' + tabs.summary.join('\n   '));
  });
});

test('genre.js returns a valid genre list', () => {
  const gh = validateGenreHome(SLUG);
  assert.ok(!gh.skipped, `genre home skipped: ${gh.skipped}`);
  assert.deepStrictEqual(gh.problems, [], `genre home problems: ${gh.problems.join('; ')}`);
  assert.ok(gh.genres.length >= 20, `expected >= 20 genres, got ${gh.genres.length}`);

  if (process.env.LIVE === '1') test('Live: genre pages pass the app reader rules', () => {
    const ga = validateGenreAnswer(SLUG, gh.genres, { sample: 5, pages: 2 });
    assert.ok(!ga.skipped, `genre answer skipped: ${ga.skipped}`);
    assert.deepStrictEqual(ga.problems, [], `genre answer problems: ${ga.problems.join('; ')}`);
    console.log('   ' + ga.summary.join('\n   '));
  });
});

if (process.env.LIVE === '1') test('4. Live search.js (default + all filters + date & venue queries, 0 problems)', () => {
  const sf = validateSearchFilters(SLUG, 'Grateful Dead', { pages: 2 });
  assert.ok(!sf.skipped, `search skipped: ${sf.skipped}`);
  assert.deepStrictEqual(sf.problems, [], `search problems: ${sf.problems.join('; ')}`);
  assert.strictEqual(sf.filters.length, 2, 'expected 2 search filters');

  const dateSearch = validateSearch(SLUG, '1977-05-08');
  assert.ok(!dateSearch.skipped);
  assert.deepStrictEqual(dateSearch.problems, [], `date search problems: ${dateSearch.problems.join('; ')}`);
  assert.ok(dateSearch.count > 0, 'date search returned 0 cards');

  const venueSearch = validateSearch(SLUG, 'Red Rocks');
  assert.ok(!venueSearch.skipped);
  assert.deepStrictEqual(venueSearch.problems, [], `venue search problems: ${venueSearch.problems.join('; ')}`);
  assert.ok(venueSearch.count > 0, 'venue search returned 0 cards');
  console.log(`   search("Grateful Dead"): ${sf.unfiltered.count} cards | search("1977-05-08"): ${dateSearch.count} cards | search("Red Rocks"): ${venueSearch.count} cards`);
});

let gdTrackId = null;
let phishTrackId = null;
let treyTrackId = null;

if (process.env.LIVE === '1') test('5. Live artist.js and album.js validation (0 problems)', () => {
  const gdArt = validateDetail(SLUG, 'artist:grateful-dead', { script: 'artist.js', pages: 2 });
  assert.deepStrictEqual(gdArt.problems, [], `GD artist problems: ${gdArt.problems.join('; ')}`);
  console.log('   GD artist mores: ' + (gdArt.summary || []).join(' | '));

  const phishArt = validateDetail(SLUG, 'artist:phish', { script: 'artist.js', pages: 2 });
  assert.deepStrictEqual(phishArt.problems, [], `Phish artist problems: ${phishArt.problems.join('; ')}`);

  const gdShow = validateDetail(SLUG, 'show:grateful-dead:1977-05-08', { script: 'album.js' });
  assert.deepStrictEqual(gdShow.problems, [], `GD 1977-05-08 album problems: ${gdShow.problems.join('; ')}`);
  assert.ok(gdShow.data && gdShow.data.tracks && gdShow.data.tracks.length >= 15, 'expected >= 15 tracks in Cornell 77');
  gdTrackId = gdShow.data.tracks[0].id;

  const phishShow = validateDetail(SLUG, 'show:phish:1999-12-31', { script: 'album.js' });
  assert.deepStrictEqual(phishShow.problems, [], `Phish 1999-12-31 album problems: ${phishShow.problems.join('; ')}`);
  assert.ok(phishShow.data && phishShow.data.tracks && phishShow.data.tracks.length >= 10, 'expected >= 10 tracks in Big Cypress');
  phishTrackId = phishShow.data.tracks[0].id;

  const treyShow = validateDetail(SLUG, 'show:trey:2001-10-21', { script: 'album.js' });
  assert.deepStrictEqual(treyShow.problems, [], `Trey 2001-10-21 album problems: ${treyShow.problems.join('; ')}`);
  assert.ok(treyShow.data && treyShow.data.tracks && treyShow.data.tracks.length >= 5, 'expected >= 5 tracks in Trey 2001-10-21');
  treyTrackId = treyShow.data.tracks[0].id;

  console.log(`   GD Cornell 77: ${gdShow.data.tracks.length} tracks | Phish 99-12-31: ${phishShow.data.tracks.length} tracks | Trey 01-10-21: ${treyShow.data.tracks.length} tracks`);
});

test('resolve.js rejects an unsupported URL', () => {
  const badRun = runScript('resolve.js', { url: 'https://example.com/not-relisten' }, { pluginSlug: SLUG, disableCacheStorage: true });
  assert.strictEqual(badRun.result.status, 'scriptError', 'expected non-relisten URL to fail');
});

if (process.env.LIVE === '1') test('6. Live resolve.js (artist, concert, track)', () => {
  const cases = [
    { kind: 'artist', url: 'https://relisten.net/grateful-dead' },
    { kind: 'album', url: 'https://relisten.net/grateful-dead/1977/05/08' },
    { kind: 'track', url: 'https://relisten.net/grateful-dead/1977/05/08/scarlet-begonias' },
  ];
  for (const c of cases) {
    const run = runScript('resolve.js', { url: c.url }, { pluginSlug: SLUG, disableCacheStorage: true });
    assert.strictEqual(run.result.status, 'ok', `resolve failed for ${c.url}: ${run.result.message}`);
    const problems = [];
    checkCard(run.result.data, `resolve(${c.kind})`, problems);
    assert.deepStrictEqual(problems, [], `resolve card problems: ${problems.join('; ')}`);
    assert.strictEqual(run.result.data.kind, c.kind, `expected kind ${c.kind}, got ${run.result.data.kind}`);
    console.log(`   resolve(${c.kind}): ${run.result.data.id} -> ${run.result.data.title}`);
  }
});

if (process.env.LIVE === '1') test('7. Live stream.js + real HTTP Range check (bytes=0-1023) across Archive.org, Phish.in, and audio.relisten.net', () => {
  const targets = [
    { label: 'Grateful Dead (archive.org)', id: gdTrackId },
    { label: 'Phish (phish.in)', id: phishTrackId },
    { label: 'Trey Anastasio (audio.relisten.net)', id: treyTrackId },
  ];

  for (const t of targets) {
    assert.ok(t.id, `missing track id for ${t.label}`);
    const run = runScript('stream.js', { id: t.id, fresh: true }, { pluginSlug: SLUG, disableCacheStorage: true });
    assert.strictEqual(run.result.status, 'ok', `stream failed for ${t.label}: ${run.result.message}`);
    const s = run.result.data;
    assert.ok(typeof s.url === 'string' && s.url.startsWith('https://'), `stream URL must be https: ${s.url}`);
    assert.ok(!/\s/.test(s.url), `stream URL contains raw whitespace: ${s.url}`);
    assert.ok(!/\.flac(?:$|\?)/i.test(s.url), `stream URL must never be FLAC: ${s.url}`);
    assert.strictEqual(s.mimeType, 'audio/mpeg', `expected audio/mpeg, got ${s.mimeType}`);

    const probe = rangeCheck(s.url, s.headers || {});
    assert.ok(
      probe.status === 200 || probe.status === 206,
      `Range check failed for ${t.label} (${s.url}): HTTP ${probe.status}`,
    );
    assert.ok(
      probe.contentType.includes('audio/mpeg'),
      `Unexpected Content-Type for ${t.label}: ${probe.contentType}`,
    );
    assert.ok(probe.sizeDownload > 0, `Range check returned 0 bytes for ${t.label}`);
    console.log(`   ${t.label}: HTTP ${probe.status} ${probe.contentType} (${probe.sizeDownload} B) -> ${s.url.slice(0, 72)}...`);
  }
});

console.log(`\nAll ${passed} Relisten tests passed successfully.`);
