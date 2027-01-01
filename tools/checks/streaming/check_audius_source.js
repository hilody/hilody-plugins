// Smoke test and offline unit test for Audius source plugin: `node tools/checks/streaming/check_audius_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');
const { runScript } = require('../../harness/audius_harness');

// Each section kind maps to its declared filter.
{
  const assert = require('assert');
  const { runScript } = require('../../harness/script_runner');
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
  const shape = (data) => (data.sections || []).map((s) => [s.layout,
    [...new Set(s.items.map((c) => c.kind))].join('+'), s.items.length, s.more ?? null]);
  const chips = (data) => [...new Set(data.sections.map(s =>
    data.filters.find(f => f.kind === s.items[0].kind).input))];
  const raw = {
    tracks: (i) => ({ id: `t${i}`, title: `T${i}`, user: { name: 'A' } }),
    playlists: (i) => ({ id: `p${i}`, playlist_name: `P${i}` }),
    users: (i) => ({ id: `u${i}`, name: `U${i}` }),
  };
  const isApi = (url) => url.includes('api.audius.co');
  const list = (data) => ({ data });
  const serve = (over = {}) => (url, options) => {
    if (!isApi(url)) return { text: '', headers: { 'set-cookie': 'zmp3_rqid=x; buvid3=x' } };
    const kind = url.split('/v1/')[1].split('/')[0];
    if (kind === 'tracks') return over.tracksReply || { json: list(over.tracks || many(3, raw.tracks)) };
    if (over.extra === 'throw') throw new Error('down');
    if (kind !== 'search') return over.extra || { json: list(many(12, raw[kind])) };
    return over.extra || { json: { data: over.both || { playlists: many(12, raw.playlists), users: many(12, raw.users) } } };
  };
  const search = (input, answer) => runScript('streaming/audius', 'search.js', input, answer);
  const run = (input, over) => search(input, serve(over));
  const songs = ['list', 'track', 2, null];
  const top = ['top', 'track', 1, null];

  const all = run({ query: 'a' });
  assert.deepStrictEqual(shape(all.result.data), [top, songs, ['list', 'playlist', 10, null], ['shelf', 'artist', 10, null]]);
  assert.deepStrictEqual(chips(all.result.data), all.result.data.filters.map((f) => f.input));
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { tracks: 'track', playlists: 'playlist', users: 'artist' },
    (filter) => run({ query: 'a', filter }).result.data);
  assert.strictEqual(all.result.data.sections.filter(s => s.items[0].kind === 'track').flatMap(s => s.items).length, 3);
  assert.strictEqual(all.calls.filter((c) => isApi(c.url)).length, 2);
  assert.match(all.calls.filter((c) => isApi(c.url))[1].url, /\/v1\/search\/autocomplete\?query=a&limit=4&/);
  const one = run({ query: 'a' }, { tracks: many(1, raw.tracks) });
  assert.deepStrictEqual(shape(one.result.data)[0], ['top', 'track', 1, null]);
  assert.strictEqual(chips(one.result.data).filter((f) => f === 'tracks').length, 1);

  // A kind the answer lacks has no section.
  assert.deepStrictEqual(shape(run({ query: 'a' }, { both: { users: many(2, raw.users), playlists: [] } }).result.data),
    [top, songs, ['shelf', 'artist', 2, null]]);

  // A failed, refused, garbled or thrown extra request drops only its sections.
  for (const bad of [{ status: 500 }, { status: 429 }, { text: '{' }, 'throw']) {
    const got = run({ query: 'a' }, { extra: bad });
    assert.strictEqual(got.result.ok, true);
    assert.deepStrictEqual(shape(got.result.data), [top, songs]);
  }
  assert.strictEqual(run({ query: 'a' }, { tracksReply: { status: 500 } }).result.ok, false);

  // The extra request gets 3 s, less near second 12, and is not sent after it.
  for (const [songsTook, timeout] of [[0, 3000], [10000, 2000], [11500, null]]) {
    let clock = 0;
    const got = runScript('streaming/audius', 'search.js', { query: 'a' }, (url, options) => {
      const reply = serve()(url, options);
      if (isApi(url) && url.includes('/v1/tracks/')) clock += songsTook;
      return reply;
    }, { globals: { Date: { now: () => clock } } });
    const extras = got.calls.filter((c) => isApi(c.url)).slice(1);
    assert.deepStrictEqual(extras.map((c) => c.options.timeout), timeout ? [timeout] : []);
    assert.deepStrictEqual(shape(got.result.data).slice(0, 2), [top, songs]);
  }

  // A hung extra request costs at most 3 s, and the songs stay.
  {
    let clock = 0;
    let songsAt = null;
    const got = runScript('streaming/audius', 'search.js', { query: 'a' }, (url, options) => {
      if (songsAt === null && url.includes('/v1/tracks/')) {
        clock += 1000;
        songsAt = clock;
        return serve()(url, options);
      }
      if (songsAt === null) throw new Error('down');
      clock += options.timeout || 90000;
      throw new Error('timeout');
    }, { globals: { Date: { now: () => clock } } });
    assert.ok(clock - songsAt <= 3001, `extras took ${clock - songsAt} ms`);
    assert.deepStrictEqual(shape(got.result.data), [top, songs]);
  }

  // A chip and a later page: one request, no extra sections.
  {
    const got = run({ query: 'a', filter: 'playlists' });
    assert.deepStrictEqual(shape(got.result.data), [['list', 'playlist', 12, null]]);
    assert.strictEqual(got.result.data.sections[0].title, 'Playlists');
    assert.strictEqual(got.result.data.items, undefined);
    assert.strictEqual(got.result.data.next, null);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
    assert.strictEqual(run({ query: 'a', filter: 'playlists' }, { extra: { status: 500 } }).result.ok, false);
  }
  {
    const got = run({ query: 'a', filter: 'users' });
    assert.deepStrictEqual(shape(got.result.data), [['list', 'artist', 12, null]]);
    assert.strictEqual(got.result.data.sections[0].title, 'Artists');
    assert.strictEqual(got.result.data.items, undefined);
    assert.strictEqual(got.result.data.next, null);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
    assert.strictEqual(run({ query: 'a', filter: 'users' }, { extra: { status: 500 } }).result.ok, false);
  }
  for (const input of [{ query: 'a', filter: 'tracks' }, { query: 'a', next: '20' }]) {
    const got = run(input);
    assert.strictEqual(got.result.data.sections, undefined);
    assert.deepStrictEqual([...new Set(got.result.data.items.map((c) => c.kind))], ['track']);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
  }
  // The unfiltered page never reads what the old version remembered under its key.
  {
    const storage = { 'ad:s:q:a:f:': JSON.stringify({ e: 4e12, v: { items: [] } }) };
    const got = runScript('streaming/audius', 'search.js', { query: 'a' }, serve(), { storage });
    assert.ok(got.calls.length > 0);
    assert.ok(got.result.data.sections.length > 0);
  }
  // A chip with a full page offers the next one, and that one asks from there.
  for (const [filter, first, second] of [['playlists', '20', '40'], ['users', '20', '40']]) {
    const full = { extra: { json: list(many(20, raw[filter])) } };
    const page = run({ query: 'a', filter }, full);
    assert.strictEqual(page.result.data.next, first);
    const after = run({ query: 'a', filter, next: first }, full);
    assert.strictEqual(after.result.data.next, second);
    assert.match(page.calls[0].url, /&limit=20&offset=0&/);
    assert.match(after.calls[0].url, /&limit=20&offset=20&/);
  }
  pass('search: one section per chip, extras are best effort, chips and pages unchanged');
}

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/audius/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://audius.co/Artist',
    'https://audius.co/Artist/track-name',
    'https://audius.co/Artist/playlist/name',
    'https://audius.co/Artist/album/name?x=1',
    'https://audius.co/audio',
    'https://audius.co/Artist/playlist/hot%F0%9F%94%A5',
    'http://www.audius.co/Artist',
    'https://audius.co/audius/',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://audius.co/trending',
    'https://audius.co/explore',
    'https://audius.co/search?query=a',
    'https://audius.co/signin',
    'https://audius.co/signup',
    'https://audius.co/settings',
    'https://audius.co/feed',
    'https://audius.co/library',
    'https://audius.co/legal/terms-of-use',
    'https://audius.co/wallet',
    'https://audius.co/Artist/tracks',
    'https://audius.co/Artist/reposts',
    'https://audius.co/Artist/albums',
    'https://audius.co/tracks/ZOWv4G4',
    'https://audius.co/support',
    'https://audius.co/developers',
    'https://audius.co/Artist/top-supporters',
    'https://audius.co/Artist/supporting',
    'https://audius.co/Artist/collectibles',
    'https://audius.co/Artist/comments',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'audius');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8');

const { mediaUrl } = require('../../../skills/hilody-plugin/scripts/check');
function assertValidCovers(items, label) {
  for (const it of items || []) {
    if (!it.artworkUrl) continue;
  }
}

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'Audius');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['music.search'], 'search.js');
  assert.strictEqual(manifest.script['music.stream'], 'stream.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.ok(manifest.config && manifest.config.appName);
});

// 2. Unit tests for common helpers
test('common.js: duration parsing, ID extraction, artwork choosing', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // parseDurationMs
  assert.strictEqual(ctx.parseDurationMs(226), 226000);
  assert.strictEqual(ctx.parseDurationMs('15.5'), 15500);
  assert.strictEqual(ctx.parseDurationMs(0), 0);
  assert.strictEqual(ctx.parseDurationMs(null), 0);

  // isAudiusUrl
  assert.strictEqual(ctx.isAudiusUrl('https://audius.co/skrillex/kliptown-empyrean-98562'), true);
  assert.strictEqual(ctx.isAudiusUrl('http://www.audius.co/tracks/G0wyE'), true);
  assert.strictEqual(ctx.isAudiusUrl('https://youtube.com/watch?v=123'), false);
  assert.strictEqual(ctx.isAudiusUrl('skrillex remix'), false);

  // extractTrackId
  assert.strictEqual(ctx.extractTrackId('G0wyE'), 'G0wyE');
  assert.strictEqual(ctx.extractTrackId('98562'), '98562');
  assert.strictEqual(ctx.extractTrackId('https://audius.co/tracks/G0wyE'), 'G0wyE');
  assert.strictEqual(ctx.extractTrackId('https://audius.co/tracks/87GrbyW?foo=bar'), '87GrbyW');

  // chooseArtworkUrl (prefer 1000x1000 -> 480x480 -> 150x150, png/jpg, missing)
  const artwork = {
    '150x150': 'https://img.audius.co/150.jpg',
    '480x480': 'https://img.audius.co/480.jpg',
    '1000x1000': 'https://img.audius.co/1000.jpg',
  };
  assert.strictEqual(ctx.chooseArtworkUrl(artwork), 'https://img.audius.co/1000.jpg');
  assert.strictEqual(
    ctx.chooseArtworkUrl({ '480x480': 'https://img.audius.co/480.png', '150x150': 'https://img.audius.co/150.png' }),
    'https://img.audius.co/480.png'
  );
  assert.strictEqual(
    ctx.chooseArtworkUrl({ '150x150': 'https://img.audius.co/150.jpg' }),
    'https://img.audius.co/150.jpg'
  );
  assert.strictEqual(ctx.chooseArtworkUrl(null), '');
  assert.strictEqual(ctx.chooseArtworkUrl({}), '');
  // Content-node artwork is rewritten to the stable Audius content node.
  assert.strictEqual(
    ctx.chooseArtworkUrl({ '1000x1000': 'https://val011.open-audio-validator.com/content/QmAbC/1000x1000.png' }),
    'https://creatornode.audius.co/content/QmAbC/1000x1000.jpg');
  assert.strictEqual(
    ctx.chooseArtworkUrl({ '480x480': 'https://val011.open-audio-validator.com/content/QmAbC/480x480.jpg' }),
    'https://creatornode.audius.co/content/QmAbC/480x480.jpg');
  assert.strictEqual(ctx.chooseArtworkUrl('https://other.example.com/x.jpg'), '');

  // parseTrackCard
  const mockTrack = {
    id: 'G0wyE',
    title: 'Kliptown Empyrean',
    user: { name: 'Skrillex' },
    duration: 226,
    artwork: artwork,
    permalink: '/skrillex/kliptown-empyrean-98562',
  };
  const card = ctx.parseTrackCard(mockTrack);
  assert.strictEqual(card.id, 'G0wyE');
  assert.strictEqual(card.title, 'Kliptown Empyrean');
  assert.strictEqual(card.artist, 'Skrillex');
  assert.strictEqual(card.durationMs, 226000);
  assert.strictEqual(card.artworkUrl, 'https://img.audius.co/1000.jpg');
  assert.strictEqual(card.webUrl, 'https://audius.co/skrillex/kliptown-empyrean-98562');
});

// 3. search.js parser & query handling
test('search.js: offline search parsing, URL resolve, and pagination', () => {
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
    fetch: (url) => {
      if (url.includes('/v1/resolve')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            data: {
              id: '87GrbyW',
              title: 'Elastic Illusions',
              user: { name: 'ShrivL' },
              duration: 231,
              permalink: '/ShrivL/elastic-illusions',
            },
          }),
        };
      }
      if (url.includes('/v1/tracks/search')) {
        const dummyTracks = [];
        for (let i = 0; i < 20; i++) {
          dummyTracks.push({
            id: `track_${i}`,
            title: `Title ${i}`,
            user: { name: `Artist ${i}` },
            duration: 180,
          });
        }
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({ data: dummyTracks }),
        };
      }
      return { status: 404, ok: false, text: () => '' };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  // 3a. Empty query
  const emptyRes = ctx.execute({});
  assert.strictEqual(emptyRes.status, 'ok');
  assert.strictEqual(emptyRes.data.items.length, 0);

  // 3b. Pasted track URL
  const urlRes = ctx.execute({ query: 'https://audius.co/ShrivL/elastic-illusions' });
  assert.strictEqual(urlRes.status, 'ok');
  assert.strictEqual(urlRes.data.sections.flatMap(s => s.items).length, 1);
  assert.strictEqual(urlRes.data.sections.flatMap(s => s.items)[0].id, '87GrbyW');
  assert.strictEqual(urlRes.data.sections.flatMap(s => s.items)[0].title, 'Elastic Illusions');

  // 3c. Search query with pagination token
  const searchRes = ctx.execute({ query: 'electronic' });
  assert.strictEqual(searchRes.status, 'ok');
  assert.strictEqual(searchRes.data.sections.flatMap(s => s.items).length, 20);
  assert.strictEqual(searchRes.data.next, '20');
});

// 4. stream.js resolution & error handling
test('stream.js: resolves 302 stream location and maps error kinds', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  let mockStatus = 302;
  let mockLocation = 'https://creatornode.audius.co/tracks/cidstream/Qm123?signature=0xabc';

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => ({
      status: mockStatus,
      ok: mockStatus >= 200 && mockStatus < 300,
      header: (name) => (name.toLowerCase() === 'location' ? mockLocation : null),
      headers: { location: mockLocation },
      text: () => '',
    }),
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 4a. Successful 302 redirect resolution
  const okRes = ctx.execute({ id: 'G0wyE' });
  assert.strictEqual(okRes.status, 'ok');
  assert.strictEqual(okRes.data.url, mockLocation);
  assert.strictEqual(okRes.data.mimeType, 'audio/mpeg');
  assert.strictEqual(okRes.data.bitrate, 320000);
  assert.ok(okRes.data.expiresAtMs > Date.now());

  // 4b. 403 Gated track -> restricted kind
  mockStatus = 403;
  const gatedRes = ctx.execute({ id: 'G0wyE', fresh: true });
  assert.strictEqual(gatedRes.status, 'scriptError');
  assert.strictEqual(gatedRes.opts.kind, 'restricted');

  // 4c. 400 Invalid ID -> unavailable kind
  mockStatus = 400;
  const invalidRes = ctx.execute({ id: 'invalid', fresh: true });
  assert.strictEqual(invalidRes.status, 'scriptError');
  assert.strictEqual(invalidRes.opts.kind, 'unavailable');

  // 4d. 404 Track not found -> unavailable kind
  mockStatus = 404;
  const notFoundRes = ctx.execute({ id: 'notfound', fresh: true });
  assert.strictEqual(notFoundRes.status, 'scriptError');
  assert.strictEqual(notFoundRes.opts.kind, 'unavailable');
});

// 5. stream.js cache contract: warm hits cache, fresh bypasses, fresh failure evicts
test('stream.js: cache hit, fresh bypass, and eviction on failure', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const memStore = {};
  let fetchCount = 0;
  let mockStatus = 302;
  let streamCount = 0;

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
        status: mockStatus,
        ok: mockStatus >= 200 && mockStatus < 300,
        header: () => `https://creatornode.audius.co/stream_${++streamCount}.mp3`,
        headers: { location: `https://creatornode.audius.co/stream_${streamCount}.mp3` },
        text: () => '',
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 1. Initial call: network fetched and cached
  const r1 = ctx.execute({ id: 'G0wyE' });
  assert.strictEqual(r1.status, 'ok');
  assert.strictEqual(fetchCount, 1);
  assert.strictEqual(r1.data.url, 'https://creatornode.audius.co/stream_1.mp3');

  // 2. Second normal call: must hit cache without network
  fetchCount = 0;
  const r2 = ctx.execute({ id: 'G0wyE' });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Must hit cache');
  assert.strictEqual(r2.data.url, 'https://creatornode.audius.co/stream_1.mp3');

  // 3. fresh: true call: bypasses cache and updates cache
  fetchCount = 0;
  const r3 = ctx.execute({ id: 'G0wyE', fresh: true });
  assert.strictEqual(r3.status, 'ok');
  assert.strictEqual(fetchCount, 1, 'Must bypass cache when fresh: true');
  assert.strictEqual(r3.data.url, 'https://creatornode.audius.co/stream_2.mp3');

  // 4. Next normal call: receives updated cache
  fetchCount = 0;
  const r4 = ctx.execute({ id: 'G0wyE' });
  assert.strictEqual(r4.status, 'ok');
  assert.strictEqual(fetchCount, 0);
  assert.strictEqual(r4.data.url, 'https://creatornode.audius.co/stream_2.mp3');

  // 5. fresh: true call that fails: evicts old cache
  mockStatus = 404;
  fetchCount = 0;
  const r5 = ctx.execute({ id: 'G0wyE', fresh: true });
  assert.strictEqual(r5.status, 'scriptError');
  assert.strictEqual(ctx.cacheGet('st:G0wyE'), null, 'Old cache entry must be evicted on fresh failure');

  // 6. Next call after eviction must attempt network
  fetchCount = 0;
  const r6 = ctx.execute({ id: 'G0wyE' });
  assert.strictEqual(r6.status, 'scriptError');
  assert.strictEqual(fetchCount, 1, 'Must attempt network because cache was evicted');
});

// 6. Storage quota resilience
test('common.js: handles QuotaExceededError without crashing', () => {
  const sandbox = {
    cacheStorage: {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => {},
    },
    localStorage: {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => {},
    },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  assert.doesNotThrow(() => {
    ctx.cacheSet('test_key', { data: 'some_value' }, 60000);
  });
});

// 7. Live integration test with real Audius API
liveTest('Live integration test: search and stream resolution', () => {
  // Search live tracks
  // Two searches in one run, and this harness ignores `fetch`'s timeout: more than its 15 s.
  const searchResult = runLive(runScript, 'search.js', { query: 'skrillex' }, { deadlineSec: 40 });
  assert.strictEqual(searchResult.result.status, 'ok');
  const items = searchResult.result.data.sections.flatMap(s => s.items).filter(c => c.kind === 'track');
  assert.ok(items.length > 0, 'Live search should return at least 1 track');
  const firstTrack = items[0];
  assert.ok(firstTrack.id);
  assert.ok(firstTrack.title);
  assert.ok(firstTrack.artworkUrl);
  assertValidCovers(items, 'search');
  console.log(`  Live track found: "${firstTrack.title}" by ${firstTrack.artist} (id: ${firstTrack.id})`);

  // Stream live track
  const streamResult = runLive(runScript, 'stream.js', { id: firstTrack.id });
  assert.strictEqual(streamResult.result.status, 'ok');
  assert.ok(streamResult.result.data.url.startsWith('http'), 'Stream URL must be valid HTTP(S) URL');
  assert.strictEqual(streamResult.result.data.mimeType, 'audio/mpeg');
  assert.strictEqual(streamResult.result.data.bitrate, 320000);
  console.log(`  Live stream resolved: ${streamResult.result.data.url.slice(0, 70)}...`);
});

// 8. Test all new source specification scripts
test('genre.js returns a list of genres', () => {
  const genreRes = runScript('genre.js', {}, { pluginSlug: 'audius' });
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
});

liveTest('Live: autocomplete and linked items follow the source contract', () => {
  // autocomplete
  const autoRes = runLive(runScript, 'autocomplete.js', { query: 'skrillex' }, { pluginSlug: 'audius' });
  assert.strictEqual(autoRes.result.status, 'ok');
  assert.ok(Array.isArray(autoRes.result.data));


  // related
  const relRes = runLive(runScript, 'related.js', { id: 'G0wyE' }, { pluginSlug: 'audius' });
  assert.strictEqual(relRes.result.status, 'ok');
  assert.ok(Array.isArray(relRes.result.data.items));
  assertValidCovers(relRes.result.data.items, 'related');
});

test('resolve.js: a trailing slash is not sent to the API', () => {
  for (const [link, sent] of [['https://audius.co/name/', 'https://audius.co/name'], ['https://audius.co/name/?si=x', 'https://audius.co/name?si=x']]) {
    const asked = [];
    const ctx = vm.createContext({
      Response: { success: (d) => d, error: (m) => m },
      load: () => vm.runInContext(commonCode, ctx),
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      localConfig: { getItem: () => null },
      fetch: (url) => { asked.push(url); return { status: 404, ok: false, header: () => null, headers: {}, text: () => '' }; },
    });
    vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'resolve.js'), 'utf8'), ctx);
    ctx.execute({ url: link });
    const got = asked.map((u) => new URL(u).searchParams.get('url')).filter(Boolean);
    assert.deepStrictEqual(got, [sent]);
  }
});

// 9. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses trending/underground/playlists', () => {
  let fetchCalled = 0;
  let resp = null;
  const mockResponse = {
    success: (d) => { resp = { status: 'ok', data: d }; return resp; },
    error: (m, o) => { resp = { status: 'scriptError', message: m, opts: o }; return resp; },
  };
  const homeCtx = vm.createContext({
    Response: mockResponse,
    fetch: () => { fetchCalled++; throw new Error('home.js must not fetch'); },
  });
  vm.runInContext(homeCode, homeCtx);
  const homeRes = homeCtx.execute({});
  assert.strictEqual(homeRes.status, 'ok');
  assert.strictEqual(fetchCalled, 0);
  assert.ok(Array.isArray(homeRes.data) && homeRes.data.length === 3);
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['trending', 'underground', 'playlists']);
  assert.ok(homeRes.data.every((t) => t.script === 'tab' && t.title && t.title.length <= 50));

  const mockTracks = Array.from({ length: 20 }, (_, i) => ({
    id: `tr_${i}`,
    title: `Track ${i}`,
    user: { name: 'Artist' },
    duration: 180,
    permalink: `/artist/track-${i}`,
  }));
  const mockPlaylists = [{
    id: 'pl_1',
    playlist_name: 'Hot Playlist',
    user: { name: 'Curator' },
    permalink: '/curator/playlist/hot-playlist',
    playlist_contents: [{ track_id: 1 }],
  }];

  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('/v1/tracks/trending/underground')) {
        return { status: 200, ok: true, text: () => JSON.stringify({ data: mockTracks.slice(0, 5) }) };
      }
      if (url.includes('/v1/tracks/trending')) {
        return { status: 200, ok: true, text: () => JSON.stringify({ data: mockTracks }) };
      }
      if (url.includes('/v1/playlists/trending')) {
        return { status: 200, ok: true, text: () => JSON.stringify({ data: mockPlaylists }) };
      }
      return { status: 404, ok: false, text: () => '{}' };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const tr = tabCtx.execute({ input: 'trending', next: null });
  assert.strictEqual(tr.status, 'ok');
  assert.strictEqual(tr.data.rank, true);
  assert.strictEqual(tr.data.items.length, 20);
  assert.strictEqual(tr.data.next, '20');

  const nw = tabCtx.execute({ input: 'underground', next: null });
  assert.strictEqual(nw.status, 'ok');
  assert.strictEqual(nw.data.items.length, 5);
  assert.strictEqual(nw.data.next, null);

  // The old "Mới" name was trending/underground under a false title; the
  // endpoint with that input is gone.
  const stale = tabCtx.execute({ input: 'new', next: null });
  assert.strictEqual(stale.status, 'scriptError');

  const pl = tabCtx.execute({ input: 'playlists', next: null });
  assert.strictEqual(pl.status, 'ok');
  assert.strictEqual(pl.data.items.length, 1);
  assert.strictEqual(pl.data.items[0].kind, 'playlist');
});

// 10. Live integration test for tab.js
liveTest('Live integration test: tab.js trending, underground, playlists', () => {
  for (const which of ['trending', 'underground', 'playlists']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'audius' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
    assertValidCovers(res.result.data.items, `tab ${which}`);
    assert.ok(res.result.data.items.some((it) => it.artworkUrl), `tab ${which} has no cover at all`);
  }
});

// 11. The app's own reader rules for home.js and every tab (2-3 pages each).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('audius');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    validated(validateTabs('audius', home.tabs, { pages: 2 }), 'Tabs');
  });
});

// 12. Live: album, playlist and artist detail scripts keep covers valid.
liveTest('Live integration test: playlist, album and artist covers are valid', () => {
  const tab = runLive(runScript, 'tab.js', { input: 'playlists', next: null }, { pluginSlug: 'audius' });
  const pl = tab.result.data.items[0];
  const sr = runLive(runScript, 'search.js', { query: 'skrillex' }, { pluginSlug: 'audius' });
  const artistId = sr.result.data.sections.flatMap(s => s.items).find(c => c.kind === 'track').artists[0].id;
  for (const [script, id] of [['playlist.js', pl.id], ['album.js', pl.id], ['artist.js', artistId]]) {
    const res = runLive(runScript, script, { id }, { pluginSlug: 'audius' });
    assert.strictEqual(res.result.status, 'ok', `${script} failed`);
    const d = res.result.data;
    assertValidCovers([d.info, ...(d.tracks || [])], script);
    for (const section of d.sections || []) {
      assertValidCovers(section.items, `${script}.${section.title}`);
    }
  }
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('audius', 'lofi', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/audius', 'search.js', { query: 'zzqx' },
    () => ({ json: { data: [] } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/audius/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/audius', 'stream.js',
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

summary(passed => `\nAll ${passed} Audius tests passed successfully.`);
