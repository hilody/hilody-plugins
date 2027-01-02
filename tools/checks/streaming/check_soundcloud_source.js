// Smoke test and offline unit test for SoundCloud source plugin: `node tools/checks/streaming/check_soundcloud_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');
const { runScript } = require('../../harness/soundcloud_harness');

{
  const assert = require('assert');
  const { runScript } = require('../../harness/script_runner');
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
  const shape = (data) => (data.sections || []).map((s) => [s.layout,
    [...new Set(s.items.map((c) => c.kind))].join('+'), s.items.length, s.more || null]);
  const raw = {
    tracks: (i) => ({ id: i, title: `T${i}`, user: { username: 'A' } }),
    // Albums come as playlists too: one card kind.
    playlists: (i) => ({ id: 100 + i, title: `P${i}`, is_album: i % 2 === 0 }),
    users: (i) => ({ id: 200 + i, username: `U${i}` }),
  };
  const isApi = (url) => url.includes('api-v2.soundcloud.com');
  const list = (collection) => ({ collection });
  const serve = (over = {}) => (url, options) => {
    if (!isApi(url)) return { text: '', headers: { 'set-cookie': 'zmp3_rqid=x; buvid3=x' } };
    const kind = url.split('/search/')[1].split('?')[0];
    if (kind === 'tracks') return over.tracksReply || { json: list(over.tracks || many(3, raw.tracks)) };
    if (over.extra === 'throw') throw new Error('down');
    return over.extra || { json: kind === 'multi'
      ? listMulti()
      : list(many(12, raw[kind])) };
  };
  const known = () => ({ 'sc:client_id': JSON.stringify({ e: 4e12, v: 'k'.repeat(32) }) });
  const search = (input, answer) => runScript('streaming/soundcloud', 'search.js', input, answer, { storage: known() });
  const run = (input, over) => search(input, serve(over));
  const songs = ['list', 'track', 2, null];
  const top = ['top', 'track', 1, null];

  const all = run({ query: 'a' });
  assert.deepStrictEqual(all.result.data.sections[0].items[0].artists, [{ title: 'A' }]);
  assert.deepStrictEqual(shape(all.result.data), [top, songs, ['list', 'playlist', 10, null], ['shelf', 'artist', 10, null]]);
  assert.deepStrictEqual(all.result.data.filters.map((f) => f.input), ['tracks', 'playlists', 'users']);
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { tracks: 'track', playlists: 'playlist', users: 'artist' },
    (filter) => run({ query: 'a', filter }).result.data);
  assert.strictEqual(all.result.data.sections.flatMap(s => s.items).filter(c => c.kind === 'track').length, 3);
  assert.strictEqual(all.calls.filter((c) => isApi(c.url)).length, 3);
  // Ten are shown, so ten are asked for: twenty playlists are a body of over 400 KB.
  for (const c of all.calls.slice(1)) assert.match(c.url, /&limit=10&/);
  const one = run({ query: 'a' }, { tracks: many(1, raw.tracks) });
  assert.deepStrictEqual(shape(one.result.data)[0], ['top', 'track', 1, null]);
  assert.strictEqual(one.result.data.filters.filter((f) => f.kind === 'track').length, 1);

  // A failed, refused, garbled or thrown extra search drops only its own sections.
  for (const bad of [{ status: 500 }, { status: 429 }, { text: '{' }, 'throw']) {
    const got = run({ query: 'a' }, { extra: bad });
    assert.strictEqual(got.result.ok, true);
    assert.deepStrictEqual(shape(got.result.data), [top, songs]);
  }
  assert.strictEqual(run({ query: 'a' }, { tracksReply: { status: 500 } }).result.ok, false);

  // The extras get 3 s, less near second 12, and are not asked once it is gone.
  for (const [songsTook, timeout] of [[0, 3000], [10000, 2000], [11500, null]]) {
    let clock = 0;
    const got = runScript('streaming/soundcloud', 'search.js', { query: 'a' }, (url, options) => {
      const reply = serve()(url, options);
      if (isApi(url) && options.timeout === undefined) clock += songsTook;
      return reply;
    }, { storage: known(), globals: { Date: { now: () => clock } } });
    const extras = got.calls.filter((c) => isApi(c.url)).slice(1);
    assert.strictEqual(extras.length > 0, timeout !== null);
    assert.ok(extras.every((c) => c.options.timeout === timeout));
    assert.deepStrictEqual(shape(got.result.data).slice(0, 2), [top, songs]);
  }

  // A hung extra request costs at most 3 s, and the songs stay.
  {
    let clock = 0;
    let songsAt = null;
    const got = runScript('streaming/soundcloud', 'search.js', { query: 'a' }, (url, options) => {
      if (songsAt === null && url.includes('/search/tracks')) {
        clock += 1000;
        songsAt = clock;
        return serve()(url, options);
      }
      if (songsAt === null) throw new Error('down');
      clock += options.timeout || 90000;
      throw new Error('timeout');
    }, { storage: known(), globals: { Date: { now: () => clock } } });
    assert.ok(clock - songsAt <= 3001, `extras took ${clock - songsAt} ms`);
    assert.deepStrictEqual(shape(got.result.data), [top, songs]);
  }
  // Without a known client id the songs come alone; the next search has the extras,
  // asked with the id that worked: the built-in one, or the one found after a 401.
  for (const [refused, id] of [[false, '39AVoiZVrdvJEMFLH8T0c5WGshQaAPRJ'], [true, 'x'.repeat(32)]]) {
    const storage = { old: 'x'.repeat(65533) };
    let refuse = refused;
    const answer = (url, options) => {
      if (url === 'https://soundcloud.com') return { text: '<script src="https://a-v2.sndcdn.com/assets/app.js">' };
      if (url.includes('sndcdn.com')) return { text: `client_id:"${'x'.repeat(32)}"` };
      if (refuse) { refuse = false; return { status: 401, text: '' }; }
      return serve()(url, options);
    };
    const first = runScript('streaming/soundcloud', 'search.js', { query: 'a' }, answer, { storage });
    assert.deepStrictEqual(shape(first.result.data), [top, songs]);
    assert.deepStrictEqual(Object.keys(storage), ['sc:client_id']);
    assert.strictEqual(JSON.parse(storage['sc:client_id']).v, id);
    const second = runScript('streaming/soundcloud', 'search.js', { query: 'b' }, answer, { storage });
    assert.strictEqual(second.result.data.sections.length, 4);
    for (const c of second.calls) assert.ok(c.url.includes(`client_id=${id}`), c.url);
  }
  // The user's own client id counts as known.
  {
    const got = runScript('streaming/soundcloud', 'search.js', { query: 'a' }, serve(), { config: { clientId: 'mine' } });
    assert.strictEqual(got.result.data.sections.length, 4);
  }

  // A chip and a later page: one request, no extra sections.
  {
    const got = run({ query: 'a', filter: 'playlists' });
    assert.deepStrictEqual(shape(got.result.data), [['list', 'playlist', 12, null]]);
    assert.strictEqual(got.result.data.sections[0].title, 'Playlists & Albums');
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
  // A new client id for an extra search, and its retry, end inside the same 3 s.
  for (const [took, timeouts] of [[1000, [3000, 2000, 1000, 1]], [2000, [3000, 1000, 1, 1]]]) {
    let clock = 0;
    let refused = false;
    const seen = [];
    runScript('streaming/soundcloud', 'search.js', { query: 'a' }, (url, options) => {
      if (url.includes('/search/tracks')) return serve()(url, options);
      seen.push(options.timeout);
      clock += took;
      if (url === 'https://soundcloud.com') return { text: '<script src="https://a-v2.sndcdn.com/assets/app.js">' };
      if (url.includes('sndcdn.com')) return { text: `client_id:"${'x'.repeat(32)}"` };
      if (!refused) { refused = true; return { status: 401, text: '' }; }
      return serve()(url, options);
    }, { storage: known(), globals: { Date: { now: () => clock } } });
    assert.deepStrictEqual(seen, timeouts);
  }
  // The unfiltered page never reads what the old version remembered under its key.
  {
    const storage = { 'sc:s:q:a:f:': JSON.stringify({ e: 4e12, v: { items: [] } }) };
    Object.assign(storage, known());
    const got = runScript('streaming/soundcloud', 'search.js', { query: 'a' }, serve(), { storage });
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
  const empty = run({ query: 'missing' }, { tracks: [], extra: { json: list([]) } }).result.data;
  assert.deepStrictEqual(empty.items, []);
  assert.strictEqual(empty.sections, undefined);
  pass('search: one section per chip, extras are best effort, chips and pages unchanged');
}

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/soundcloud/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://soundcloud.com/artist',
    'https://soundcloud.com/artist/track',
    'https://soundcloud.com/artist/track/s-abc12',
    'https://soundcloud.com/artist/sets/name',
    'https://soundcloud.com/artist/sets/name/s-abc12',
    'https://soundcloud.com/artist/tracks',
    'https://soundcloud.com/artist/likes',
    'https://soundcloud.com/artist/sets',
    'https://soundcloud.com/artist/albums-of-2024?in=x',
    'https://m.soundcloud.com/artist/track?si=x',
    'https://www.soundcloud.com/artist',
    'https://on.soundcloud.com/AbC123',
    'https://soundcloud.com/jobs',
    'https://soundcloud.com/forss/',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://soundcloud.com/discover',
    'https://soundcloud.com/discover/sets/charts-top:all-music:vn',
    'https://soundcloud.com/search?q=a',
    'https://soundcloud.com/you/library',
    'https://soundcloud.com/charts/top',
    'https://soundcloud.com/signin',
    'https://soundcloud.com/settings',
    'https://soundcloud.com/artist/albums',
    'https://soundcloud.com/artist/popular-tracks',
    'https://soundcloud.com/artist/reposts',
    'https://m.soundcloud.com/search',
    'https://soundcloud.com/tags/rock',
    'https://soundcloud.com/pro',
    'https://soundcloud.com/go',
    'https://soundcloud.com/checkout',
    'https://soundcloud.com/creators',
    'https://soundcloud.com/for-artists',
    'https://soundcloud.com/community-guidelines',
    'https://soundcloud.com/get-soundcloud',
    'https://soundcloud.com/artist/spotlight',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'soundcloud');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8');

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'SoundCloud');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['music.search'], 'search.js');
  assert.strictEqual(manifest.script['music.stream'], 'stream.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.ok(!(manifest.config && manifest.config.quality));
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
  assert.strictEqual(ctx.parseDurationMs(307977), 307977);
  assert.strictEqual(ctx.parseDurationMs(0), 0);
  assert.strictEqual(ctx.parseDurationMs(null), 0);

  // isSoundCloudUrl
  assert.strictEqual(ctx.isSoundCloudUrl('https://soundcloud.com/skrillex/cinema'), true);
  assert.strictEqual(ctx.isSoundCloudUrl('http://m.soundcloud.com/artist/track'), true);
  assert.strictEqual(ctx.isSoundCloudUrl('https://youtube.com/watch?v=123'), false);
  assert.strictEqual(ctx.isSoundCloudUrl('skrillex cinema remix'), false);

  // extractTrackId
  assert.strictEqual(ctx.extractTrackId('24715050'), '24715050');
  assert.strictEqual(ctx.extractTrackId('293'), '293', 'songs from the first years have short IDs');
  assert.strictEqual(ctx.extractTrackId('soundcloud:tracks:24715050'), '24715050');
  assert.strictEqual(ctx.extractTrackId('invalid_id'), '');

  // chooseArtworkUrl (-large.<ext> / -t500x500.<ext> -> -t1080x1080.<same ext>)
  const artLarge = 'https://i1.sndcdn.com/artworks-000080856705-uztc0k-large.jpg';
  assert.strictEqual(ctx.chooseArtworkUrl(artLarge), 'https://i1.sndcdn.com/artworks-000080856705-uztc0k-t1080x1080.jpg');
  assert.strictEqual(
    ctx.chooseArtworkUrl('https://i1.sndcdn.com/artworks-FyZNChrD0RR5RHmw-mOVeHA-large.png'),
    'https://i1.sndcdn.com/artworks-FyZNChrD0RR5RHmw-mOVeHA-t1080x1080.png'
  );
  assert.strictEqual(
    ctx.chooseArtworkUrl('https://i1.sndcdn.com/artworks-kckNjj7XE8LiAfBT-lCpzzA-t500x500.jpg'),
    'https://i1.sndcdn.com/artworks-kckNjj7XE8LiAfBT-lCpzzA-t1080x1080.jpg'
  );
  // default avatar with underscore (_large.png) and non-matching URLs stay unchanged
  assert.strictEqual(
    ctx.chooseArtworkUrl('https://a1.sndcdn.com/images/default_avatar_large.png'),
    'https://a1.sndcdn.com/images/default_avatar_large.png'
  );
  assert.strictEqual(
    ctx.chooseArtworkUrl('https://example.com/cover.jpg'),
    'https://example.com/cover.jpg'
  );
  assert.strictEqual(ctx.chooseArtworkUrl('', null), '');

  // fallback to avatar url when artwork is null
  const avatarLarge = 'https://i1.sndcdn.com/avatars-2E03CZsylPtx04BH-IAcNiw-large.jpg';
  assert.strictEqual(ctx.chooseArtworkUrl(null, avatarLarge), 'https://i1.sndcdn.com/avatars-2E03CZsylPtx04BH-IAcNiw-t1080x1080.jpg');

  // parseTrackCard
  const mockTrack = {
    id: 24715050,
    title: 'Cinema (Skrillex Remix)',
    user: { username: 'Skrillex' },
    duration: 307977,
    artwork_url: artLarge,
    permalink_url: 'https://soundcloud.com/skrillex/cinema',
  };
  const card = ctx.parseTrackCard(mockTrack);
  assert.strictEqual(card.id, '24715050');
  assert.strictEqual(card.title, 'Cinema (Skrillex Remix)');
  assert.strictEqual(card.artist, 'Skrillex');
  assert.strictEqual(card.durationMs, 307977);
  assert.strictEqual(card.artworkUrl, 'https://i1.sndcdn.com/artworks-000080856705-uztc0k-t1080x1080.jpg');
  assert.strictEqual(card.webUrl, 'https://soundcloud.com/skrillex/cinema');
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
      if (url.includes('/resolve')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            kind: 'track',
            id: 24715050,
            title: 'Cinema (Skrillex Remix)',
            user: { username: 'Skrillex' },
            duration: 307977,
          }),
        };
      }
      if (url.includes('/search/tracks')) {
        const dummyCollection = [];
        for (let i = 0; i < 20; i++) {
          dummyCollection.push({
            id: 1000 + i,
            title: `Track ${i}`,
            user: { username: `Artist ${i}` },
            duration: 180000,
          });
        }
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({ collection: dummyCollection }),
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
  const urlRes = ctx.execute({ query: 'https://soundcloud.com/skrillex/cinema' });
  assert.strictEqual(urlRes.status, 'ok');
  assert.strictEqual(urlRes.data.sections[0].items.length, 1);
  assert.strictEqual(urlRes.data.sections[0].items[0].id, '24715050');
  assert.strictEqual(urlRes.data.sections[0].items[0].title, 'Cinema (Skrillex Remix)');

  // 3c. Search query with pagination token
  const searchRes = ctx.execute({ query: 'skrillex' });
  assert.strictEqual(searchRes.status, 'ok');
  assert.strictEqual(searchRes.data.sections.flatMap(s => s.items).length, 20);
  assert.strictEqual(searchRes.data.next, '20');
});

// 4. stream.js resolution & error handling
test('stream.js: resolves HLS stream URL and maps error kinds', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  let suffix = '?expires=1893957152';
  let mediaCalls = 0;
  let mockTrackData = {
    id: 24715050,
    policy: 'ALLOW',
    streamable: true,
    media: {
      transcodings: [
        {
          preset: 'aac_160k',
          url: 'https://api-v2.soundcloud.com/media/transcoding_1',
          format: { protocol: 'hls', mime_type: 'audio/mp4; codecs="mp4a.40.2"' },
        },
      ],
    },
  };

  let mockStatus = 200;

  const sandbox = {
    Date: { now: () => 1800000000000 },
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: (url) => {
      if (url.includes('/tracks/')) {
        return {
          status: mockStatus,
          ok: mockStatus === 200,
          text: () => JSON.stringify(mockTrackData),
        };
      }
      if (url.includes('/media/')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            url: 'https://playback.media-streaming.soundcloud.cloud/playlist.m3u8' +
              (Array.isArray(suffix) ? suffix[mediaCalls++] : suffix),
          }),
        };
      }
      return { status: 404, ok: false, text: () => '' };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 4a. Successful stream resolution
  const okRes = ctx.execute({ id: '24715050' });
  assert.strictEqual(okRes.status, 'ok');
  assert.ok(okRes.data.url.includes('playlist.m3u8'));
  assert.strictEqual(okRes.data.bitrate, 160000);
  assert.strictEqual(okRes.data.expiresAtMs, 1893957152000);
  suffix = '';
  const untimed = ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(untimed.status, 'ok', 'soundcloud accepts URL without expiry');
  assert.strictEqual(untimed.data.expiresAtMs, 1800000000000 + 2 * 3600000);
  suffix = '?expires=1800000045';
  const play = () => ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(play().status, 'ok', '03d-4 SoundCloud 45s');
  suffix = '?expires=1799999999';
  assert.strictEqual(play().opts.kind, 'unavailable');
  mockTrackData.media.transcodings.push({ ...mockTrackData.media.transcodings[0], url: 'https://api-v2.soundcloud.com/media/second' });
  suffix = ['?expires=1799999999', '?expires=1800000045'];
  assert.strictEqual(play().data.expiresAtMs, 1800000045000);
  assert.strictEqual(mediaCalls, 2);

  // 4b. SNIP policy (SoundCloud Go+ required) -> restricted kind
  mockTrackData.policy = 'SNIP';
  const authRes = ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(authRes.status, 'scriptError');
  assert.strictEqual(authRes.opts.kind, 'restricted');

  // 4c. BLOCK policy (Region locked) -> restricted kind
  mockTrackData.policy = 'BLOCK';
  const blockRes = ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(blockRes.status, 'scriptError');
  assert.strictEqual(blockRes.opts.kind, 'restricted');

  // 4d. streamable: false -> unsupported kind
  mockTrackData.policy = 'ALLOW';
  mockTrackData.streamable = false;
  const unsuppRes = ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(unsuppRes.status, 'scriptError');
  assert.strictEqual(unsuppRes.opts.kind, 'unsupported');

  // 4e. 404 Not Found -> unavailable kind
  mockStatus = 404;
  const notFoundRes = ctx.execute({ id: '999999', fresh: true });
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
  let mockStatus = 200;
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
    fetch: (url) => {
      fetchCount++;
      if (url.includes('/tracks/')) {
        return {
          status: mockStatus,
          ok: mockStatus === 200,
          text: () => JSON.stringify({
            id: 24715050,
            policy: 'ALLOW',
            streamable: true,
            media: {
              transcodings: [
                {
                  preset: 'aac_160k',
                  url: 'https://api-v2.soundcloud.com/media/transcoding',
                  format: { protocol: 'hls' },
                },
              ],
            },
          }),
        };
      }
      return {
        status: 200,
        ok: true,
        text: () => JSON.stringify({
          url: `https://playback.media-streaming.soundcloud.cloud/stream_${++streamCount}.m3u8?expires=${Math.floor(Date.now() / 1000) + 7200}`,
        }),
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 1. Initial call: network fetched and cached
  const r1 = ctx.execute({ id: '24715050' });
  assert.strictEqual(r1.status, 'ok');
  assert.ok(fetchCount >= 1);
  assert.ok(r1.data.url.includes('stream_1.m3u8'));

  // 2. Second normal call: must hit cache without network
  fetchCount = 0;
  const r2 = ctx.execute({ id: '24715050' });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Must hit cache');
  assert.ok(r2.data.url.includes('stream_1.m3u8'));

  // 3. fresh: true call: bypasses cache and updates cache
  fetchCount = 0;
  const r3 = ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(r3.status, 'ok');
  assert.ok(fetchCount >= 1, 'Must bypass cache when fresh: true');
  assert.ok(r3.data.url.includes('stream_2.m3u8'));

  // 4. Next normal call: receives updated cache
  fetchCount = 0;
  const r4 = ctx.execute({ id: '24715050' });
  assert.strictEqual(r4.status, 'ok');
  assert.strictEqual(fetchCount, 0);
  assert.ok(r4.data.url.includes('stream_2.m3u8'));

  const fetch = ctx.fetch;
  ctx.fetch = () => { throw new Error('offline'); };
  assert.throws(() => ctx.execute({ id: '24715050', fresh: true }), /offline/);
  assert.strictEqual(ctx.cacheGet('st:24715050'), null);
  ctx.fetch = fetch;
  assert.strictEqual(ctx.execute({ id: '24715050' }).status, 'ok');

  // 5. fresh: true call that fails: evicts old cache
  mockStatus = 404;
  fetchCount = 0;
  const r5 = ctx.execute({ id: '24715050', fresh: true });
  assert.strictEqual(r5.status, 'scriptError');
  assert.strictEqual(ctx.cacheGet('st:24715050'), null, 'Old cache entry must be evicted on fresh failure');

  // 6. Next call after eviction must attempt network
  fetchCount = 0;
  const r6 = ctx.execute({ id: '24715050' });
  assert.strictEqual(r6.status, 'scriptError');
  assert.ok(fetchCount >= 1, 'Must attempt network because cache was evicted');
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

// Snippet-only (policy SNIP) tracks are 30 s previews: never listed as songs.
test('parseTrackCard drops SNIP and BLOCK tracks, keeps ALLOW', () => {
  const ctx = vm.createContext({ fetch: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  assert.strictEqual(ctx.parseTrackCard({ id: 1, title: 'a', duration: 30000, full_duration: 170000, policy: 'SNIP' }), null);
  assert.strictEqual(ctx.parseTrackCard({ id: 2, title: 'b', duration: 1000, policy: 'BLOCK' }), null);
  // An upload SoundCloud could not process: no length, no stream.
  assert.strictEqual(ctx.parseTrackCard({ id: 4, title: 'd', duration: 0, policy: 'ALLOW', state: 'failed' }), null);
  const ok = ctx.parseTrackCard({ id: 3, title: 'c', duration: 200000, full_duration: 199990, policy: 'ALLOW' });
  assert.strictEqual(ok.durationMs, 200000);
});

test('resolve.js: the API gets the bare host and no trailing slash', () => {
  for (const [link, sent] of [['https://soundcloud.com/name/', 'https://soundcloud.com/name'], ['https://soundcloud.com/name/?si=x', 'https://soundcloud.com/name?si=x'], ['https://www.soundcloud.com/name', 'https://soundcloud.com/name'], ['https://m.soundcloud.com/name/', 'https://soundcloud.com/name']]) {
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

// 7. Live integration test with real SoundCloud API
liveTest('Live integration test: search and stream resolution', () => {
  // Search live tracks
  // Three searches in one run, and this harness ignores `fetch`'s timeout: more than its 15 s.
  const searchResult = runLive(runScript, 'search.js', { query: 'alan walker' }, { deadlineSec: 40 });
  assert.strictEqual(searchResult.result.status, 'ok');
  const items = searchResult.result.data.sections.flatMap(s => s.items).filter(c => c.kind === 'track');
  assert.ok(items.length > 0, 'Live search should return at least 1 track');
  const firstTrack = items[0];
  assert.ok(firstTrack.id);
  assert.ok(firstTrack.title);
  assert.ok(firstTrack.artworkUrl);
  console.log(`  Live track found: "${firstTrack.title}" by ${firstTrack.artist} (id: ${firstTrack.id})`);

  // Stream live track
  const streamResult = runLive(runScript, 'stream.js', { id: firstTrack.id });
  assert.strictEqual(streamResult.result.status, 'ok');
  assert.ok(streamResult.result.data.url.startsWith('http'), 'Stream URL must be valid HTTP(S) URL');
  assert.ok(streamResult.result.data.bitrate >= 96000);
  console.log(`  Live stream resolved: ${streamResult.result.data.url.slice(0, 70)}...`);
});

// Live: every track card of the tabs, a playlist and related has a real duration, never a 30 s preview.
liveTest('Live integration test: track cards have durations, no snippet previews', () => {
  const tracksOf = (data) => { const a = []; (function w(o) { if (o && typeof o === 'object') { if (o.kind === 'track') a.push(o); for (const k in o) w(o[k]); } })(data); return a; };
  const trending = runLive(runScript, 'tab.js', { input: 'trending', next: null }, { pluginSlug: 'soundcloud' });
  assert.strictEqual(trending.result.status, 'ok');
  const cards = tracksOf(trending.result.data);
  assert.ok(cards.length > 0);
  assert.strictEqual(cards.filter((c) => !(c.durationMs > 0)).length, 0);
  assert.strictEqual(cards.filter((c) => c.durationMs === 30000).map((c) => c.title).length, 0);
  const pls = runLive(runScript, 'tab.js', { input: 'playlists', next: null }, { pluginSlug: 'soundcloud' });
  const pl = pls.result.data.items.find((i) => i.kind === 'playlist');
  assert.ok(pl && pl.id, 'expected a playlist to check track durations');
  const full = runLive(runScript, 'playlist.js', { id: pl.id }, { pluginSlug: 'soundcloud' });
  assert.strictEqual(full.result.status, 'ok');
  const tr = full.result.data.tracks;
  assert.strictEqual(tr.filter((c) => !(c.durationMs > 0) || !c.title || c.title === 'Untitled').length, 0);
  assert.ok(tr.length > 0, 'expected playlist tracks');
});

// 8. Test all new source specification scripts
test('genre.js returns a list of genres', () => {
  const genreRes = runScript('genre.js', {}, { pluginSlug: 'soundcloud' });
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
});

liveTest('Live: autocomplete and linked items follow the source contract', () => {
  // autocomplete
  const autoRes = runLive(runScript, 'autocomplete.js', { query: 'alan' }, { pluginSlug: 'soundcloud' });
  assert.strictEqual(autoRes.result.status, 'ok');
  assert.ok(Array.isArray(autoRes.result.data));


  // related
  const relRes = runLive(runScript, 'related.js', { id: '1204583251' }, { pluginSlug: 'soundcloud' });
  assert.strictEqual(relRes.result.status, 'ok');
  assert.ok(Array.isArray(relRes.result.data.items));

  // resolve
  const resolveRes = runLive(runScript, 'resolve.js', { url: 'https://soundcloud.com/spinninrecords/alok-alan-walker-headlights-feat-kiddo-listen-link' }, { pluginSlug: 'soundcloud' });
  assert.strictEqual(resolveRes.result.status, 'ok');
  assert.strictEqual(resolveRes.result.data.kind, 'track');
});

// 9. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses trending/playlists', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['trending', 'playlists']);
  assert.ok(homeRes.data.every((t) => t.script === 'tab' && t.title && t.title.length <= 50));

  const mockTracks = Array.from({ length: 20 }, (_, i) => ({
    id: 1000 + i,
    title: `Track ${i}`,
    user: { id: 1, username: 'Artist' },
    duration: 200000,
    permalink_url: `https://soundcloud.com/artist/track-${i}`,
  }));
  const mockPlaylists = [{
    id: 9001,
    title: 'Hot Playlist',
    user: { id: 2, username: 'Curator' },
    track_count: 12,
    permalink_url: 'https://soundcloud.com/curator/sets/hot',
  }];

  const requests = [];
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      requests.push(url);
      if (url.includes('/search/playlists')) {
        return { status: 200, ok: true, text: () => JSON.stringify({ collection: mockPlaylists }) };
      }
      if (url.includes('/charts')) {
        // A chart row wraps its track: {track: {...}}.
        return { status: 200, ok: true, text: () => JSON.stringify({ collection: mockTracks.map((t) => ({ track: t })) }) };
      }
      return { status: 404, ok: false, text: () => '{}' };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const tr = tabCtx.execute({ input: 'trending', next: null });
  assert.strictEqual(tr.status, 'ok');
  assert.strictEqual(tr.data.items.length, 20);
  assert.strictEqual(tr.data.next, '20');
  assert.strictEqual(tr.data.items[0].kind, 'track');
  // "Thịnh hành" is the real trending chart, not a keyword track search.
  assert.ok(requests[0].includes('/charts?kind=trending'), requests[0]);
  assert.ok(!requests.some((u) => u.includes('/search/tracks')), 'no keyword track search');

  const pl = tabCtx.execute({ input: 'playlists', next: null });
  assert.strictEqual(pl.status, 'ok');
  assert.strictEqual(pl.data.items.length, 1);
  assert.strictEqual(pl.data.items[0].kind, 'playlist');
  assert.strictEqual(pl.data.next, null);

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 10. Live integration test for tab.js
liveTest('Live integration test: tab.js trending and playlists', () => {
  for (const which of ['trending', 'playlists']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'soundcloud' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
  }
});

// 11. The app's own reader rules for home.js and every tab.
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('soundcloud');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    validated(validateTabs('soundcloud', home.tabs, { pages: 2 }), 'Tabs');
  });
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('soundcloud', 'lofi', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('Playlist continuation only returns the remaining tracks', () => {
  const tracks = Array.from({ length: 201 }, (_, i) => ({ id: i + 1, title: 'Song ' + i }));
  const page = next => require('../../harness/script_runner').runScript(
    'streaming/soundcloud', 'playlist.js', { id: '1001', next },
    () => ({ json: { title: 'Set', tracks } })).result.data;
  const first = page(null);
  assert.strictEqual(first.info.title, 'Set');
  assert.strictEqual(first.tracks.length, 200);
  assert.strictEqual(first.next, '200');
  const last = page(first.next);
  assert.strictEqual(last.info, undefined);
  assert.deepStrictEqual(last.tracks.map(track => track.id), ['201']);
  assert.strictEqual(last.next, null);
});

test('F3: one SoundCloud budget includes discovery, retry, media and batches', () => {
  const run = (file, reply) => require('../../harness/script_runner').runScript(
    'streaming/soundcloud', file + '.js', { id: '123', query: 'song' }, url => {
      if (url === 'https://soundcloud.com') return { text: [1, 2, 3, 4].map(i =>
        '"https://a-v2.sndcdn.com/assets/' + i + '.js"').join(' ') };
      if (url.includes('/assets/')) return { text: '' };
      return reply(url);
    }, { storage: { 'sc:client_id': JSON.stringify({ e: 4e12, v: 'a'.repeat(32) }) } });
  const transcodings = Array.from({ length: 8 }, (_, i) => ({
    url: 'https://api-v2.soundcloud.com/media/' + i, format: { protocol: 'hls' },
  }));
  const got = run('stream', url => url.includes('/tracks/')
    ? { json: { media: { transcodings } } } : { status: 401 });
  assert.strictEqual(got.calls.length, 10, 'F3 total including four assets');
  assert.strictEqual(got.calls.filter(c => c.url.includes('/assets/')).length, 4);
  assert.strictEqual(got.result.kind, 'unavailable');
  assert.match(got.result.message, /budget/);
  for (const file of ['playlist', 'album']) {
    let first = true;
    const page = run(file, url => {
      if (first) { first = false; return { status: 401 }; }
      if (url.includes('/playlists/')) return { json: { tracks: Array.from({ length: 200 }, (_, i) => ({ id: i + 1 })) } };
      return { json: new URL(url).searchParams.get('ids').split(',').map(id => ({ id, title: id })) };
    });
    assert.strictEqual(page.calls.length, 10);
    assert.strictEqual(page.result.data.next, '150');
    assert.strictEqual(page.result.data.tracks.at(-1).title, '150');
  }
  for (const file of ['artist', 'search']) {
    const page = run(file, url => /search\/tracks|users\/123\?/.test(url)
      ? { json: { id: 123, collection: [{ id: 1, title: 'song' }] } } : { status: 401 });
    assert.ok(page.calls.length <= 10);
    assert.strictEqual(page.calls.filter(c => c.url.includes('/assets/')).length, 4);
  }
});

summary(passed => `\nAll ${passed} SoundCloud tests passed successfully.`);
