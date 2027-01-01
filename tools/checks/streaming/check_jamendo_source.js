// Smoke test and offline unit test for Jamendo Music source plugin: `node tools/checks/streaming/check_jamendo_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/jamendo/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://www.jamendo.com/track/168/name',
    'https://www.jamendo.com/album/24/name',
    'https://www.jamendo.com/artist/7/name',
    'https://www.jamendo.com/playlist/100/name?x=1',
    'https://jamendo.com/track/168',
    'https://api.jamendo.com/track/168',
    'https://jamen.do/t/168',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://www.jamendo.com/search?qs=q=a',
    'https://www.jamendo.com/start',
    'https://www.jamendo.com/community',
    'https://www.jamendo.com/login',
    'https://www.jamendo.com/en/settings',
    'https://www.jamendo.com/track',
    'https://jamen.do/l/a24',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'jamendo');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const playlistCode = fs.readFileSync(path.join(pluginDir, 'src', 'playlist.js'), 'utf8');
const albumCode = fs.readFileSync(path.join(pluginDir, 'src', 'album.js'), 'utf8');
const artistCode = fs.readFileSync(path.join(pluginDir, 'src', 'artist.js'), 'utf8');
const relatedCode = fs.readFileSync(path.join(pluginDir, 'src', 'related.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8');
const genreCode = fs.readFileSync(path.join(pluginDir, 'src', 'genre.js'), 'utf8');
const resolveCode = fs.readFileSync(path.join(pluginDir, 'src', 'resolve.js'), 'utf8');
const autocompleteCode = fs.readFileSync(path.join(pluginDir, 'src', 'autocomplete.js'), 'utf8');

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'Jamendo Music');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['music.search'], 'search.js');
  assert.strictEqual(manifest.script['music.stream'], 'stream.js');
  assert.strictEqual(manifest.script['music.playlist'], 'playlist.js');
  assert.strictEqual(manifest.script['music.album'], 'album.js');
  assert.strictEqual(manifest.script['music.artist'], 'artist.js');
  assert.strictEqual(manifest.script['music.related'], 'related.js');
  assert.strictEqual(manifest.script['music.home'], 'home.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.strictEqual(manifest.script['music.genre'], 'genre.js');
  assert.strictEqual(manifest.script['music.link'], 'resolve.js');
  assert.strictEqual(manifest.script['music.suggest'], 'autocomplete.js');
  assert.ok(manifest.config && manifest.config.audioQuality);
  assert.ok(manifest.config && manifest.config.clientId);
});

// 2. Unit tests for common helpers & ID extraction
test('common.js: extractJamendoId and parseJamendoTrack', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Pure ID
  assert.strictEqual(ctx.extractJamendoId('1214935').id, '1214935');
  assert.strictEqual(ctx.extractJamendoId('1214935').type, 'track');
  // Short URL
  assert.strictEqual(ctx.extractJamendoId('https://jamen.do/t/1214935').id, '1214935');
  assert.strictEqual(ctx.extractJamendoId('https://jamen.do/t/1214935').type, 'track');
  // Standard routes
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/track/1214935/wish-you-were-here').id, '1214935');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/track/1214935/wish-you-were-here').type, 'track');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/album/145774/album-name').id, '145774');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/album/145774/album-name').type, 'album');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/artist/441585/artist-name').id, '441585');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/artist/441585/artist-name').type, 'artist');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/playlist/5001/best-of').id, '5001');
  assert.strictEqual(ctx.extractJamendoId('https://www.jamendo.com/playlist/5001/best-of').type, 'playlist');
  assert.strictEqual(ctx.extractJamendoId('invalid_str').id, '');

  // Track parser
  const trackCard = ctx.parseJamendoTrack({
    id: 1214935,
    name: 'Wish You Were Here',
    artist_name: 'The.madpix.project',
    album_name: 'Wish You Were Here',
    duration: 270,
    album_image: 'https://usercontent.jamendo.com?id=145774',
    shareurl: 'https://www.jamendo.com/track/1214935'
  });
  assert.strictEqual(trackCard.kind, 'track');
  assert.strictEqual(trackCard.id, '1214935');
  assert.strictEqual(trackCard.title, 'Wish You Were Here');
  assert.strictEqual(trackCard.artist, 'The.madpix.project');
  assert.strictEqual(trackCard.durationMs, 270000);

  // upgradeArtworkUrl (width=300 -> width=600, non-matching, missing)
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://usercontent.jamendo.com?type=album&id=24&width=300&trackid=168'),
    'https://usercontent.jamendo.com?type=album&id=24&width=600&trackid=168'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://usercontent.jamendo.com?type=artist&id=5&width=300'),
    'https://usercontent.jamendo.com?type=artist&id=5&width=600'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://usercontent.jamendo.com?id=145774'),
    'https://usercontent.jamendo.com?id=145774'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://other.example.com/cover.png?width=300'),
    'https://other.example.com/cover.png?width=300'
  );
  assert.strictEqual(ctx.upgradeArtworkUrl(''), '');
  assert.strictEqual(ctx.upgradeArtworkUrl(null), '');
});

// 3. stream.js quality selection & stream URL
test('stream.js: stream URL and audio quality selection', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
    localConfig: { getItem: (k) => k === 'audioQuality' ? 'mp32' : null },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('/tracks/')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            headers: { status: 'success' },
            results: [{
              id: '1214935',
              name: 'Wish You Were Here',
              audio: 'https://prod-1.storage.jamendo.com/?trackid=1214935&format=mp32',
              audiodownload: 'https://prod-1.storage.jamendo.com/download/track/1214935/mp32/'
            }]
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({}) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // Preferred mp32 (320k)
  const res320 = ctx.execute({ id: '1214935' });
  assert.strictEqual(res320.status, 'ok');
  assert.strictEqual(res320.data.bitrate, 320000);
  assert.strictEqual(res320.data.url, 'https://prod-1.storage.jamendo.com/?trackid=1214935&format=mp32');

  // Preferred mp31 (128k)
  sandbox.localConfig.getItem = (k) => k === 'audioQuality' ? 'mp31' : null;
  const res128 = ctx.execute({ id: '1214935', fresh: true });
  assert.strictEqual(res128.status, 'ok');
  assert.strictEqual(res128.data.bitrate, 128000);
});

// 4. search.js parser & pagination offset
test('search.js: offline search parsing and filters', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
    localConfig: { getItem: () => null },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      return {
        status: 200,
        ok: true,
        header: () => null,
        json: () => ({
          headers: { status: 'success' },
          results: [
            { id: '101', name: 'Track A', artist_name: 'Artist A', duration: 180 },
            { id: '102', name: 'Track B', artist_name: 'Artist B', duration: 210 }
          ]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  const res = ctx.execute({ query: 'love' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.sections[0].items.length, 2);
  assert.strictEqual(res.data.sections[0].items[0].id, '101');
  assert.strictEqual(res.data.filters.length, 5);
  assert.ok(res.data.filters.every((f) => typeof f.input === 'string' && f.input.length > 0 && typeof f.title === 'string' && f.title.length > 0));
});

// 5. album.js and playlist.js parsing
test('album.js & playlist.js multi-track parsing', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
    localConfig: { getItem: () => null },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      return {
        status: 200,
        ok: true,
        header: () => null,
        json: () => ({
          headers: { status: 'success' },
          results: [{
            id: '145774',
            name: 'Wish You Were Here',
            artist_name: 'The.madpix.project',
            tracks: [
              { id: '1214935', name: 'Wish You Were Here', duration: 270 }
            ]
          }]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(albumCode, ctx);

  const res = ctx.execute({ id: '145774' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.info.title, 'Wish You Were Here');
  assert.strictEqual(res.data.tracks.length, 1);
  assert.strictEqual(res.data.tracks[0].id, '1214935');
});

// 6. resolve.js URL routing
test('resolve.js: detects Jamendo URL and returns unified metadata', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
    localConfig: { getItem: () => null },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      return {
        status: 200,
        ok: true,
        header: () => null,
        json: () => ({
          headers: { status: 'success' },
          results: [{
            id: '1214935',
            name: 'Wish You Were Here',
            artist_name: 'The.madpix.project',
            duration: 270
          }]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(resolveCode, ctx);

  const res = ctx.execute({ url: 'https://www.jamendo.com/track/1214935' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.kind, 'track');
  assert.strictEqual(res.data.id, '1214935');
  assert.strictEqual(res.data.title, 'Wish You Were Here');
});

test('autocomplete.js returns an array of strings, as the app reader requires', () => {
  const { runScript } = require('../../harness/source_harness');
  const run = (input, opts) => runScript('autocomplete.js', input, { pluginSlug: 'jamendo', ...opts });
  const found = run({ query: 'love' }, {
    mockFetch: () => ({ status: 200, ok: true, json: () => ({ headers: { status: 'success' }, results: [{ name: 'Love Song', artist_name: 'Jam Artist' }] }) }),
  });
  assert.ok(Array.isArray(found.result.data));
  assert.deepStrictEqual(Array.from(found.result.data), ['Love Song', 'Jam Artist']);
  const cached = run({ query: 'love' }, { initialCacheStorage: found.cacheStorage, mockFetch: () => { throw new Error('cached'); } });
  assert.deepStrictEqual(Array.from(cached.result.data), ['Love Song', 'Jam Artist']);
  const failed = run({ query: 'love' }, { mockFetch: () => ({ status: 500, ok: false }) });
  const short = run({ query: 'a' }, { mockFetch: () => { throw new Error('no fetch'); } });
  assert.ok(Array.isArray(failed.result.data) && failed.result.data.length === 0);
  assert.ok(Array.isArray(short.result.data) && short.result.data.length === 0);
});

test('tab.js: a discover page with nothing on it still carries an items array', () => {
  const { runScript } = require('../../harness/source_harness');
  for (const next of [null, '20']) {
    const res = runScript('tab.js', { input: 'discover', next }, {
      pluginSlug: 'jamendo',
      mockFetch: () => ({ status: 200, ok: true, json: () => ({ headers: { status: 'success' }, results: [] }) }),
    });
    assert.strictEqual(res.result.status, 'ok');
    assert.ok(Array.isArray(res.result.data.items), `no items array for next=${next}`);
  }
});

// 8. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses discover/trending/new', () => {
  let fetchCalled = 0;
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };
  const homeCtx = vm.createContext({
    Response: mockResponse,
    fetch: () => { fetchCalled++; throw new Error('home.js must not fetch'); },
  });
  vm.runInContext(homeCode, homeCtx);
  const homeRes = homeCtx.execute({});
  assert.strictEqual(homeRes.status, 'ok');
  assert.strictEqual(fetchCalled, 0);
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['discover', 'trending', 'new']);

  const mockTracks = Array.from({ length: 20 }, (_, i) => ({
    id: 5000 + i,
    name: `Jam Track ${i}`,
    artist_name: 'Jam Artist',
    album_name: 'Jam Album',
    duration: '200',
    album_image: 'https://usercontent.jamendo.com/cover.jpg',
    shareurl: `https://www.jamendo.com/track/${5000 + i}`,
  }));
  const requests = [];
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      requests.push(url);
      const offMatch = url.match(/offset=(\d+)/);
      const off = offMatch ? Number(offMatch[1]) : 0;
      const results = off === 0
        ? mockTracks
        : Array.from({ length: 5 }, (_, i) => ({
            id: 6000 + i,
            name: `Jam Track P2 ${i}`,
            artist_name: 'Jam Artist',
            album_name: 'Jam Album',
            duration: '200',
            album_image: 'https://usercontent.jamendo.com/cover.jpg',
            shareurl: `https://www.jamendo.com/track/${6000 + i}`,
          }));
      return { status: 200, ok: true, json: () => ({ headers: { status: 'success' }, results }) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const disco = tabCtx.execute({ input: 'discover' });
  assert.strictEqual(disco.status, 'ok');
  assert.strictEqual(disco.data.sections.length, 3);
  assert.strictEqual(disco.data.sections[0].more.script, 'tab.js');
  assert.strictEqual(disco.data.sections[0].more.input, 'trending');
  assert.strictEqual(disco.data.sections[1].more, undefined);
  assert.strictEqual(disco.data.sections[2].more.script, 'tab.js');
  assert.strictEqual(disco.data.sections[2].more.input, 'more:chillout');

  const { checkPage, validateHome } = require('../../harness/validate_source_output');
  const homeReport = validateHome('jamendo');
  if (process.env.LIVE === '1') validated(homeReport, 'Home');
  const chillP1 = tabCtx.execute({ input: 'more:chillout' });
  assert.strictEqual(chillP1.status, 'ok');
  const chillProblems = [];
  const chillIds1 = checkPage(chillP1.data, null, 'jamendo chillout p1', chillProblems);
  assert.strictEqual(chillIds1.length, 20);
  assert.strictEqual(chillP1.data.next, '20');
  assert.ok(requests[requests.length - 1].includes('fuzzytags=chillout'));
  const chillP2 = tabCtx.execute({ input: 'more:chillout', next: chillP1.data.next });
  assert.strictEqual(chillP2.status, 'ok');
  const chillIds2 = checkPage(chillP2.data, chillP1.data.next, 'jamendo chillout p2', chillProblems);
  assert.deepStrictEqual(chillProblems, []);
  assert.strictEqual(chillIds2.length, 5);
  assert.ok(chillIds2.every((id) => !chillIds1.includes(id)));
  assert.strictEqual(chillP2.data.next, null);

  const tr = tabCtx.execute({ input: 'trending', next: null });
  assert.strictEqual(tr.status, 'ok');
  assert.strictEqual(tr.data.rank, true);
  assert.strictEqual(tr.data.items.length, 20);
  assert.strictEqual(tr.data.next, '20');
  assert.ok(requests[requests.length - 1].includes('order=popularity_week'));

  const nw = tabCtx.execute({ input: 'new', next: '20' });
  assert.strictEqual(nw.status, 'ok');
  assert.strictEqual(nw.data.rank, undefined);
  assert.ok(requests[requests.length - 1].includes('offset=20'));
  assert.ok(requests[requests.length - 1].includes('order=releasedate_desc'));

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 9. Live integration test for tab.js
liveTest('Jamendo live tab.js discover/trending/new', () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['discover', 'trending', 'new']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'jamendo' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    if (which === 'discover') {
      assert.ok(Array.isArray(res.result.data.sections) && res.result.data.sections.length > 0);
    } else {
      assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0);
    }
  }
});


// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('jamendo');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    const tabs = validated(validateTabs('jamendo', home.tabs, { pages: 3, morePages: 2 }), 'Tabs');
    for (const line of tabs.summary) console.log(`  ${line}`);
  });
});

// Genre home is an array of {title, group, input, script} (shape A, no color) and one
// genre answer passes the app reader rules, paging included.
test('genre.js returns a valid genre list', () => {
  const { validateGenreHome, validateGenreAnswer } = require('../../harness/validate_source_output');
  const home = validateGenreHome('jamendo');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.genres.every((g) => g.group), 'every genre has a group');

  liveTest('Live: genre pages pass the app reader rules', () => {
    validated(validateGenreAnswer('jamendo', home.genres, { pages: 1 }), 'GenreAnswer');
  });
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('jamendo', 'love', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('lyrics.js offline: invalid response shape and missing track id -> error, never null', () => {
  const { runScript } = require('../../harness/source_harness');

  const badShape = runScript('lyrics.js', { id: '1214935' }, {
    pluginSlug: 'jamendo',
    mockFetch: () => ({ status: 200, ok: true, text: () => JSON.stringify({ headers: { status: 'success' } }) }),
  });
  assert.strictEqual(badShape.result.status, 'scriptError');
  assert.strictEqual(badShape.result.opts && badShape.result.opts.kind, 'invalidResponse');

  const missing = runScript('lyrics.js', { id: '999999999' }, {
    pluginSlug: 'jamendo',
    mockFetch: () => ({ status: 200, ok: true, text: () => JSON.stringify({ headers: { status: 'success' }, results: [] }) }),
  });
  assert.strictEqual(missing.result.status, 'scriptError');
  assert.strictEqual(missing.result.opts && missing.result.opts.kind, 'unavailable');
});

test('lyrics.js rejects a bare string instead of an object', () => {
  const { runScript } = require('../../harness/source_harness');
  const bad = runScript('lyrics.js', '1214935', { pluginSlug: 'jamendo' });
  assert.strictEqual(bad.result.status, 'scriptError');
});

liveTest('lyrics.js live: Track with plain text lyrics (Wish You Were Here)', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const txt = validated(validateLyrics('jamendo', '1214935'), 'Lyrics');
  assert.strictEqual(txt.shape.kind, 'txt');
});

liveTest('lyrics.js live: Instrumental track (Energy)', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const inst = validated(validateLyrics('jamendo', '1129271'), 'Lyrics');
  assert.strictEqual(inst.shape.kind, 'instrumental');
  assert.strictEqual(inst.data.instrumental, true);
});

liveTest('lyrics.js live: Real vocal track without lyrics (What Is Love) — verify it resolves via stream', () => {
  const { runScript } = require('../../harness/source_harness');
  const { validateLyrics } = require('../../harness/validate_source_output');
  const exists = runLive(runScript, 'stream.js', { id: '1204669' }, { pluginSlug: 'jamendo', deadlineSec: 20 });
  assert.strictEqual(exists.result.status, 'ok', 'no-lyrics track id 1204669 must exist');
  const none = validated(validateLyrics('jamendo', '1204669'), 'Lyrics');
  assert.strictEqual(none.data, null);
});

liveTest('lyrics.js live: Made-up track id -> unavailable error, never null', () => {
  const { runScript } = require('../../harness/source_harness');
  const bogus = runLive(runScript, 'lyrics.js', { id: '999999999' }, { pluginSlug: 'jamendo', deadlineSec: 20 });
  assert.strictEqual(bogus.result.status, 'scriptError', 'made-up Jamendo track id must return error');
  assert.strictEqual(bogus.result.opts && bogus.result.opts.kind, 'unavailable');
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/jamendo', 'search.js', { query: 'zzqx' },
    () => ({ json: { headers: { status: 'success' }, results: [] } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a song without lyrics returns null', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/jamendo', 'lyrics.js', { id: '1214935' },
    () => ({ json: { headers: { status: 'success' }, results: [{ id: '1214935', lyrics: '' }] } }));
  assert.deepStrictEqual(result, { ok: true, data: null });
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/jamendo/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/jamendo', 'stream.js',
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

summary(passed => `\nAll ${passed} unit tests passed for Jamendo Music!`);
