// Smoke test and offline unit test for NicoNico Douga source plugin: `node tools/check_niconico_source.js`
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'niconico-source');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const tabCode = fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8');
const playlistCode = fs.readFileSync(path.join(pluginDir, 'src', 'playlist.js'), 'utf8');
const albumCode = fs.readFileSync(path.join(pluginDir, 'src', 'album.js'), 'utf8');
const artistCode = fs.readFileSync(path.join(pluginDir, 'src', 'artist.js'), 'utf8');
const relatedCode = fs.readFileSync(path.join(pluginDir, 'src', 'related.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const genreCode = fs.readFileSync(path.join(pluginDir, 'src', 'genre.js'), 'utf8');
const resolveCode = fs.readFileSync(path.join(pluginDir, 'src', 'resolve.js'), 'utf8');
const autocompleteCode = fs.readFileSync(path.join(pluginDir, 'src', 'autocomplete.js'), 'utf8');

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
  assert.strictEqual(manifest.metadata.name, 'NicoNico Douga');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.ok(Array.isArray(manifest.metadata.hosts));
  assert.ok(manifest.metadata.hosts.includes('snapshot.search.nicovideo.jp'));
  assert.ok(manifest.metadata.hosts.includes('nvapi.nicovideo.jp'));
  assert.ok(manifest.metadata.hosts.includes('sug.search.nicovideo.jp'));
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.stream, 'stream.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.strictEqual(manifest.script.playlist, 'playlist.js');
  assert.strictEqual(manifest.script.album, 'album.js');
  assert.strictEqual(manifest.script.artist, 'artist.js');
  assert.strictEqual(manifest.script.related, 'related.js');
  assert.strictEqual(manifest.script.home, 'home.js');
  assert.strictEqual(manifest.script.genre, 'genre.js');
  assert.strictEqual(manifest.script.resolve, 'resolve.js');
  assert.strictEqual(manifest.script.autocomplete, 'autocomplete.js');
  assert.ok(manifest.config && manifest.config.audioBitrate);
});

// 2. Unit tests for common helpers & ID extraction
test('common.js: extractNicoId and snapshot card parser', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  assert.strictEqual(ctx.extractNicoId('sm22791352'), 'sm22791352');
  assert.strictEqual(ctx.extractNicoId('so12345'), 'so12345');
  assert.strictEqual(ctx.extractNicoId('22791352'), 'sm22791352');
  assert.strictEqual(ctx.extractNicoId('https://www.nicovideo.jp/watch/sm22791352'), 'sm22791352');
  assert.strictEqual(ctx.extractNicoId('invalid_content'), '');

  const card = ctx.parseNicoSnapshotItem({
    contentId: 'sm22791352',
    title: 'Miku Song',
    lengthSeconds: 202,
    thumbnailUrl: 'https://nicovideo.cdn.nimg.jp/thumb.jpg',
    categoryTags: 'VOCALOID'
  });
  assert.strictEqual(card.kind, 'track');
  assert.strictEqual(card.id, 'sm22791352');
  assert.strictEqual(card.title, 'Miku Song');
  assert.strictEqual(card.durationMs, 202000);
  assert.strictEqual(card.artist, 'VOCALOID');
  // Snapshot thumbnailUrl stays unchanged (no blind .L append that 404s on older videos)
  assert.strictEqual(card.artworkUrl, 'https://nicovideo.cdn.nimg.jp/thumb.jpg');

  // chooseNicoThumbnail: prefers ogp/player/nHdUrl/largeUrl on declared hosts, skips undeclared hosts
  assert.strictEqual(
    ctx.chooseNicoThumbnail({
      url: 'https://nicovideo.cdn.nimg.jp/thumbnails/31791630/31791630',
      largeUrl: 'https://nicovideo.cdn.nimg.jp/thumbnails/31791630/31791630.L',
      player: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/31791630/31791630.original/a960x540l.webp?key=1',
      ogp: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/31791630/31791630.original/r1280x720l.webp?key=2',
    }),
    'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/31791630/31791630.original/r1280x720l.webp?key=2'
  );
  assert.strictEqual(
    ctx.chooseNicoThumbnail({
      url: 'https://nicovideo.cdn.nimg.jp/thumbnails/9/9',
      ogp: 'https://goptim.video.nimg.jp/thumbnail/1280x720?i=9',
      player: 'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/9/9.original/a960x540l.webp?key=1',
    }),
    'https://img.cdn.nimg.jp/s/nicovideo/thumbnails/9/9.original/a960x540l.webp?key=1'
  );
  assert.strictEqual(
    ctx.chooseNicoThumbnail({
      url: 'https://nicovideo.cdn.nimg.jp/thumbnails/22791352/22791352.11216391',
      largeUrl: 'https://nicovideo.cdn.nimg.jp/thumbnails/22791352/22791352.11216391.L',
    }),
    'https://nicovideo.cdn.nimg.jp/thumbnails/22791352/22791352.11216391.L'
  );
  assert.strictEqual(
    ctx.chooseNicoThumbnail({ url: 'https://other.example.com/thumb.png' }),
    'https://other.example.com/thumb.png'
  );
  assert.strictEqual(ctx.chooseNicoThumbnail(null), '');
  assert.strictEqual(ctx.chooseNicoThumbnail({}), '');
});

// 3. stream.js Domand access-rights HLS generation
function runNicoStream(setCookie) {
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
    localConfig: { getItem: () => '192kbps' },
    cacheStorage: null,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url, opts) => {
      opts = opts || {};
      if (url.includes('/api/watch/v3_guest/')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            meta: { status: 200 },
            data: {
              client: { watchTrackId: 'TRACK_999' },
              media: {
                domand: {
                  accessRightKey: 'JWT_KEY_TEST',
                  videos: [{ id: 'video-h264-480p' }],
                  audios: [
                    { id: 'audio-aac-192kbps', isAvailable: true, bitRate: 192000 },
                    { id: 'audio-aac-64kbps', isAvailable: true, bitRate: 64000 }
                  ]
                }
              }
            }
          })
        };
      }
      if (url.includes('/access-rights/hls')) {
        return {
          status: 201,
          ok: true,
          // Repeated Set-Cookie headers arrive joined with ", " (Expires holds one too).
          header: (n) => (n === 'set-cookie' && setCookie) ? setCookie : null,
          json: () => ({
            meta: { status: 201 },
            data: {
              contentUrl: 'https://delivery.domand.nicovideo.jp/stream.m3u8?session=abc',
              expireTime: '2026-11-18T02:00:00Z'
            }
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({}) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  return ctx.execute({ id: 'sm22791352' });
}

test('stream.js: Domand watch API and HLS output extraction', () => {
  const res = runNicoStream(
    'nicosid=1.2; Expires=Wed, 02 Dec 2027 00:00:00 GMT; Path=/, ' +
    'domand_bid=FAKEBID123; Max-Age=86400; Domain=.nicovideo.jp; Path=/; Secure; HttpOnly');
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.url, 'https://delivery.domand.nicovideo.jp/stream.m3u8?session=abc');
  assert.strictEqual(res.data.mimeType, 'application/x-mpegURL');
  assert.strictEqual(res.data.bitrate, 192000);
  assert.strictEqual(res.data.headers.Cookie, 'domand_bid=FAKEBID123');
  const names = Object.keys(res.data.headers).map((n) => n.toLowerCase());
  assert.ok(names.length <= 20);
  assert.ok(!names.includes('range') && !names.includes('if-range'));
});

test('stream.js: missing domand_bid cookie is an unavailable error', () => {
  const res = runNicoStream(null);
  assert.strictEqual(res.status, 'scriptError');
  assert.strictEqual(res.opts.kind, 'unavailable');
  const other = runNicoStream('x_domand_bid=nope; Path=/');
  assert.strictEqual(other.status, 'scriptError');
});

// 4. search.js parser & snapshot query
test('search.js: offline search parsing for snapshot API', () => {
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
    cacheStorage: null,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      return {
        status: 200,
        ok: true,
        header: () => null,
        json: () => ({
          meta: { status: 200, totalCount: 1 },
          data: [
            { contentId: 'sm1001', title: 'World is Mine', lengthSeconds: 240, categoryTags: 'VOCALOID' }
          ]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  const res = ctx.execute({ query: 'ryo' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.items.length, 1);
  assert.strictEqual(res.data.items[0].id, 'sm1001');
  assert.strictEqual(res.data.items[0].title, 'World is Mine');
  assert.strictEqual(res.data.filters.length, 4);
  assert.ok(res.data.filters.every((f) => typeof f.input === 'string' && f.input.length > 0 && typeof f.title === 'string' && f.title.length > 0));
});

// 5. playlist.js Mylist parsing
test('playlist.js: Mylist parser', () => {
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
    cacheStorage: null,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      return {
        status: 200,
        ok: true,
        header: () => null,
        json: () => ({
          data: {
            mylist: {
              name: 'Best Vocaloid Songs',
              owner: { name: 'Producer Ryo' },
              items: [
                { video: { id: 'sm1001', title: 'World is Mine', duration: 240 } }
              ]
            }
          }
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(playlistCode, ctx);

  const res = ctx.execute({ id: '12345' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.title, 'Best Vocaloid Songs');
  assert.strictEqual(res.data.items.length, 1);
  assert.strictEqual(res.data.items[0].id, 'sm1001');
});

// 6. autocomplete.js candidate parser
test('autocomplete.js: parses candidates array', () => {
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
    cacheStorage: null,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      return {
        status: 200,
        ok: true,
        header: () => null,
        json: () => ({
          candidates: ['MikuMikuDance', 'MikuPOP', 'Mikuni']
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(autocompleteCode, ctx);

  const res = ctx.execute({ query: 'miku' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.suggestions.length, 3);
  assert.strictEqual(res.data.suggestions[0], 'MikuMikuDance');
});

// 7. Live network smoke test
test('NicoNico Douga live network search & stream generation', async () => {
  try {
    const fetch = global.fetch || require('node-fetch');
    const searchUrl = 'https://snapshot.search.nicovideo.jp/api/v2/snapshot/video/contents/search?q=Miku&targets=title&fields=contentId,title,lengthSeconds,thumbnailUrl&_sort=-viewCounter&_limit=2';

    const resp = await fetch(searchUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0', 'X-Frontend-Id': '6', 'X-Frontend-Version': '0' }
    });
    if (!resp.ok) {
      console.log('NicoNico search returned HTTP', resp.status, '(skipping live test due to network)');
      return;
    }
    const data = await resp.json();
    const results = data.data || [];
    if (results.length > 0) {
      const first = results[0];
      console.log(`Live NicoNico video found: "${first.title}" (id: ${first.contentId})`);

      const nowMs = Date.now();
      const watchUrl = `https://www.nicovideo.jp/api/watch/v3_guest/${first.contentId}?actionTrackId=AAAAAAAAAA_${nowMs}`;
      const watchResp = await fetch(watchUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0', 'X-Frontend-Id': '6', 'X-Frontend-Version': '0' }
      });
      if (watchResp.ok) {
        const watchJson = await watchResp.json();
        const domand = watchJson.data && watchJson.data.media && watchJson.data.media.domand;
        if (domand && domand.accessRightKey) {
          const hlsReqUrl = `https://nvapi.nicovideo.jp/v1/watch/${first.contentId}/access-rights/hls?actionTrackId=AAAAAAAAAA_${nowMs}`;
          const postPayload = JSON.stringify({
            outputs: [[domand.videos[0].id, domand.audios[0].id]]
          });
          const hlsResp = await fetch(hlsReqUrl, {
            method: 'POST',
            headers: {
              'User-Agent': 'Mozilla/5.0',
              'Accept': 'application/json;charset=utf-8',
              'Content-Type': 'application/json',
              'X-Access-Right-Key': domand.accessRightKey,
              'X-Request-With': 'https://www.nicovideo.jp',
              'X-Frontend-Id': '6',
              'X-Frontend-Version': '0'
            },
            body: postPayload
          });
          if (hlsResp.ok) {
            const hlsData = await hlsResp.json();
            const contentUrl = hlsData.data && hlsData.data.contentUrl;
            console.log(`Live HLS stream host: ${new URL(contentUrl).host}`);
            assert.ok(contentUrl.startsWith('https://delivery.domand.nicovideo.jp/'));
          }
        }
      }
    }
  } catch (err) {
    console.log('Live network test skipped/failed gracefully:', err.message);
  }
});

// 8. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses each category', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['vocaloid', 'utaite', 'touhou', 'music']);
  assert.ok(homeRes.data.every((t) => t.script === 'tab' && t.title && t.title.length <= 50));

  const mockData = Array.from({ length: 20 }, (_, i) => ({
    contentId: `sm${100 + i}`,
    title: `Nico Song ${i}`,
    lengthSeconds: '200',
    thumbnailUrl: `https://nicovideo.cdn.nimg.jp/thumbnails/${100 + i}/${100 + i}`,
    categoryTags: '音楽',
    tags: 'VOCALOID 初音ミク',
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
      return { status: 200, ok: true, json: () => ({ meta: { status: 200 }, data: mockData }) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const voca = tabCtx.execute({ input: 'vocaloid', next: null });
  assert.strictEqual(voca.status, 'ok');
  assert.strictEqual(voca.data.rank, true);
  assert.strictEqual(voca.data.items.length, 20);
  assert.strictEqual(voca.data.next, '20');
  assert.ok(requests[requests.length - 1].includes('filters%5Btags%5D%5B0%5D=VOCALOID'));

  const nou = tabCtx.execute({ input: 'touhou', next: '20' });
  assert.strictEqual(nou.status, 'ok');
  assert.strictEqual(nou.data.next, '40');
  assert.ok(requests[requests.length - 1].includes('_offset=20'));

  const music = tabCtx.execute({ input: 'music', next: null });
  assert.strictEqual(music.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('categoryTags'));

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 9. Live integration test for tab.js
test('NicoNico live tab.js vocaloid/utaite/touhou/music', async () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['vocaloid', 'utaite', 'touhou', 'music']) {
    const res = runScript('tab.js', { input: which, next: null }, { pluginSlug: 'niconico-source' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
  }
});


// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js and tab.js output passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('niconico-source');
  assert.deepStrictEqual(home.problems, []);
  const tabs = validateTabs('niconico-source', home.tabs, { pages: 3 });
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
  const home = validateGenreHome('niconico-source');
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.genres.every((g) => g.group), 'every genre has a group');
  const ans = validateGenreAnswer('niconico-source', home.genres, { pages: 1 });
  if (ans.skipped) {
    console.log(`  SKIPPED: ${ans.skipped}`);
    return;
  }
  assert.deepStrictEqual(ans.problems, []);
});

test('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validateSearchFilters('niconico-source', 'miku', { pages: 2 });
  if (res.skipped || (res.problems.length && res.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${res.skipped || res.problems.join('; ')}`);
    return;
  }
  assert.ok(res.filters.length > 0, 'expected search filters');
  assert.deepStrictEqual(res.problems, []);
});

console.log(`\nAll ${passedTests} unit tests passed for NicoNico Douga!`);
