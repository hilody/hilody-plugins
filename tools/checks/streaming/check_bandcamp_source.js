// Smoke test and offline unit test for Bandcamp source plugin: `node tools/checks/streaming/check_bandcamp_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');

// Each section kind maps to its declared filter.
{
  const assert = require('assert');
  const { runScript } = require('../../harness/script_runner');
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
  const shape = (data) => (data.sections || []).map((s) => [s.layout,
    [...new Set(s.items.map((c) => c.kind))].join('+'), s.items.length, s.more ?? null]);
  const chips = (data) => [...new Set(data.sections.map(s =>
    data.filters.find(f => f.kind === s.items[0].kind).input))];
  const hit = (type) => (i) => ({ type, id: i, name: `${type}${i}`, band_name: 'A', url: `https://a.bandcamp.com/${type}/${i}` });
  // The first page is all tracks: albums and artists sit further down, a fan last.
  const results = [...many(25, hit('t')), ...many(12, hit('a')), ...many(12, hit('b')), hit('f')(1)];
  const run = (input, list = results) => runScript('streaming/bandcamp-source', 'search.js', input, () => ({ json: { results: list } }));

  const all = run({ query: 'a' });
  assert.deepStrictEqual(shape(all.result.data), [['list', 'track', 20, null], ['list', 'album', 10, null], ['shelf', 'artist', 10, null]]);
  assert.deepStrictEqual(chips(all.result.data), all.result.data.filters.map((f) => f.input));
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { track: 'track', album: 'album', artist: 'artist' },
    (filter) => run({ query: 'a', filter }).result.data);
  assert.strictEqual(all.result.data.sections.filter(s => s.items[0].kind === 'track').flatMap(s => s.items).length, 20);
  assert.strictEqual(all.result.data.next, '20');
  assert.strictEqual(all.calls.length, 1);
  assert.deepStrictEqual(chips(run({ query: 'a' }, [hit('b')(1)]).result.data), ['artist']);

  // A chip and a later page: as before.
  const tracks = run({ query: 'a', filter: 'track' }).result.data;
  assert.strictEqual(tracks.sections, undefined);
  assert.deepStrictEqual([tracks.items.length, tracks.next], [20, '20']);
  for (const [filter, title] of [['album', 'Albums'], ['artist', 'Artists / Labels']]) {
    const data = run({ query: 'a', filter }).result.data;
    assert.deepStrictEqual(shape(data), [['list', filter, 12, null]]);
    assert.strictEqual(data.sections[0].title, title);
  }
  const second = run({ query: 'a', next: '20' }).result.data;
  assert.deepStrictEqual(second.sections.map((s) => [s.title, s.items.length, s.more]), [['Bandcamp Results', 20, undefined]]);
  // Scrolling through every page shows every card, one kind past 10 on the first page too.
  for (const list of [results, [...many(5, hit('t')), ...many(15, hit('a')), ...many(10, hit('b'))]]) {
    const first = run({ query: 'a' }, list).result.data;
    const seen = new Set(first.sections.flatMap((s) => s.items).map((c) => c.webUrl));
    for (let next = first.next; next;) {
      const page = run({ query: 'a', next }, list).result.data;
      page.sections[0].items.forEach((c) => seen.add(c.webUrl));
      next = page.next;
    }
    assert.deepStrictEqual(list.filter((r) => r.type !== 'f' && !seen.has(r.url)), []);
  }
  // The unfiltered page never reads what the old version remembered under its key.
  {
    const storage = { 'bc:search:a::0': JSON.stringify({ e: 4e12, v: { items: [] } }) };
    const got = runScript('streaming/bandcamp-source', 'search.js', { query: 'a' }, () => ({ json: { results } }), { storage });
    assert.ok(got.calls.length > 0);
    assert.ok(got.result.data.sections.length > 0);
  }
  // A chip with more than a page offers the next one, and that one starts from there.
  for (const filter of ['album', 'artist']) {
    const list = many(25, hit(filter === 'album' ? 'a' : 'b'));
    const page = run({ query: 'a', filter }, list).result.data;
    assert.deepStrictEqual([page.sections[0].items.length, page.next], [20, '20']);
    const after = run({ query: 'a', filter, next: page.next }, list).result.data;
    assert.deepStrictEqual([after.sections[0].items.length, after.sections[0].items[0].title, after.next], [5, `${list[20].type}21`, null]);
  }
  pass('search: one section per chip, chips and pages unchanged');
}

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/bandcamp-source/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://artist.bandcamp.com/track/song',
    'https://a-b.bandcamp.com/album/name?from=x',
    'http://artist.bandcamp.com/track/song#t1',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://bandcamp.com/discover',
    'https://bandcamp.com/search?q=a',
    'https://artist.bandcamp.com/',
    'https://artist.bandcamp.com/music',
    'https://artist.bandcamp.com/merch',
    'https://daily.bandcamp.com/album-of-the-day/x',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'bandcamp-source');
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
  assert.strictEqual(manifest.metadata.name, 'Bandcamp');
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
});

// 2. Unit tests for common helpers & tralbum extraction
test('common.js: URL normalization and data-tralbum regex parser', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // URL normalization
  assert.strictEqual(ctx.normalizeBandcampUrl('https://artist.bandcamp.comhttps://artist.bandcamp.com/album/xyz'), 'https://artist.bandcamp.com/album/xyz');
  assert.strictEqual(ctx.normalizeBandcampUrl('https://artist.bandcamp.com/track/song'), 'https://artist.bandcamp.com/track/song');

  // data-tralbum extraction
  const mockHtml = `<html><body><div id="tralbumArt" data-tralbum="{&quot;current&quot;:{&quot;title&quot;:&quot;Morning Coffee&quot;},&quot;artist&quot;:&quot;Various Artists&quot;,&quot;trackinfo&quot;:[{&quot;id&quot;:123,&quot;title&quot;:&quot;Track 1&quot;,&quot;file&quot;:{&quot;mp3-128&quot;:&quot;https://t4.bcbits.com/stream/abc?ts=1794933433&token=1794933433_xyz&quot;}}]}"></div></body></html>`;
  const parsed = ctx.extractTralbumFromHtml(mockHtml);
  assert.ok(parsed);
  assert.strictEqual(parsed.current.title, 'Morning Coffee');
  assert.strictEqual(parsed.artist, 'Various Artists');
  assert.strictEqual(parsed.trackinfo.length, 1);
  assert.strictEqual(parsed.trackinfo[0].file['mp3-128'], 'https://t4.bcbits.com/stream/abc?ts=1794933433&token=1794933433_xyz');
});

// 3. stream.js extraction & token timestamp
test('stream.js: audio stream extraction, referer and expire timestamp', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const mockHtml = `<div data-tralbum="{&quot;current&quot;:{&quot;title&quot;:&quot;Song 1&quot;},&quot;artist&quot;:&quot;Indie Band&quot;,&quot;trackinfo&quot;:[{&quot;id&quot;:999,&quot;title&quot;:&quot;Song 1&quot;,&quot;file&quot;:{&quot;mp3-128&quot;:&quot;https://t4.bcbits.com/stream/hash/mp3-128/999?ts=1794933433&token=1794933433_sig&quot;}}]}"></div>`;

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
        text: () => mockHtml
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const res = ctx.execute({ id: 'https://artist.bandcamp.com/track/song-1' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.url, 'https://t4.bcbits.com/stream/hash/mp3-128/999?ts=1794933433&token=1794933433_sig');
  assert.strictEqual(res.data.bitrate, 128000);
  assert.strictEqual(res.data.expiresAtMs, 1794933433 * 1000);
  assert.strictEqual(res.data.headers.Referer, 'https://artist.bandcamp.com/track/song-1');
});

// 4. search.js parser & filters
test('search.js: offline search parsing for Bandcamp autocomplete API', () => {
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
          results: [
            { type: 't', id: 101, name: 'Lofi Beat', band_name: 'Producer A', url: 'https://proda.bandcamp.com/track/lofi-beat', img: 'https://f4.bcbits.com/img/1.jpg' },
            { type: 'a', id: 202, name: 'Chill Tape', band_name: 'Producer B', url: 'https://prodb.bandcamp.com/album/chill-tape', img: 'https://f4.bcbits.com/img/2.jpg' }
          ]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  const res = ctx.execute({ query: 'chill' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.sections.flatMap(s => s.items).length, 2);
  assert.strictEqual(res.data.sections.flatMap(s => s.items)[0].kind, 'track');
  assert.strictEqual(res.data.sections.flatMap(s => s.items)[0].title, 'Lofi Beat');
  assert.strictEqual(res.data.sections.flatMap(s => s.items)[1].kind, 'album');

  // upgradeBandcampArtworkUrl (album/track adds a + _10, artist keeps no a + _10, png/jpg, non-matching, missing)
  assert.strictEqual(
    ctx.upgradeBandcampArtworkUrl('https://f4.bcbits.com/img/3774066618_3.jpg', 'album'),
    'https://f4.bcbits.com/img/a3774066618_10.jpg'
  );
  assert.strictEqual(
    ctx.upgradeBandcampArtworkUrl('https://f4.bcbits.com/img/a3774066618_16.png', 'track'),
    'https://f4.bcbits.com/img/a3774066618_10.png'
  );
  assert.strictEqual(
    ctx.upgradeBandcampArtworkUrl('https://f4.bcbits.com/img/0032977716_23.jpg', 'artist'),
    'https://f4.bcbits.com/img/0032977716_10.jpg'
  );
  assert.strictEqual(
    ctx.upgradeBandcampArtworkUrl('https://f4.bcbits.com/img/1.jpg', 'track'),
    'https://f4.bcbits.com/img/1.jpg'
  );
  assert.strictEqual(
    ctx.upgradeBandcampArtworkUrl('https://other.example.com/img/3774066618_3.jpg', 'album'),
    'https://other.example.com/img/3774066618_3.jpg'
  );
  assert.strictEqual(ctx.upgradeBandcampArtworkUrl('', 'album'), '');
  assert.strictEqual(ctx.upgradeBandcampArtworkUrl(null, 'artist'), '');
});

// 5. album.js and playlist.js parsing
test('album.js & playlist.js multi-track parsing from HTML', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const mockHtml = `<div data-tralbum="{&quot;current&quot;:{&quot;title&quot;:&quot;EP 2026&quot;},&quot;artist&quot;:&quot;Indie Star&quot;,&quot;art_id&quot;:5555,&quot;trackinfo&quot;:[{&quot;id&quot;:1,&quot;title&quot;:&quot;Intro&quot;,&quot;duration&quot;:120},{&quot;id&quot;:2,&quot;title&quot;:&quot;Outro&quot;,&quot;duration&quot;:180}]}"></div>`;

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
        text: () => mockHtml
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(albumCode, ctx);

  const res = ctx.execute({ id: 'https://star.bandcamp.com/album/ep-2026' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.info.title, 'EP 2026');
  assert.strictEqual(res.data.tracks.length, 2);
  assert.strictEqual(res.data.tracks[0].durationMs, 120000);
});

// 6. resolve.js URL routing
test('resolve.js: detects Bandcamp URL and resolves unified metadata', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const mockHtml = `<div data-tralbum="{&quot;current&quot;:{&quot;title&quot;:&quot;Solo Single&quot;},&quot;artist&quot;:&quot;Solo Artist&quot;,&quot;trackinfo&quot;:[{&quot;id&quot;:77,&quot;title&quot;:&quot;Solo Single&quot;,&quot;duration&quot;:205}]}"></div>`;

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
        text: () => mockHtml
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(resolveCode, ctx);

  const res = ctx.execute({ url: 'https://solo.bandcamp.com/track/solo-single' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.kind, 'track');
  assert.strictEqual(res.data.title, 'Solo Single');
  assert.strictEqual(res.data.durationMs, 205000);
});

test('autocomplete.js returns an array of strings, as the app reader requires', () => {
  const { runScript } = require('../../harness/source_harness');
  const run = (input, opts) => runScript('autocomplete.js', input, { pluginSlug: 'bandcamp-source', ...opts });
  const found = run({ query: 'lofi' }, {
    mockFetch: () => ({ status: 200, ok: true, json: () => ({ results: [{ name: 'Lofi Nights', band_name: 'Sleepy Band' }] }) }),
  });
  assert.ok(Array.isArray(found.result.data));
  assert.deepStrictEqual(Array.from(found.result.data), ['Lofi Nights', 'Sleepy Band']);
  const cached = run({ query: 'lofi' }, { initialCacheStorage: found.cacheStorage, mockFetch: () => { throw new Error('cached'); } });
  assert.deepStrictEqual(Array.from(cached.result.data), ['Lofi Nights', 'Sleepy Band']);
  const failed = run({ query: 'lofi' }, { mockFetch: () => ({ status: 500, ok: false }) });
  const short = run({ query: 'a' }, { mockFetch: () => { throw new Error('no fetch'); } });
  assert.ok(Array.isArray(failed.result.data) && failed.result.data.length === 0);
  assert.ok(Array.isArray(short.result.data) && short.result.data.length === 0);
});

// 8. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses each genre query', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['lofi', 'synthwave', 'game']);

  const results = [
    { type: 'a', name: 'Lofi Album', band_name: 'Chill Beats', url: 'chillbeats.bandcamp.com/album/lofi-album', img: 'https://f4.bcbits.com/img/a1.jpg', band_id: 11 },
    { type: 't', name: 'Lofi Loop', band_name: 'Chill Beats', url: 'chillbeats.bandcamp.com/track/lofi-loop', img: 'https://f4.bcbits.com/img/a2.jpg', band_id: 11 },
    { type: 'b', name: 'Artist Only', band_name: 'Chill Beats', url: 'chillbeats.bandcamp.com', band_id: 11 },
  ];
  const requests = [];
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      requests.push(url);
      return { status: 200, ok: true, json: () => ({ results }) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const lofi = tabCtx.execute({ input: 'lofi' });
  assert.strictEqual(lofi.status, 'ok');
  assert.strictEqual(lofi.data.items.length, 2, 'artist rows are dropped');
  assert.ok(requests[requests.length - 1].includes('q=lofi'));

  const sw = tabCtx.execute({ input: 'synthwave' });
  assert.strictEqual(sw.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('q=synthwave'));

  const gm = tabCtx.execute({ input: 'game' });
  assert.strictEqual(gm.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('q=game%20soundtrack'));

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 9. Live integration test for tab.js
liveTest('Bandcamp live tab.js lofi/synthwave/game', () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['lofi', 'synthwave', 'game']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'bandcamp-source' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
  }
});


// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('bandcamp-source');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    validated(validateTabs('bandcamp-source', home.tabs, { pages: 3 }), 'Tabs');
  });
});

// Genre home is an array of {title, group, input, script} (shape A, no color) and one
// genre answer passes the app reader rules, paging included.
test('genre.js returns a valid genre list', () => {
  const { validateGenreHome, validateGenreAnswer } = require('../../harness/validate_source_output');
  const home = validateGenreHome('bandcamp-source');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.genres.every((g) => g.group), 'every genre has a group');

  liveTest('Live: genre pages pass the app reader rules', () => {
    validated(validateGenreAnswer('bandcamp-source', home.genres, { pages: 1 }), 'GenreAnswer');
  });
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('bandcamp-source', 'ambient', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('lyrics.js offline: challenge page without track data -> invalidResponse, bogus album track -> unavailable', () => {
  const { runScript } = require('../../harness/source_harness');

  // Challenge / captcha page (HTTP 200 without data-tralbum or JSON-LD) -> invalidResponse, never null
  const challenge = runScript('lyrics.js', { id: 'c418.bandcamp.com/track/sweden' }, {
    pluginSlug: 'bandcamp-source',
    mockFetch: () => ({ status: 200, ok: true, text: () => '<html><body>challenge</body></html>' }),
  });
  assert.strictEqual(challenge.result.status, 'scriptError');
  assert.strictEqual(challenge.result.opts && challenge.result.opts.kind, 'invalidResponse');

  // Album page with a made-up #trackId -> unavailable
  const bogusTrack = runScript('lyrics.js', { id: 'carseatheadrest.bandcamp.com/album/twin-fantasy#9999999999' }, {
    pluginSlug: 'bandcamp-source',
    mockFetch: () => ({
      status: 200,
      ok: true,
      text: () => '<script data-tralbum="{&quot;trackinfo&quot;:[{&quot;id&quot;:1661928256,&quot;title&quot;:&quot;My Boy&quot;}]}"></script>',
    }),
  });
  assert.strictEqual(bogusTrack.result.status, 'scriptError');
  assert.strictEqual(bogusTrack.result.opts && bogusTrack.result.opts.kind, 'unavailable');
});

test('lyrics.js rejects a bare string instead of an object', () => {
  const { runScript } = require('../../harness/source_harness');
  const bad = runScript('lyrics.js', 'carseatheadrest.bandcamp.com/track/my-boy-twin-fantasy', { pluginSlug: 'bandcamp-source' });
  assert.strictEqual(bad.result.status, 'scriptError');
});

liveTest('lyrics.js live: Track page with lyrics (My Boy - Car Seat Headrest)', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const track = validated(validateLyrics('bandcamp-source', 'carseatheadrest.bandcamp.com/track/my-boy-twin-fantasy'), 'Lyrics');
  assert.strictEqual(track.shape.kind, 'txt');
});

liveTest('lyrics.js live: Album track with lyrics via JSON-LD', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const albumTrack = validated(validateLyrics('bandcamp-source', 'carseatheadrest.bandcamp.com/album/twin-fantasy#1661928256'), 'Lyrics');
  assert.strictEqual(albumTrack.shape.kind, 'txt');
});

liveTest('lyrics.js live: Real track without lyrics (C418 - Sweden) — verify it resolves via stream', () => {
  const { runScript } = require('../../harness/source_harness');
  const { validateLyrics } = require('../../harness/validate_source_output');
  const exists = runLive(runScript, 'stream.js', { id: 'c418.bandcamp.com/track/sweden' }, { pluginSlug: 'bandcamp-source', deadlineSec: 20 });
  assert.strictEqual(exists.result.status, 'ok', 'no-lyrics track c418.bandcamp.com/track/sweden must exist');
  const none = validated(validateLyrics('bandcamp-source', 'c418.bandcamp.com/track/sweden'), 'Lyrics');
  assert.strictEqual(none.data, null);
});

liveTest('lyrics.js live: Made-up track URL -> error (HTTP 404), never null', () => {
  const { runScript } = require('../../harness/source_harness');
  const bogus = runLive(runScript, 'lyrics.js', { id: 'https://c418.bandcamp.com/track/does-not-exist-zzzz999' }, { pluginSlug: 'bandcamp-source', deadlineSec: 20 });
  assert.strictEqual(bogus.result.status, 'scriptError', 'made-up Bandcamp track URL must return error');
});

test('artist lookup posts the requested band number', () => {
  const { runScript } = require('../../harness/script_runner');
  const { calls } = runScript('streaming/bandcamp-source', 'artist.js', { id: '42' },
    () => ({ json: { name: 'River', results: [] } }));
  assert.strictEqual(calls[0].options.method, 'POST');
  assert.deepStrictEqual(JSON.parse(calls[0].options.body), { band_id: 42 });
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/bandcamp-source', 'search.js', { query: 'zzqx' },
    () => ({ json: { results: [] } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a song without lyrics returns null', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/bandcamp-source', 'lyrics.js', { id: 'star.bandcamp.com/track/intro' },
    () => ({ text: '<div data-tralbum="{&quot;current&quot;:{&quot;title&quot;:&quot;Intro&quot;}}"></div>' }));
  assert.deepStrictEqual(result, { ok: true, data: null });
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/bandcamp-source/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/bandcamp-source', 'stream.js',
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

summary(passed => `\nAll ${passed} unit tests passed for Bandcamp!`);
