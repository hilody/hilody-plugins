// Smoke test and live integration check for JioSaavn source plugin:
// `node tools/checks/streaming/check_jiosaavn_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated, checkRange } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const cp = require('child_process');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/jiosaavn/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://www.jiosaavn.com/song/name/tok,en_',
    'https://www.jiosaavn.com/album/name/tok',
    'https://www.jiosaavn.com/featured/name/tok',
    'https://www.jiosaavn.com/s/playlist/user/name/tok',
    'https://www.jiosaavn.com/artist/name/tok',
    'https://m.saavn.com/song/name/tok',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://www.jiosaavn.com/search/a',
    'https://www.jiosaavn.com/login',
    'https://www.jiosaavn.com/new-releases',
    'https://www.jiosaavn.com/charts',
    'https://www.jiosaavn.com/mobile',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}
const {
  validateHome,
  validateTabs,
  validateGenreHome,
  validateGenreAnswer,
  validateSearch,
  validateSearchFilters,
  validateDetail,
  validateLyrics,
  checkCard,
  checkPage,
} = require('../../harness/validate_source_output');

const SLUG = 'jiosaavn';
const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', SLUG);
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');

// Each search filter declares the card its run returns.
{
  const { runScript } = require('../../harness/script_runner');
  const answer = () => ({ json: { results: [{ id: 'x1', title: 'T' }], total: 1 } });
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { songs: 'track', albums: 'album', playlists: 'playlist', artists: 'artist' },
    (filter) => runScript('streaming/jiosaavn', 'search.js', { query: 'a', filter }, answer).result.data);
  pass('each search filter declares the card it returns');
}

function rangeCheck(url, headers = {}) {
  const args = [
    '-s', '-S',
    '-o', '/dev/null',
    '-w', '%{http_code}\n%{content_type}\n%{size_download}',
    '-H', 'Range: bytes=0-1023',
    '--max-time', '15',
  ];
  for (const [k, v] of Object.entries(headers)) {
    args.push('-H', `${k}: ${v}`);
  }
  args.push(url);
  const res = cp.spawnSync('curl', args, { encoding: 'utf8' });
  checkRange(res);
  const lines = res.stdout.trim().split('\n');
  return {
    status: parseInt(lines[0], 10) || 0,
    contentType: (lines[1] || '').toLowerCase(),
    sizeDownload: parseInt(lines[2], 10) || 0,
  };
}

test('1. Manifest, icon, config, and HTML entity decoding unit tests', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'JioSaavn');
  assert.strictEqual(manifest.metadata.version, 4);
  assert.ok(manifest.config && manifest.config.quality && manifest.config.quality.mode === 'select');
  assert.ok(manifest.config.language && manifest.config.language.mode === 'select');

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
  assert.strictEqual(ctx.cleanText('Tu Mil Jaaye (From &quot;KING&quot;)'), 'Tu Mil Jaaye (From "KING")');
  assert.strictEqual(ctx.cleanText('Rock &amp; Roll &#039;26'), "Rock & Roll '26");
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://c.saavncdn.com/533/Test-150x150.jpg?bch=1'),
    'https://c.saavncdn.com/533/Test-500x500.jpg?bch=1',
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://c.saavncdn.com/artists/Arijit_50x50.jpg'),
    'https://c.saavncdn.com/artists/Arijit_500x500.jpg',
  );
});

test('1b. artists lists exactly the names the cut artist line holds', () => {
  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);
  const of = (names) => JSON.parse(JSON.stringify(ctx.extractArtistsFromItem({
    more_info: { artistMap: { primary_artists: names.map((name, i) => ({ id: String(i + 1), name })) } },
  })));
  const two = of(['Arijit Singh', 'Shreya Ghoshal']);
  assert.strictEqual(two.artist, 'Arijit Singh, Shreya Ghoshal');
  assert.deepStrictEqual(two.artists.map((a) => a.title), ['Arijit Singh', 'Shreya Ghoshal']);
  assert.notStrictEqual(two.artists[0].id, two.artists[1].id);
  assert.strictEqual(of(['Arijit Singh']).artists.length, 1);
  const long = of(['A'.repeat(40), 'B'.repeat(40), 'C'.repeat(40)]);
  assert.strictEqual(long.artist, `${'A'.repeat(40)}, ${'B'.repeat(40)}`);
  assert.strictEqual(long.artists.length, 2);
});

let discoveredTrackId = null;
let discoveredAlbumId = null;
let discoveredPlaylistId = null;
let discoveredArtistId = null;
let discoveredSongUrl = null;
let discoveredAlbumUrl = null;
let discoveredPlaylistUrl = null;
let discoveredArtistUrl = null;

test('home.js passes the app reader rules', () => {
  const home = validateHome(SLUG);
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, [], `home problems: ${home.problems.join('; ')}`);
  assert.ok(home.tabs.length >= 4, 'expected at least 4 tabs');

  liveTest('2. Live tab.js validation (0 problems)', () => {
    const tabs = validated(validateTabs(SLUG, home.tabs, { pages: 2, morePages: 1 }), 'Tabs');
    console.log('   ' + tabs.summary.join('\n   '));
  });
});

test('genre.js returns a valid genre list', () => {
  const gh = validateGenreHome(SLUG);
  assert.ok(!gh.skipped, `genre home skipped: ${gh.skipped}`);
  assert.deepStrictEqual(gh.problems, [], `genre home problems: ${gh.problems.join('; ')}`);
  assert.ok(gh.genres.length >= 10, 'expected >= 10 genres');

  liveTest('Live: genre pages pass the app reader rules', () => {
    const ga = validated(validateGenreAnswer(SLUG, gh.genres, { sample: 4, pages: 1 }), 'GenreAnswer');
    console.log('   ' + ga.summary.join('\n   '));
  });
});

const searchSkip = liveTest('4. Live search.js (default + all filters) and autocomplete.js (0 problems)', () => {
  const sf = validated(validateSearchFilters(SLUG, 'Arijit Singh', { pages: 2 }), 'SearchFilters');
  assert.strictEqual(sf.filters.length, 4, 'expected 4 search filters');

  // Capture live IDs and URLs for detail, related, resolve, and stream checks
  for (const r of sf.results) {
    const first = r.pages[0] && r.pages[0].data && r.pages[0].data.items && r.pages[0].data.items[0];
    if (!first) continue;
    if (r.input === 'songs') {
      discoveredTrackId = first.id;
      discoveredSongUrl = first.webUrl;
    } else if (r.input === 'albums') {
      discoveredAlbumId = first.id;
      discoveredAlbumUrl = first.webUrl;
    } else if (r.input === 'playlists') {
      discoveredPlaylistId = first.id;
      discoveredPlaylistUrl = first.webUrl;
    } else if (r.input === 'artists') {
      discoveredArtistId = first.id;
      discoveredArtistUrl = first.webUrl;
    }
  }
  assert.ok(discoveredTrackId && discoveredAlbumId && discoveredPlaylistId && discoveredArtistId, 'failed to collect entity IDs from search');

  const autoRun = runLive(runScript, 'autocomplete.js', { query: 'weeknd' }, { pluginSlug: SLUG });
  assert.strictEqual(autoRun.result.status, 'ok');
  assert.ok(Array.isArray(autoRun.result.data) && autoRun.result.data.length > 0, 'autocomplete returned no suggestions');
  assert.ok(autoRun.result.data.every((s) => typeof s === 'string' && s.trim().length > 0));
  console.log(`   autocomplete("weeknd"): ${autoRun.result.data.slice(0, 5).join(', ')}`);
});

liveTest('5. Live detail scripts: album.js, playlist.js, artist.js, related.js (0 problems)', () => {
  validated(validateDetail(SLUG, discoveredAlbumId, { script: 'album.js' }), 'Detail');

  validated(validateDetail(SLUG, discoveredPlaylistId, { script: 'playlist.js' }), 'Detail');

  const art = validated(validateDetail(SLUG, discoveredArtistId, { script: 'artist.js', pages: 2 }), 'Detail');
  console.log('   artist mores: ' + (art.summary || []).join(' | '));

  const relRun = runLive(runScript, 'related.js', { id: discoveredTrackId }, { pluginSlug: SLUG });
  assert.strictEqual(relRun.result.status, 'ok');
  const relProblems = [];
  const relIds = checkPage(relRun.result.data, null, 'related.js', relProblems);
  assert.deepStrictEqual(relProblems, [], `related problems: ${relProblems.join('; ')}`);
  assert.ok(relIds.length > 0, 'related.js returned 0 tracks');
  console.log(`   related(${discoveredTrackId}): ${relIds.length} tracks`);
}, searchSkip);

liveTest('6. Live resolve.js for song, album, playlist, and artist URLs', () => {
  const urls = [
    { kind: 'track', url: discoveredSongUrl },
    { kind: 'album', url: discoveredAlbumUrl },
    { kind: 'playlist', url: discoveredPlaylistUrl },
    { kind: 'artist', url: discoveredArtistUrl },
  ];
  for (const u of urls) {
    assert.ok(u.url, `missing webUrl for ${u.kind}`);
    const run = runLive(runScript, 'resolve.js', { url: u.url }, { pluginSlug: SLUG });
    assert.strictEqual(run.result.status, 'ok', `resolve failed for ${u.url}: ${run.result.message}`);
    const problems = [];
    checkCard(run.result.data, `resolve(${u.kind})`, problems);
    assert.deepStrictEqual(problems, [], `resolve card problems: ${problems.join('; ')}`);
    assert.strictEqual(run.result.data.kind, u.kind);
  }
}, searchSkip);

liveTest('7. Live lyrics.js (song with lyrics + song without lyrics)', () => {
  // Known Hindi track with lyrics (Tum Hi Ho: aRZbUYD7)
  const withLyr = validated(validateLyrics(SLUG, 'song:aRZbUYD7'), 'Lyrics');
  assert.strictEqual(withLyr.shape.kind, 'txt');
  assert.ok(withLyr.shape.lines >= 5, 'expected multi-line lyrics');
  console.log(`   lyrics(song:aRZbUYD7): ${withLyr.shape.lines} lines, ${withLyr.shape.bytes} bytes`);

  // Known track without lyrics (Blinding Lights: CEW6mQiQ) -> null
  const noLyr = validated(validateLyrics(SLUG, 'song:CEW6mQiQ'), 'Lyrics');
  assert.strictEqual(noLyr.shape.kind, 'null');
});

liveTest('8. Live stream.js (320/160/96 kbps) + real HTTP Range audio check', () => {
  const tracksToTest = [
    { label: 'Discovered Hindi/Search', id: discoveredTrackId, quality: '320' },
    { label: 'English (Blinding Lights) 320', id: 'song:CEW6mQiQ', quality: '320' },
    { label: 'English (Blinding Lights) 160', id: 'song:CEW6mQiQ', quality: '160' },
    { label: 'English (Blinding Lights) 96', id: 'song:CEW6mQiQ', quality: '96' },
  ];

  for (const t of tracksToTest) {
    const run = runLive(runScript, 'stream.js', { id: t.id, fresh: true }, {
      pluginSlug: SLUG,
      config: { quality: t.quality },
    });
    assert.strictEqual(run.result.status, 'ok', `stream failed for ${t.label}: ${run.result.message}`);
    const s = run.result.data;
    assert.ok(typeof s.url === 'string' && s.url.startsWith('https://'), `stream url must be https: ${s.url}`);
    assert.strictEqual(s.mimeType, 'audio/mp4');
    assert.ok(Number.isInteger(s.bitrate) && s.bitrate > 0, `invalid bitrate: ${s.bitrate}`);

    const probe = rangeCheck(s.url, s.headers || {});
    assert.ok(
      probe.status === 200 || probe.status === 206,
      `Range check failed for ${t.label} (${s.url}): HTTP ${probe.status}`,
    );
    assert.ok(
      probe.contentType.includes('audio/mp4') || probe.contentType.includes('audio/mpeg'),
      `Unexpected Content-Type for ${t.label}: ${probe.contentType}`,
    );
    assert.ok(probe.sizeDownload > 0, `Range check returned 0 bytes for ${t.label}`);
    console.log(`   ${t.label}: HTTP ${probe.status} ${probe.contentType} (${probe.sizeDownload} B, ${s.bitrate / 1000} kbps) -> ${s.url.slice(0, 65)}...`);
  }
}, searchSkip);

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/jiosaavn', 'search.js', { query: 'zzqx' },
    () => ({ json: { results: [], total: 0 } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a song without lyrics returns null', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/jiosaavn', 'lyrics.js', { id: 'song:x1' },
    () => ({ json: { status: 'failure' } }));
  assert.deepStrictEqual(result, { ok: true, data: null });
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/jiosaavn/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/jiosaavn', 'stream.js',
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

summary(passed => `\nAll ${passed} JioSaavn tests passed successfully.`);
