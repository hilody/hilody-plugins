// Smoke test and live integration check for Koemimi streaming plugin:
// `node tools/checks/streaming/check_koemimi_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/koemimi/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://koemimi.com/c/34cts8mru8',
    'https://koemimi.com/en/c/34cts8mru8',
    'https://koemimi.com/zh-hant/u/user_1?x=1',
    'https://www.koemimi.com/u/user_1',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://koemimi.com/',
    'https://koemimi.com/en',
    'https://koemimi.com/?genre=asmr',
    'https://koemimi.com/?category=male',
    'https://koemimi.com/contact',
    'https://koemimi.com/delete',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}
const {
  validateHome,
  validateTabs,
  validateGenreHome,
  validateGenreAnswer,
  checkGenres,
  validateSearch,
  validateSearchFilters,
  validateDetail,
  checkCard,
  checkPage,
} = require('../../harness/validate_source_output');

const SLUG = 'koemimi';
const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', SLUG);
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');

let passed = 0;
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

test('1. Manifest, icon, QuickJS syntax rules, and common.js unit tests', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'streaming');
  assert.strictEqual(manifest.metadata.name, 'Koemimi');
  assert.strictEqual(manifest.metadata.version, 2);
  assert.deepStrictEqual(manifest.metadata.languages, ['ja', 'en', 'zh', '*']);

  for (const host of ['koemimi.com', 'www.koemimi.com', 'audio.koemimi.com']) {
    assert.ok(manifest.metadata.hosts.includes(host), `missing host ${host}`);
  }

  const requiredScripts = ['home', 'tab', 'genre', 'search', 'artist', 'related', 'stream', 'resolve'];
  for (const key of requiredScripts) {
    assert.ok(manifest.script[key], `missing script.${key}`);
    const filePath = path.join(pluginDir, 'src', manifest.script[key]);
    assert.ok(fs.existsSync(filePath), `missing file ${manifest.script[key]}`);
    const src = fs.readFileSync(filePath, 'utf8');
    assert.ok(!/\b(?:import|export)\s/.test(src), `${manifest.script[key]} must not use ES modules`);
    assert.ok(!/\basync\s+function\b|\bnew\s+Promise\b/.test(src), `${manifest.script[key]} must not use async/Promise`);
  }

  const iconPath = path.join(pluginDir, 'icon.png');
  assert.ok(fs.existsSync(iconPath), 'icon.png must exist');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length} bytes`);
  assert.strictEqual(iconBuf.slice(0, 8).toString('hex'), '89504e470d0a1a0a', 'icon.png must be a valid PNG');
  const w = iconBuf.readUInt32BE(16);
  const h = iconBuf.readUInt32BE(20);
  assert.ok(w > 0 && w <= 256 && h > 0 && h <= 256, `icon.png dimensions ${w}x${h} invalid`);

  const re = new RegExp(manifest.metadata.regexp);
  assert.ok(re.test('https://koemimi.com/en/c/2sqmw2z3fb'));
  assert.ok(re.test('https://koemimi.com/c/2sqmw2z3fb'));
  assert.ok(re.test('https://www.koemimi.com/ja/u/hp9ib7wpzmz6'));
  assert.ok(!re.test('https://example.com/en/c/2sqmw2z3fb'));

  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);

  assert.strictEqual(ctx.sanitizeHttpsUrl('https://audio.koemimi.com/a/abc-123.m4a', true), 'https://audio.koemimi.com/a/abc-123.m4a');
  assert.strictEqual(ctx.sanitizeHttpsUrl('https://evil.example.com/a/abc.m4a', true), '');
  assert.strictEqual(ctx.sanitizeHttpsUrl('https://audio.koemimi.com:443/a/abc.m4a', true), '');
  assert.strictEqual(ctx.sanitizeArtistName('Koemimi'), 'Anonymous');
  assert.strictEqual(ctx.sanitizeArtistName('10K'), 'Anonymous');
  assert.strictEqual(ctx.sanitizeArtistName('2h ago'), 'Anonymous');
  assert.strictEqual(ctx.sanitizeArtistName('https://x.com/test'), 'Anonymous');
  assert.strictEqual(ctx.sanitizeArtistName('suunbox'), 'suunbox');
  assert.strictEqual(ctx.buildSafeSubtitle(['Female voice', 'Koemimi', 'Track', 'Solo play', 'suunbox'], 'suunbox', ''), 'Female voice · Solo play');
  assert.strictEqual(ctx.parseDurationMs('1:28'), 88000);
  assert.strictEqual(ctx.parseDurationMs('1:02:03'), 3723000);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.parseKoemimiUrl('https://koemimi.com/zh-hant/c/6aes8h7mis?foo=1'))), { type: 'clip', id: '6aes8h7mis' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.parseKoemimiUrl('https://www.koemimi.com/u/hp9ib7wpzmz6'))), { type: 'user', id: 'hp9ib7wpzmz6' });
});

let sampleTrackIds = [];
let sampleCreatorId = null;

test('home.js passes the app reader rules', () => {
  const home = validateHome(SLUG);
  assert.deepStrictEqual(home.problems, [], `home problems: ${home.problems.join('; ')}`);
  assert.strictEqual(home.tabs.length, 5, 'expected 5 home tabs');

  if (process.env.LIVE === '1') test('2. Live tab.js validation (0 problems)', () => {
    const tabs = validateTabs(SLUG, home.tabs, { pages: 3, requireFirstPage: true });
    assert.ok(!tabs.skipped, `tabs skipped: ${tabs.skipped}`);
    assert.deepStrictEqual(tabs.problems, [], `tab problems: ${tabs.problems.join('; ')}`);
    console.log('   ' + tabs.summary.join('\n   '));

    // Capture live track IDs and a creator ID for downstream tests
    const latestRun = runScript('tab.js', { input: 'latest' }, { pluginSlug: SLUG, disableCacheStorage: true });
    assert.strictEqual(latestRun.result.status, 'ok');
    assert.ok(latestRun.result.data.items.length >= 10);
    sampleTrackIds.push(latestRun.result.data.items[0].id);
    sampleTrackIds.push(latestRun.result.data.items[1].id);

    const rankRun = runScript('tab.js', { input: 'rank:all' }, { pluginSlug: SLUG, disableCacheStorage: true });
    assert.strictEqual(rankRun.result.status, 'ok');
    assert.strictEqual(rankRun.result.data.rank, true);
    assert.ok(rankRun.result.data.items.length >= 10);
    sampleTrackIds.push(rankRun.result.data.items[0].id);

    const creatorsRun = runScript('tab.js', { input: 'creators' }, { pluginSlug: SLUG, disableCacheStorage: true });
    assert.strictEqual(creatorsRun.result.status, 'ok');
    assert.strictEqual(creatorsRun.result.data.rank, true);
    assert.ok(creatorsRun.result.data.items.length >= 5);
    assert.strictEqual(creatorsRun.result.data.items[0].kind, 'artist');
    sampleCreatorId = creatorsRun.result.data.items[0].id;
  });
});

if (process.env.LIVE === '1') test('3. Live genre.js list and genre pages (0 problems)', () => {
  const gh = validateGenreHome(SLUG);
  assert.ok(!gh.skipped, `genre home skipped: ${gh.skipped}`);
  assert.deepStrictEqual(gh.problems, [], `genre home problems: ${gh.problems.join('; ')}`);
  assert.ok(gh.genres.length >= 16, `expected >= 16 genres, got ${gh.genres.length}`);

  const directProblems = [];
  const rawGenreRun = runScript('genre.js', {}, { pluginSlug: SLUG, disableCacheStorage: true });
  assert.strictEqual(rawGenreRun.result.status, 'ok');
  checkGenres(rawGenreRun.result.data, directProblems);
  assert.deepStrictEqual(directProblems, [], `checkGenres problems: ${directProblems.join('; ')}`);

  const ga = validateGenreAnswer(SLUG, gh.genres, { sample: 6, pages: 2 });
  assert.ok(!ga.skipped, `genre answer skipped: ${ga.skipped}`);
  assert.deepStrictEqual(ga.problems, [], `genre answer problems: ${ga.problems.join('; ')}`);
  console.log(`   ${gh.genres.length} genres across ${gh.groups.length} groups (${gh.groups.join(', ')})`);
  console.log('   ' + ga.summary.join('\n   '));
});

if (process.env.LIVE === '1') test('4. Live search.js (default + all filters + pagination, 0 problems)', () => {
  const sf = validateSearchFilters(SLUG, 'asmr', { pages: 2 });
  assert.ok(!sf.skipped, `search skipped: ${sf.skipped}`);
  assert.deepStrictEqual(sf.problems, [], `search problems: ${sf.problems.join('; ')}`);
  assert.strictEqual(sf.filters.length, 3, 'expected 3 search filters');

  const paged = validateSearch(SLUG, 'a');
  assert.ok(!paged.skipped);
  assert.deepStrictEqual(paged.problems, [], `broad search problems: ${paged.problems.join('; ')}`);
  assert.ok(paged.count >= 10, `expected >= 10 results for "a", got ${paged.count}`);
  assert.ok(paged.data.next, 'expected pagination token for broad search "a"');

  const page2 = validateSearch(SLUG, 'a', { next: paged.data.next });
  assert.ok(!page2.skipped);
  assert.deepStrictEqual(page2.problems, [], `search page 2 problems: ${page2.problems.join('; ')}`);
  assert.ok(page2.count >= 5, `expected >= 5 results on page 2, got ${page2.count}`);
  const p1Set = new Set(paged.ids);
  const freshP2 = page2.ids.filter((id) => !p1Set.has(id));
  assert.ok(freshP2.length > 0, 'search page 2 had no new cards');
  console.log(`   search("asmr"): ${sf.unfiltered.count} cards | search("a"): p1=${paged.count}, p2=${page2.count} (${freshP2.length} new)`);
});

if (process.env.LIVE === '1') test('5. Live artist.js and related.js validation (0 problems)', () => {
  assert.ok(sampleCreatorId, 'missing sampleCreatorId');
  const art = validateDetail(SLUG, sampleCreatorId, { script: 'artist.js' });
  assert.deepStrictEqual(art.problems, [], `artist.js problems: ${art.problems.join('; ')}`);
  assert.ok(art.data && art.data.info && art.data.info.title);
  assert.ok(Array.isArray(art.data.tracks) && art.data.tracks.length > 0);
  console.log(`   artist(${sampleCreatorId}): "${art.data.info.title}", ${art.data.tracks.length} tracks`);

  const relRun = runScript('related.js', { id: sampleTrackIds[0] }, { pluginSlug: SLUG, disableCacheStorage: true });
  assert.strictEqual(relRun.result.status, 'ok', `related.js failed: ${relRun.result.message}`);
  const relProblems = [];
  const relIds = checkPage(relRun.result.data, null, 'related.js', relProblems);
  assert.deepStrictEqual(relProblems, [], `related.js problems: ${relProblems.join('; ')}`);
  assert.ok(relIds.length > 0, 'related.js returned 0 cards');
  console.log(`   related(${sampleTrackIds[0]}): ${relIds.length} related tracks`);
});

test('resolve.js rejects an unsupported URL', () => {
  const badHost = runScript('resolve.js', { url: 'https://example.com/en/c/abc123' }, { pluginSlug: SLUG, disableCacheStorage: true });
  assert.strictEqual(badHost.result.status, 'scriptError', 'expected non-koemimi URL to fail');
});

if (process.env.LIVE === '1') test('6. Live resolve.js (clip URLs, creator URL)', () => {
  const clipSlug = sampleTrackIds[0].replace(/^clip:/, '');
  const userSlug = sampleCreatorId.replace(/^user:/, '');
  const cases = [
    { kind: 'track', url: `https://koemimi.com/en/c/${clipSlug}` },
    { kind: 'track', url: `https://koemimi.com/c/${clipSlug}` },
    { kind: 'artist', url: `https://koemimi.com/en/u/${userSlug}` },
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

  const notFound = runScript('resolve.js', { url: 'https://koemimi.com/en/c/nonexistent999' }, { pluginSlug: SLUG, disableCacheStorage: true });
  assert.strictEqual(notFound.result.status, 'scriptError', 'expected 404 clip URL to fail');
});

if (process.env.LIVE === '1') test('7. Live stream.js + real HTTP Range check (bytes=0-1023)', () => {
  const uniqueIds = [...new Set(sampleTrackIds)].slice(0, 3);
  assert.ok(uniqueIds.length >= 2, 'need at least 2 live track IDs');

  for (const id of uniqueIds) {
    const run = runScript('stream.js', { id, fresh: true }, { pluginSlug: SLUG, disableCacheStorage: true });
    assert.strictEqual(run.result.status, 'ok', `stream failed for ${id}: ${run.result.message}`);
    const s = run.result.data;
    assert.ok(typeof s.url === 'string' && s.url.startsWith('https://audio.koemimi.com/'), `unexpected stream URL: ${s.url}`);
    assert.ok(!/\s/.test(s.url), `stream URL has whitespace: ${s.url}`);
    assert.ok(['audio/mp4', 'audio/mpeg', 'audio/webm'].includes(s.mimeType), `unexpected mimeType: ${s.mimeType}`);

    const probe = rangeCheck(s.url, s.headers || {});
    assert.ok(
      probe.status === 200 || probe.status === 206,
      `Range check failed for ${id} (${s.url}): HTTP ${probe.status}`,
    );
    assert.ok(
      probe.contentType.includes('audio/mp4') || probe.contentType.includes('audio/mpeg') || probe.contentType.includes('audio/webm'),
      `Unexpected Content-Type for ${id}: ${probe.contentType}`,
    );
    assert.ok(probe.sizeDownload > 0, `Range check returned 0 bytes for ${id}`);
    console.log(`   stream(${id}): HTTP ${probe.status} ${probe.contentType} (${probe.sizeDownload} B) -> ${s.url}`);
  }
});

console.log(`\nAll ${passed} Koemimi tests passed successfully.`);
