// Smoke test, unit test, and live integration check for VOV Live source plugin:
//   node tools/checks/streaming/check_vovlive_source.js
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
  const meta = require('../../../src/streaming/vovlive/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://vovlive.vn/chuong-trinh-p24377.html',
    'https://vovlive.vn/tap-am-thanh-f123.html?x=1',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://vovlive.vn/',
    'https://vovlive.vn/am-nhac',
    'https://vovlive.vn/f5-cuoc-song/am-nhac',
    'https://vovlive.vn/bai-bao-518124.html',
    'https://vovlive.vn/tim-kiem?q=a',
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
  checkGenres,
  checkCard,
} = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'vovlive');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));

// Each search filter declares the card its run returns.
{
  const { runScript } = require('../../harness/script_runner');
  const files = '<ul class="fAjax"><li data-id="1"><a class="audio-file" data-title="T" data-source="https://a/b.mp3"></a></li></ul>';
  const answer = (url) => (url.includes('/media/search') ? { text: files } : { json: [{ AlbumId: 1, Title: 'A' }] });
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { files: 'track', book: undefined, podcast: undefined, music: 'album' },
    (filter) => runScript('streaming/vovlive', 'search.js', { query: 'a', filter }, answer).result.data);
  pass('each search filter declares the card it returns');
}

function rangeCheckAudio(url, headers) {
  const args = ['-sS', '-L', '-D', '-', '-o', '/dev/null', '-r', '0-1023', '--max-time', '20'];
  if (headers && typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      args.push('-H', `${k}: ${v}`);
    }
  }
  args.push(url);
  const res = cp.spawnSync('curl', args, { encoding: 'utf8' });
  checkRange(res);
  const blocks = res.stdout.trim().split(/\r?\n\r?\n/);
  const lastBlock = blocks[blocks.length - 1] || '';
  const statusMatch = lastBlock.match(/^HTTP\/[\d.]+\s+(\d+)/m);
  const ctMatch = lastBlock.match(/^content-type:\s*([^\r\n;]+)/im);
  return {
    status: statusMatch ? parseInt(statusMatch[1], 10) : 0,
    contentType: ctMatch ? ctMatch[1].trim().toLowerCase() : '',
    rawHeaders: lastBlock,
  };
}

test('manifest, scripts, and icon.png', () => {
  const meta = manifest.metadata || {};
  assert.strictEqual(meta.apiVersion, 1);
  assert.strictEqual(meta.name, 'VOV Live');
  assert.strictEqual(meta.version, 3);
  assert.deepStrictEqual(meta.languages, ['vi']);

  assert.ok(typeof meta.regexp === 'string' && meta.regexp.length > 0);
  const re = new RegExp(meta.regexp);
  assert.ok(re.test('https://vovlive.vn/doc-truyen-dem-khuya-p10.html'));
  assert.ok(re.test('https://www.vovlive.vn/giai-ma-hang-gio-f61439.html'));
  assert.ok(!re.test('https://vovlive.vn/tin-tuc-517625.html'));

  const expectedScripts = ['music.home', 'tab', 'music.genre', 'music.search', 'music.album', 'music.stream', 'music.link'];
  for (const key of expectedScripts) {
    const file = manifest.script && manifest.script[key];
    assert.strictEqual(file, `${key.replace(/^music\./, '').replace(/^link$/, 'resolve')}.js`);
    assert.ok(fs.existsSync(path.join(pluginDir, 'src', file)), `missing src/${file}`);
  }
  assert.ok(fs.existsSync(path.join(pluginDir, 'src', 'common.js')), 'missing src/common.js');

  const iconPath = path.join(pluginDir, 'icon.png');
  assert.ok(fs.existsSync(iconPath), 'missing icon.png');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length > 0 && iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length} bytes`);
  assert.strictEqual(iconBuf.slice(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256 && height > 0 && height <= 256, `bad icon dimensions: ${width}x${height}`);
});

test('common.js helpers: URL normalization, artist sanitization, HTML/date helpers', () => {
  const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
  const ctx = vm.createContext({
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localConfig: { getItem: () => null },
  });
  vm.runInContext(commonCode, ctx);

  assert.strictEqual(
    ctx.normalizeHttpsUrl('http://cdn.vovlive.vn:443/audios/test file.mp3'),
    'https://cdn.vovlive.vn/audios/test%20file.mp3',
  );
  assert.strictEqual(ctx.normalizeHttpsUrl('https://user:pass@cdn.vovlive.vn/a.mp3'), '');
  assert.strictEqual(ctx.normalizeArtworkUrl('https://vovlive.vn/Assets/css/Pic/placeholder-image10.jpg'), '');
  assert.strictEqual(
    ctx.normalizeArtworkUrl('https://cdn.vovlive.vn/thumbs/360x360/2020/07/31/doc_truyen_dem_khuya_vov.png'),
    'https://cdn.vovlive.vn/thumbs/360x360/2020/07/31/doc_truyen_dem_khuya_vov.png',
  );

  assert.strictEqual(ctx.sanitizeArtist('', 'VOV Live', ''), 'Đài Tiếng nói Việt Nam');
  assert.strictEqual(ctx.sanitizeArtist('VOV Live', 'vov6', ''), 'VOV6');
  assert.strictEqual(ctx.sanitizeArtist('Charlotte Bront&#235;', 'vov6', ''), 'Charlotte Brontë');
  assert.strictEqual(ctx.formatDotNetDate('/Date(1793977201000)/'), '06/11/2026');
  assert.strictEqual(ctx.detectMimeType('https://cdn.vovlive.vn/audios/2026/11/06/test.mp3?t=1'), 'audio/mpeg');
  assert.strictEqual(ctx.parseNumericId('p24407', 'p'), '24407');
  assert.strictEqual(ctx.parseNumericId('f61439', 'f'), '61439');

  const desc = ctx.cleanPlainDescription('<p>Line 1 &amp; &ldquo;Quote&rdquo;<br/>Line 2</p>');
  assert.ok(!desc.includes('<') && desc.includes('Line 1 & \u201cQuote\u201d\nLine 2'), `unexpected desc: ${desc}`);
});

test('validateHome (0 network sends, 0 problems)', () => {
  const home = validateHome('vovlive');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.tabs.length >= 5, `expected >= 5 tabs, got ${home.tabs.length}`);
});

liveTest('Live: validateTabs across all home tabs (2 pages each, 0 problems)', () => {
  const home = validated(validateHome('vovlive'), 'Home');
  const tabs = validated(validateTabs('vovlive', home.tabs, { pages: 2, requireFirstPage: true }), 'Tabs');
  for (const line of tabs.summary) console.log(`    ${line}`);
});

test('genre.js returns a valid genre list', () => {
  const gh = validateGenreHome('vovlive');
  assert.ok(!gh.skipped, `genre home skipped: ${gh.skipped}`);
  assert.deepStrictEqual(gh.problems, []);
  assert.ok(gh.genres.length >= 15, `expected >= 15 genres, got ${gh.genres.length}`);

  const rawGenreRun = runScript('genre.js', {}, { pluginSlug: 'vovlive' });
  assert.strictEqual(rawGenreRun.result.status, 'ok');
  const gp = [];
  checkGenres(rawGenreRun.result.data, gp);
  assert.deepStrictEqual(gp, []);

  liveTest('Live: genre pages pass the app reader rules', () => {
    const ans = validated(validateGenreAnswer('vovlive', gh.genres, { sample: 5, pages: 2 }), 'GenreAnswer');
    for (const line of ans.summary) console.log(`    ${line}`);
  });
});

liveTest('Live: search.js (all 4 filters + pagination + unfiltered, 0 problems)', () => {
  const sf = validated(validateSearchFilters('vovlive', 'truyện', { pages: 2 }), 'SearchFilters');
  assert.strictEqual(sf.filters.length, 4);
  assert.deepStrictEqual(sf.filters.map((f) => f.input), ['files', 'book', 'podcast', 'music']);

  for (const chip of sf.results) {
    const p0 = chip.pages[0] ? chip.pages[0].count : 0;
    const p1 = chip.pages[1] ? chip.pages[1].count : 0;
    console.log(`    filter [${chip.input}] (${chip.title}): page0=${p0}, page1=${p1}`);
  }
  const filesChip = sf.results.find((r) => r.input === 'files');
  const bookChip = sf.results.find((r) => r.input === 'book');
  assert.ok(filesChip && filesChip.pages[0].count > 0 && filesChip.pages[1] && filesChip.pages[1].fresh > 0, 'files search should paginate');
  assert.ok(bookChip && bookChip.pages[0].count > 0 && bookChip.pages[1] && bookChip.pages[1].fresh > 0, 'book search should paginate');

  const specific = validated(validateSearch('vovlive', 'đêm khuya', { filter: 'files' }), 'Search');
  assert.ok(specific.count > 0, 'expected results for "đêm khuya"');
});

let sampleTrackId = null;
let sampleTrackWebUrl = null;
let sampleAlbumWebUrl = null;

const albumSkip = liveTest('Live: album.js (Đọc truyện đêm khuya p10 + Jane Eyre p24407 + pagination, 0 problems)', () => {
  const d10 = validated(validateDetail('vovlive', 'p10', { script: 'album.js' }), 'Detail');
  assert.ok(d10.data && d10.data.info && d10.data.info.title);
  assert.ok(Array.isArray(d10.data.tracks) && d10.data.tracks.length > 0);
  assert.ok(d10.data.next, 'expected next page token for p10');

  sampleTrackId = d10.data.tracks[0].id;
  sampleTrackWebUrl = d10.data.tracks[0].webUrl;
  sampleAlbumWebUrl = d10.data.info.webUrl;
  assert.ok(/^f\d+$/.test(sampleTrackId), `unexpected track ID: ${sampleTrackId}`);
  console.log(`    p10 -> "${d10.data.info.title}" (${d10.data.tracks.length} tracks p1, first: ${sampleTrackId} "${d10.data.tracks[0].title}")`);

  // Verify headerless page 2 of p10
  const p2Run = runLive(runScript, 'album.js', { id: 'p10', next: d10.data.next }, { pluginSlug: 'vovlive' });
  assert.strictEqual(p2Run.result.status, 'ok');
  const p2Tracks = p2Run.result.data.tracks || [];
  assert.ok(p2Tracks.length > 0, 'expected tracks on album page 2');
  const p1Ids = new Set(d10.data.tracks.map((t) => t.id));
  const overlap = p2Tracks.filter((t) => p1Ids.has(t.id));
  assert.strictEqual(overlap.length, 0, `album page 2 repeated page 1 IDs: ${overlap.map((t) => t.id)}`);
  console.log(`    p10 page 2 -> ${p2Tracks.length} fresh tracks (first: ${p2Tracks[0].id})`);

  // Verify multi-episode audiobook with author & description
  const dBook = validated(validateDetail('vovlive', 'p24407', { script: 'album.js' }), 'Detail');
  assert.ok(dBook.data.info.description && dBook.data.info.description.length > 20);
  assert.ok(!/<\/?[a-z][^>]*>/i.test(dBook.data.info.description));
  console.log(`    p24407 -> "${dBook.data.info.title}" by "${dBook.data.info.artist}" (${dBook.data.tracks.length} tracks p1)`);
});

test('resolve.js rejects an unsupported URL', () => {
  const badRun = runScript('resolve.js', { url: 'https://vovlive.vn/tin-tuc-517625.html' }, { pluginSlug: 'vovlive' });
  assert.strictEqual(badRun.result.status, 'scriptError');
  assert.strictEqual(badRun.result.opts.kind, 'unsupported');
});

liveTest('Live: resolve.js (album URL, episode URL)', () => {
  assert.ok(sampleAlbumWebUrl && sampleTrackWebUrl);
  // Prime validator metadata
  validated(validateHome('vovlive'), 'Home');

  const albumRun = runLive(runScript, 'resolve.js', { url: sampleAlbumWebUrl }, { pluginSlug: 'vovlive' });
  assert.strictEqual(albumRun.result.status, 'ok', `resolve album failed: ${albumRun.result.message}`);
  const albumProblems = [];
  checkCard(albumRun.result.data, 'resolve(album)', albumProblems);
  assert.deepStrictEqual(albumProblems, []);
  assert.strictEqual(albumRun.result.data.kind, 'album');
  assert.strictEqual(albumRun.result.data.id, 'p10');
  console.log(`    resolve ${sampleAlbumWebUrl} -> album ${albumRun.result.data.id} ("${albumRun.result.data.title}")`);

  const trackRun = runLive(runScript, 'resolve.js', { url: sampleTrackWebUrl }, { pluginSlug: 'vovlive' });
  assert.strictEqual(trackRun.result.status, 'ok', `resolve track failed: ${trackRun.result.message}`);
  const trackProblems = [];
  checkCard(trackRun.result.data, 'resolve(track)', trackProblems);
  assert.deepStrictEqual(trackProblems, []);
  assert.strictEqual(trackRun.result.data.kind, 'track');
  assert.strictEqual(trackRun.result.data.id, sampleTrackId);
  console.log(`    resolve ${sampleTrackWebUrl} -> track ${trackRun.result.data.id} ("${trackRun.result.data.title}")`);
}, albumSkip);

liveTest('Live: stream.js + real HTTP Range 200/206 audio/mpeg check', () => {
  assert.ok(sampleTrackId, 'sampleTrackId must be set by album test');

  const run = runLive(runScript, 'stream.js', { id: sampleTrackId }, { pluginSlug: 'vovlive' });
  assert.strictEqual(run.result.status, 'ok', `stream.js failed: ${run.result.message}`);
  const data = run.result.data;
  assert.ok(/^https:\/\/(?:[a-z0-9-]+\.)?vovlive\.vn\//i.test(data.url), `unexpected stream host: ${data.url}`);
  assert.strictEqual(data.mimeType, 'audio/mpeg');
  assert.ok(Number.isInteger(data.bitrate) && data.bitrate > 0);
  assert.ok(!/\.m3u8(?:$|\?)/i.test(data.url), 'stream URL must not be HLS');

  const probe = rangeCheckAudio(data.url, data.headers);
  assert.ok(probe.status === 200 || probe.status === 206, `expected HTTP 200/206, got ${probe.status} for ${data.url}`);
  assert.ok(
    probe.contentType === 'audio/mpeg' || probe.contentType === 'audio/mp3' || probe.contentType === 'application/octet-stream',
    `unexpected content-type "${probe.contentType}" for ${data.url}`,
  );
  console.log(`    stream ${sampleTrackId} -> HTTP ${probe.status} ${probe.contentType} (${data.url})`);
}, albumSkip);

summary(passed => `\nAll ${passed} VOV Live tests passed successfully.`);

test('paging requests carry the selected channel, album and search type', () => {
  const { runScript } = require('../../harness/script_runner');
  const body = (script, input) => {
    const { calls } = runScript('streaming/vovlive', script, input, () => ({ json: [] }));
    const post = calls.find(c => c.options.method === 'POST');
    return Object.fromEntries(new URLSearchParams(post.options.body));
  };
  assert.deepStrictEqual(body('tab.js', { input: 'ch:39', next: '12' }), { ChannelId: '39', AlbumId: '12' });
  assert.deepStrictEqual(body('album.js', { id: 'p10', next: '{"o":16}' }), { AlbumId: '10', LastMediaAlbumFileId: '16' });
  for (const [filter, type] of [['book', '1'], ['podcast', '2'], ['music', '3']]) {
    assert.deepStrictEqual(body('search.js', { query: 'sách', filter }), { keyword: 'sách', type, lastId: '0' });
  }
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/vovlive', 'search.js', { query: 'zzqx' },
    url => url.includes('/media/search') ? { text: '<ul class="fAjax"></ul>' } : { json: [] });
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});
