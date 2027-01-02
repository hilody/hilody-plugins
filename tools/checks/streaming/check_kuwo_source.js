// Smoke test and offline unit test for Kuwo Music source plugin: `node tools/checks/streaming/check_kuwo_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/kuwo-source/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://www.kuwo.cn/play_detail/123',
    'https://www.kuwo.cn/album_detail/123',
    'https://www.kuwo.cn/playlist_detail/123',
    'https://www.kuwo.cn/singer_detail/123',
    'https://m.kuwo.cn/newh5app/play_detail/123',
    'https://m.kuwo.cn/yinyue?rid=123',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://www.kuwo.cn/search/list?key=a',
    'https://www.kuwo.cn/rankList',
    'https://www.kuwo.cn/playlists',
    'https://www.kuwo.cn/singers',
    'https://www.kuwo.cn/download',
    'https://m.kuwo.cn/newh5app/',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'kuwo-source');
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
  assert.strictEqual(manifest.metadata.name, 'Kuwo Music');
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
  assert.ok(!(manifest.config && manifest.config.quality));
});

// 2. Unit tests for common helpers & key extraction
test('common.js: extractKuwoId and card parsers', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Key extraction
  assert.strictEqual(ctx.extractKuwoId('1234567'), '1234567');
  assert.strictEqual(ctx.extractKuwoId('MUSIC_1234567'), '1234567');
  assert.strictEqual(ctx.extractKuwoId('https://www.kuwo.cn/play_detail/1234567'), '1234567');
  assert.strictEqual(ctx.extractKuwoId('https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=1234567'), '1234567');
  assert.strictEqual(ctx.extractKuwoId('https://www.kuwo.cn/playlist_detail/98765'), '98765');
  assert.strictEqual(ctx.extractKuwoId('https://www.kuwo.cn/album_detail/54321'), '54321');
  assert.strictEqual(ctx.extractKuwoId('https://www.kuwo.cn/singer_detail/112233'), '112233');
  assert.strictEqual(ctx.extractKuwoId('invalid_text'), '');

  // Card parser: track
  const track = ctx.parseTrackCard({
    DC_TARGETID: '1234567',
    NAME: '晴天',
    ARTIST: '周杰伦',
    ALBUM: '叶惠美',
    DURATION: '269',
    web_albumpic_short: '123/45/pic.jpg'
  });
  assert.strictEqual(track.kind, 'track');
  assert.strictEqual(track.id, '1234567');
  assert.strictEqual(track.title, '晴天');
  assert.strictEqual(track.artist, '周杰伦');
  assert.strictEqual(track.album.title, '叶惠美');
  assert.strictEqual(track.durationMs, 269000);
  assert.ok(track.artworkUrl.includes('img1.kuwo.cn'));

  // upgradeArtworkUrl (albumcover 120->1000, userpl _150->_700 & https, png/jpg, non-matching, missing)
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://img1.kuwo.cn/star/albumcover/120/s3s94/93/211513640.jpg'),
    'https://img1.kuwo.cn/star/albumcover/1000/s3s94/93/211513640.jpg'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('http://img2.kuwo.cn/star/albumcover/300/a/b/c.png'),
    'https://img2.kuwo.cn/star/albumcover/1000/a/b/c.png'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('http://img1.kwcdn.kuwo.cn/star/userpl2015/10/13/1687855674366_132026710_150.jpg'),
    'https://img1.kuwo.cn/star/userpl2015/10/13/1687855674366_132026710_700.jpg'
  );
  assert.strictEqual(
    ctx.upgradeArtworkUrl('https://other.example.com/star/albumcover/120/a.jpg'),
    'https://other.example.com/star/albumcover/120/a.jpg'
  );
  assert.strictEqual(ctx.upgradeArtworkUrl(''), '');
  assert.strictEqual(ctx.upgradeArtworkUrl(null), '');
});

test('a bare "&" splits artists; `allartistid` gives each one their own ID', () => {
  const ctx = vm.createContext({ fetch: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const card = (ARTIST, ARTISTID, allartistid) => JSON.parse(JSON.stringify(ctx.parseTrackCard({ DC_TARGETID: '1', NAME: 'T', ARTIST, ARTISTID, allartistid })));
  const two = card('周杰伦&amp;费玉清', '336', '336&395');
  assert.strictEqual(two.artist, '周杰伦, 费玉清');
  assert.deepStrictEqual(two.artists, [{ id: '336', title: '周杰伦' }, { id: '395', title: '费玉清' }]);
  assert.deepStrictEqual(card('A&B', '7', '7&amp;0').artists, [{ id: '7', title: 'A' }, { title: 'B' }]);
  // Counts differ: only the first name has an ID.
  assert.deepStrictEqual(card('A&B', '7', '7').artists, [{ id: '7', title: 'A' }, { title: 'B' }]);
  assert.deepStrictEqual(card('周杰伦', '336').artists, [{ id: '336', title: '周杰伦' }]);
  assert.deepStrictEqual(card('Simon &amp; Garfunkel', '5', '5').artists, [{ id: '5', title: 'Simon & Garfunkel' }]);
  assert.deepStrictEqual(card('A&B', '0').artists, [{ title: 'A' }, { title: 'B' }]);
  // The dropped "Kuwo Music" name takes its ID with it.
  assert.deepStrictEqual(card('Kuwo Music&X', '7').artists, [{ title: 'X' }]);
  assert.deepStrictEqual(card('Kuwo Music&X', '7', '7&8').artists, [{ id: '8', title: 'X' }]);
});

test('artist.js asks for an ID by ID, and searches for anything else', () => {
  const { runScript } = require('../../harness/source_harness');
  const urls = [];
  const run = (id, body) => runScript('artist.js', { id }, {
    pluginSlug: 'kuwo-source',
    mockFetch: (url) => { urls.push(url); return { status: 200, ok: true, json: () => body }; },
  }).result;
  const song = { musicrid: '1', name: 'T', artist: '周杰伦&费玉清', artistid: '336', allartistid: '336&395', album: 'Al', albumid: '9', duration: '10' };
  const page = run('395', { artist: '费玉清', musiclist: [song] });
  assert.ok(urls[0].includes('stype=artist2music&artistid=395&'), urls[0]);
  assert.strictEqual(page.data.info.title, '费玉清');
  const track = page.data.sections[0].items[0];
  assert.deepStrictEqual([track.id, track.album.id, track.durationMs], ['1', '9', 10000]);
  run('周杰伦', { abslist: [] });
  assert.ok(urls[1].includes('all=%E5%91%A8%E6%9D%B0%E4%BC%A6'), urls[1]);
});

test('album.js opens the album with this ID, not a text search for it', () => {
  const { runScript } = require('../../harness/source_harness');
  const urls = [];
  const run = (id, body) => runScript('album.js', { id }, {
    pluginSlug: 'kuwo-source',
    mockFetch: (url) => { urls.push(url); return { status: 200, ok: true, json: () => body }; },
  }).result;
  const song = { musicrid: '228907', name: 'T', artist: '周杰伦&潘儿', artistid: '336', allartistid: '336&90082', album: '依然范特西', albumId: '9034', duration: '228' };
  const album = run('9034', { name: '依然范特西', artist: '周杰伦', artistid: '336', pub: '2006-09-05', pic: '120/45/96/1.jpg', musiclist: [song] });
  assert.ok(urls[0].includes('stype=albuminfo&albumid=9034&'), urls[0]);
  const { info, tracks } = JSON.parse(JSON.stringify(album.data));
  assert.deepStrictEqual([info.title, info.year, info.artists], ['依然范特西', 2006, [{ id: '336', title: '周杰伦' }]]);
  assert.strictEqual(info.artworkUrl, 'https://img1.kuwo.cn/star/albumcover/1000/45/96/1.jpg');
  assert.deepStrictEqual([tracks.length, tracks[0].album.id, tracks[0].artists[1].id], [1, '9034', '90082']);
  assert.strictEqual(run('999999999', { songnum: '0', musiclist: [] }).opts.kind, 'unavailable');
});

test('stream, search link and playlist reach Kuwo over https only', () => {
  const { runScript } = require('../../harness/source_harness');
  const run = (script, input, body) => runScript(script, input, {
    pluginSlug: 'kuwo-source',
    mockFetch: () => ({ status: 200, text: () => body }),
  }).result;

  const stream = run('stream.js', { id: '1' }, 'http://kw-bj.kuwo.cn/h/6b2f632d/nf/1.mp3');
  assert.strictEqual(stream.status, 'ok');
  assert.strictEqual(stream.data.url, 'https://kw-bj.kuwo.cn/h/6b2f632d/nf/1.mp3');

  // Kuwo's spoken notice stands in for a song it may not play.
  const notice = run('stream.js', { id: '1' }, 'https://kw-bj.kuwo.cn/h/6b2f632d/nf/588957081.mp3');
  assert.strictEqual(notice.status, 'scriptError');
  assert.strictEqual(notice.opts.kind, 'restricted');

  assert.strictEqual(run('search.js', { query: 'https://www.kuwo.cn/play_detail/1' }, 'ok').status, 'ok');
  assert.strictEqual(run('playlist.js', { id: '1' }, '{"musiclist":[]}').status, 'ok');
});

// 3. stream.js anti.s parsing and expiration extraction
test('stream.js: audio stream extraction, quality selector, and expire timestamp', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const mockCdnUrl = 'https://kw-bj.kuwo.cn/6979ff1018c1e7a57a07545ca80b62e4/67389a80/nf/resource/320k.mp3';

  const sandbox = {
    Response: mockResponse,
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
    localConfig: { getItem: () => '320 kbps' },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('antiserver.kuwo.cn/anti.s')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          text: () => mockCdnUrl,
          json: () => ({ url: mockCdnUrl })
        };
      }
      return { status: 404, ok: false, header: () => null, text: () => 'refuse request!' };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const res = ctx.execute({ id: '1234567' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.url, mockCdnUrl);
  assert.strictEqual(res.data.bitrate, 320000);
  // The hex segment is an issue time: it must not be read as the expiry.
  assert.ok(res.data.expiresAtMs > Date.now() + 60 * 60 * 1000);
});

// 4. search.js parser & unified multi-section results
test('search.js: offline search parsing for all categories', () => {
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
      if (url.includes('search.kuwo.cn/r.s')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            TOTAL: '100',
            abslist: [
              { DC_TARGETID: '1001', NAME: 'Track A', ARTIST: 'Artist A', ALBUM: 'Album A', DURATION: '200' },
              { DC_TARGETID: '1002', NAME: 'Track B', ARTIST: 'Artist B', ALBUM: 'Album B', DURATION: '210' }
            ]
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({}) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  const res = ctx.execute({ query: 'Jay Chou' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.sections[0].items.length, 2);
  assert.strictEqual(res.data.sections[0].title, 'Tracks');
  assert.strictEqual(res.data.sections[0].items[0].id, '1001');
});

// 5. playlist.js and album.js verification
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
      if (url.includes('nplserver.kuwo.cn') || url.includes('pl.svc') || url.includes('playlist')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            title: 'Top Hits',
            info: 'Best songs',
            pic: 'https://img.kuwo.cn/pl.jpg',
            musiclist: [
              { id: '2001', name: 'Song 1', artist: 'Artist 1', album: 'Album 1', songTimeMinutes: '03:45' }
            ]
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({}) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(playlistCode, ctx);

  const res = ctx.execute({ id: '998877' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.info.title, 'Top Hits');
  assert.strictEqual(res.data.tracks.length, 1);
  assert.strictEqual(res.data.tracks[0].id, '2001');
});

// 6. resolve.js URL routing test
test('resolve.js: resolves Kuwo URLs to unified item metadata', () => {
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
          status: 200,
          data: {
            musicinfo: { id: '334455', name: 'Nocturne', artist: 'Jay Chou', album: 'November Chopin', duration: '200' }
          }
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(resolveCode, ctx);

  const res = ctx.execute({ url: 'https://www.kuwo.cn/play_detail/334455' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.kind, 'track');
  assert.strictEqual(res.data.id, '334455');
});

test('resolve.js: a song link shows the name, artist and cover of the song', () => {
  const { runScript } = require('../../harness/source_harness');
  const open = (reply) => runScript('resolve.js', { url: 'https://www.kuwo.cn/play_detail/334455' }, {
    pluginSlug: 'kuwo-source',
    mockFetch: () => reply,
  }).result.data;
  const song = {
    id: 334455, name: 'Shape of You', artist: 'Ed Sheeran', artistid: 77, album: 'Divide', albumid: 88, duration: 233,
    albumPic: 'http://img1.kuwo.cn/star/albumcover/120/1/2/3.png',
  };
  const card = open({ status: 200, ok: true, json: () => ({ songs: [song] }) });
  assert.strictEqual(card.title, 'Shape of You');
  assert.strictEqual(card.artist, 'Ed Sheeran');
  assert.strictEqual(card.artworkUrl, 'https://img1.kuwo.cn/star/albumcover/1000/1/2/3.png');
  assert.strictEqual(card.durationMs, 233000);
  // No record: the link still opens.
  for (const reply of [{ status: 200, ok: true, json: () => ({ songs: [] }) }, { status: 500, ok: false, json: () => ({}) }]) {
    assert.strictEqual(open(reply).id, '334455');
  }
});

test('autocomplete.js returns an array of strings, as the app reader requires', () => {
  const { runScript } = require('../../harness/source_harness');
  const res = runScript('autocomplete.js', { query: 'jay' }, {
    pluginSlug: 'kuwo-source',
    mockFetch: () => ({ status: 200, ok: true, json: () => ({ abslist: [{ SONGNAME: 'Nocturne', ARTIST: 'Jay Chou' }] }) }),
  });
  assert.ok(Array.isArray(res.result.data));
  assert.deepStrictEqual(Array.from(res.result.data), ['Nocturne', 'Jay Chou']);
});

// 8. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js pages each query', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['hot', 'douyin', 'classic', 'anime']);
  // Titles say what the tab is: a keyword search, not a chart.
  assert.ok(homeRes.data.every((t) => !t.title.includes('榜')));

  const abslist = Array.from({ length: 20 }, (_, i) => ({
    MUSICRID: `MUSIC_${1000 + i}`,
    NAME: `Kuwo Song ${i}`,
    ARTIST: 'Kuwo Artist',
    DURATION: '210',
    web_albumpic_short: `albumpic/${i}.jpg`,
    ALBUMID: String(900 + i),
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
      return { status: 200, ok: true, json: () => ({ abslist }) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const hot = tabCtx.execute({ input: 'hot', next: null });
  assert.strictEqual(hot.status, 'ok');
  assert.strictEqual(hot.data.items.length, 20);
  assert.strictEqual(hot.data.next, '1');
  assert.ok(decodeURIComponent(requests[requests.length - 1]).includes('all=热歌'));

  const anime = tabCtx.execute({ input: 'anime', next: '2' });
  assert.strictEqual(anime.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('pn=2'));
  assert.ok(decodeURIComponent(requests[requests.length - 1]).includes('all=动漫'));

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 9. Live integration test for tab.js
liveTest('Kuwo live tab.js hot/douyin/classic/anime', () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['hot', 'douyin', 'classic', 'anime']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'kuwo-source' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed: ${res.result.message} (${(res.result.opts || {}).kind})`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
  }
});


// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('kuwo-source');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    validated(validateTabs('kuwo-source', home.tabs, { pages: 3 }), 'Tabs');
  });
});

test('lyrics.js offline: API code error, credit stripping after title line, HTML entity decoding', () => {
  const { runScript } = require('../../harness/source_harness');

  // Non-200 API code in HTTP 200 JSON must return invalidResponse, never null
  const blocked = runScript('lyrics.js', { id: '26445261' }, {
    pluginSlug: 'kuwo-source',
    mockFetch: () => ({ status: 200, ok: true, text: () => JSON.stringify({ code: -1, msg: 'blocked', data: null }) }),
  });
  assert.strictEqual(blocked.result.status, 'scriptError');
  assert.strictEqual(blocked.result.opts && blocked.result.opts.kind, 'invalidResponse');

  // Credits after leading "<title> - <artist>" line + copyright notice + &nbsp; / &amp;lt;
  const cleaned = runScript('lyrics.js', { id: '26445261' }, {
    pluginSlug: 'kuwo-source',
    mockFetch: () => ({
      status: 200,
      ok: true,
      text: () => JSON.stringify({
        code: 200,
        data: {
          lrclist: [
            { lineLyric: '起风了 (原版) - 买辣椒也用券', time: '0.0' },
            { lineLyric: '词：米果', time: '6.42' },
            { lineLyric: '曲：高桥优', time: '7.92' },
            { lineLyric: '编曲：池洼浩一', time: '10.07' },
            { lineLyric: '（未经著作人许可，不得翻唱、翻录或使用）', time: '14.42' },
            { lineLyric: 'real &nbsp;line &amp;lt;ok&amp;gt;', time: '28.88' },
            { lineLyric: '制作人：测试', time: '260.0' },
          ],
        },
      }),
    }),
  });
  assert.strictEqual(cleaned.result.status, 'ok');
  assert.strictEqual(cleaned.result.data.type, 'lrc');
  assert.strictEqual(cleaned.result.data.data, '[00:28.88] real  line &lt;ok&gt;');
});

test('lyrics.js rejects a bare string instead of an object', () => {
  const { runScript } = require('../../harness/source_harness');
  const bad = runScript('lyrics.js', '26445261', { pluginSlug: 'kuwo-source' });
  assert.strictEqual(bad.result.status, 'scriptError');
});

liveTest('lyrics.js live: Track with synced LRC lyrics (起风了) — credits must be stripped', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const synced = validated(validateLyrics('kuwo-source', '26445261'), 'Lyrics');
  assert.strictEqual(synced.shape.kind, 'lrc');
  assert.ok(!synced.data.data.includes('词：'), 'expected leading credit 词： stripped');
  assert.ok(!synced.data.data.includes('曲：'), 'expected leading credit 曲： stripped');
  assert.ok(!synced.data.data.includes('编曲：'), 'expected leading credit 编曲： stripped');
  assert.ok(!synced.data.data.includes('未经著作人许可'), 'expected copyright notice stripped');
});

liveTest('lyrics.js live: Instrumental track (Summer PIANO VER.)', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const inst = validated(validateLyrics('kuwo-source', '51554031'), 'Lyrics');
  assert.strictEqual(inst.shape.kind, 'instrumental');
  assert.strictEqual(inst.data.instrumental, true);
});

liveTest('lyrics.js live: Real track without lyrics (Kiss the Rain) — verify it resolves via stream', () => {
  const { runScript } = require('../../harness/source_harness');
  const { validateLyrics } = require('../../harness/validate_source_output');
  const exists = runLive(runScript, 'stream.js', { id: '38887115' }, { pluginSlug: 'kuwo-source', deadlineSec: 20 });
  // Kuwo may keep the track for paying accounts; it still exists then.
  assert.ok(exists.result.status === 'ok' || /VIP/.test(exists.result.message), `no-lyrics track id 38887115 must exist: ${exists.result.message}`);
  const none = validated(validateLyrics('kuwo-source', '38887115'), 'Lyrics');
  assert.strictEqual(none.data, null);
});

liveTest('lyrics.js live: Made-up track id — Kuwo getlyric returns {code:200, data:{}} identically to no-lyrics', () => {
  const { validateLyrics } = require('../../harness/validate_source_output');
  const bogus = validated(validateLyrics('kuwo-source', '999999999'), 'Lyrics');
  assert.strictEqual(bogus.data, null);
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/kuwo-source', 'search.js', { query: 'zzqx' },
    () => ({ json: { abslist: [] } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a song without lyrics returns null', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/kuwo-source', 'lyrics.js', { id: '1234' },
    () => ({ json: { code: 200, data: { lrclist: [] } } }));
  assert.deepStrictEqual(result, { ok: true, data: null });
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/kuwo-source/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/kuwo-source', 'stream.js',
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

summary(passed => `\nAll ${passed} unit tests passed for Kuwo Music!`);
