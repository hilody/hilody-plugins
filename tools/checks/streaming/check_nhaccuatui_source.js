// Smoke test and offline unit test for NhacCuaTui source plugin: `node tools/checks/streaming/check_nhaccuatui_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');

function assertStreamQuality(plugin, { id, oldKey, high, low, answer }) {
  const { runScript } = require('../../harness/script_runner');
  const initial = { [oldKey]: JSON.stringify({ e: 4e12, v: { url: 'https://old', bitrate: 1, expiresAtMs: 4e12 } }) };
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(initial);
  const play = ([quality, bitrate], resolves) => {
    const got = runScript(`streaming/${plugin}`, 'stream.js', { id }, answer, { config: { quality }, globals: { cacheStorage } });
    assert.strictEqual(got.result.data.bitrate, bitrate, `${plugin}: bitrate at ${quality}`);
    assert.strictEqual(got.calls.length > 0, resolves, `${plugin}: ${got.calls.length} requests at ${quality}`);
  };
  play(high, true);
  assert.strictEqual(cacheStorage.getItem(oldKey), null, `${plugin}: the old entry is removed`);
  play(high, false);
  play(low, true);
  play(low, false);
  play(high, false);
  console.log(`✓ ${plugin}: a stream link is kept per quality`);
}

// stream.js keeps a link per quality.
assertStreamQuality('nhaccuatui-source', {
  id: 'CTCrPh2Yblky',
  oldKey: 'nct:st:CTCrPh2Yblky',
  high: ['320 kbps', 320000],
  low: ['128 kbps', 128000],
  answer: () => ({ json: { code: 0, data: { key: 'CTCrPh2Yblky',
    streamURL: ['128', '320'].map((type) => ({ type, stream: `https://stream.nct.vn/${type}.mp3?e=4000000000` })) } } }),
});
pass(); // assertStreamQuality prints its own check mark.

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'nhaccuatui-source');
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

// Each search filter declares the card its run returns.
{
  const { runScript } = require('../../harness/script_runner');
  const card = [{ key: 'k1', name: 'N' }];
  const answer = () => ({ json: { code: 0, data: { songs: card, playlists: card, artists: card } } });
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { songs: 'track', playlists: 'playlist', artists: 'artist' },
    (filter) => runScript('streaming/nhaccuatui-source', 'search.js', { query: 'a', filter }, answer).result.data);
  pass('each search filter declares the card it returns');
}

test('a failed fresh request evicts the stale link for that quality', () => {
  const { runScript } = require('../../harness/script_runner');
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const id = 'CTCrPh2Yblky';
  for (const failure of [() => ({ status: 503 }), () => { throw new Error('offline'); }]) {
    const play = (fresh, answer) => runScript('streaming/nhaccuatui-source', 'stream.js',
      { id, fresh }, answer, { globals: { cacheStorage } });
    const link = (name) => () => ({ json: { code: 0, data: {
      streamURL: [{ type: '320', stream: 'https://stream.nct.vn/' + name }],
    } } });
    assert.ok(play(true, link('old')).result.ok);
    assert.strictEqual(play(false, link('unused')).calls.length, 0);
    assert.strictEqual(play(true, failure).result.kind, 'network');
    assert.strictEqual(play(false, link('new')).result.data.url, 'https://stream.nct.vn/new');
  }
});

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'NhacCuaTui');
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
  assert.ok(manifest.config && manifest.config.quality);
});

// 2. Unit tests for common helpers & key extraction
test('common.js: extractNctKey and card parsers', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Key extraction
  assert.strictEqual(ctx.extractNctKey('CTCrPh2Yblky'), 'CTCrPh2Yblky');
  assert.strictEqual(ctx.extractNctKey('https://www.nhaccuatui.com/bai-hat/waiting-for-love-avicii.CTCrPh2Yblky.html'), 'CTCrPh2Yblky');
  assert.strictEqual(ctx.extractNctKey('https://www.nhaccuatui.com/song/CTCrPh2Yblky'), 'CTCrPh2Yblky');
  assert.strictEqual(ctx.extractNctKey('https://www.nhaccuatui.com/playlist/top-100-pop.1704876910JwGr.html'), '1704876910JwGr');
  assert.strictEqual(ctx.extractNctKey('https://www.nhaccuatui.com/playlist/1704876910JwGr'), '1704876910JwGr');
  assert.strictEqual(ctx.extractNctKey('https://www.nhaccuatui.com/artist/432378'), '432378');
  assert.strictEqual(ctx.extractNctKey('invalid_short'), '');

  // Card parser: track
  const track = ctx.parseTrackCard({
    key: 'CTCrPh2Yblky',
    name: 'Waiting For Love',
    artistName: 'Avicii',
    duration: 230,
    image: 'https://image-cdn.nct.vn/song/test.jpg'
  });
  assert.strictEqual(track.kind, 'track');
  assert.strictEqual(track.id, 'CTCrPh2Yblky');
  assert.strictEqual(track.title, 'Waiting For Love');
  assert.strictEqual(track.artist, 'Avicii');
  assert.strictEqual(track.durationMs, 230000);
  assert.strictEqual(track.artworkUrl, 'https://image-cdn.nct.vn/song/test.jpg');

  // Card parser: playlist
  const pl = ctx.parsePlaylistCard({
    key: '1704876910JwGr',
    name: 'Top 100',
    totalSongs: 100,
    artistName: 'NCT'
  });
  assert.strictEqual(pl.kind, 'playlist');
  assert.strictEqual(pl.id, '1704876910JwGr');
  assert.strictEqual(pl.title, 'Top 100');

  // upgradeArtworkUrl (_300 -> _720 on image-cdn.nct.vn, jpg/png, no-suffix & non-matching unchanged, missing)
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://image-cdn.nct.vn/song/2026/12/03/a_300.jpg'),
    'https://image-cdn.nct.vn/song/2026/12/03/a_720.jpg'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://image-cdn.nct.vn/singer/avatar/2026/a_300.png'),
    'https://image-cdn.nct.vn/singer/avatar/2026/a_720.png'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://image-cdn.nct.vn/song/test.jpg'),
    'https://image-cdn.nct.vn/song/test.jpg'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://other.example.com/img_300.jpg'),
    'https://other.example.com/img_300.jpg'
  );
  assert.strictEqual(ctx.upgradeArtworkUrl(''), '');
  assert.strictEqual(ctx.upgradeArtworkUrl(null), '');
});

// 3. stream.js quality selection and expiration parsing
test('stream.js: audio stream extraction, quality selector, and expire timestamp', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const mockSongData = {
    key: 'CTCrPh2Yblky',
    name: 'Waiting For Love',
    streamURL: [
      {
        download: 'https://stream.nct.vn/audio_128.mp3?e=1795444260',
        stream: 'https://stream.nct.vn/audio_128.mp3?e=1795444260',
        type: '128',
        onlyVIP: false
      },
      {
        download: 'https://stream.nct.vn/audio_320.mp3?e=1795444260',
        stream: 'https://stream.nct.vn/audio_320.mp3?e=1795444260',
        type: '320',
        onlyVIP: false
      }
    ]
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
    localConfig: { getItem: () => '320 kbps' },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('/song/detail/CTCrPh2Yblky')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({ code: 0, data: mockSongData })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // Preferred 320 kbps
  const res320 = ctx.execute({ id: 'CTCrPh2Yblky' });
  assert.strictEqual(res320.status, 'ok');
  assert.strictEqual(res320.data.bitrate, 320000);
  assert.strictEqual(res320.data.url, 'https://stream.nct.vn/audio_320.mp3?e=1795444260');
  assert.strictEqual(res320.data.expiresAtMs, 1795444260 * 1000);

  // Preferred 128 kbps
  sandbox.localConfig.getItem = () => '128 kbps';
  const res128 = ctx.execute({ id: 'CTCrPh2Yblky', fresh: true });
  assert.strictEqual(res128.status, 'ok');
  assert.strictEqual(res128.data.bitrate, 128000);
  assert.strictEqual(res128.data.url, 'https://stream.nct.vn/audio_128.mp3?e=1795444260');
});

// 4. search.js parser & unified multi-section results
test('search.js: offline search parsing for all categories and filters', () => {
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
      if (url.includes('/search/all')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            code: 0,
            data: {
              songs: [{ key: 'song1', name: 'Song 1', artistName: 'Artist 1', duration: 180 }],
              playlists: [{ key: 'pl1', name: 'Playlist 1', totalSongs: 10, artistName: 'Artist 1' }],
              artists: [{ key: 'art1', name: 'Artist 1', national: 'Vietnam' }]
            }
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  const res = ctx.execute({ query: 'Artist 1' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.sections.length, 3);
  assert.strictEqual(res.data.sections[0].title, 'Bài hát');
  assert.strictEqual(res.data.sections[1].title, 'Danh sách phát');
  assert.strictEqual(res.data.sections[2].title, 'Nghệ sĩ');
  assert.strictEqual(res.data.sections.flatMap(s => s.items).length, 3);
});

// 5. playlist.js & album.js verification
test('playlist.js and album.js parsing', () => {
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
      if (url.includes('/playlist/detail/1704876910JwGr')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            code: 0,
            data: {
              key: '1704876910JwGr',
              name: 'Top 100 Pop',
              artistName: 'Various Artists',
              listSong: [
                { key: 's1', name: 'Track 1', artistName: 'Singer 1', duration: 200 }
              ]
            }
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Test playlist.js
  vm.runInContext(playlistCode, ctx);
  const pRes = ctx.execute({ id: '1704876910JwGr' });
  assert.strictEqual(pRes.status, 'ok');
  assert.strictEqual(pRes.data.info.title, 'Top 100 Pop');
  assert.strictEqual(pRes.data.tracks.length, 1);

  // Test album.js
  vm.runInContext(albumCode, ctx);
  const aRes = ctx.execute({ id: '1704876910JwGr' });
  assert.strictEqual(aRes.status, 'ok');
  assert.strictEqual(aRes.data.info.title, 'Top 100 Pop');
  assert.strictEqual(aRes.data.tracks.length, 1);
});

// 6. related.js
test('related.js parsing', () => {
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
      if (url.includes('/song/similar/CTCrPh2Yblky')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            code: 0,
            data: {
              list: [{ key: 'sim1', name: 'Similar Track', artistName: 'Avicii', duration: 190 }]
            }
          })
        };
      }
      if (url.includes('/app/playlist/top-100')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            code: 0,
            data: [
              {
                area: 'US-UK',
                data: [{ key: 'top1', name: 'Top 100 US-UK', artistName: 'Various Artists' }]
              }
            ]
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Related
  vm.runInContext(relatedCode, ctx);
  const relRes = ctx.execute({ id: 'CTCrPh2Yblky' });
  assert.strictEqual(relRes.status, 'ok');
  assert.strictEqual(relRes.data.items.length, 1);
  assert.strictEqual(relRes.data.items[0].title, 'Similar Track');

});

// 6b. home.js tabs & tab.js areas
test('home.js returns tabs with no fetch and tab.js reads each Top 100 area from one cached response', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['discover', 'area:Vietnam', 'area:US-UK', 'area:Asia']);

  // Every area has several entries, except "Lo-fi" (one), which has no tab of
  // its own and rides in "Khám phá".
  const many = (prefix, n) => Array.from({ length: n }, (_, i) => ({ key: `${prefix}${i}`, name: `Top 100 ${prefix} ${i}`, subName: 'Artist' }));
  const top100 = {
    code: 0,
    data: [
      { area: 'US-UK', data: many('usuk', 6) },
      { area: 'Vietnam', data: many('vn', 6) },
      { area: 'Asia', data: many('asia', 3) },
      { area: 'Lo-fi', data: many('lofi', 1) },
    ],
  };
  let top100Calls = 0;
  const store = {};
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('/app/playlist/top-100')) {
        top100Calls++;
        return { status: 200, ok: true, header: () => null, json: () => top100 };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const dis = tabCtx.execute({ input: 'discover' });
  assert.strictEqual(dis.status, 'ok');
  // Only the areas with enough entries: US-UK, Vietnam and Asia (3 < 5 for
  // Asia here, so Asia is left out too).
  assert.strictEqual(dis.data.sections.length, 2);
  assert.ok(dis.data.sections[0].title.includes('US-UK'));

  const vn = tabCtx.execute({ input: 'area:Vietnam' });
  assert.strictEqual(vn.status, 'ok');
  assert.ok(Array.isArray(vn.data.items));
  assert.strictEqual(vn.data.items[0].id, 'vn0');

  const us = tabCtx.execute({ input: 'area:US-UK' });
  assert.strictEqual(us.status, 'ok');
  // Three tabs, one top-100 request (the shared cache).
  assert.strictEqual(top100Calls, 1);

  const missing = tabCtx.execute({ input: 'area:Lo-fi' });
  assert.strictEqual(missing.status, 'ok');
  assert.strictEqual(missing.data.items.length, 1);

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 6c. Live integration test for tab.js
test('cards carry one artists entry per person, each with its own key', () => {
  const ctx = vm.createContext({ localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const both = [{ name: 'Văn Mai Hương', key: '43190' }, { name: 'GREY D', key: '154648' }];
  const two = plain(ctx.parseTrackCard({ key: 'k', name: 'T', artistName: 'Văn Mai Hương, GREY D', artist: both, artistId: 43190 }));
  assert.strictEqual(two.artist, 'Văn Mai Hương, GREY D');
  assert.deepStrictEqual(two.artists, [{ id: '43190', title: 'Văn Mai Hương' }, { id: '154648', title: 'GREY D' }]);
  const list = plain(ctx.parsePlaylistCard({ key: 'p', name: 'P', artistName: 'Văn Mai Hương, Mr.A', listArtist: [both[0]] }));
  assert.strictEqual(list.artist, 'Văn Mai Hương, Mr.A');
  assert.deepStrictEqual(list.artists, [{ id: '43190', title: 'Văn Mai Hương' }]);
  const one = plain(ctx.parseTrackCard({ key: 'k', name: 'T', artistName: 'GREY D', artistId: 154648 }));
  assert.deepStrictEqual(one.artists, [{ id: '154648', title: 'GREY D' }]);
  const unknown = plain(ctx.parsePlaylistCard({ key: 'p', name: 'P', artistName: 'A, B', listArtist: [], artistId: 1 }));
  assert.deepStrictEqual(unknown.artists, [{ title: 'A, B' }]);
});

test('artist names match whole entries of the line, not parts of another name', () => {
  const ctx = vm.createContext({ localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const names = (line, ...list) => ctx.nctArtists(line, list.map((name) => ({ name }))).map((a) => a.title).join('|');
  assert.strictEqual(names('Hương Giang, Giang', 'Hương Giang', 'Giang'), 'Hương Giang|Giang');
  assert.strictEqual(names('Mr.A, Mr', 'Mr.A', 'Mr'), 'Mr.A|Mr');
  assert.strictEqual(names('Tuấn Anh, B', 'Anh', 'B'), 'B');
});

test('search.js and tab.js do not serve cards cached under the old keys', () => {
  const { runScript } = require('../../harness/source_harness');
  const stale = JSON.stringify({ v: { stale: true }, e: Date.now() + 600000 });
  const old = ['nct:s:q:x:f:', 'nct:tab:discover'];
  const storage = { getItem: (k) => (old.includes(k) ? stale : null), setItem: () => {}, removeItem: () => {} };
  for (const [script, input] of [['search.js', { query: 'x' }], ['tab.js', { input: 'discover' }]]) {
    const ctx = vm.createContext({
      load: () => {},
      cacheStorage: storage,
      localConfig: { getItem: () => null },
      Response: { success: (data) => data, error: (message) => ({ message }) },
      fetch: () => ({ status: 500, ok: false, header: () => null, json: () => ({}), text: () => '' }),
    });
    vm.runInContext(commonCode, ctx);
    vm.runInContext(script === 'search.js' ? searchCode : tabCode, ctx);
    assert.ok(!(ctx.execute(input) || {}).stale, script);
  }
});

liveTest('NhacCuaTui live tab.js discover and each area tab', () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['discover', 'area:Vietnam', 'area:US-UK', 'area:Asia']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'nhaccuatui-source' });
    if (res.result.status !== 'ok') {
      throw new Error(`tab ${which} failed: ${res.result.message}`);
    }
    if (which === 'discover') {
      assert.ok(Array.isArray(res.result.data.sections) && res.result.data.sections.length > 0, `tab ${which} empty`);
    } else {
      assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
    }
  }
});

// 6d. Offline artist.js shelf `more` + tab.js artist-albums paging
test('artist.js attaches shelf more and tab.js pages artist-albums', () => {
  const { checkPage, validateHome } = require('../../harness/validate_source_output');
  const homeReport = validateHome('nhaccuatui-source');
  if (process.env.LIVE === '1') validated(homeReport, 'Home');
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };
  const page1Albums = Array.from({ length: 20 }, (_, i) => ({ key: `alb1_${i}`, name: `Album 1-${i}`, artistName: 'Sơn Tùng M-TP' }));
  const page2Albums = Array.from({ length: 4 }, (_, i) => ({ key: `alb2_${i}`, name: `Album 2-${i}`, artistName: 'Sơn Tùng M-TP' }));

  const makeCtx = (code) => {
    const ctx = vm.createContext({
      Response: mockResponse,
      load: () => {},
      localConfig: { getItem: () => null },
      cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      fetch: (url, opts) => {
        const q = (opts && opts.queries) || {};
        if (url.includes('/search/artist/song/63207')) {
          return { status: 200, ok: true, header: () => null, json: () => ({ code: 0, data: [{ key: 's1', name: 'Song 1', artistName: 'Sơn Tùng M-TP', duration: 210 }] }) };
        }
        if (url.includes('/search/artist/album/63207')) {
          const idx = Number(q.pageindex || 1);
          const list = idx === 1 ? page1Albums : page2Albums;
          return { status: 200, ok: true, header: () => null, json: () => ({ code: 0, data: list }) };
        }
        return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
      },
    });
    vm.runInContext(commonCode, ctx);
    vm.runInContext(code, ctx);
    return ctx;
  };

  const artCtx = makeCtx(artistCode);
  const artRes = artCtx.execute({ id: '63207' });
  assert.strictEqual(artRes.status, 'ok');
  const shelf = artRes.data.sections.find((s) => s.layout === 'shelf');
  assert.ok(shelf && shelf.more, 'artist album shelf should have more');
  assert.strictEqual(shelf.more.script, 'tab.js');
  assert.strictEqual(shelf.more.input, 'artist-albums:63207');

  const tabCtx = makeCtx(tabCode);
  const problems = [];
  const p1 = tabCtx.execute({ input: shelf.more.input });
  assert.strictEqual(p1.status, 'ok');
  const ids1 = checkPage(p1.data, null, 'nct artist-albums p1', problems);
  assert.strictEqual(ids1.length, 20);
  assert.strictEqual(p1.data.next, '2');

  const p2 = tabCtx.execute({ input: shelf.more.input, next: p1.data.next });
  assert.strictEqual(p2.status, 'ok');
  const ids2 = checkPage(p2.data, p1.data.next, 'nct artist-albums p2', problems);
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(ids2.length, 4);
  assert.ok(ids2.every((id) => !ids1.includes(id)));
  assert.strictEqual(p2.data.next, null);
});

test('artist.js takes the name and picture from the artist, not from the songs', () => {
  const run = (id, songs, detail) => {
    const answer = (body) => ({ status: 200, header: () => null, json: () => body });
    const ctx = {
      cacheStorage: require("../../../skills/hilody-plugin/scripts/run").createCacheStorage(),
      Response: { success: (data) => ({ data }), error: (msg, opts) => ({ error: { msg, ...opts } }) },
      fetch: (url) => {
        if (url.includes('/artist/song/')) return answer(songs.length ? { code: 0, data: songs } : { code: 224 });
        if (url.includes('/artist/album/')) return answer({ code: 0, data: [] });
        return detail ? answer({ code: 0, data: detail }) : { status: 500, header: () => null };
      }
    };
    vm.createContext(ctx);
    ctx.load = () => vm.runInContext(commonCode, ctx);
    vm.runInContext(artistCode, ctx);
    return ctx.execute({ id });
  };
  const song = { key: 's', name: 'S', artistName: 'A, B', artist: [{ key: '1', name: 'A' }, { key: '2', name: 'B' }], image: 'https://x/song.jpg' };
  const empty = run('17108', [], { key: '17108', name: 'Sơn Tùng', image: 'https://x/a.jpg' }).data;
  assert.strictEqual(empty.info.title, 'Sơn Tùng');
  assert.strictEqual(empty.info.artworkUrl, 'https://x/a.jpg');
  assert.strictEqual(run('2', [song], { key: '2', name: 'B', image: 'https://x/b.jpg' }).data.info.artworkUrl, 'https://x/b.jpg');
  const fallback = run('2', [song], null).data.info;
  assert.deepStrictEqual([fallback.title, fallback.artworkUrl], ['B', 'https://x/song.jpg']);
  assert.strictEqual(run('9', [], { key: '9', image: '' }).error.kind, 'unavailable');
  assert.strictEqual(run('9', [], null).error.kind, 'network');
});

// 6e. The app's own reader rules for home.js, every tab, and artist shelf more.
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs, validateDetail } = require('../../harness/validate_source_output');
  const home = validateHome('nhaccuatui-source');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js and artist.js shelf more pass the app reader rules', () => {
    validated(validateTabs('nhaccuatui-source', home.tabs, { pages: 2, morePages: 2 }), 'Tabs');

    const artist = validated(validateDetail('nhaccuatui-source', '63207', { script: 'artist.js', pages: 2 }), 'Detail');
    for (const line of artist.summary) console.log(`  artist ${line}`);
  });
});

// 7. resolve.js URL parser
test('resolve.js parses NhacCuaTui URLs', () => {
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
      if (url.includes('/song/detail/CTCrPh2Yblky')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            code: 0,
            data: { key: 'CTCrPh2Yblky', name: 'Waiting For Love', artistName: 'Avicii' }
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({ code: 224 }) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(resolveCode, ctx);

  const res = ctx.execute({ url: 'https://www.nhaccuatui.com/bai-hat/waiting-for-love-avicii.CTCrPh2Yblky.html' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.id, 'CTCrPh2Yblky');
  assert.strictEqual(res.data.title, 'Waiting For Love');

  for (const url of ['/artist/432378', '/artist/432378/', '/artist/432378?x=1', '/artist/song-MONO/432378']) {
    const artist = ctx.execute({ url: `https://www.nhaccuatui.com${url}` });
    assert.strictEqual(artist.data.kind, 'artist', url);
    assert.strictEqual(artist.data.id, '432378', url);
  }
});

test('regexp takes only the links resolve.js can open', () => {
  const pattern = new RegExp(manifest.metadata.regexp);
  const opens = [
    'https://www.nhaccuatui.com/song/CTCrPh2Yblky',
    'https://www.nhaccuatui.com/song/CTCrPh2Yblky?source=app',
    'https://m.nhaccuatui.com/song/CTCrPh2Yblky',
    'http://nhaccuatui.com/bai-hat/waiting-for-love-avicii.CTCrPh2Yblky.html',
    'https://www.nhaccuatui.com/playlist/1704876910JwGr',
    'https://www.nhaccuatui.com/playlist/top-100-pop.1704876910JwGr.html?st=1',
    'https://www.nhaccuatui.com/artist/432378',
    'https://www.nhaccuatui.com/artist/song-MONO/432378',
    'https://www.nhaccuatui.com/nghe-si-son-tung-mtp.abc123.html',
  ];
  for (const url of opens) assert.ok(pattern.test(url), `should match ${url}`);
  const others = [
    manifest.metadata.webPage,
    'https://www.nhaccuatui.com/song/',
    'https://www.nhaccuatui.com/bang-xep-hang',
    'https://www.nhaccuatui.com/chart/nct-top-20',
    'https://www.nhaccuatui.com/search?q=/song/CTCrPh2Yblky',
    'https://example.com/song/CTCrPh2Yblky',
    'https://nhaccuatui.com.example.com/song/CTCrPh2Yblky',
  ];
  for (const url of others) assert.ok(!pattern.test(url), `should not match ${url}`);
});

test('autocomplete.js returns names, nothing for no match, and an error when the site fails', () => {
  const run = (response) => {
    const ctx = vm.createContext({
      Response: {
        success: (d) => ({ status: 'ok', data: d }),
        error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
      },
      load: () => {},
      cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      fetch: () => ({ header: () => null, ...response }),
    });
    vm.runInContext(commonCode, ctx);
    vm.runInContext(autocompleteCode, ctx);
    return ctx.execute({ query: 'love' });
  };
  const found = run({ status: 200, json: () => ({ code: 0, data: { songs: [{ name: 'Love', artistName: 'Avicii' }] } }) });
  assert.deepStrictEqual(Array.from(found.data), ['Love', 'Avicii']);
  const none = run({ status: 200, json: () => ({ code: 224 }) });
  assert.strictEqual(none.status, 'ok');
  assert.strictEqual(none.data.length, 0);
  const down = run({ status: 500 });
  assert.strictEqual(down.status, 'scriptError');
  assert.strictEqual(down.opts.kind, 'network');
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('nhaccuatui-source', 'sơn tùng', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('lyrics.js rejects a bare string instead of an object', () => {
  const { runScript } = require('../../harness/source_harness');
  const bad = runScript('lyrics.js', 'kM9SkAzMbTKV', { pluginSlug: 'nhaccuatui-source' });
  assert.strictEqual(bad.result.status, 'scriptError');
});

liveTest('lyrics.js live: Track with synced LRC lyrics (Lạc Trôi - Sơn Tùng M-TP)', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const synced = validated(validateLyrics('nhaccuatui-source', 'kM9SkAzMbTKV'), 'Lyrics');
  assert.strictEqual(synced.shape.kind, 'lrc');
});

liveTest('lyrics.js live: Real track without lyrics (Someday My Prince Will Come) — verify it resolves via stream', () => {
  const { runScript } = require('../../harness/source_harness');
  const { validateLyrics } = require('../../harness/validate_source_output');
  const exists = runLive(runScript, 'stream.js', { id: 'A9lQOIqv7ccP' }, { pluginSlug: 'nhaccuatui-source', deadlineSec: 20 });
  // Blocked in some countries; the site says so only for a track it has.
  const blocked = /not available in your country/i.test(exists.result.message || '');
  assert.ok(exists.result.status === 'ok' || blocked, 'no-lyrics track id A9lQOIqv7ccP must exist');
  const none = validated(validateLyrics('nhaccuatui-source', 'A9lQOIqv7ccP'), 'Lyrics');
  assert.strictEqual(none.data, null);
});

liveTest('lyrics.js live: Made-up songKey — NCT lyric endpoint returns code 224 identically to no-lyrics -> null', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const bogus = validated(validateLyrics('nhaccuatui-source', 'ZZZZZZZZZZ'), 'Lyrics');
  assert.strictEqual(bogus.data, null);
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/nhaccuatui-source', 'search.js', { query: 'zzqx' },
    () => ({ json: { code: 0, data: { songs: [], playlists: [], artists: [] } } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a song without lyrics returns null', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/nhaccuatui-source', 'lyrics.js', { id: 'CTCrPh2Yblky' },
    () => ({ json: { code: 224 } }));
  assert.deepStrictEqual(result, { ok: true, data: null });
});

summary(passed => `\nAll ${passed} tests passed successfully.`);
