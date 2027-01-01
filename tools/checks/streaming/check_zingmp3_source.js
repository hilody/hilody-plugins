// Smoke test and offline unit test for ZingMP3 source plugin: `node tools/checks/streaming/check_zingmp3_source.js`
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

// Search result kinds: the app maps its chips to filters by a section's `more.filter` alone.
{
  const assert = require('assert');
  const { runScript } = require('../../harness/script_runner');
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
  const shape = (data) => (data.sections || []).map((s) => [s.layout,
    [...new Set(s.items.map((c) => c.kind))].join('+'), s.items.length, s.more ? s.more.filter : null]);
  const chips = (data) => data.sections.filter((s) => s.more).map((s) => s.more.filter);
  const raw = {
    tracks: (i) => ({ encodeId: `t${i}`, title: `T${i}`, artistsNames: 'A' }),
    // Albums come as playlists too: one card kind.
    playlists: (i) => ({ encodeId: `p${i}`, title: `P${i}`, isAlbum: i % 2 === 0 }),
    artists: (i) => ({ alias: `u${i}`, name: `U${i}` }),
  };
  const isApi = (url) => url.includes('/api/v2/');
  const list = (items) => ({ err: 0, data: { items } });
  const hex = { toString: () => 'x' };
  const serve = (over = {}) => (url, options) => {
    if (!isApi(url)) return { text: '', headers: { 'set-cookie': 'zmp3_rqid=x' } };
    const type = url.endsWith('/search/multi') ? 'multi' : options.queries.type;
    if (type === 'song') return over.tracksReply || { json: list(over.tracks || many(3, raw.tracks)) };
    if (over.extra === 'throw') throw new Error('down');
    if (over.extra) return over.extra;
    if (type === 'multi') return { json: { err: 0, data: { playlists: many(12, raw.playlists), artists: many(12, raw.artists) } } };
    return { json: list(many(12, raw[`${type}s`])) };
  };
  const search = (input, answer) => runScript('streaming/zingmp3-source', 'search.js', input, answer, { globals: { CryptoJS: { SHA256: () => hex, HmacSHA512: () => hex } } });
  const run = (input, over) => search(input, serve(over));
  const songs = ['list', 'track', 2, 'songs'];
  const top = ['top', 'track', 1, null];

  const all = run({ query: 'a' });
  assert.deepStrictEqual(shape(all.result.data), [top, songs, ['list', 'playlist', 10, 'playlists'], ['shelf', 'artist', 10, 'artists']]);
  assert.deepStrictEqual(chips(all.result.data), all.result.data.filters.map((f) => f.input));
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { songs: 'track', playlists: 'playlist', artists: 'artist' },
    (filter) => run({ query: 'a', filter }).result.data);
  assert.strictEqual(all.result.data.items.length, 3);
  assert.strictEqual(all.calls.filter((c) => isApi(c.url)).length, 2);
  const one = run({ query: 'a' }, { tracks: many(1, raw.tracks) });
  assert.deepStrictEqual(shape(one.result.data)[0], ['top', 'track', 1, 'songs']);
  assert.strictEqual(chips(one.result.data).filter((f) => f === 'songs').length, 1);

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
    const got = runScript('streaming/zingmp3-source', 'search.js', { query: 'a' }, (url, options) => {
      const reply = serve()(url, options);
      if (isApi(url) && options.timeout === undefined) clock += songsTook;
      return reply;
    }, { globals: { CryptoJS: { SHA256: () => hex, HmacSHA512: () => hex }, Date: { now: () => clock } } });
    const extras = got.calls.filter((c) => isApi(c.url)).slice(1);
    assert.strictEqual(extras.length > 0, timeout !== null);
    assert.ok(extras.every((c) => c.options.timeout === timeout));
    assert.deepStrictEqual(shape(got.result.data).slice(0, 2), [top, songs]);
  }

  // A hung extra request costs at most 3 s, and the songs stay.
  {
    let clock = 0;
    let songsAt = null;
    const got = runScript('streaming/zingmp3-source', 'search.js', { query: 'a' }, (url, options) => {
      if (songsAt === null && options.queries && options.queries.type === 'song') {
        clock += 1000;
        songsAt = clock;
        return serve()(url, options);
      }
      if (songsAt === null) return serve()(url, options);
      clock += options.timeout || 90000;
      throw new Error('timeout');
    }, { globals: { CryptoJS: { SHA256: () => hex, HmacSHA512: () => hex }, Date: { now: () => clock } } });
    assert.ok(clock - songsAt <= 3001, `extras took ${clock - songsAt} ms`);
    assert.deepStrictEqual(shape(got.result.data), [top, songs]);
  }

  // A chip and a later page: one request, no extra sections.
  {
    const got = run({ query: 'a', filter: 'playlists' });
    assert.deepStrictEqual(shape(got.result.data), [['list', 'playlist', 12, null]]);
    assert.strictEqual(got.result.data.sections[0].title, 'Playlist & Album');
    assert.deepStrictEqual(got.result.data.items, got.result.data.sections[0].items);
    assert.strictEqual(got.result.data.next, null);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
    assert.strictEqual(run({ query: 'a', filter: 'playlists' }, { extra: { status: 500 } }).result.ok, false);
  }
  {
    const got = run({ query: 'a', filter: 'artists' });
    assert.deepStrictEqual(shape(got.result.data), [['list', 'artist', 12, null]]);
    assert.strictEqual(got.result.data.sections[0].title, 'Nghệ sĩ');
    assert.deepStrictEqual(got.result.data.items, got.result.data.sections[0].items);
    assert.strictEqual(got.result.data.next, null);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
    assert.strictEqual(run({ query: 'a', filter: 'artists' }, { extra: { status: 500 } }).result.ok, false);
  }
  for (const input of [{ query: 'a', filter: 'songs' }, { query: 'a', next: '2' }]) {
    const got = run(input);
    assert.strictEqual(got.result.data.sections, undefined);
    assert.deepStrictEqual([...new Set(got.result.data.items.map((c) => c.kind))], ['track']);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
  }
  // A new session for the extra search, and its retry, end inside the same 3 s.
  {
    let clock = 1000;
    let refused = false;
    const seen = [];
    runScript('streaming/zingmp3-source', 'search.js', { query: 'a' }, (url, options) => {
      if (options.queries && options.queries.type === 'song') return serve()(url, options);
      seen.push(options.timeout);
      clock += 1000;
      if (url.endsWith('/search/multi') && !refused) { refused = true; return { json: { err: -201 } }; }
      return serve()(url, options);
    }, { storage: { zmp3_rqid: 'old', zmp3_rqidAt: '1' }, globals: { CryptoJS: { SHA256: () => hex, HmacSHA512: () => hex }, Date: { now: () => clock } } });
    assert.deepStrictEqual(seen, [3000, 2000, 1000]);
  }
  // The unfiltered page never reads what the old version remembered under its key.
  {
    const storage = { 'zmp3:s2:q:a:f:': JSON.stringify({ e: 4e12, v: { items: [] } }) };
    const got = runScript('streaming/zingmp3-source', 'search.js', { query: 'a' }, serve(), { globals: { CryptoJS: { SHA256: () => hex, HmacSHA512: () => hex } }, storage });
    assert.ok(got.calls.length > 0);
    assert.ok(got.result.data.sections.length > 0);
  }
  // A chip with a full page offers the next one, and that one asks from there.
  for (const [filter, first, second] of [['playlists', '2', '3'], ['artists', '2', '3']]) {
    const full = { extra: { json: list(many(20, raw[filter])) } };
    const page = run({ query: 'a', filter }, full);
    assert.strictEqual(page.result.data.next, first);
    const after = run({ query: 'a', filter, next: first }, full);
    assert.strictEqual(after.result.data.next, second);
    const asked = (got) => got.calls.find((c) => isApi(c.url)).options.queries.page;
    assert.deepStrictEqual([asked(page), asked(after)], [1, 2]);
  }
  console.log('✓ search: one section per chip, extras are best effort, chips and pages unchanged');
}

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/zingmp3-source/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://zingmp3.vn/bai-hat/Ten-Bai/ZW79ZBE8.html',
    'https://zingmp3.vn/album/Ten/ZWZB969E.html',
    'https://zingmp3.vn/playlist/Ten/ZWZB969E.html',
    'https://zingmp3.vn/video-clip/Ten/ZW79ZBE8.html',
    'https://zingmp3.vn/nghe-si/Son-Tung-M-TP',
    'https://m.zingmp3.vn/bai-hat/x/ZW79ZBE8.html?st=1',
    'https://zingmp3.vn/embed/song/ZW79ZBE8.html',
    'https://zingmp3.vn/lyric/x/ZW79ZBE8.html',
    'https://zingmp3.vn/karaoke/x/ZW79ZBE8.html',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://zingmp3.vn/zing-chart',
    'https://zingmp3.vn/tim-kiem/tat-ca?q=a',
    'https://zingmp3.vn/the-loai-album',
    'https://zingmp3.vn/the-loai-album/Pop/IWZ9Z09Z.html',
    'https://zingmp3.vn/hub',
    'https://zingmp3.vn/hub/Ten/IWZ9Z09Z.html',
    'https://zingmp3.vn/top100',
    'https://zingmp3.vn/Son-Tung-M-TP',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'zingmp3-source');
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
  assert.strictEqual(manifest.metadata.name, 'ZingMP3');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.ok(Array.isArray(manifest.metadata.hosts));
  assert.ok(manifest.metadata.hosts.includes('zingmp3.vn'));
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.stream, 'stream.js');
  assert.ok(manifest.config && manifest.config.apiKey && manifest.config.secretKey);
});

// 2. Unit tests for common helpers & HMAC signing
test('common.js: encodeId extraction and zingSig signature generation', () => {
  const sandbox = {
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        sandbox.CryptoJS = {
          SHA256: (s) => ({ toString: () => crypto.createHash('sha256').update(String(s)).digest('hex') }),
          HmacSHA512: (m, sec) => ({ toString: () => crypto.createHmac('sha512', String(sec)).update(String(m)).digest('hex') }),
        };
      }
    },
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // extractEncodeId
  assert.strictEqual(ctx.extractEncodeId('ZWZB96AB'), 'ZWZB96AB');
  assert.strictEqual(ctx.extractEncodeId('https://zingmp3.vn/bai-hat/waiting-for-you/ZWZB96AB.html'), 'ZWZB96AB');
  assert.strictEqual(ctx.extractEncodeId('invalid_query'), '');

  // zingSig verification
  const sig = ctx.zingSig('/song/get/streaming', { id: 'ZWZB96AB', ctime: '1793950138', version: '1.22.4' }, 'acOrvUS15XRW2o9JksiK1KgQ6Vbds8ZW');
  assert.strictEqual(typeof sig, 'string');
  assert.strictEqual(sig.length, 128); // SHA-512 hex is 128 chars

  // upgradeArtworkUrl (w240_r1x1_jpeg -> w1080_r1x1_jpeg, png/webp, non-matching, missing)
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://photo-resize-zmp3.zmdcdn.me/w240_r1x1_jpeg/cover/a/b/c.jpg'),
    'https://photo-resize-zmp3.zmdcdn.me/w1080_r1x1_jpeg/cover/a/b/c.jpg'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://photo-resize-zmp3.zmdcdn.me/w165_r1x1_png/avatars/a.png'),
    'https://photo-resize-zmp3.zmdcdn.me/w1080_r1x1_png/avatars/a.png'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://other.example.com/w240_r1x1_jpeg/a.jpg'),
    'https://other.example.com/w240_r1x1_jpeg/a.jpg'
  );
  assert.strictEqual(ctx.upgradeArtworkUrl(''), '');
  assert.strictEqual(ctx.upgradeArtworkUrl(null), '');
  assert.strictEqual(
    ctx.parsePlaylistCard({ encodeId: 'PL1', title: 'Top', thumbnailM: 'https://photo-resize-zmp3.zmdcdn.me/w240_r1x1_jpeg/pl.jpg' }).artworkUrl,
    'https://photo-resize-zmp3.zmdcdn.me/w1080_r1x1_jpeg/pl.jpg'
  );
  assert.strictEqual(
    ctx.parseArtistCard({ alias: 'mono', name: 'MONO', thumbnailM: 'https://photo-resize-zmp3.zmdcdn.me/w240_r1x1_jpeg/ar.jpg' }).artworkUrl,
    'https://photo-resize-zmp3.zmdcdn.me/w1080_r1x1_jpeg/ar.jpg'
  );
});

// 3. search.js parser & query handling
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
          SHA256: (s) => ({ toString: () => crypto.createHash('sha256').update(String(s)).digest('hex') }),
          HmacSHA512: (m, sec) => ({ toString: () => crypto.createHmac('sha512', String(sec)).update(String(m)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => 'fake_rqid', setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: (url) => {
      if (url === 'https://zingmp3.vn/' || url === 'https://zingmp3.vn') {
        return {
          status: 200,
          ok: true,
          header: (n) => (n === 'set-cookie' ? 'zmp3_rqid=fake_cookie; Path=/' : null),
          text: () => '<html></html>',
        };
      }
      if (url.includes('/song/get/info')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          text: () => JSON.stringify({
            err: 0,
            data: {
              encodeId: 'ZWZB96AB',
              title: 'Waiting For You',
              artistsNames: 'MONO',
              duration: 266,
              thumbnailM: 'https://photo-resize-zmp3.zmdcdn.me/w240_r1x1_jpeg/cover.jpg',
            },
          }),
        };
      }
      if (url.includes('/search')) {
        const dummyItems = [];
        for (let i = 0; i < 20; i++) {
          dummyItems.push({
            encodeId: `SONG_${i}`,
            title: `Bài hát ${i}`,
            artistsNames: `Ca sĩ ${i}`,
            duration: 200,
          });
        }
        return {
          status: 200,
          ok: true,
          header: () => null,
          text: () => JSON.stringify({
            err: 0,
            data: { items: dummyItems },
          }),
        };
      }
      return { status: 404, ok: false, header: () => null, text: () => '' };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  // 3a. Direct song link
  const directRes = ctx.execute({ query: 'https://zingmp3.vn/bai-hat/waiting-for-you/ZWZB96AB.html' });
  assert.strictEqual(directRes.status, 'ok');
  assert.strictEqual(directRes.data.items.length, 1);
  assert.strictEqual(directRes.data.items[0].id, 'ZWZB96AB');

  // 3b. Search query with pagination token
  const searchRes = ctx.execute({ query: 'mono' });
  assert.strictEqual(searchRes.status, 'ok');
  assert.strictEqual(searchRes.data.items.length, 20);
  assert.strictEqual(searchRes.data.next, '2');
});

// 4. stream.js resolution & VIP handling
test('stream.js: resolves direct CDN stream URL and handles VIP restriction', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  let mockStreamingData = {
    '128': 'https://a128-z3.zmdcdn.me/audio.mp3?authen=exp=1794122958~acl=/*',
  };

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        sandbox.CryptoJS = {
          SHA256: (s) => ({ toString: () => crypto.createHash('sha256').update(String(s)).digest('hex') }),
          HmacSHA512: (m, sec) => ({ toString: () => crypto.createHmac('sha512', String(sec)).update(String(m)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: {
      getItem: (k) => {
        if (k === 'zmp3_rqid') return 'fake_rqid';
        if (k === 'zmp3_rqidAt') return String(Date.now());
        return null;
      },
      setItem: () => {},
      removeItem: () => {},
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => ({
      status: 200,
      ok: true,
      header: () => null,
      text: () => JSON.stringify({
        err: 0,
        data: mockStreamingData,
      }),
    }),
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 4a. Successful stream resolution
  const okRes = ctx.execute({ id: 'ZWZB96AB' });
  assert.strictEqual(okRes.status, 'ok');
  assert.ok(okRes.data.url.includes('audio.mp3'));
  assert.strictEqual(okRes.data.mimeType, 'audio/mpeg');
  assert.strictEqual(okRes.data.bitrate, 128000);
  assert.strictEqual(okRes.data.expiresAtMs, 1794122958000);

  // 4b. VIP restricted song
  mockStreamingData = { '128': '', '320': 'VIP' };
  const vipRes = ctx.execute({ id: 'ZWZB96AB', fresh: true });
  assert.strictEqual(vipRes.status, 'scriptError');
  assert.strictEqual(vipRes.opts.kind, 'auth');
});

// 5. stream.js cache contract
test('stream.js: cache hit on repeat call', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const memStore = {
    zmp3_rqid: 'fake_rqid',
    zmp3_rqidAt: String(Date.now()),
  };
  let fetchCount = 0;

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        sandbox.CryptoJS = {
          SHA256: (s) => ({ toString: () => crypto.createHash('sha256').update(String(s)).digest('hex') }),
          HmacSHA512: (m, sec) => ({ toString: () => crypto.createHmac('sha512', String(sec)).update(String(m)).digest('hex') }),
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
        header: () => null,
        text: () => JSON.stringify({
          err: 0,
          data: { '128': 'https://a128.zmdcdn.me/song.mp3?authen=exp=1894122958' },
        }),
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const r1 = ctx.execute({ id: 'ZWZB96AB' });
  assert.strictEqual(r1.status, 'ok');
  assert.strictEqual(fetchCount, 1);

  fetchCount = 0;
  const r2 = ctx.execute({ id: 'ZWZB96AB' });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Must hit cache');
});

// 6. Live integration test with real ZingMP3 API
test('playlist and track cards list each artist with their own id', () => {
  const ctx = vm.createContext({ load: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const plain = (v) => JSON.parse(JSON.stringify(v));
  const artists = [{ name: 'Sơn Tùng M-TP', alias: 'Son-Tung-M-TP' }, { name: 'Tyga', id: 'IWZ9Z0B7' }];
  const want = [{ id: 'Son-Tung-M-TP', title: 'Sơn Tùng M-TP' }, { id: 'IWZ9Z0B7', title: 'Tyga' }];
  for (const card of [
    ctx.parsePlaylistCard({ encodeId: 'P1', title: 'P', artistsNames: 'Sơn Tùng M-TP, Tyga', artists }),
    ctx.parsePlaylistCard({ encodeId: 'P2', title: 'P', artists }),
    ctx.parseTrackCard({ encodeId: 'S1', title: 'S', artistsNames: 'Sơn Tùng M-TP, Tyga', artists }),
  ]) {
    assert.strictEqual(card.artist, 'Sơn Tùng M-TP, Tyga');
    assert.deepStrictEqual(plain(card.artists), want);
  }
  assert.deepStrictEqual(plain(ctx.parsePlaylistCard({ encodeId: 'P3', title: 'P', artistsNames: 'A, B' }).artists), [{ id: '', title: 'A, B' }]);
});

test('artist names match whole entries of the line, in the line order', () => {
  const ctx = vm.createContext({ load: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const names = (line, ...list) => ctx.zingArtists(list.map((name) => ({ name })), line).map((a) => a.title).join('|');
  assert.strictEqual(names('B, A', 'A', 'B'), 'B|A');
  assert.strictEqual(names('A, B', 'A ', 'B'), 'A|B');
  assert.strictEqual(names('Hương Giang, Giang', 'Hương Giang', 'Giang'), 'Hương Giang|Giang');
});

if (process.env.LIVE === '1') test('Live integration test: search and stream resolution', () => {
  const searchResult = runScript('search.js', { query: 'waiting for you mono' }, { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(searchResult.result.status, 'ok');
  const items = searchResult.result.data.items;
  assert.ok(items.length > 0, 'Live search should return ZingMP3 songs');
  const firstSong = items[0];
  assert.ok(firstSong.id);
  assert.ok(firstSong.title);
  console.log(`  Live song found: "${firstSong.title}" by ${firstSong.artist} (encodeId: ${firstSong.id})`);

  const streamResult = runScript('stream.js', { id: firstSong.id }, { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(streamResult.result.status, 'ok');
  assert.ok(streamResult.result.data.url.startsWith('http'), 'Stream URL must be valid HTTP URL');
  assert.strictEqual(streamResult.result.data.mimeType, 'audio/mpeg');
  assert.strictEqual(streamResult.result.data.bitrate, 128000);
  console.log(`  Live CDN MP3 stream resolved: ${streamResult.result.data.url.slice(0, 60)}...`);
});

// 7. Check all new scripts: home, genre, playlist, album, artist, related, autocomplete, resolve
test('genre.js returns a list of genres', () => {
  const genreRes = runScript('genre.js', {}, { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
});

if (process.env.LIVE === '1') test('Live: autocomplete and linked items follow the source contract', () => {
  // autocomplete
  const autoRes = runScript('autocomplete.js', { query: 'waiting' }, { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(autoRes.result.status, 'ok');
  assert.ok(Array.isArray(autoRes.result.data));


  // playlist
  const plRes = runScript('playlist.js', { id: 'CasHsDNUCujg' }, { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(plRes.result.status, 'ok');
  assert.ok(Array.isArray(plRes.result.data.tracks));

  // related
  const relRes = runScript('related.js', { id: 'BQfYy9h2OKFO' }, { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(relRes.result.status, 'ok');
  assert.ok(Array.isArray(relRes.result.data.items));
});

// 8. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses discover/chart/new', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['discover', 'chart', 'new']);

  const mockSong = { encodeId: 'ZW1', title: 'Song 1', artistsNames: 'Artist 1', duration: 200 };
  const mockPl = { encodeId: 'PL1', title: 'Playlist 1', sortDescription: 'Desc' };
  const mockPlPage1 = Array.from({ length: 20 }, (_, i) => ({ encodeId: `APL1_${i}`, title: `Artist Playlist 1-${i}`, artistsNames: 'Artist 1' }));
  const mockPlPage2 = Array.from({ length: 5 }, (_, i) => ({ encodeId: `APL2_${i}`, title: `Artist Playlist 2-${i}`, artistsNames: 'Artist 1' }));
  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: (f) => {
      if (f === 'crypto.js') {
        const crypto = require('crypto');
        tabCtx.CryptoJS = {
          SHA256: (s) => ({ toString: () => crypto.createHash('sha256').update(String(s)).digest('hex') }),
          HmacSHA512: (m, sec) => ({ toString: () => crypto.createHmac('sha512', String(sec)).update(String(m)).digest('hex') }),
        };
      }
    },
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: (k) => (k === 'zmp3_rqid' ? 'rq1' : (k === 'zmp3_rqidAt' ? String(Date.now()) : null)), setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url, opts) => {
      const q = (opts && opts.queries) || {};
      if (url.includes('/page/get/home')) {
        return {
          status: 200, ok: true, header: () => null,
          text: () => JSON.stringify({
            err: 0,
            data: {
              items: [
                { sectionType: 'newReleaseChart', title: 'BXH Nhạc Mới', items: [mockSong] },
                { sectionType: 'playlist', sectionId: 'h100', link: '/top100', title: 'Top 100', items: [mockPl] },
                { sectionType: 'playlist', sectionId: 'hAlbum', link: '', title: 'Album Hot', items: [mockPl] },
              ],
            },
          }),
        };
      }
      if (url.includes('/page/get/top-100')) {
        return {
          status: 200, ok: true, header: () => null,
          text: () => JSON.stringify({
            err: 0,
            data: [
              { title: 'Nổi bật', items: [{ encodeId: 'T1', title: 'Top 100 V-Pop' }, { encodeId: 'T2', title: 'Top 100 US-UK' }] },
              { title: 'Việt Nam', items: [{ encodeId: 'T1', title: 'Top 100 V-Pop' }, { encodeId: 'T3', title: 'Top 100 Rap' }] },
            ],
          }),
        };
      }
      if (url.includes('/playlist/get/list')) {
        const p = Number(q.page || 1);
        const list = p === 1 ? mockPlPage1 : mockPlPage2;
        return {
          status: 200, ok: true, header: () => null,
          text: () => JSON.stringify({ err: 0, data: { items: list, total: 25, hasMore: p === 1 } }),
        };
      }
      if (url.includes('/page/get/chart-home')) {
        return {
          status: 200, ok: true, header: () => null,
          text: () => JSON.stringify({ err: 0, data: { RTChart: { items: [mockSong] } } }),
        };
      }
      if (url.includes('/page/get/newrelease-chart')) {
        return {
          status: 200, ok: true, header: () => null,
          text: () => JSON.stringify({ err: 0, data: { items: [mockSong] } }),
        };
      }
      return { status: 404, ok: false, header: () => null, text: () => '{}' };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const dRes = tabCtx.execute({ input: 'discover' });
  assert.strictEqual(dRes.status, 'ok');
  assert.strictEqual(dRes.data.sections.length, 3);
  assert.strictEqual(dRes.data.sections[1].more.script, 'tab.js');
  assert.strictEqual(dRes.data.sections[1].more.input, 'top100');
  assert.strictEqual(dRes.data.sections[2].more, undefined);

  const { checkPage } = require('../../harness/validate_source_output');
  const topRes = tabCtx.execute({ input: 'top100' });
  assert.strictEqual(topRes.status, 'ok');
  const topProblems = [];
  const topIds = checkPage(topRes.data, null, 'zing top100', topProblems);
  assert.deepStrictEqual(topProblems, []);
  assert.strictEqual(topIds.length, 3);
  assert.strictEqual(topRes.data.next, null);

  // Artist playlists "more" paging: page 1 -> page 2 -> end
  const ap1 = tabCtx.execute({ input: 'artist-playlists:ART1' });
  assert.strictEqual(ap1.status, 'ok');
  const apProblems = [];
  const ap1Ids = checkPage(ap1.data, null, 'zing artist-playlists p1', apProblems);
  assert.strictEqual(ap1Ids.length, 20);
  assert.strictEqual(ap1.data.next, '2');
  const ap2 = tabCtx.execute({ input: 'artist-playlists:ART1', next: ap1.data.next });
  assert.strictEqual(ap2.status, 'ok');
  const ap2Ids = checkPage(ap2.data, ap1.data.next, 'zing artist-playlists p2', apProblems);
  assert.deepStrictEqual(apProblems, []);
  assert.strictEqual(ap2Ids.length, 5);
  assert.ok(ap2Ids.every((id) => !ap1Ids.includes(id)));
  assert.strictEqual(ap2.data.next, null);

  const cRes = tabCtx.execute({ input: 'chart' });
  assert.strictEqual(cRes.status, 'ok');
  assert.strictEqual(cRes.data.rank, true);
  assert.strictEqual(cRes.data.items.length, 1);

  const nRes = tabCtx.execute({ input: 'new' });
  assert.strictEqual(nRes.status, 'ok');
  assert.strictEqual(nRes.data.items.length, 1);
});

// 9. Live integration test for tab.js
if (process.env.LIVE === '1') test('Live integration test: tab.js discover, chart, new', () => {
  for (const which of ['discover', 'chart', 'new']) {
    const res = runScript('tab.js', { input: which, next: null }, { pluginSlug: 'zingmp3-source' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    if (which === 'discover') {
      assert.ok(Array.isArray(res.result.data.sections) && res.result.data.sections.length > 0);
    } else {
      assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0);
    }
  }
});


// The app's own reader rules for home.js, every tab, and every shelf `more`
// (ids, layouts, card fields, next progress over 2 pages).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs, validateDetail } = require('../../harness/validate_source_output');
  const home = validateHome('zingmp3-source');
  assert.deepStrictEqual(home.problems, []);

  if (process.env.LIVE === '1') test('tab.js and artist.js shelf more pass the app reader rules', () => {
    const tabs = validateTabs('zingmp3-source', home.tabs, { pages: 3, morePages: 2 });
    if (tabs.skipped) {
      console.log(`  SKIPPED: ${tabs.skipped}`);
      return;
    }
    assert.deepStrictEqual(tabs.problems, []);
    for (const line of tabs.summary) console.log(`  ${line}`);

    const artist = validateDetail('zingmp3-source', 'Son-Tung-M-TP', { script: 'artist.js', pages: 2 });
    if (artist.skipped) {
      console.log(`  SKIPPED artist: ${artist.skipped}`);
      return;
    }
    assert.deepStrictEqual(artist.problems, []);
    for (const line of artist.summary) console.log(`  artist ${line}`);
  });
});

if (process.env.LIVE === '1') test('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validateSearchFilters('zingmp3-source', 'sơn tùng', { pages: 2 });
  if (res.skipped || (res.problems.length && res.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${res.skipped || res.problems.join('; ')}`);
    return;
  }
  assert.ok(res.filters.length > 0, 'expected search filters');
  assert.deepStrictEqual(res.problems, []);
});

test('lyrics.js rejects a bare string instead of an object', () => {
  // Invalid input (bare string instead of { id }) must fail
  const bad = runScript('lyrics.js', 'qYD31k5TVTCQ', { pluginSlug: 'zingmp3-source' });
  assert.strictEqual(bad.result.status, 'scriptError');
});

if (process.env.LIVE === '1') test('lyrics.js live: synced LRC, real no-lyrics track, and bogus id pass contract', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const skipped = [];

  // 1. Track with synced LRC lyrics (Lạc Trôi - Sơn Tùng M-TP)
  const synced = validateLyrics('zingmp3-source', 'qYD31k5TVTCQ');
  if (synced.skipped) {
    skipped.push(`synced(qYD31k5TVTCQ): ${synced.skipped}`);
  } else {
    assert.deepStrictEqual(synced.problems, []);
    assert.strictEqual(synced.shape.kind, 'lrc');
  }

  // 2. Real track without lyrics (Relaxing Piano) — verify it resolves via stream
  const exists = runScript('stream.js', { id: 'KOI4T2UUbJd3' }, { pluginSlug: 'zingmp3-source', deadlineSec: 20 });
  const none = validateLyrics('zingmp3-source', 'KOI4T2UUbJd3');
  if (none.skipped) {
    skipped.push(`no-lyrics(KOI4T2UUbJd3): ${none.skipped}`);
  } else {
    assert.strictEqual(exists.result.status, 'ok', 'no-lyrics track id KOI4T2UUbJd3 must exist');
    assert.deepStrictEqual(none.problems, []);
    assert.strictEqual(none.data, null);
  }

  // 3. Made-up song id — ZingMP3 lyric endpoint returns same empty response as no-lyrics -> null
  const bogus = validateLyrics('zingmp3-source', 'ZZZZZZZZZZ');
  if (bogus.skipped) {
    skipped.push(`bogus(ZZZZZZZZZZ): ${bogus.skipped}`);
  } else {
    assert.deepStrictEqual(bogus.problems, []);
    assert.strictEqual(bogus.data, null);
  }

  if (skipped.length > 0) {
    console.log(`  SKIPPED (${skipped.length}/3): ${skipped.join('; ')}`);
  }
});

console.log(`\nAll ${passedTests} ZingMP3 source tests passed successfully.`);
