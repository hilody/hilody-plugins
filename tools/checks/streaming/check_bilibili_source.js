// Smoke test and offline unit test for Bilibili source plugin: `node tools/checks/streaming/check_bilibili_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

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
assertStreamQuality('bilibili', {
  id: 'BV1oM4m1X7QB',
  oldKey: 'bili:st:BV1oM4m1X7QB',
  high: ['highest', 128000],
  low: ['data_saver', 64000],
  answer: (url) => ({ json: { code: 0, data: url.includes('/playurl')
    ? { dash: { audio: [128000, 64000].map((b) => ({ baseUrl: `https://a.bilivideo.com/${b}.m4a`, bandwidth: b })) } }
    : { bvid: 'BV1oM4m1X7QB', cid: 111 } } }),
});
pass(); // assertStreamQuality prints its own check mark.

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
    tracks: (i) => ({ bvid: `BV${i}`, title: `T${i}`, author: 'A' }),
    users: (i) => ({ mid: i, uname: `U${i}` }),
  };
  const isApi = (url) => url.includes('api.bilibili.com');
  const list = (result) => ({ code: 0, data: { result } });
  const serve = (over = {}) => (url, options) => {
    if (!isApi(url)) return { text: '', headers: { 'set-cookie': 'zmp3_rqid=x; buvid3=x' } };
    const kind = url.includes('search_type=video') ? 'tracks' : 'users';
    if (kind === 'tracks') return over.tracksReply || { json: list(over.tracks || many(3, raw.tracks)) };
    if (over.extra === 'throw') throw new Error('down');
    return over.extra || { json: kind === 'multi'
      ? listMulti()
      : list(many(12, raw[kind])) };
  };
  const search = (input, answer) => runScript('streaming/bilibili', 'search.js', input, answer);
  const run = (input, over) => search(input, serve(over));
  const songs = ['list', 'track', 2, null];
  const top = ['top', 'track', 1, null];

  const all = run({ query: 'a' });
  assert.deepStrictEqual(shape(all.result.data), [top, songs, ['shelf', 'artist', 10, null]]);
  assert.deepStrictEqual(chips(all.result.data), all.result.data.filters.map((f) => f.input));
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { videos: 'track', users: 'artist' },
    (filter) => run({ query: 'a', filter }).result.data);
  assert.strictEqual(all.result.data.sections.filter(s => s.items[0].kind === 'track').flatMap(s => s.items).length, 3);
  assert.strictEqual(all.calls.filter((c) => isApi(c.url)).length, 2);
  const one = run({ query: 'a' }, { tracks: many(1, raw.tracks) });
  assert.deepStrictEqual(shape(one.result.data)[0], ['top', 'track', 1, null]);
  assert.strictEqual(chips(one.result.data).filter((f) => f === 'videos').length, 1);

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
    const got = runScript('streaming/bilibili', 'search.js', { query: 'a' }, (url, options) => {
      const reply = serve()(url, options);
      if (isApi(url) && options.timeout === undefined) clock += songsTook;
      return reply;
    }, { globals: { Date: { now: () => clock } } });
    const extras = got.calls.filter((c) => isApi(c.url)).slice(1);
    assert.strictEqual(extras.length > 0, timeout !== null);
    assert.ok(extras.every((c) => c.options.timeout === timeout));
    assert.deepStrictEqual(shape(got.result.data).slice(0, 2), [top, songs]);
  }

  // A hung extra request costs at most 3 s, and the songs stay.
  {
    let clock = 0;
    let songsAt = null;
    const got = runScript('streaming/bilibili', 'search.js', { query: 'a' }, (url, options) => {
      if (songsAt === null && url.includes('api.bilibili.com')) {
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
    const got = run({ query: 'a', filter: 'users' });
    assert.deepStrictEqual(shape(got.result.data), [['list', 'artist', 12, null]]);
    assert.strictEqual(got.result.data.sections[0].title, 'Creators / Artists');
    assert.strictEqual(got.result.data.items, undefined);
    assert.strictEqual(got.result.data.next, null);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
    assert.strictEqual(run({ query: 'a', filter: 'users' }, { extra: { status: 500 } }).result.ok, false);
  }
  for (const input of [{ query: 'a', filter: 'videos' }, { query: 'a', next: '2' }]) {
    const got = run(input);
    assert.strictEqual(got.result.data.sections, undefined);
    assert.deepStrictEqual([...new Set(got.result.data.items.map((c) => c.kind))], ['track']);
    assert.strictEqual(got.calls.filter((c) => isApi(c.url)).length, 1);
  }
  // Without a cookie the home page is asked again for the extra search, inside the same 3 s.
  {
    let clock = 0;
    const seen = [];
    runScript('streaming/bilibili', 'search.js', { query: 'a' }, (url, options) => {
      clock += 1000;
      seen.push(options.timeout);
      if (!isApi(url)) throw new Error('down');
      return serve()(url, options);
    }, { globals: { Date: { now: () => clock } } });
    assert.deepStrictEqual(seen, [undefined, undefined, 3000, 2000]);
  }
  // The unfiltered page never reads what the old version remembered under its key.
  {
    const storage = { 'bili:s:q:a:f:': JSON.stringify({ e: 4e12, v: { items: [] } }) };
    const got = runScript('streaming/bilibili', 'search.js', { query: 'a' }, serve(), { storage });
    assert.ok(got.calls.length > 0);
    assert.ok(got.result.data.sections.length > 0);
  }
  // A chip with a full page offers the next one, and that one asks from there.
  for (const [filter, first, second] of [['users', '2', '3']]) {
    const full = { extra: { json: list(many(20, raw[filter])) } };
    const page = run({ query: 'a', filter }, full);
    assert.strictEqual(page.result.data.next, first);
    const after = run({ query: 'a', filter, next: first }, full);
    assert.strictEqual(after.result.data.next, second);
    const asked = (got) => got.calls.find((c) => isApi(c.url)).url;
    assert.match(asked(page), /&page=1&page_size=20$/);
    assert.match(asked(after), /&page=2&page_size=20$/);
  }
  pass('search: one section per chip, extras are best effort, chips and pages unchanged');
}

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/bilibili/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://www.bilibili.com/video/BV1GJ411x7h7',
    'https://www.bilibili.com/video/BV1GJ411x7h7/?p=2',
    'https://www.bilibili.com/video/av170001',
    'https://www.bilibili.com/BV1GJ411x7h7',
    'https://www.bilibili.com/list/watchlater?bvid=BV1GJ411x7h7',
    'https://www.bilibili.com/festival/x?a=1&bvid=BV1GJ411x7h7',
    'https://m.bilibili.com/video/BV1GJ411x7h7',
    'https://m.bilibili.com/s/video/BV1GJ411x7h7',
    'https://b23.tv/BV1GJ411x7h7',
    'https://b23.tv/av170001',
    'https://www.bilibili.com/medialist/play/ml123/BV17x411w7KC',
    'https://www.bilibili.com/list/watchlater/BV17x411w7KC',
    'https://www.bilibili.com/mobile/video/av170001.html',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://m.bilibili.com/',
    'https://m.bilibili.com/channel/c/music/',
    'https://m.bilibili.com/search?keyword=a',
    'https://m.bilibili.com/space/123',
    'https://m.bilibili.com/bangumi/play/ep1',
    'https://passport.bilibili.com/login',
    'https://b23.tv/AbCd123',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'bilibili');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const resolveCode = fs.readFileSync(path.join(pluginDir, 'src', 'resolve.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8');

// Runs a script against a two-part video and records the URLs it asked for.
function runParts(script, input, storage, quality) {
  const urls = [];
  const view = { code: 0, data: { bvid: 'BV1oM4m1X7QB', cid: 111, title: 'T', pages: [{ page: 1, cid: 111 }, { page: 2, cid: 222 }] } };
  const play = { code: 0, data: { dash: { audio: [
    { baseUrl: 'https://a.bilivideo.com/a.m4a', bandwidth: 128000 },
    { baseUrl: 'https://a.bilivideo.com/b.m4a', bandwidth: 64000 },
  ] } } };
  const run = runScript(script, input, {
    pluginSlug: 'bilibili',
    initialStorage: storage,
    config: { quality },
    mockFetch: (url) => {
      urls.push(url);
      return { status: 200, text: () => JSON.stringify(url.includes('/playurl') ? play : view) };
    },
  });
  return { urls: urls.filter((u) => u.includes('api.bilibili.com')), result: run.result, storage: run.storage };
}

test('stream.js uses the quality option value and ignores the old translated label', () => {
  const bitrate = (quality) => runParts('stream.js', { id: 'BV1oM4m1X7QB' }, {}, quality).result.data.bitrate;
  assert.strictEqual(bitrate('highest'), 128000);
  for (const value of ['data_saver', 'saver', 'low']) assert.strictEqual(bitrate(value), 64000);
  assert.strictEqual(bitrate('Tiết kiệm'), 128000);
});

test('stream.js plays the asked part, and remembers each part apart', () => {
  const cidOf = (urls) => urls.find((u) => u.includes('/playurl')).match(/cid=(\d+)/)[1];
  const one = runParts('stream.js', { id: 'BV1oM4m1X7QB?p=1' });
  const two = runParts('stream.js', { id: 'BV1oM4m1X7QB?p=2' }, one.storage);
  assert.strictEqual(cidOf(one.urls), '111');
  assert.strictEqual(cidOf(two.urls), '222');
  assert.strictEqual(runParts('stream.js', { id: 'BV1oM4m1X7QB?p=3' }).result.status, 'scriptError');
});

test('an av number is sent as aid, and playurl gets the BV id of the answer', () => {
  for (const [script, input] of [
    ['stream.js', { id: 'av170001' }],
    ['album.js', { id: 'av170001' }],
    ['playlist.js', { id: 'av170001' }],
    ['related.js', { id: 'av170001' }],
    ['resolve.js', { url: 'https://www.bilibili.com/video/av170001' }],
    ['search.js', { query: 'https://www.bilibili.com/video/av170001' }],
  ]) {
    const { urls } = runParts(script, input);
    assert.ok(/[?&]aid=170001(&|$)/.test(urls[0]), `${script}: ${urls[0]}`);
    if (script === 'stream.js') assert.ok(urls[1].includes('bvid=BV1oM4m1X7QB'), urls[1]);
  }
});

test('only b23.tv links that carry the video id are claimed', () => {
  // A short code needs a redirect from a host the plugin does not declare.
  const claims = new RegExp(manifest.metadata.regexp);
  assert.ok(!claims.test('https://b23.tv/xYz12ab'));
  assert.ok(claims.test('https://b23.tv/BV1oM4m1X7QB'));
  assert.ok(claims.test('https://b23.tv/av170001'));
  assert.ok(claims.test('https://www.bilibili.com/video/BV1oM4m1X7QB'));
});

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'Bilibili');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['music.search'], 'search.js');
  assert.strictEqual(manifest.script['music.stream'], 'stream.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.ok(manifest.config && manifest.config.quality);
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
  assert.strictEqual(ctx.parseDurationMs('56:15'), 3375000);
  assert.strictEqual(ctx.parseDurationMs('1:02:15'), 3735000);
  assert.strictEqual(ctx.parseDurationMs('45'), 45000);
  assert.strictEqual(ctx.parseDurationMs(120), 120000);

  // extractBvid
  assert.strictEqual(ctx.extractBvid('BV1oM4m1X7QB'), 'BV1oM4m1X7QB');
  assert.strictEqual(ctx.extractBvid('https://www.bilibili.com/video/BV1oM4m1X7QB?spm_id=1'), 'BV1oM4m1X7QB');
  assert.strictEqual(ctx.extractBvid('av1302719542'), 'av1302719542');
  assert.strictEqual(ctx.extractBvid('query without bv'), '');

  // chooseArtworkUrl
  assert.strictEqual(ctx.chooseArtworkUrl('//i0.hdslb.com/bfs/archive/123.jpg'), 'https://i0.hdslb.com/bfs/archive/123.jpg');

  // parseTrackCard
  const mockItem = {
    bvid: 'BV1oM4m1X7QB',
    title: '【精选歌单】| <em class="keyword">YOASOBI</em> 的一小时精选歌曲',
    author: 'AOI的循环歌单',
    duration: '56:15',
    pic: '//i0.hdslb.com/bfs/archive/123.jpg',
  };
  const card = ctx.parseTrackCard(mockItem);
  assert.strictEqual(card.id, 'BV1oM4m1X7QB');
  assert.strictEqual(card.title, '【精选歌单】| YOASOBI 的一小时精选歌曲');
  assert.strictEqual(card.artist, 'AOI的循环歌单');
  assert.strictEqual(card.durationMs, 3375000);
  assert.strictEqual(card.artworkUrl, 'https://i0.hdslb.com/bfs/archive/123.jpg');
  assert.strictEqual(card.webUrl, 'https://www.bilibili.com/video/BV1oM4m1X7QB');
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
      if (url.includes('/view?')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            code: 0,
            data: {
              bvid: 'BV1oM4m1X7QB',
              title: 'YOASOBI Mix',
              owner: { name: 'AOI' },
              duration: 3375,
              pic: '//i0.hdslb.com/123.jpg',
            },
          }),
        };
      }
      if (url.includes('/search/type?')) {
        const dummyResult = [];
        for (let i = 0; i < 20; i++) {
          dummyResult.push({
            bvid: `BV_${i}`,
            title: `Title ${i}`,
            author: `Author ${i}`,
            duration: '03:30',
          });
        }
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            code: 0,
            data: {
              page: 1,
              numPages: 5,
              result: dummyResult,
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

  // 3a. Empty query
  const emptyRes = ctx.execute({});
  assert.strictEqual(emptyRes.status, 'ok');
  assert.strictEqual(emptyRes.data.items.length, 0);

  // 3b. Pasted Bilibili URL
  const urlRes = ctx.execute({ query: 'https://www.bilibili.com/video/BV1oM4m1X7QB' });
  assert.strictEqual(urlRes.status, 'ok');
  assert.strictEqual(urlRes.data.sections.flatMap(s => s.items).length, 1);
  assert.strictEqual(urlRes.data.sections.flatMap(s => s.items)[0].id, 'BV1oM4m1X7QB');

  // 3c. Search query with pagination token
  const searchRes = ctx.execute({ query: 'yoasobi' });
  assert.strictEqual(searchRes.status, 'ok');
  assert.strictEqual(searchRes.data.sections.flatMap(s => s.items).length, 20);
  assert.strictEqual(searchRes.data.next, '2');
});

// 4. stream.js resolution & error handling
test('stream.js: resolves DASH audio stream URL and handles custom Referer header', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  let mockViewCode = 0;
  let mockPlayCode = 0;

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: (url) => {
      if (url.includes('/view?')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            code: mockViewCode,
            message: mockViewCode !== 0 ? 'Video unavailable' : 'OK',
            data: { bvid: 'BV1oM4m1X7QB', cid: 123456 },
          }),
        };
      }
      if (url.includes('/playurl?')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            code: mockPlayCode,
            data: {
              dash: {
                audio: [
                  { id: 30280, bandwidth: 101420, mimeType: 'audio/mp4', baseUrl: 'https://upos.akamaized.net/audio.m4s' },
                ],
              },
            },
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
  const okRes = ctx.execute({ id: 'BV1oM4m1X7QB' });
  assert.strictEqual(okRes.status, 'ok');
  assert.strictEqual(okRes.data.url, 'https://upos.akamaized.net/audio.m4s');
  assert.strictEqual(okRes.data.headers['Referer'], 'https://www.bilibili.com/');
  assert.strictEqual(okRes.data.mimeType, 'audio/mp4');
  assert.strictEqual(okRes.data.bitrate, 101420);

  // 4b. Video deleted/unavailable
  mockViewCode = -404;
  const unavailRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(unavailRes.status, 'scriptError');
  assert.strictEqual(unavailRes.opts.kind, 'unavailable');

  // 4c. Video hidden/denied (62002)
  mockViewCode = 62002;
  const hiddenRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(hiddenRes.status, 'scriptError');
  assert.strictEqual(hiddenRes.opts.kind, 'unavailable');

  // 4d. Blocked/rate-limited codes must NOT report unavailable
  for (const blockedCode of [-352, -412, -799]) {
    mockViewCode = blockedCode;
    const blockedRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
    assert.strictEqual(blockedRes.status, 'scriptError');
    assert.strictEqual(blockedRes.opts.kind, 'network', `stream view code ${blockedCode} should be network`);
    assert.notStrictEqual(blockedRes.opts.kind, 'unavailable');
  }

  // 4e. Unknown code must report invalidResponse (not unavailable)
  mockViewCode = -999;
  const unknownViewRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(unknownViewRes.status, 'scriptError');
  assert.strictEqual(unknownViewRes.opts.kind, 'invalidResponse');

  // 4f. playurl error code mapping
  mockViewCode = 0;
  mockPlayCode = -10403;
  const geoPlayRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(geoPlayRes.status, 'scriptError');
  assert.strictEqual(geoPlayRes.opts.kind, 'unavailable');

  mockPlayCode = -412;
  const blockedPlayRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(blockedPlayRes.status, 'scriptError');
  assert.strictEqual(blockedPlayRes.opts.kind, 'network');

  mockPlayCode = -999;
  const unknownPlayRes = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(unknownPlayRes.status, 'scriptError');
  assert.strictEqual(unknownPlayRes.opts.kind, 'invalidResponse');
});

// 4b. resolve.js error code mapping and normal resolution
test('resolve.js: maps unavailable, blocked, unknown codes, and resolves normal video', () => {
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };

  let mockStatus = 200;
  let mockBody = {};

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: (url) => {
      if (url.includes('/view?')) {
        return {
          status: mockStatus,
          ok: mockStatus >= 200 && mockStatus < 300,
          text: () => JSON.stringify(mockBody),
        };
      }
      return { status: 200, ok: true, headers: {}, text: () => '' };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(resolveCode, ctx);

  // Normal video resolves
  mockStatus = 200;
  mockBody = {
    code: 0,
    data: {
      bvid: 'BV17VZpY1ENA',
      title: 'Normal Video',
      owner: { name: 'Creator', mid: 42 },
      duration: 210,
      pic: '//i0.hdslb.com/bfs/archive/ok.jpg',
    },
  };
  const okRes = ctx.execute({ url: 'https://www.bilibili.com/video/BV17VZpY1ENA' });
  assert.strictEqual(okRes.status, 'ok');
  assert.strictEqual(okRes.data.kind, 'track');
  assert.strictEqual(okRes.data.id, 'BV17VZpY1ENA');

  // -404 and 62002 (and other unavailable codes) -> unavailable
  for (const code of [-404, 62002, 62004, 62012, -10403]) {
    mockStatus = 200;
    mockBody = { code: code, message: '啥都木有' };
    const r = ctx.execute({ url: 'https://www.bilibili.com/video/BV1GJ411x7h7' });
    assert.strictEqual(r.status, 'scriptError');
    assert.strictEqual(r.opts.kind, 'unavailable', `resolve code ${code} should be unavailable`);
  }

  // Blocked JSON codes -> network (not unavailable)
  for (const code of [-352, -412, -799]) {
    mockStatus = 200;
    mockBody = { code: code, message: '请求被拦截' };
    const r = ctx.execute({ url: 'https://www.bilibili.com/video/BV1GJ411x7h7' });
    assert.strictEqual(r.status, 'scriptError');
    assert.strictEqual(r.opts.kind, 'network', `resolve code ${code} should be network`);
    assert.notStrictEqual(r.opts.kind, 'unavailable');
  }

  // Blocked HTTP statuses 412 / 429 -> network (not unavailable)
  for (const status of [412, 429]) {
    mockStatus = status;
    mockBody = { code: -412, message: 'blocked' };
    const r = ctx.execute({ url: 'https://www.bilibili.com/video/BV1GJ411x7h7' });
    assert.strictEqual(r.status, 'scriptError');
    assert.strictEqual(r.opts.kind, 'network', `resolve HTTP ${status} should be network`);
    assert.notStrictEqual(r.opts.kind, 'unavailable');
  }

  // Unknown code -> invalidResponse
  mockStatus = 200;
  mockBody = { code: -999, message: 'unexpected' };
  const unknownRes = ctx.execute({ url: 'https://www.bilibili.com/video/BV1GJ411x7h7' });
  assert.strictEqual(unknownRes.status, 'scriptError');
  assert.strictEqual(unknownRes.opts.kind, 'invalidResponse');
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
  let mockViewCode = 0;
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
      if (url.includes('/view?')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            code: mockViewCode,
            message: mockViewCode !== 0 ? 'Video unavailable' : 'OK',
            data: { bvid: 'BV1oM4m1X7QB', cid: 123456 },
          }),
        };
      }
      return {
        status: 200,
        ok: true,
        text: () => JSON.stringify({
          code: 0,
          data: {
            dash: {
              audio: [
                { id: 30280, bandwidth: 101420, mimeType: 'audio/mp4', baseUrl: `https://upos.akamaized.net/audio_${++streamCount}.m4s` },
              ],
            },
          },
        }),
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 1. Initial call: network fetched and cached
  const r1 = ctx.execute({ id: 'BV1oM4m1X7QB' });
  assert.strictEqual(r1.status, 'ok');
  assert.ok(fetchCount >= 2);
  assert.strictEqual(r1.data.url, 'https://upos.akamaized.net/audio_1.m4s');

  // 2. Second normal call: must hit cache without network
  fetchCount = 0;
  const r2 = ctx.execute({ id: 'BV1oM4m1X7QB' });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Must hit cache');
  assert.strictEqual(r2.data.url, 'https://upos.akamaized.net/audio_1.m4s');

  // 3. fresh: true call: bypasses cache and updates cache
  fetchCount = 0;
  const r3 = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(r3.status, 'ok');
  assert.ok(fetchCount >= 2, 'Must bypass cache when fresh: true');
  assert.strictEqual(r3.data.url, 'https://upos.akamaized.net/audio_2.m4s');

  // 4. Next normal call: receives updated cache
  fetchCount = 0;
  const r4 = ctx.execute({ id: 'BV1oM4m1X7QB' });
  assert.strictEqual(r4.status, 'ok');
  assert.strictEqual(fetchCount, 0);
  assert.strictEqual(r4.data.url, 'https://upos.akamaized.net/audio_2.m4s');

  // 5. fresh: true call that fails: evicts old cache
  mockViewCode = -404;
  fetchCount = 0;
  const r5 = ctx.execute({ id: 'BV1oM4m1X7QB', fresh: true });
  assert.strictEqual(r5.status, 'scriptError');
  assert.strictEqual(ctx.cacheGet('st:BV1oM4m1X7QB:high'), null, 'Old cache entry must be evicted on fresh failure');

  // 6. Next call after eviction must attempt network
  fetchCount = 0;
  const r6 = ctx.execute({ id: 'BV1oM4m1X7QB' });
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

// 7. Live integration test with real Bilibili API
liveTest('Live integration test: search and stream resolution', () => {
  // Search live videos
  const searchResult = runLive(runScript, 'search.js', { query: 'yoasobi' }, { pluginSlug: 'bilibili' });
  assert.strictEqual(searchResult.result.status, 'ok');
  const items = searchResult.result.data.sections.flatMap(s => s.items).filter(c => c.kind === 'track');
  assert.ok(items.length > 0, 'Live search should return at least 1 video');
  const firstVideo = items[0];
  assert.ok(firstVideo.id);
  assert.ok(firstVideo.title);
  assert.ok(firstVideo.artworkUrl);
  console.log(`  Live video found: "${firstVideo.title}" by ${firstVideo.artist} (bvid: ${firstVideo.id})`);

  // Stream live video
  const streamResult = runLive(runScript, 'stream.js', { id: firstVideo.id }, { pluginSlug: 'bilibili' });
  assert.strictEqual(streamResult.result.status, 'ok');
  assert.ok(streamResult.result.data.url.startsWith('http'), 'Stream URL must be valid HTTP(S) URL');
  assert.strictEqual(streamResult.result.data.mimeType, 'audio/mp4');
  assert.strictEqual(streamResult.result.data.headers['Referer'], 'https://www.bilibili.com/');
  console.log(`  Live DASH audio stream resolved: ${streamResult.result.data.url.slice(0, 65)}...`);
});

// 8. Test all new source specification scripts
test('genre.js returns a list of genres', () => {
  const genreRes = runScript('genre.js', {}, { pluginSlug: 'bilibili' });
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
});

liveTest('Live: autocomplete and linked items follow the source contract', () => {
  // autocomplete
  const autoRes = runLive(runScript, 'autocomplete.js', { query: 'yoasobi' }, { pluginSlug: 'bilibili' });
  assert.strictEqual(autoRes.result.status, 'ok');
  assert.ok(Array.isArray(autoRes.result.data));


  // related
  const relRes = runLive(runScript, 'related.js', { id: 'BV1xx411c7mD' }, { pluginSlug: 'bilibili' });
  assert.strictEqual(relRes.result.status, 'ok');
  assert.ok(Array.isArray(relRes.result.data.items));

  // resolve
  const resolveRes = runLive(runScript, 'resolve.js', { url: 'https://www.bilibili.com/video/BV1xx411c7mD' }, { pluginSlug: 'bilibili' });
  assert.strictEqual(resolveRes.result.status, 'ok');
  assert.strictEqual(resolveRes.result.data.kind, 'track');
});

// 9. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses rank/popular/new', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['rank', 'popular', 'new']);

  const biliItem = (i) => ({
    bvid: `BV1xx411c7m${i}`,
    title: `Video ${i}`,
    author: 'UP chủ',
    mid: 1000 + i,
    duration: 180 + i,
    pic: `http://i0.hdslb.com/bfs/archive/${i}.jpg`,
    arcurl: `https://www.bilibili.com/video/BV1xx411c7m${i}`,
  });
  const pageItems = (i) => Array.from({ length: 20 }, (_, k) => biliItem(i * 20 + k));

  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('/x/web-interface/popular')) {
        const pn = parseInt(url.match(/pn=(\d+)/)[1], 10);
        return {
          status: 200, ok: true, text: () => JSON.stringify({
            code: 0, data: { list: pageItems(pn), no_more: pn >= 3 },
          }),
        };
      }
      if (url.includes('/x/web-interface/newlist')) {
        // The endpoint ignores pn: every pn answers the same newest page.
        return {
          status: 200, ok: true, text: () => JSON.stringify({
            code: 0, data: { archives: pageItems(1), page: { count: 0, num: 1, size: 50 } },
          }),
        };
      }
      if (url.includes('/x/web-interface/ranking/v2')) {
        return { status: 200, ok: true, text: () => JSON.stringify({ code: 0, data: { list: pageItems(1) } }) };
      }
      return { status: 404, ok: false, text: () => '{}' };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const rk = tabCtx.execute({ input: 'rank' });
  assert.strictEqual(rk.status, 'ok');
  assert.strictEqual(rk.data.rank, true);
  assert.strictEqual(rk.data.items.length, 20);
  assert.strictEqual(rk.data.next, null);
  assert.strictEqual(rk.data.items[0].id, 'BV1xx411c7m20');

  const pop1 = tabCtx.execute({ input: 'popular', next: null });
  assert.strictEqual(pop1.status, 'ok');
  assert.strictEqual(pop1.data.next, '2');
  assert.strictEqual(pop1.data.rank, undefined);
  // Covers are rewritten to https (the app drops an http cover).
  assert.ok(pop1.data.items[0].artworkUrl.startsWith('https://i0.hdslb.com/'), pop1.data.items[0].artworkUrl);

  const pop3 = tabCtx.execute({ input: 'popular', next: '3' });
  assert.strictEqual(pop3.status, 'ok');
  assert.strictEqual(pop3.data.next, null);

  // "Mới đăng" is one page: the endpoint answers the same newest list for
  // every pn, so paging it would repeat the same rows forever.
  const nw = tabCtx.execute({ input: 'new', next: null });
  assert.strictEqual(nw.status, 'ok');
  assert.strictEqual(nw.data.items.length, 20);
  assert.strictEqual(nw.data.next, null);

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 10. Live integration test for tab.js
liveTest('Live integration test: tab.js rank, popular, new', () => {
  for (const which of ['rank', 'popular', 'new']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'bilibili' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
  }
});

// 11. The app's own reader rules for home.js and every tab.
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('bilibili');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    validated(validateTabs('bilibili', home.tabs, { pages: 3 }), 'Tabs');
  });
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('bilibili', 'jay chou', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('the anonymous session survives a cold page cache and a full legacy store', () => {
  const { runScript } = require('../../harness/script_runner');
  const storage = { legacy: 'x'.repeat(65529) };
  let starts = 0;
  const answer = (url, options) => {
    if (url === 'https://www.bilibili.com/') {
      starts++;
      return { headers: { 'set-cookie': 'buvid3=test' } };
    }
    assert.strictEqual(options.headers.Cookie, 'buvid3=test');
    return { json: { code: 0, data: { result: { tag: [{ value: 'Rain' }] } } } };
  };
  for (const query of ['ra', 'rai']) {
    const got = runScript('streaming/bilibili', 'autocomplete.js', { query }, answer, { storage });
    assert.deepStrictEqual(got.result.data, ['Rain']);
  }
  assert.strictEqual(starts, 1);
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/bilibili', 'search.js', { query: 'zzqx' },
    () => ({ json: { code: 0, data: { result: [] } } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/bilibili/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/bilibili', 'stream.js',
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

summary(passed => `\nAll ${passed} Bilibili tests passed successfully.`);
