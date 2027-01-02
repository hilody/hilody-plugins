// Smoke test and offline unit test for TikTok source plugin: `node tools/checks/streaming/check_tiktok_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs, checkGenres } = require('../../harness/validate_source_output');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/tiktok/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://www.tiktok.com/@user/video/7300000000000000000',
    'https://www.tiktok.com/video/7300000000000000000?x=1',
    'https://www.tiktok.com/t/ZTabc/',
    'https://m.tiktok.com/@u/video/7300000000000000000',
    'https://vt.tiktok.com/ZSabc/',
    'https://vm.tiktok.com/ZMabc',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://www.tiktok.com/foryou',
    'https://www.tiktok.com/explore',
    'https://www.tiktok.com/search?q=a',
    'https://www.tiktok.com/@user',
    'https://www.tiktok.com/login',
    'https://www.tiktok.com/music/x-123',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'tiktok');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');

const SAMPLE_ITEM = {
  id: '7715818384637644052',
  desc: 'Tự tin muộn nhất trend #nhacviet',
  author: {
    uniqueId: 'phamquynhhoaa',
    nickname: 'Quỳnh Hoa',
  },
  video: {
    duration: 12,
    cover: 'https://p16-common-sign.tiktokcdn.com/tos-alisg-p-0037/cover.jpeg',
    playAddr: 'https://v16-webapp-prime.tiktok.com/video/tos/alisg/v1.mp4',
  },
  music: {
    id: '7352169449147943681',
    title: 'boom clap',
    authorName: 'DJ Mix',
    duration: 15,
    coverLarge: 'https://p19-common-sign.tiktokcdn.com/tos-alisg-avt-0068/music.jpeg',
    playUrl: 'https://v77.tiktokcdn.com/f2c963a011d191a0ad85e9bee2e306fd/ee6b2800/video/tos/useast2a/music.m4a',
  },
  stats: {
    playCount: 125400,
    diggCount: 5400,
  },
};

test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'TikTok');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['music.home'], 'home.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.strictEqual(manifest.script['music.genre'], 'genre.js');
  assert.strictEqual(manifest.script['music.search'], 'search.js');
  assert.strictEqual(manifest.script['music.stream'], 'stream.js');
  assert.strictEqual(manifest.script['music.link'], 'resolve.js');
  assert.ok(manifest.config && manifest.config.region && manifest.config.audio_source);
});

test('common.js helpers: URL parsing, MIME detection, expiry, record conversion', () => {
  const storage = {};
  const ctx = vm.createContext({
    fetch: () => {},
    localStorage: {
      getItem: (k) => (k in storage ? storage[k] : null),
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; },
    },
    localConfig: { getItem: () => null },
  });
  vm.runInContext(commonCode, ctx);

  const v1 = ctx.extractVideoInfo('https://www.tiktok.com/@phamquynhhoaa/video/7715818384637644052?is_from_webapp=1');
  assert.strictEqual(v1.id, '7715818384637644052');
  assert.strictEqual(v1.uniqueId, 'phamquynhhoaa');

  const v2 = ctx.extractVideoInfo('7715818384637644052');
  assert.strictEqual(v2.id, '7715818384637644052');

  assert.strictEqual(ctx.isTikTokShortUrl('https://vt.tiktok.com/ZSF123abc/'), true);
  assert.strictEqual(ctx.isTikTokShortUrl('https://www.tiktok.com/@a/video/123'), false);

  assert.strictEqual(ctx.detectAudioMimeType('https://v77.tiktokcdn.com/abc/6b1f50ed/video/tos/a.m4a'), 'audio/mp4');
  assert.strictEqual(ctx.detectAudioMimeType('https://sf16-ies-music-sg.tiktokcdn.com/obj/a.mp3'), 'audio/mpeg');
  assert.strictEqual(ctx.parseTikTokUrlExpiryMs('https://v77.tiktokcdn.com/f2c963a011d191a0ad85e9bee2e306fd/6b1f50ed/video/tos/a'), 0x6b1f50ed * 1000);

  assert.strictEqual(ctx.sanitizeArtist('TikTok', 'user123'), 'user123');
  assert.strictEqual(ctx.sanitizeArtist('TikTok', 'TikTok'), 'Creator');

  const rec = ctx.buildCompactRecord(SAMPLE_ITEM, '');
  assert.strictEqual(rec.id, '7715818384637644052');
  assert.strictEqual(rec.artist, 'Quỳnh Hoa');
  assert.strictEqual(rec.durationSec, 15);
  assert.strictEqual(rec.plays, 125400);
  assert.ok(rec.musicUrl.includes('v77.tiktokcdn.com'));

  ctx.cacheRecord(rec);
  const readBack = ctx.readCachedRecord(rec.id);
  assert.strictEqual(readBack.id, rec.id);
  assert.strictEqual(readBack.musicUrl, rec.musicUrl);

  const card = ctx.recordToTrackCard(rec);
  assert.strictEqual(card.kind, 'track');
  assert.strictEqual(card.id, '7715818384637644052');
  assert.strictEqual(card.artist, 'Quỳnh Hoa');
  assert.strictEqual(card.durationMs, 15000);
  assert.strictEqual(card.plays, 125400);
});

test('a long description is cut to a title the app keeps', () => {
  const item = { ...SAMPLE_ITEM, desc: '🎵'.repeat(400) };
  const { result } = runScript('tab.js', { input: '119', next: null }, {
    pluginSlug: 'tiktok',
    mockFetch: () => ({ status: 200, text: () => JSON.stringify({ itemList: [item], hasMore: false }) }),
  });
  assert.strictEqual(result.status, 'ok');
  assert.strictEqual([...result.data.items[0].title].length, 300);
});

test('offline mocked tab.js -> stream.js flow', () => {
  const mockFetch = (url) => {
    if (url.includes('/api/explore/item_list/')) {
      return {
        status: 200,
        ok: true,
        headers: {},
        text: () => JSON.stringify({ itemList: [SAMPLE_ITEM], hasMore: true }),
      };
    }
    return { status: 404, ok: false, headers: {}, text: () => '' };
  };

  const tabRes = runScript('tab.js', { input: '119', next: null }, {
    pluginSlug: 'tiktok',
    mockFetch,
  });
  assert.strictEqual(tabRes.result.status, 'ok');
  assert.strictEqual(tabRes.result.data.items.length, 1);
  assert.strictEqual(tabRes.result.data.next, '1');

  const streamRes = runScript('stream.js', { id: SAMPLE_ITEM.id }, {
    pluginSlug: 'tiktok',
    initialStorage: tabRes.storage,
    mockFetch,
  });
  assert.strictEqual(streamRes.result.status, 'ok');
  assert.strictEqual(streamRes.result.data.url, SAMPLE_ITEM.music.playUrl);
  assert.strictEqual(streamRes.result.data.mimeType, 'audio/mp4');
  assert.ok(streamRes.result.data.expiresAtMs > 0);
});

test('a full storage drops the oldest tracks, and keeps no user cookie', () => {
  const long = 'x'.repeat(3000);
  const items = Array.from({ length: 40 }, (_, i) => ({
    ...SAMPLE_ITEM,
    id: String(7715818384637644000n + BigInt(i)),
    music: { ...SAMPLE_ITEM.music, playUrl: `${SAMPLE_ITEM.music.playUrl}?i=${i}&s=${long}` },
  }));
  const tabRes = runScript('tab.js', { input: '119' }, {
    pluginSlug: 'tiktok',
    mockFetch: () => ({ status: 200, text: () => JSON.stringify({ itemList: items }) }),
  });
  assert.strictEqual(tabRes.result.status, 'ok');
  // The newest ones all stay: no hole where a write hit the quota.
  for (const item of items.slice(25)) assert.ok(tabRes.storage[`tiktok:item:${item.id}`], `lost ${item.id}`);
  const streamRes = runScript('stream.js', { id: items[39].id }, {
    pluginSlug: 'tiktok',
    initialStorage: tabRes.storage,
    mockFetch: () => ({ status: 403 }),
  });
  assert.strictEqual(streamRes.result.status, 'ok');
  assert.strictEqual(streamRes.result.data.url, items[39].music.playUrl);

  const html = '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'
    + JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: SAMPLE_ITEM } } } })
    + '</script>';
  const detail = runScript('stream.js', { id: SAMPLE_ITEM.id }, {
    pluginSlug: 'tiktok',
    config: { cookie: 'sessionid=secret' },
    mockFetch: () => ({ status: 200, text: () => html }),
  });
  assert.strictEqual(detail.result.status, 'ok');
  assert.ok(detail.storage[`tiktok:item:${SAMPLE_ITEM.id}`]);
  assert.ok(!JSON.stringify(detail.storage).includes('secret'));
});

test('a forbidden video is restricted', () => {
  const res = runScript('stream.js', { id: SAMPLE_ITEM.id }, {
    pluginSlug: 'tiktok',
    mockFetch: () => ({ status: 403 }),
  });
  assert.strictEqual(res.result.opts.kind, 'restricted');
});

const detailPage = (detail) => '<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">'
  + JSON.stringify({ __DEFAULT_SCOPE__: detail ? { 'webapp.video-detail': detail } : {} })
  + '</script>';
const goodPage = detailPage({ statusCode: 0, itemInfo: { itemStruct: SAMPLE_ITEM } });
const videoUrl = `https://www.tiktok.com/@phamquynhhoaa/video/${SAMPLE_ITEM.id}`;
// Answers the video page with `pages` in turn (the last one again); no oEmbed.
const serve = (...pages) => {
  let n = 0;
  return (url) => (url.includes('/oembed?')
    ? { status: 404 }
    : { status: 200, text: () => pages[Math.min(n++, pages.length - 1)] });
};
const run = (script, input, mockFetch, initialStorage) =>
  runScript(script, input, { pluginSlug: 'tiktok', mockFetch, initialStorage });

test('a page without data is asked again, a few times only', () => {
  for (const [script, input] of [['resolve.js', { url: videoUrl }], ['stream.js', { id: SAMPLE_ITEM.id }]]) {
    assert.strictEqual(run(script, input, serve(detailPage(null), goodPage)).result.status, 'ok', script);
    const never = run(script, input, serve('<html>wait</html>'));
    assert.strictEqual(never.result.opts.kind, 'server', `${script}: missing data is not "gone"`);
    assert.ok(never.metrics.sends <= 4, `${script}: ${never.metrics.sends} sends`);
  }
});

test('a pasted link in search finds the video after a page without data', () => {
  const res = run('search.js', { query: videoUrl }, serve(detailPage(null), goodPage));
  assert.strictEqual(res.result.data.sections[0].items[0].id, SAMPLE_ITEM.id);
});

test('only a video TikTok says is gone reads as gone', () => {
  const gone = detailPage({ statusCode: 10204, statusMsg: "item doesn't exist" });
  for (const [script, input] of [['resolve.js', { url: videoUrl }], ['stream.js', { id: SAMPLE_ITEM.id }]]) {
    const res = run(script, input, serve(gone));
    assert.strictEqual(res.result.opts.kind, 'unavailable', script);
    assert.strictEqual(res.metrics.sends, 1, script);
  }
});

test('fresh asks for a new link even before the old one expires', () => {
  const stored = run('resolve.js', { url: videoUrl }, serve(goodPage)).storage;
  const newUrl = 'https://v58.tiktokcdn.com/new/a.m4a';
  const newPage = detailPage({
    statusCode: 0,
    itemInfo: { itemStruct: { ...SAMPLE_ITEM, music: { ...SAMPLE_ITEM.music, playUrl: newUrl } } },
  });
  // The sample link's expiry is in the past or far off depending on the day.
  const key = `tiktok:item:${SAMPLE_ITEM.id}`;
  const oldUrl = 'https://v77.tiktokcdn.com/old.m4a?x-expires=4000000000';
  stored[key] = JSON.stringify({ ...JSON.parse(stored[key]), musicUrl: oldUrl });
  assert.strictEqual(run('stream.js', { id: SAMPLE_ITEM.id }, serve(newPage), stored).result.data.url, oldUrl);
  assert.strictEqual(run('stream.js', { id: SAMPLE_ITEM.id, fresh: true }, serve(newPage), stored).result.data.url, newUrl);
});

test('offline mocked search.js and resolve.js', () => {
  const mockFetch = (url) => {
    if (url.includes('/api/explore/item_list/')) {
      return {
        status: 200,
        ok: true,
        headers: {},
        text: () => JSON.stringify({ itemList: [SAMPLE_ITEM], hasMore: false }),
      };
    }
    if (url.includes('/oembed?')) {
      return {
        status: 200,
        ok: true,
        headers: {},
        text: () => JSON.stringify({
          title: 'Oembed Video Title',
          author_name: 'Quỳnh Hoa',
          author_unique_id: 'phamquynhhoaa',
          thumbnail_url: 'https://p16-common-sign.tiktokcdn.com/thumb.jpeg',
        }),
      };
    }
    return { status: 403, ok: false, headers: {}, text: () => '' };
  };

  const searchRes = runScript('search.js', { query: 'boom clap' }, {
    pluginSlug: 'tiktok',
    mockFetch,
  });
  assert.strictEqual(searchRes.result.status, 'ok');
  assert.strictEqual(searchRes.result.data.sections[0].items.length, 1);
  assert.strictEqual(searchRes.result.data.sections[0].items[0].id, SAMPLE_ITEM.id);

  const resolveRes = runScript('resolve.js', { url: 'https://www.tiktok.com/@phamquynhhoaa/video/7715818384637644052' }, {
    pluginSlug: 'tiktok',
    mockFetch,
  });
  assert.strictEqual(resolveRes.result.status, 'ok');
  assert.strictEqual(resolveRes.result.data.id, '7715818384637644052');
  assert.strictEqual(resolveRes.result.data.artist, 'Quỳnh Hoa');
});

test('a search with nothing found is a page with no items', () => {
  for (const query of ['', 'zzqx']) {
    const res = runScript('search.js', { query }, {
      pluginSlug: 'tiktok',
      mockFetch: () => ({ status: 200, text: () => '{"itemList":[]}' }),
    });
    assert.strictEqual(res.result.status, 'ok');
    assert.strictEqual(JSON.stringify(res.result.data.items), '[]');
  }
});

test('home.js passes the app reader rules and genre.js returns a valid list', () => {
  const home = validateHome('tiktok');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  const genreRun = runScript('genre.js', {}, { pluginSlug: 'tiktok' });
  assert.strictEqual(genreRun.result.status, 'ok', 'genre.js failed');
  const genreProblems = [];
  checkGenres(genreRun.result.data, genreProblems);
  assert.deepStrictEqual(genreProblems, []);

  liveTest('Live integration test: tab.js, stream.js pass app reader rules', () => {
    validated(validateTabs('tiktok', home.tabs.slice(0, 2), { pages: 1 }), 'Tabs');

    // Verify live tab -> stream round-trip
    const tabRun = runLive(runScript, 'tab.js', { input: '119', next: null }, { pluginSlug: 'tiktok' });
    assert.strictEqual(tabRun.result.status, 'ok', 'live tab 119 failed');
    const firstTrack = tabRun.result.data.items[0];
    assert.ok(firstTrack && firstTrack.id, 'live tab 119 returned no tracks');

    const streamRun = runLive(runScript, 'stream.js', { id: firstTrack.id }, {
      pluginSlug: 'tiktok',
      initialStorage: tabRun.storage,
    });
    assert.strictEqual(streamRun.result.status, 'ok', 'live stream failed');
    assert.ok(streamRun.result.data.url && streamRun.result.data.url.startsWith('https://'), 'missing live stream URL');
  });
});

test('a failed refresh never replays an expired URL', () => {
  const stored = run('resolve.js', { url: videoUrl }, serve(goodPage)).storage;
  const key = 'tiktok:item:' + SAMPLE_ITEM.id;
  stored[key] = JSON.stringify({ ...JSON.parse(stored[key]), musicUrl: 'https://v77.tiktokcdn.com/old.m4a?x-expires=1700000000' });
  assert.strictEqual(run('stream.js', { id: SAMPLE_ITEM.id }, () => ({ status: 403 }), stored).result.opts.kind, 'restricted');
});

test('a full legacy store can save a profile and reuse it across calls', () => {
  const { runScript } = require('../../harness/script_runner');
  const storage = { legacy: 'x'.repeat(65529) };
  const open = () => runScript('streaming/tiktok', 'tab.js', { input: '119' },
    () => ({ json: { itemList: [] } }), { storage });
  const first = open();
  assert.ok(storage['tiktok.profile.v1']);
  assert.strictEqual(open().calls[0].url, first.calls[0].url);
});

summary(passed => `\nAll ${passed} TikTok tests passed successfully.`);
