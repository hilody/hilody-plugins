// Smoke test and offline unit test for Radio Browser source plugin: `node tools/check_radio_browser_source.js`
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'radio-browser');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8');

let passedTests = 0;
function test(name, fn) {
  try {
    fn();
    passedTests++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}:`, err);
    throw err;
  }
}

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'streaming');
  assert.strictEqual(manifest.metadata.name, 'Radio Browser');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.ok(Array.isArray(manifest.metadata.hosts));
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.stream, 'stream.js');
  assert.strictEqual(manifest.script.home, 'home.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.strictEqual(manifest.script.genre, 'genre.js');
  assert.strictEqual(manifest.script.album, undefined);
  assert.strictEqual(manifest.script.playlist, 'playlist.js');
  assert.strictEqual(manifest.script.artist, 'artist.js');
  assert.strictEqual(manifest.script.related, 'related.js');
  assert.strictEqual(manifest.script.autocomplete, 'autocomplete.js');
  assert.strictEqual(manifest.script.resolve, 'resolve.js');
});

// 2. Unit tests for common helpers
test('common.js: station card parsing and metadata format', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  const mockStation = {
    stationuuid: '047fcd05-775a-462f-97ba-37b21d170964',
    name: 'VOV1 - Thời sự',
    country: 'Vietnam',
    tags: 'news,talk',
    codec: 'MP3',
    bitrate: 128,
    favicon: 'https://vov.vn/favicon.ico',
    homepage: 'https://vov.vn',
  };

  const card = ctx.parseRadioCard(mockStation);
  assert.strictEqual(card.id, '047fcd05-775a-462f-97ba-37b21d170964');
  assert.strictEqual(card.title, 'VOV1 - Thời sự');
  assert.strictEqual(card.artist, 'Vietnam');
  assert.strictEqual(card.subtitle, '128 kbps · news');
  // A live station has no duration: the field is absent, not 0.
  assert.strictEqual(card.durationMs, undefined);
  assert.strictEqual(card.artworkUrl, 'https://vov.vn/favicon.ico');
  assert.strictEqual(card.webUrl, 'https://vov.vn');

  // An http favicon is upgraded to https; without a usable one, no cover.
  const httpCard = ctx.parseRadioCard(Object.assign({}, mockStation, { favicon: 'http://radio.example/favicon.ico' }));
  assert.strictEqual(httpCard.artworkUrl, 'https://radio.example/favicon.ico');
  const badCard = ctx.parseRadioCard(Object.assign({}, mockStation, { favicon: 'ftp://x/y.ico' }));
  assert.strictEqual(badCard.artworkUrl, '');
});

// 3. search.js parser & query handling
test('search.js: offline search parsing, direct link resolve, and pagination', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => 'Vietnam' },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: (url) => {
      const dummyStations = [];
      for (let i = 0; i < 20; i++) {
        dummyStations.push({
          stationuuid: `uuid_${i}`,
          name: `Radio Station ${i}`,
          country: 'Vietnam',
          codec: 'MP3',
        });
      }
      return {
        status: 200,
        ok: true,
        text: () => JSON.stringify(dummyStations),
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  // 3a. Direct HTTP stream URL: a URL is not a usable card id (the app drops
  // it), so the stream URL travels as the card's webUrl/stream, keyed by a
  // stable non-URL id.
  const directRes = ctx.execute({ query: 'http://stream.vov.vn:8000/vov1' });
  assert.strictEqual(directRes.status, 'ok');
  assert.strictEqual(directRes.data.items.length, 1);
  assert.ok(!directRes.data.items[0].id.includes('://'), directRes.data.items[0].id);
  assert.strictEqual(directRes.data.items[0].webUrl, 'http://stream.vov.vn:8000/vov1');

  // 3b. Station search with pagination token
  const searchRes = ctx.execute({ query: 'vov' });
  assert.strictEqual(searchRes.status, 'ok');
  assert.strictEqual(searchRes.data.items.length, 20);
  assert.strictEqual(searchRes.data.next, '20');
});

// Direct stream ids carry the URL without a scheme-shaped id and round-trip.
test('common.js: directStreamId is non-URL and round-trips (incl. unicode)', () => {
  const ctx = { Response: {}, load: () => {}, console };
  vm.createContext(ctx);
  vm.runInContext(commonCode, ctx);
  const urls = ['http://a.example/live.mp3', 'https://r.example/stream?x=1&y=é日本🎵'];
  urls.forEach((url) => {
    const id = ctx.directStreamId(url);
    assert.ok(!/:\/\//.test(id), 'id must not look like a URL: ' + id);
    assert.strictEqual(ctx.directStreamUrl(id), url);
  });
  assert.strictEqual(ctx.directStreamUrl('stream:@@@'), '');
  assert.strictEqual(ctx.directStreamUrl('abc'), '');
});

// 4. stream.js resolution & metadata handling
test('stream.js: resolves live stream URL with Icy-MetaData header', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => ({
      status: 200,
      ok: true,
      text: () => JSON.stringify([
        {
          stationuuid: '047fcd05-775a-462f-97ba-37b21d170964',
          name: 'VOV1',
          url_resolved: 'http://stream.vov.vn:8000/vov1',
          codec: 'AAC',
          bitrate: 64,
        },
      ]),
    }),
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const res = ctx.execute({ id: '047fcd05-775a-462f-97ba-37b21d170964' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.url, 'http://stream.vov.vn:8000/vov1');
  assert.strictEqual(res.data.headers['Icy-MetaData'], '1');
  assert.strictEqual(res.data.mimeType, 'audio/aac');
  assert.strictEqual(res.data.bitrate, 64000);
  assert.strictEqual(res.data.expiresAtMs, 0); // Continuous live stream
});

// 5. stream.js cache contract
test('stream.js: cache hit on repeat call', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const memStore = {};
  let fetchCount = 0;

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: {
      getItem: (k) => memStore[k] || null,
      setItem: (k, v) => { memStore[k] = v; },
      removeItem: (k) => { delete memStore[k]; },
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => {
      fetchCount++;
      return {
        status: 200,
        ok: true,
        text: () => JSON.stringify([
          { stationuuid: 'test_uuid', url_resolved: 'http://radio.stream/live' },
        ]),
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const r1 = ctx.execute({ id: 'test_uuid' });
  assert.strictEqual(r1.status, 'ok');
  assert.strictEqual(fetchCount, 1);

  fetchCount = 0;
  const r2 = ctx.execute({ id: 'test_uuid' });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Must hit cache');
});

// 6. Live integration test with real Radio Browser API
test('Live integration test: search and stream resolution', () => {
  const searchResult = runScript('search.js', { query: 'jazz' }, { pluginSlug: 'radio-browser' });
  assert.strictEqual(searchResult.result.status, 'ok');
  const items = searchResult.result.data.items;
  assert.ok(items.length > 0, 'Live search should return stations');
  const firstStation = items[0];
  assert.ok(firstStation.id);
  assert.ok(firstStation.title);
  console.log(`  Live station found: "${firstStation.title}" (uuid: ${firstStation.id})`);

  const streamResult = runScript('stream.js', { id: firstStation.id }, { pluginSlug: 'radio-browser' });
  assert.strictEqual(streamResult.result.status, 'ok');
  assert.ok(streamResult.result.data.url.startsWith('http'), 'Stream URL must be valid HTTP URL');
  assert.strictEqual(streamResult.result.data.headers['Icy-MetaData'], '1');
  console.log(`  Live stream resolved: ${streamResult.result.data.url.slice(0, 60)}...`);
});

// 7. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses topvote/topclick/vn/countries', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['topvote', 'topclick', 'vn', 'countries']);

  const stations = Array.from({ length: 20 }, (_, i) => ({
    stationuuid: `uuid-${i}`,
    name: `Station ${i}`,
    country: 'Vietnam',
    countrycode: 'VN',
    tags: 'pop, news',
    codec: 'MP3',
    favicon: `https://example.com/${i}.png`,
    homepage: `https://example.com/${i}`,
    url: `http://stream.example.com/${i}`,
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
      return { status: 200, ok: true, text: () => JSON.stringify(stations) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const tv = tabCtx.execute({ input: 'topvote', next: null });
  assert.strictEqual(tv.status, 'ok');
  assert.strictEqual(tv.data.items.length, 20);
  assert.strictEqual(tv.data.next, '20');
  assert.ok(requests[requests.length - 1].includes('order=votes'));

  const tc = tabCtx.execute({ input: 'topclick', next: '20' });
  assert.strictEqual(tc.status, 'ok');
  assert.strictEqual(tc.data.next, '40');
  assert.ok(requests[requests.length - 1].includes('offset=20'));
  assert.ok(requests[requests.length - 1].includes('order=clickcount'));

  const vn = tabCtx.execute({ input: 'vn', next: null });
  assert.strictEqual(vn.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('countrycode=VN'));

  // "Quốc gia": one request to /json/countries, one playlist card per country.
  const countryCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      requests.push(url);
      if (url.includes('/json/countries')) {
        return {
          status: 200, ok: true, text: () => JSON.stringify([
            { name: 'Vietnam', iso_3166_1: 'VN', stationcount: 100 },
            { name: 'Germany', iso_3166_1: 'DE', stationcount: 50 },
          ]),
        };
      }
      return { status: 200, ok: true, text: () => '[]' };
    },
  });
  vm.runInContext(commonCode, countryCtx);
  vm.runInContext(tabCode, countryCtx);
  const countries = countryCtx.execute({ input: 'countries', next: null });
  assert.strictEqual(countries.status, 'ok');
  assert.strictEqual(countries.data.items.length, 2);
  assert.strictEqual(countries.data.items[0].kind, 'playlist');
  assert.strictEqual(countries.data.items[0].id, 'country:Vietnam');
  assert.strictEqual(countries.data.next, null);

  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'playlist.js'), 'utf8'), countryCtx);
  const page = countryCtx.execute({ id: countries.data.items[0].id, next: '25' });
  assert.strictEqual(page.data.info.kind, 'playlist');
  assert.ok(requests.at(-1).includes('/bycountry/Vietnam?limit=25&offset=25'));
  assert.strictEqual(countryCtx.parseTagCard({ name: 'jazz' }).kind, 'playlist');

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 8. Live tab.js test
test('Live tab.js: returns stations for each tab', () => {
  for (const which of ['topvote', 'topclick', 'vn', 'countries']) {
    const res = runScript('tab.js', { input: which, next: null }, { pluginSlug: 'radio-browser' });
    if (res.result.status !== 'ok' && res.result.opts && res.result.opts.kind === 'network') {
      console.log(`  SKIPPED (${which}): ${res.result.message}`);
      return;
    }
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
    console.log(`  ${which}: ${res.result.data.items.length} stations`);
  }
});

// 8b. The app's own reader rules for home.js and every tab.
test('home.js and tab.js output passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('radio-browser');
  assert.deepStrictEqual(home.problems, []);
  const tabs = validateTabs('radio-browser', home.tabs, { pages: 2 });
  if (tabs.skipped || (tabs.problems.length && tabs.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${tabs.skipped || tabs.problems.join('; ')}`);
    return;
  }
  assert.deepStrictEqual(tabs.problems, []);
});

// 8. Live genre.js test
test('Live genre.js: returns tags list from Radio Browser', () => {
  const genreRes = runScript('genre.js', {}, { pluginSlug: 'radio-browser' });
  if (genreRes.result.status !== 'ok' && genreRes.result.opts && genreRes.result.opts.kind === 'network') {
    console.log(`  SKIPPED: ${genreRes.result.message}`);
    return;
  }
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
  console.log(`  Genres returned: ${genreRes.result.data.length}`);
});

// 9. Live autocomplete.js test
test('Live autocomplete.js: returns station / tag suggestions', () => {
  const acRes = runScript('autocomplete.js', { query: 'jazz' }, { pluginSlug: 'radio-browser' });
  if (acRes.result.status !== 'ok' && acRes.result.opts && acRes.result.opts.kind === 'network') {
    console.log(`  SKIPPED: ${acRes.result.message}`);
    return;
  }
  assert.strictEqual(acRes.result.status, 'ok');
  assert.ok(Array.isArray(acRes.result.data));
  console.log(`  Suggestions: ${JSON.stringify(acRes.result.data.slice(0, 3))}`);
});

// 10. Live resolve.js test (UUID taken from the live directory so a removed station cannot fail it)
test('Live resolve.js: resolves station by UUID or stream URL', () => {
  const list = runScript('tab.js', { input: 'topvote', next: null }, { pluginSlug: 'radio-browser' });
  if (list.result.status !== 'ok' && list.result.opts && list.result.opts.kind === 'network') {
    console.log(`  SKIPPED: ${list.result.message}`);
    return;
  }
  assert.strictEqual(list.result.status, 'ok');
  assert.ok(list.result.data.items.length > 0, 'no live station to resolve');
  const uuid = list.result.data.items[0].id;
  const res = runScript('resolve.js', { id: uuid }, { pluginSlug: 'radio-browser' });
  if (res.result.status !== 'ok' && res.result.opts && res.result.opts.kind === 'network') {
    console.log(`  SKIPPED: ${res.result.message}`);
    return;
  }
  assert.strictEqual(res.result.status, 'ok');
  assert.strictEqual(res.result.data.kind, 'track');
  assert.ok(res.result.data.title);
  console.log(`  Resolved: ${res.result.data.title}`);
});

// Genre home is an array of {title, group, input, script} (shape A, no color) and one
// genre answer passes the app reader rules, paging included.
test('genre.js home is shape A and a genre answer passes the app reader rules', () => {
  const { validateGenreHome, validateGenreAnswer } = require('../../harness/validate_source_output');
  const home = validateGenreHome('radio-browser');
  if (home.skipped) {
    console.log(`  SKIPPED: ${home.skipped}`);
    return;
  }
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.genres.every((g) => g.group), 'every genre has a group');
  const ans = validateGenreAnswer('radio-browser', home.genres, { pages: 1 });
  if (ans.skipped || (ans.problems.length && ans.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${ans.skipped || ans.problems.join('; ')}`);
    return;
  }
  assert.deepStrictEqual(ans.problems, []);
});

test('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validateSearchFilters('radio-browser', 'jazz', { pages: 2 });
  if (res.skipped || (res.problems.length && res.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${res.skipped || res.problems.join('; ')}`);
    return;
  }
  assert.ok(res.filters.length > 0, 'expected search filters');
  assert.deepStrictEqual(res.problems, []);
});

console.log(`\nAll ${passedTests} Radio Browser tests passed successfully.`);
