#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');

const PLUGIN_DIR = path.resolve(__dirname, '../../../src/streaming/subsonic');
const manifestPath = path.join(PLUGIN_DIR, 'plugin.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const commonCode = fs.readFileSync(path.join(PLUGIN_DIR, 'src/common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(PLUGIN_DIR, 'src/search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(PLUGIN_DIR, 'src/stream.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(PLUGIN_DIR, 'src/home.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(PLUGIN_DIR, 'src/tab.js'), 'utf8');

let passedTests = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`✓ ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`✗ ${name}:`, err);
    throw err;
  }
}

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.type, 'streaming');
  assert.strictEqual(manifest.metadata.name, 'Subsonic / Navidrome');
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.stream, 'stream.js');
  assert.ok(manifest.config.serverUrl);
  assert.ok(manifest.config.username);
  assert.ok(manifest.config.password);
  assert.ok(manifest.config.maxBitRate);
});

// 2. common.js: ID extraction and auth token generation
test('common.js: ID extraction and auth token generation', () => {
  const crypto = require('crypto');
  const sandbox = {
    load: (f) => {
      if (f === 'crypto.js') {
        sandbox.CryptoJS = {
          MD5: (s) => ({ toString: () => crypto.createHash('md5').update(String(s)).digest('hex') }),
        };
      }
    },
    localConfig: {
      getItem: (k) => {
        if (k === 'serverUrl') return 'https://music.example.com';
        if (k === 'username') return 'alice';
        if (k === 'password') return 'secret123';
        return null;
      },
    },
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // ID extraction
  assert.strictEqual(ctx.extractSongId('2ASymUTMYY5377TW2J6oZW'), '2ASymUTMYY5377TW2J6oZW');
  assert.strictEqual(ctx.extractSongId('subsonic://song/song_12345'), 'song_12345');
  assert.strictEqual(ctx.extractSongId('https://music.example.com/rest/stream.view?id=track_99&u=demo'), 'track_99');
  assert.strictEqual(ctx.extractSongId(''), '');

  // Auth params & MD5 salt token
  const auth = ctx.getAuthParams();
  assert.strictEqual(auth.u, 'alice');
  assert.strictEqual(auth.v, '1.16.1');
  assert.strictEqual(auth.c, 'Hilody');
  assert.strictEqual(auth.f, 'json');
  assert.ok(auth.s.length >= 6);
  // Verify token matches md5(password + salt)
  const expectedToken = crypto.createHash('md5').update('secret123' + auth.s).digest('hex');
  assert.strictEqual(auth.t, expectedToken);
});

// 3. search.js: query handling, direct link, and pagination
test('search.js: offline search parsing, direct song resolve, and pagination', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        sandbox.CryptoJS = {
          MD5: (s) => ({ toString: () => crypto.createHash('md5').update(String(s)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: (url) => {
      if (url.includes('getSong.view')) {
        if (url.includes('id=S_DIRECT_01')) {
          return {
            status: 200,
            ok: true,
            text: () => JSON.stringify({
              'subsonic-response': {
                status: 'ok',
                version: '1.16.1',
                song: {
                  id: 'S_DIRECT_01',
                  title: 'Starlight',
                  artist: 'Muse',
                  duration: 240,
                  coverArt: 'cover_01',
                },
              },
            }),
          };
        }
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            'subsonic-response': {
              status: 'failed',
              error: { code: 70, message: 'Song not found' },
            },
          }),
        };
      }
      if (url.includes('search3.view')) {
        const dummySongs = [];
        for (let i = 0; i < 20; i++) {
          dummySongs.push({
            id: `song_${i}`,
            title: `Track ${i}`,
            artist: `Artist ${i}`,
            duration: 180 + i,
            coverArt: `cover_${i}`,
          });
        }
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            'subsonic-response': {
              status: 'ok',
              version: '1.16.1',
              searchResult3: { song: dummySongs },
            },
          }),
        };
      }
      return { status: 404, ok: false, text: () => '' };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  // 3a. Direct ID resolve
  const directRes = ctx.execute({ query: 'S_DIRECT_01' });
  assert.strictEqual(directRes.status, 'ok');
  assert.strictEqual(directRes.data.items.length, 1);
  assert.strictEqual(directRes.data.items[0].id, 'S_DIRECT_01');
  assert.strictEqual(directRes.data.items[0].title, 'Starlight');
  assert.strictEqual(directRes.data.items[0].durationMs, 240000);
  assert.ok(directRes.data.items[0].artworkUrl.includes('getCoverArt.view'));
  assert.ok(directRes.data.items[0].artworkUrl.includes('size=1000'), 'getCoverArt should request size=1000');
  const subAuth = { u: 'demo', t: 'tok', s: 'salt', v: '1.16.1', c: 'hilody', f: 'json' };
  assert.strictEqual(ctx.parseTrackCard({ id: 'S_NO_ART', title: 'No Cover' }, 'https://demo.navidrome.org', subAuth).artworkUrl, '');
  const albCard = ctx.parseAlbumCard({ id: 'A1', name: 'Alb', coverArt: 'al-1' }, 'https://demo.navidrome.org', subAuth);
  assert.ok(albCard.artworkUrl.includes('size=1000'), 'album coverArt should request size=1000');
  const plCard = ctx.parsePlaylistCard({ id: 'P1', name: 'Pl', coverArt: 'pl-1' }, 'https://demo.navidrome.org', subAuth);
  assert.ok(plCard.artworkUrl.includes('size=1000'), 'playlist coverArt should request size=1000');
  const arCard = ctx.parseArtistCard({ id: 'AR1', name: 'Ar', coverArt: 'ar-1' }, 'https://demo.navidrome.org', subAuth);
  assert.ok(arCard.artworkUrl.includes('size=1000'), 'artist coverArt should request size=1000');

  // 3b. Search query with pagination
  const searchRes = ctx.execute({ query: 'muse' });
  assert.strictEqual(searchRes.status, 'ok');
  assert.strictEqual(searchRes.data.items.length, 20);
  assert.strictEqual(searchRes.data.next, '20');
});

// 4. stream.js resolution & error mapping
test('stream.js: resolves direct stream URL, maxBitRate transcode, and Subsonic error codes', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  let mockSubsonicResponse = {
    'subsonic-response': {
      status: 'ok',
      version: '1.16.1',
      song: {
        id: '2ASymUTMYY5377TW2J6oZW',
        title: 'Can I Have Your Love Tonight',
        artist: 'Konstentyn',
        duration: 302,
        contentType: 'audio/mpeg',
        bitRate: 173,
      },
    },
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        sandbox.CryptoJS = {
          MD5: (s) => ({ toString: () => crypto.createHash('md5').update(String(s)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => ({
      status: 200,
      ok: true,
      text: () => JSON.stringify(mockSubsonicResponse),
    }),
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 4a. Successful stream resolution
  const okRes = ctx.execute({ id: '2ASymUTMYY5377TW2J6oZW' });
  assert.strictEqual(okRes.status, 'ok');
  assert.ok(okRes.data.url.includes('/rest/stream.view'));
  assert.strictEqual(okRes.data.mimeType, 'audio/mpeg');
  assert.strictEqual(okRes.data.bitrate, 173000);
  assert.strictEqual(okRes.data.headers['User-Agent'], 'Hilody/1.0 (+https://github.com/hilody/hilody)');

  // 4b. Subsonic error 40 (Wrong password -> kind: auth)
  mockSubsonicResponse = {
    'subsonic-response': {
      status: 'failed',
      error: { code: 40, message: 'Wrong username or password' },
    },
  };
  const authErrRes = ctx.execute({ id: '2ASymUTMYY5377TW2J6oZW', fresh: true });
  assert.strictEqual(authErrRes.status, 'scriptError');
  assert.strictEqual(authErrRes.opts.kind, 'auth');

  // 4c. Subsonic error 70 (Song not found -> kind: unavailable)
  mockSubsonicResponse = {
    'subsonic-response': {
      status: 'failed',
      error: { code: 70, message: 'Song not found' },
    },
  };
  const notFoundRes = ctx.execute({ id: 'invalid_id', fresh: true });
  assert.strictEqual(notFoundRes.status, 'scriptError');
  assert.strictEqual(notFoundRes.opts.kind, 'unavailable');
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
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        sandbox.CryptoJS = {
          MD5: (s) => ({ toString: () => crypto.createHash('md5').update(String(s)).digest('hex') }),
        };
      }
    },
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
        text: () => JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            song: {
              id: 'song_cached',
              title: 'Cached Track',
              artist: 'Cached Artist',
              contentType: 'audio/mpeg',
              bitRate: 320,
            },
          },
        }),
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const r1 = ctx.execute({ id: 'song_cached' });
  assert.strictEqual(r1.status, 'ok');
  assert.strictEqual(fetchCount, 1);

  fetchCount = 0;
  const r2 = ctx.execute({ id: 'song_cached' });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Must hit cache');
});

// 6. Live integration test with demo Navidrome server
test('Live integration test: search and stream resolution against demo.navidrome.org', () => {
  const searchResult = runScript('search.js', { query: 'love' }, { pluginSlug: 'subsonic' });
  assert.strictEqual(searchResult.result.status, 'ok');
  const items = searchResult.result.data.items;
  assert.ok(items.length > 0, 'Live search should return tracks from demo Navidrome server');
  const firstSong = items[0];
  assert.ok(firstSong.id);
  assert.ok(firstSong.title);
  console.log(`  Live track found: "${firstSong.title}" by ${firstSong.artist} (id: ${firstSong.id})`);

  const streamResult = runScript('stream.js', { id: firstSong.id }, { pluginSlug: 'subsonic' });
  assert.strictEqual(streamResult.result.status, 'ok');
  assert.ok(streamResult.result.data.url.startsWith('https://demo.navidrome.org'), 'Stream URL must target demo server');
  assert.strictEqual(streamResult.result.data.mimeType, 'audio/mpeg');
  assert.ok(streamResult.result.data.bitrate > 0);
  console.log(`  Live Subsonic stream resolved: ${streamResult.result.data.url.slice(0, 70)}...`);
});

// 7. home.js tabs & tab.js
test('home.js returns tabs with no fetch and tab.js maps each album list type', () => {
  assert.strictEqual(manifest.script.tab, 'tab.js');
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['recent', 'frequent', 'starred']);

  const requests = [];
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        tabCtx.CryptoJS = {
          MD5: (s) => ({ toString: () => require('crypto').createHash('md5').update(String(s)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      requests.push(url);
      const type = url.match(/type=([a-z]+)/)[1];
      return {
        status: 200, ok: true,
        text: () => JSON.stringify({
          'subsonic-response': {
            status: 'ok', version: '1.16.1',
            albumList2: { album: [{ id: `${type}-1`, name: `Album ${type}`, artist: 'Artist', songCount: 10, coverArt: 'al-1' }] },
          },
        }),
      };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const recent = tabCtx.execute({ input: 'recent' });
  assert.strictEqual(recent.status, 'ok');
  assert.strictEqual(recent.data.sections[0].items[0].id, 'recent-1');
  assert.ok(requests[requests.length - 1].includes('type=recent'));

  const starred = tabCtx.execute({ input: 'starred' });
  assert.strictEqual(starred.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('type=starred'));

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 7a. Offline fixture test: shelf `more` paging for recent, frequent, starred
test('tab.js shelf more: offline 2-page fixture validation for recent/frequent/starred', () => {
  const { checkPage, validateHome } = require('../../harness/validate_source_output');
  validateHome('subsonic');
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        tabCtx.CryptoJS = {
          MD5: (s) => ({ toString: () => require('crypto').createHash('md5').update(String(s)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      const type = (url.match(/type=([a-z]+)/) || [])[1] || 'recent';
      const offsetMatch = url.match(/offset=(\d+)/);
      const offset = offsetMatch ? Number(offsetMatch[1]) : 0;
      const count = offset === 0 ? 20 : (offset === 20 ? 6 : 0);
      const albums = Array.from({ length: count }, (_, i) => ({
        id: `${type}-${offset + i}`,
        name: `Album ${type} ${offset + i}`,
        artist: `Artist ${i}`,
        year: 2024,
        coverArt: `cov-${offset + i}`,
      }));
      return {
        status: 200, ok: true,
        text: () => JSON.stringify({
          'subsonic-response': {
            status: 'ok', version: '1.16.1',
            albumList2: { album: albums },
          },
        }),
      };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  for (const which of ['recent', 'frequent', 'starred']) {
    const tabRes = tabCtx.execute({ input: which });
    assert.strictEqual(tabRes.status, 'ok');
    const shelf = tabRes.data.sections[0];
    assert.strictEqual(shelf.layout, 'shelf');
    assert.strictEqual(shelf.more.script, 'tab.js');
    assert.strictEqual(shelf.more.input, `more:${which}`);

    const problems = [];
    const p1 = tabCtx.execute({ input: shelf.more.input });
    assert.strictEqual(p1.status, 'ok');
    const ids1 = checkPage(p1.data, null, `subsonic ${which} more p1`, problems);
    assert.strictEqual(ids1.length, 20);
    assert.strictEqual(p1.data.next, '20');

    const p2 = tabCtx.execute({ input: shelf.more.input, next: p1.data.next });
    assert.strictEqual(p2.status, 'ok');
    const ids2 = checkPage(p2.data, p1.data.next, `subsonic ${which} more p2`, problems);
    assert.deepStrictEqual(problems, []);
    assert.strictEqual(ids2.length, 6);
    assert.ok(ids2.every((id) => !ids1.includes(id)));
    assert.strictEqual(p2.data.next, null);
  }
});

// 7b. Live tab.js test
test('Live tab.js: returns albums for each tab', () => {
  for (const which of ['recent', 'frequent', 'starred']) {
    const res = runScript('tab.js', { input: which, next: null }, { pluginSlug: 'subsonic' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.sections) && res.result.data.sections.length > 0);
    console.log(`  ${which}: ${res.result.data.sections[0].items.length} albums`);
  }
});

// 8. Live genre.js test
test('Live genre.js: returns genre list from demo server', () => {
  const genreRes = runScript('genre.js', {}, { pluginSlug: 'subsonic' });
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
  console.log(`  Genres returned: ${genreRes.result.data.length}`);
});

// 9. Live autocomplete.js test
test('Live autocomplete.js: returns suggestions for query "love"', () => {
  const acRes = runScript('autocomplete.js', { query: 'love' }, { pluginSlug: 'subsonic' });
  assert.strictEqual(acRes.result.status, 'ok');
  assert.ok(Array.isArray(acRes.result.data));
  console.log(`  Suggestions: ${JSON.stringify(acRes.result.data.slice(0, 3))}`);
});

// 10. Live resolve.js test
test('Live resolve.js: resolves track by ID', () => {
  const res = runScript('resolve.js', { id: '2ASymUTMYY5377TW2J6oZW' }, { pluginSlug: 'subsonic' });
  assert.strictEqual(res.result.status, 'ok');
  assert.strictEqual(res.result.data.kind, 'track');
  assert.strictEqual(res.result.data.id, '2ASymUTMYY5377TW2J6oZW');
  console.log(`  Resolved: ${res.result.data.title}`);
});


// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js and tab.js output passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('subsonic');
  assert.deepStrictEqual(home.problems, []);
  const tabs = validateTabs('subsonic', home.tabs, { pages: 3 });
  if (tabs.skipped) {
    console.log(`  SKIPPED: ${tabs.skipped}`);
    return;
  }
  assert.deepStrictEqual(tabs.problems, []);
});

// Genre home is an array of {title, group, input, script} (shape A, no color) and one
// genre answer passes the app reader rules, paging included.
test('genre.js home is shape A and a genre answer passes the app reader rules', () => {
  const { validateGenreHome, validateGenreAnswer } = require('../../harness/validate_source_output');
  const home = validateGenreHome('subsonic');
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.genres.every((g) => g.group), 'every genre has a group');
  const ans = validateGenreAnswer('subsonic', home.genres, { pages: 1 });
  if (ans.skipped) {
    console.log(`  SKIPPED: ${ans.skipped}`);
    return;
  }
  assert.deepStrictEqual(ans.problems, []);
});

test('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validateSearchFilters('subsonic', 'the', { pages: 2 });
  if (res.skipped || (res.problems.length && res.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${res.skipped || res.problems.join('; ')}`);
    return;
  }
  assert.ok(res.filters.length > 0, 'expected search filters');
  assert.deepStrictEqual(res.problems, []);
});

test('lyrics.js offline: OpenSubsonic synced LRC, legacy getLyrics fallback, no-extension server, network error', () => {
  const { checkLyricsResult } = require('../../harness/validate_source_output');

  // 1. OpenSubsonic synced lyrics with non-zero offset -> LRC (positive offset means lyrics appear sooner: start - offset)
  const synced = runScript('lyrics.js', { id: 'song-1' }, {
    pluginSlug: 'subsonic',
    mockFetch: (url) => {
      assert.ok(url.includes('getLyricsBySongId.view'));
      return {
        status: 200,
        text: () => JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            lyricsList: {
              structuredLyrics: [{
                synced: true,
                offset: 500,
                line: [
                  { start: 200, value: 'Clamped line' },
                  { start: 1000, value: 'First line' },
                  { start: 25500, value: 'Second line' },
                ],
              }],
            },
          },
        }),
      };
    },
  });
  assert.strictEqual(synced.result.status, 'ok');
  assert.strictEqual(synced.result.data.type, 'lrc');
  assert.strictEqual(synced.result.data.data, '[00:00.00]Clamped line\n[00:00.50]First line\n[00:25.00]Second line');
  const p1 = [];
  checkLyricsResult(synced.result.data, 'synced', p1);
  assert.deepStrictEqual(p1, []);

  // 1b. OpenSubsonic empty structuredLyrics -> null in 1 request (no fallback to getSong/getLyrics)
  let emptySends = 0;
  const emptyOpenSubsonic = runScript('lyrics.js', { id: 'song-empty' }, {
    pluginSlug: 'subsonic',
    mockFetch: (url) => {
      emptySends++;
      assert.ok(url.includes('getLyricsBySongId.view'), 'must not call fallback when getLyricsBySongId succeeded');
      return {
        status: 200,
        text: () => JSON.stringify({
          'subsonic-response': {
            status: 'ok',
            lyricsList: { structuredLyrics: [] },
          },
        }),
      };
    },
  });
  assert.strictEqual(emptyOpenSubsonic.result.status, 'ok');
  assert.strictEqual(emptyOpenSubsonic.result.data, null);
  assert.strictEqual(emptySends, 1);

  // 2. Server without OpenSubsonic extension (HTTP 404) -> fallback to getSong + getLyrics plain text
  const fallback = runScript('lyrics.js', { id: 'song-2' }, {
    pluginSlug: 'subsonic',
    mockFetch: (url) => {
      if (url.includes('getLyricsBySongId.view')) return { status: 404, text: () => '' };
      if (url.includes('getSong.view')) {
        return {
          status: 200,
          text: () => JSON.stringify({
            'subsonic-response': { status: 'ok', song: { id: 'song-2', title: 'Hello', artist: 'Adele' } },
          }),
        };
      }
      if (url.includes('getLyrics.view')) {
        return {
          status: 200,
          text: () => JSON.stringify({
            'subsonic-response': { status: 'ok', lyrics: { artist: 'Adele', title: 'Hello', value: 'Hello from the other side\r\nI must have called' } },
          }),
        };
      }
      throw new Error('unexpected url: ' + url);
    },
  });
  assert.strictEqual(fallback.result.status, 'ok');
  assert.strictEqual(fallback.result.data.type, 'txt');
  assert.strictEqual(fallback.result.data.data, 'Hello from the other side\nI must have called');

  // 3. Server without extension and empty legacy lyrics -> null
  const noExt = runScript('lyrics.js', { id: 'song-3' }, {
    pluginSlug: 'subsonic',
    mockFetch: (url) => {
      if (url.includes('getLyricsBySongId.view')) return { status: 404, text: () => '' };
      if (url.includes('getSong.view')) {
        return {
          status: 200,
          text: () => JSON.stringify({
            'subsonic-response': { status: 'ok', song: { id: 'song-3', title: 'Instrumental', artist: 'Solo' } },
          }),
        };
      }
      if (url.includes('getLyrics.view')) {
        return {
          status: 200,
          text: () => JSON.stringify({ 'subsonic-response': { status: 'ok', lyrics: {} } }),
        };
      }
      throw new Error('unexpected url: ' + url);
    },
  });
  assert.strictEqual(noExt.result.status, 'ok');
  assert.strictEqual(noExt.result.data, null);

  // 4. Network error (HTTP 500) -> scriptError, never null
  const err = runScript('lyrics.js', { id: 'song-4' }, {
    pluginSlug: 'subsonic',
    mockFetch: () => ({ status: 500, text: () => 'Internal Server Error' }),
  });
  assert.strictEqual(err.result.status, 'scriptError');
});

test('lyrics.js live: demo.navidrome.org track with lyrics, real no-lyrics track, and bogus id', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');

  const bad = runScript('lyrics.js', '09zL7F9lzbOdU7LK8rno3m', { pluginSlug: 'subsonic' });
  assert.strictEqual(bad.result.status, 'scriptError');

  const skipped = [];

  // 1. Track with lyrics on demo.navidrome.org (Demon Seed - Nine Inch Nails)
  const withLyrics = validateLyrics('subsonic', '09zL7F9lzbOdU7LK8rno3m');
  if (withLyrics.skipped) {
    skipped.push(`withLyrics: ${withLyrics.skipped}`);
  } else {
    assert.deepStrictEqual(withLyrics.problems, []);
    assert.ok(withLyrics.data && typeof withLyrics.data.data === 'string' && withLyrics.data.data.length > 0);
  }

  // 2. Real track without lyrics on demo.navidrome.org (Love - Back On Earth) — verify exists & <= 2 sends
  const exists = runScript('stream.js', { id: '12CyVV6UsF1YXW0YbJQiRe' }, { pluginSlug: 'subsonic', deadlineSec: 20 });
  const noneRaw = runScript('lyrics.js', { id: '12CyVV6UsF1YXW0YbJQiRe' }, { pluginSlug: 'subsonic', deadlineSec: 20 });
  const none = validateLyrics('subsonic', '12CyVV6UsF1YXW0YbJQiRe');
  if (none.skipped) {
    skipped.push(`no-lyrics: ${none.skipped}`);
  } else {
    assert.strictEqual(exists.result.status, 'ok', 'no-lyrics track id 12CyVV6UsF1YXW0YbJQiRe must exist');
    assert.ok(noneRaw.metrics.sends <= 2, `expected <= 2 requests for no-lyrics, got ${noneRaw.metrics.sends}`);
    assert.deepStrictEqual(none.problems, []);
    assert.strictEqual(none.data, null);
  }

  // 3. Made-up song id — OpenSubsonic returns empty/code 70 -> null (acceptable for deleted song)
  const bogus = validateLyrics('subsonic', 'nonexistent-id-999999');
  if (bogus.skipped) {
    skipped.push(`bogus: ${bogus.skipped}`);
  } else {
    assert.deepStrictEqual(bogus.problems, []);
    assert.strictEqual(bogus.data, null);
  }

  if (skipped.length > 0) {
    console.log(`  SKIPPED (${skipped.length}/3): ${skipped.join('; ')}`);
  }
});

console.log(`\nAll ${passedTests} Subsonic source tests passed successfully.`);
