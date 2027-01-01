// Smoke test and offline unit test for YouTube source plugin: `node tools/checks/streaming/check_youtube_source.js`
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

// stream.js keeps a link per quality.
require('../../harness/assert_stream_quality').assertStreamQuality('youtube', {
  id: 'CHw1b_1LVBA',
  oldKey: 'yt:st:CHw1b_1LVBA',
  high: ['Highest', 160000],
  low: ['Data Saver', 128000],
  answer: (url) => ({ json: url.includes('/visitor_id') ? { responseContext: { visitorData: 'v' } } : {
    playabilityStatus: { status: 'OK' },
    streamingData: { adaptiveFormats: [160000, 128000].map((bitrate) => ({
      mimeType: 'audio/webm', bitrate, url: `https://rr1.googlevideo.com/videoplayback?expire=4000000000&b=${bitrate}`,
    })) },
  } }),
});

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/youtube/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?app=desktop&list=PL123',
    'https://www.youtube.com/playlist?list=PL123',
    'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://www.youtube.com/embed/videoseries?list=PL123',
    'https://www.youtube.com/v/dQw4w9WgXcQ',
    'https://www.youtube.com/channel/UC123',
    'https://www.youtube.com/c/Name',
    'https://www.youtube.com/user/Name',
    'https://www.youtube.com/@handle',
    'https://www.youtube.com/@handle/videos',
    'https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1',
    'https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=RD1',
    'https://youtube.com/playlist?si=x&list=PL123',
    'http://youtu.be/dQw4w9WgXcQ?si=x',
    'https://www.youtube.com/embed/?listType=playlist&list=PL123',
    'https://www.youtube.com/embed?listType=playlist&list=PL123',
    'https://www.youtube.com/embed/?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch_popup?v=dQw4w9WgXcQ',
    'https://www.youtube.com/?v=dQw4w9WgXcQ',
    'https://www.youtube.com/live_chat?v=dQw4w9WgXcQ',
    'https://www.youtube.com/show_playlist?list=PL123',
    'https://www.youtube.com/attribution_link?u=/watch?v=dQw4w9WgXcQ',
    'https://youtu.be/?v=dQw4w9WgXcQ',
    'https://youtu.be/@handle',
    'https://www.youtube.com/WATCH?v=dQw4w9WgXcQ',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://www.youtube.com/results?search_query=a',
    'https://www.youtube.com/feed/trending',
    'https://www.youtube.com/account',
    'https://www.youtube.com/watch',
    'https://music.youtube.com/explore',
    'https://music.youtube.com/library',
    'https://music.youtube.com/search?q=a',
    'https://music.youtube.com/moods_and_genres',
    'https://music.youtube.com/browse/MPREb_123',
    'https://www.youtube.com/@M%C3%BCller',
    'https://www.youtube.com/c/M%C3%BCller',
    'https://youtu.be/@M%C3%BCller',
    'https://www.youtube.com/embed/live_stream?channel=UC4R8DWoMoI7CAwX8_LjQHig',
    'https://www.youtube.com/attribution_link?u=%2Fwatch%3Fv%3DdQw4w9WgXcQ',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'youtube');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const streamCode = fs.readFileSync(path.join(pluginDir, 'src', 'stream.js'), 'utf8');
const homeCode = fs.readFileSync(path.join(pluginDir, 'src', 'home.js'), 'utf8');
const ytmCode = fs.readFileSync(path.join(pluginDir, 'src', 'ytm.js'), 'utf8');
const albumCode = fs.readFileSync(path.join(pluginDir, 'src', 'album.js'), 'utf8');
const artistCode = fs.readFileSync(path.join(pluginDir, 'src', 'artist.js'), 'utf8');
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
  assert.strictEqual(manifest.metadata.name, 'YouTube');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.ok(Array.isArray(manifest.metadata.hosts));
  assert.ok(manifest.metadata.hosts.includes('www.youtube.com'));
  assert.ok(manifest.metadata.hosts.includes('*.googlevideo.com'));
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.stream, 'stream.js');
  assert.strictEqual(manifest.script.tab, 'tab.js');
  assert.ok(manifest.metadata.hosts.includes('music.youtube.com'));
  assert.ok(manifest.config && manifest.config.quality);
});

// Each artist of a card is its own `artists` entry.
test('cards carry one artists entry per person, each with its own channel', () => {
  const ctx = vm.createContext({ localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, fetch: () => {} });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  const link = (text, id) => ({ text, navigationEndpoint: { browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } } } } });
  const a = 'UCaaaaaaaaaaaaaaaaaaaaaa';
  const b = 'UCbbbbbbbbbbbbbbbbbbbbbb';
  const card = (runs) => JSON.parse(JSON.stringify(ctx.parsePlaylistPanelVideo({ videoId: 'abcdefghijk', title: { runs: [{ text: 'T' }] }, longBylineText: { runs } })));

  const two = card([link('Alice', a), { text: ', ' }, link('Bob', b), { text: ' & ' }, { text: 'Carol' }]);
  assert.strictEqual(two.artist, 'Alice, Bob & Carol');
  assert.deepStrictEqual(two.artists, [{ id: a, title: 'Alice' }, { id: b, title: 'Bob' }, { id: '', title: 'Carol' }]);

  const others = card([link('Alice', a), { text: ' và 2 người khác' }]);
  assert.deepStrictEqual(others.artists, [{ id: a, title: 'Alice' }]);

  assert.deepStrictEqual(card([link('Alice', a)]).artists, [{ id: a, title: 'Alice' }]);
  assert.deepStrictEqual(card([{ text: 'Earth, Wind & Fire' }]).artists, [{ id: '', title: 'Earth, Wind & Fire' }]);

  // One avatar-stack text naming several people never gets the first one's ID.
  const stack = ctx.extractCardMetadata(ctx.tokensFromLockupRows([{ metadataParts: [{ avatarStack: { avatarStackViewModel: { text: { content: 'Alice và Bob' }, avatars: [{}, {}] } } }] }], false), {});
  assert.deepStrictEqual(JSON.parse(JSON.stringify(stack.artists)), [{ id: '', title: 'Alice và Bob' }]);
});

// Shared setup of the artist-list cases below.
function ytCtx() {
  const ctx = vm.createContext({ load: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} }, fetch: () => {} });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  return ctx;
}
const ytPlain = (v) => JSON.parse(JSON.stringify(v));
const ytBrowse = (id, pageType) => ({ browseEndpoint: { browseId: id, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType } } } });
const ytArtist = (text, id) => ({ text, navigationEndpoint: ytBrowse(id, 'MUSIC_PAGE_TYPE_ARTIST') });
const ytLine = (ctx, runs) => ytPlain(ctx.parsePlaylistPanelVideo({ videoId: 'abcdefghijk', title: { runs: [{ text: 'T' }] }, longBylineText: { runs } }));
const YT_A = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const YT_B = 'UCbbbbbbbbbbbbbbbbbbbbbb';

test('an album link never becomes the ID of an unlinked artist', () => {
  const ctx = ytCtx();
  const column = (runs) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } });
  const card = ctx.parseResponsiveListItem({
    playlistItemData: { videoId: 'abcdefghijk' },
    flexColumns: [
      column([{ text: 'T' }]),
      column([{ text: 'Nobody Known' }, { text: ' \u2022 ' }, { text: 'Some Album', navigationEndpoint: ytBrowse('MPREb_abc123', 'MUSIC_PAGE_TYPE_ALBUM') }, { text: ' \u2022 ' }, { text: '5:05' }]),
    ],
  }, false);
  assert.deepStrictEqual(ytPlain(card.artists), [{ id: '', title: 'Nobody Known' }]);
});

test('unlinked names keep their "X"; joining words and "others" are not names', () => {
  const ctx = ytCtx();
  const names = (runs) => ytLine(ctx, [ytArtist('Alice', YT_A), ...runs.map((text) => ({ text }))]).artists.map((x) => x.title);
  assert.deepStrictEqual(names([' & ', 'Lil Nas X']), ['Alice', 'Lil Nas X']);
  assert.deepStrictEqual(names([' & Lil Nas X']), ['Alice', 'Lil Nas X']);
  assert.deepStrictEqual(names([' & ', 'X Ambassadors']), ['Alice', 'X Ambassadors']);
  assert.deepStrictEqual(names([' & X Ambassadors']), ['Alice', 'X Ambassadors']);
  assert.deepStrictEqual(names([' and others']), ['Alice']);
  assert.deepStrictEqual(names([' và nhiều nghệ sĩ khác']), ['Alice']);
  assert.deepStrictEqual(names([' x Bob']), ['Alice', 'Bob']);
  assert.deepStrictEqual(names([' & Bob feat. ']), ['Alice', 'Bob']);
});

test('"\u00d7" is written " x "; a lone "with" or "+" joins, it is no artist', () => {
  const ctx = ytCtx();
  for (const [joiner, shown] of [[' \u00d7 ', ' x '], [' with ', ' with '], [' + ', ' + ']]) {
    const card = ytLine(ctx, [ytArtist('A1', YT_A), { text: joiner }, ytArtist('B1', YT_B)]);
    assert.strictEqual(card.artist, `A1${shown}B1`);
    assert.deepStrictEqual(card.artists, [{ id: YT_A, title: 'A1' }, { id: YT_B, title: 'B1' }]);
  }
  const plain = ytLine(ctx, [ytArtist('A1', YT_A), { text: ' & Bob \u00d7 Carol' }]);
  assert.strictEqual(plain.artist, 'A1 & Bob x Carol');
  assert.deepStrictEqual(plain.artists, [{ id: YT_A, title: 'A1' }, { id: '', title: 'Bob x Carol' }]);
});

test('an owner page gives its ID only to the entry with its own name', () => {
  const ctx = ytCtx();
  const owner = { id: YT_A, title: 'Sơn Tùng M-TP' };
  const on = (...artists) => ytPlain(ctx.artistsOnOwnerPage({ artist: artists.map((x) => x.title).join(', '), artists }, owner));
  for (const title of ['Binz', 'Various Artists', 'VEVO Vietnam']) assert.deepStrictEqual(on({ id: '', title }), [{ id: '', title }]);
  assert.deepStrictEqual(on({ id: '', title: 'SON TUNG M-TP' }), [{ id: YT_A, title: 'SON TUNG M-TP' }]);
  // A shared song.
  assert.deepStrictEqual(on({ id: '', title: 'Sơn Tùng M-TP' }, { id: '', title: 'Binz' }), [{ id: YT_A, title: 'Sơn Tùng M-TP' }, { id: '', title: 'Binz' }]);
  // The same name, linked to the owner's other channel.
  assert.deepStrictEqual(on({ id: YT_B, title: 'Sơn Tùng M-TP' }), [{ id: YT_A, title: 'Sơn Tùng M-TP' }]);
});

test('album header: a linked artist called "X" stays', () => {
  const ctx = ytCtx();
  vm.runInContext(albumCode, ctx);
  assert.deepStrictEqual(ytPlain(ctx.parseYtmAlbumArtists({ straplineTextOne: { runs: [ytArtist('X', YT_A), { text: ' & ' }, ytArtist('Bob', YT_B)] } })),
    [{ id: YT_A, title: 'X' }, { id: YT_B, title: 'Bob' }]);
});

test('one avatar and one linked name of two: the whole text gets no ID', () => {
  const ctx = ytCtx();
  const text = { content: 'Alice and Bob', commandRuns: [{ startIndex: 0, length: 5, onTap: { innertubeCommand: ytBrowse(YT_A, 'MUSIC_PAGE_TYPE_ARTIST') } }] };
  const card = ctx.extractCardMetadata(ctx.tokensFromLockupRows([{ metadataParts: [{ avatarStack: { avatarStackViewModel: { text, avatars: [{}] } } }] }], false), {});
  assert.deepStrictEqual(ytPlain(card.artists), [{ id: '', title: 'Alice and Bob' }]);
});

// 2. Unit tests for common helpers
test('common.js: duration parsing, ID extraction, balanced JSON', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // parseDurationMs
  assert.strictEqual(ctx.parseDurationMs('3:37'), 217000);
  assert.strictEqual(ctx.parseDurationMs('1:02:15'), 3735000);
  assert.strictEqual(ctx.parseDurationMs('45'), 45000);
  assert.strictEqual(ctx.parseDurationMs(120000), 120000);

  // extractVideoId
  assert.strictEqual(ctx.extractVideoId('aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
  assert.strictEqual(ctx.extractVideoId('https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=10s'), 'aqz-KE-bpKQ');
  assert.strictEqual(ctx.extractVideoId('https://youtu.be/aqz-KE-bpKQ?feature=shared'), 'aqz-KE-bpKQ');
  assert.strictEqual(ctx.extractVideoId('https://www.youtube.com/shorts/aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
  assert.strictEqual(ctx.extractVideoId('https://www.youtube.com/live/aqz-KE-bpKQ'), 'aqz-KE-bpKQ');
  assert.strictEqual(ctx.extractVideoId('https://www.youtube.com/embed/videoseries?list=PL123'), '');
  assert.strictEqual(ctx.extractVideoId('https://www.youtube.com/embed/live_stream?channel=UC123'), '');
  assert.strictEqual(ctx.extractVideoId('invalid query'), '');

  // extractPlaylistId
  assert.strictEqual(ctx.extractPlaylistId('https://www.youtube.com/playlist?list=PL4fGSI1pDJn6jXS'), 'PL4fGSI1pDJn6jXS');
  assert.strictEqual(ctx.extractPlaylistId('PL4fGSI1pDJn6jXS'), 'PL4fGSI1pDJn6jXS');
  assert.strictEqual(ctx.extractPlaylistId('https://www.youtube.com/watch?v=abc&list=RDabc'), 'RDabc');

  // extractBalancedJson
  const jsonSample = 'prefix {"a": {"b": [1, 2, "3}"]}} suffix';
  const balanced = ctx.extractBalancedJson(jsonSample, jsonSample.indexOf('{'));
  assert.deepStrictEqual(JSON.parse(balanced), { a: { b: [1, 2, '3}'] } });
});

// 3. search.js parser tests with offline fixtures
test('search.js: card parsing from videoRenderer and lockupViewModel', () => {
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
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => {},
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  // Fixture: videoRenderer
  const mockVideoRenderer = {
    videoId: 'CHw1b_1LVBA',
    title: { runs: [{ text: 'MONO - Waiting For You' }] },
    ownerText: { runs: [{ text: 'Mono Official' }] },
    lengthText: { simpleText: '4:26' },
    thumbnail: {
      thumbnails: [
        { url: 'https://i.ytimg.com/vi/CHw1b_1LVBA/default.jpg' },
        { url: 'https://i.ytimg.com/vi/CHw1b_1LVBA/hq720.jpg' },
      ],
    },
  };

  const card1 = ctx.parseCardFromVideoRenderer(mockVideoRenderer);
  assert.strictEqual(card1.id, 'CHw1b_1LVBA');
  assert.strictEqual(card1.title, 'MONO - Waiting For You');
  assert.strictEqual(card1.artist, 'Mono Official');
  assert.strictEqual(card1.durationMs, 266000);
  assert.strictEqual(card1.artworkUrl, 'https://i.ytimg.com/vi/CHw1b_1LVBA/hq720.jpg');
  assert.strictEqual(card1.webUrl, 'https://www.youtube.com/watch?v=CHw1b_1LVBA');

  // Fixture: lockupViewModel
  const mockLockup = {
    contentId: 'Rt9tW3cMLhI',
    metadata: {
      lockupMetadataViewModel: {
        title: { content: 'Olivia Rodrigo - stupid song' },
        metadataRows: [{ metadataParts: [{ text: { content: 'Olivia Rodrigo' } }] }],
      },
    },
    contentImage: {
      thumbnailViewModel: {
        image: { sources: [{ url: 'https://i.ytimg.com/vi/Rt9tW3cMLhI/hqdefault.jpg' }] },
        overlays: [
          {
            thumbnailBottomOverlayViewModel: {
              badges: [{ thumbnailBadgeViewModel: { text: '3:37' } }],
            },
          },
        ],
      },
    },
  };

  const card2 = ctx.parseCardFromLockup(mockLockup);
  assert.strictEqual(card2.id, 'Rt9tW3cMLhI');
  assert.strictEqual(card2.title, 'Olivia Rodrigo - stupid song');
  assert.strictEqual(card2.artist, 'Olivia Rodrigo');
  assert.strictEqual(card2.durationMs, 217000);
  // Never rewrite hqdefault -> hq720 (hq720 can 404 when the API only returned hqdefault)
  assert.strictEqual(card2.artworkUrl, 'https://i.ytimg.com/vi/Rt9tW3cMLhI/hqdefault.jpg');

  // sanitizeArtworkUrl: strip query only on /hq720.jpg, keep hq720_custom_N, hqdefault, non-matching, safe fallback
  assert.strictEqual(
    ctx.sanitizeArtworkUrl('https://i.ytimg.com/vi/n61ULEU7CO0/hq720.jpg?sqp=-oaymwEX&rs=AOn4CL', 'n61ULEU7CO0'),
    'https://i.ytimg.com/vi/n61ULEU7CO0/hq720.jpg'
  );
  assert.strictEqual(
    ctx.sanitizeArtworkUrl('https://i.ytimg.com/vi/ZMp18QNruDU/hq720_custom_3.jpg?sqp=abc&rs=def', 'ZMp18QNruDU'),
    'https://i.ytimg.com/vi/ZMp18QNruDU/hq720_custom_3.jpg?sqp=abc&rs=def'
  );
  assert.strictEqual(
    ctx.sanitizeArtworkUrl('https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg?sqp=abc', 'JGwWNGJdvx8'),
    'https://i.ytimg.com/vi/JGwWNGJdvx8/hqdefault.jpg?sqp=abc'
  );
  assert.strictEqual(
    ctx.sanitizeArtworkUrl('', 'jNQXAC9IVRw'),
    'https://i.ytimg.com/vi/jNQXAC9IVRw/hqdefault.jpg'
  );
  assert.strictEqual(
    ctx.sanitizeArtworkUrl('https://other.example.com/vi/x/hq720.png?foo=1', 'x'),
    'https://other.example.com/vi/x/hq720.png?foo=1'
  );
  assert.strictEqual(ctx.sanitizeArtworkUrl('', ''), '');

  // Square artwork priority test
  const mockSquareLockup = {
    contentId: 'sq123456789',
    metadata: {
      lockupMetadataViewModel: {
        title: { content: 'Square Art Song' },
      },
    },
    contentImage: {
      thumbnailViewModel: {
        image: {
          sources: [
            { url: 'https://i.ytimg.com/vi/sq123456789/hq720.jpg', width: 1280, height: 720 },
            { url: 'https://lh3.googleusercontent.com/album_square.jpg', width: 544, height: 544 },
          ],
        },
      },
    },
  };
  const card3 = ctx.parseCardFromLockup(mockSquareLockup);
  assert.strictEqual(card3.artworkUrl, 'https://lh3.googleusercontent.com/album_square.jpg', 'Square thumbnail should be prioritized');

  // Square playlist art: pick 640x640 sddefault over 1200x1200 maxresdefault (>2 MiB PNG)
  const pickedPlaylistArt = ctx.chooseArtworkUrl([
    { url: 'https://i9.ytimg.com/s_p/RD1/mqdefault.jpg', width: 180, height: 180 },
    { url: 'https://i9.ytimg.com/s_p/RD1/sddefault.jpg', width: 640, height: 640 },
    { url: 'https://i9.ytimg.com/s_p/RD1/maxresdefault.jpg', width: 1200, height: 1200 },
  ], 'RD1');
  assert.strictEqual(pickedPlaylistArt, 'https://i9.ytimg.com/s_p/RD1/sddefault.jpg', 'Should pick 640x640 square art over 1200x1200');

  // Fixture: officialCardViewModel (artist card in search results)
  const mockOfficialCard = {
    header: {
      pageHeaderViewModel: {
        title: {
          dynamicTextViewModel: {
            text: { content: 'Sơn Tùng M-TP' },
            rendererContext: {
              commandContext: {
                onTap: {
                  innertubeCommand: {
                    browseEndpoint: { browseId: 'UClyA28-01x4z60eWQ2kiNbA' },
                  },
                },
              },
            },
          },
        },
        image: {
          contentPreviewImageViewModel: {
            image: {
              sources: [
                {
                  url: 'https://yt3.ggpht.com/sample-avatar=s176-c-k-c0x00ffffff-no-rj-mo',
                  width: 176,
                  height: 176,
                },
              ],
            },
          },
        },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [
              { metadataParts: [{ text: { content: '@Sontungmtp' } }] },
              {
                metadataParts: [
                  { text: { content: '11.9M subscribers' } },
                  { text: { content: '228 videos' } },
                ],
              },
            ],
          },
        },
      },
    },
  };
  const artistCard = ctx.parseCardFromOfficialCard(mockOfficialCard);
  assert.strictEqual(artistCard.kind, 'artist');
  assert.strictEqual(artistCard.id, 'UClyA28-01x4z60eWQ2kiNbA');
  assert.strictEqual(artistCard.title, 'Sơn Tùng M-TP');
  assert.strictEqual(artistCard.subtitle, '11.9M subscribers');
  assert.strictEqual(artistCard.artworkUrl, 'https://yt3.googleusercontent.com/sample-avatar=s512-c');
  assert.strictEqual(artistCard.webUrl, 'https://www.youtube.com/channel/UClyA28-01x4z60eWQ2kiNbA');

  const parsedInitial = ctx.parseAllFromInitialData({
    contents: [
      { officialCardViewModel: mockOfficialCard },
      { videoRenderer: mockVideoRenderer },
    ],
  });
  const pageWithArtist = ctx.buildPageResult(
    parsedInitial.items,
    parsedInitial.playlists,
    parsedInitial.channels,
    parsedInitial.next,
    '',
    parsedInitial.officialArtist,
  );
  assert.strictEqual(pageWithArtist.sections[0].title, 'Top Result');
  assert.strictEqual(pageWithArtist.sections[0].items[0].kind, 'artist');
  assert.strictEqual(pageWithArtist.sections[0].items[0].id, 'UClyA28-01x4z60eWQ2kiNbA');
  assert.strictEqual(pageWithArtist.sections[1].title, 'Songs & Videos');
  assert.strictEqual(pageWithArtist.sections[1].items[0].id, 'CHw1b_1LVBA');
  // The only channel found is the top result: it still tells which filter lists channels.
  assert.deepStrictEqual({ ...pageWithArtist.sections[0].more }, { filter: 'channels' });
  const other = { kind: 'artist', id: 'UCother', title: 'Other' };
  const twoChannels = ctx.buildPageResult(parsedInitial.items, [], [parsedInitial.officialArtist, other], null, '', parsedInitial.officialArtist);
  assert.strictEqual(twoChannels.sections[0].more, undefined, 'the Channels section has the filter');
  const oneSong = ctx.buildPageResult(parsedInitial.items.slice(0, 1), [], [], null, '', null);
  assert.deepStrictEqual({ ...oneSong.sections[0].more }, { filter: 'videos' });
  const mixed = [...parsedInitial.items, { kind: 'playlist', id: 'PL1', title: 'P' }, other];
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { videos: 'track', playlists: 'playlist', channels: 'artist' },
    (filter) => JSON.parse(JSON.stringify(ctx.buildPageResult(mixed, [], [], null, filter))));
});

// 4. stream.js format selection tests
test('stream.js: selectBestAudioFormat and expire parsing', () => {
  const sandbox = {
    load: (f) => {
      if (f === 'common.js') vm.runInContext(commonCode, ctx);
    },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  const mockFormats = [
    { itag: 140, mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 129000, url: 'https://googlevideo.com/videoplayback?expire=1793955755&itag=140' },
    { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, url: 'https://googlevideo.com/videoplayback?expire=1793955755&itag=251' },
    { itag: 249, mimeType: 'audio/webm; codecs="opus"', bitrate: 50000, url: 'https://googlevideo.com/videoplayback?expire=1793955755&itag=249' },
    { itag: 137, mimeType: 'video/mp4', bitrate: 2500000, url: 'https://googlevideo.com/videoplayback?expire=1793955755&itag=137' },
  ];

  // Highest quality preferred by default
  const best = ctx.selectBestAudioFormat(mockFormats, false);
  assert.strictEqual(best.itag, 251);
  assert.strictEqual(best.bitrate, 160000);

  // Low quality (data saver) preferred
  const low = ctx.selectBestAudioFormat(mockFormats, true);
  assert.strictEqual(low.itag, 140);
  assert.strictEqual(low.bitrate, 129000);

  // Expire extraction
  const expireMatch = best.url.match(/[?&]expire=(\d+)/);
  assert.strictEqual(parseInt(expireMatch[1], 10), 1793955755);
});

// 5. Offline stream error handling tests
test('stream.js: handles live, age-restricted, region-locked, invalid ID', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    console: console,
    fetch: () => ({
      status: 200,
      ok: true,
      text: () => '<script>"INNERTUBE_API_KEY":"AIzaTest"</script>',
    }),
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // Invalid ID
  ctx.execute({ id: '' });
  assert.strictEqual(responseData.status, 'scriptError');
  assert.strictEqual(responseData.opts.kind, 'unavailable');

  // Age-restricted mock
  ctx.postPlayer = () => ({
    status: 200,
    ok: true,
    json: {
      playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'Đăng nhập để xác nhận tuổi của bạn' },
    },
  });
  ctx.execute({ id: '07FYdnEawAQ' });
  assert.strictEqual(responseData.status, 'scriptError');
  assert.strictEqual(responseData.opts.kind, 'auth');
  assert.ok(/age-restricted/i.test(responseData.message));

  // Livestream mock
  ctx.postPlayer = () => ({
    status: 200,
    ok: true,
    json: {
      playabilityStatus: { status: 'OK' },
      videoDetails: { isLive: true, isLiveContent: true },
    },
  });
  ctx.execute({ id: 'jfKfPfyJRdk' });
  assert.strictEqual(responseData.status, 'scriptError');
  assert.strictEqual(responseData.opts.kind, 'unsupported');
  assert.ok(responseData.message.includes('Livestream'));

  // Region-locked mock
  ctx.postPlayer = () => ({
    status: 200,
    ok: true,
    json: {
      playabilityStatus: { status: 'UNPLAYABLE', reason: 'Video này không có sẵn ở quốc gia của bạn' },
    },
  });
  ctx.execute({ id: 'regionLck11' });
  assert.strictEqual(responseData.status, 'scriptError');
  assert.strictEqual(responseData.opts.kind, 'unavailable');
  assert.ok(/region-restricted|unavailable/i.test(responseData.message));

  // No audio format mock
  ctx.postPlayer = () => ({
    status: 200,
    ok: true,
    json: {
      playabilityStatus: { status: 'OK' },
      streamingData: { formats: [], adaptiveFormats: [] },
    },
  });
  ctx.execute({ id: 'noAudioFmt1' });
  assert.strictEqual(responseData.status, 'scriptError');
  assert.strictEqual(responseData.opts.kind, 'unsupported');
});

// 6. LocalStorage quota adherence test
test('localStorage quota: compact cache avoids 64 KiB QuotaExceededError', () => {
  const store = {};
  const QUOTA = 64 * 1024;
  let totalBytes = 0;

  const mockLocalStorage = {
    getItem: (k) => store[k] || null,
    setItem: (k, v) => {
      const added = Buffer.byteLength(k, 'utf8') + Buffer.byteLength(v, 'utf8');
      if (totalBytes + added > QUOTA) {
        throw new Error('QuotaExceededError');
      }
      store[k] = v;
      totalBytes += added;
    },
    removeItem: (k) => {
      if (store[k]) {
        totalBytes -= Buffer.byteLength(k, 'utf8') + Buffer.byteLength(store[k], 'utf8');
        delete store[k];
      }
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k];
      totalBytes = 0;
    },
  };

  const sandbox = {
    localStorage: mockLocalStorage,
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Storing 5 search result caches and 10 stream caches
  for (let i = 0; i < 5; i++) {
    const searchData = {
      items: Array.from({ length: 20 }, (_, idx) => ({
        id: `vid_${i}_${idx}_11c`,
        title: `Song Title Number ${idx} of query ${i}`,
        artist: `Artist Channel Name ${idx}`,
        durationMs: 215000,
        artworkUrl: `https://i.ytimg.com/vi/vid_${i}_${idx}_11c/hqdefault.jpg`,
        webUrl: `https://www.youtube.com/watch?v=vid_${i}_${idx}_11c`,
      })),
      next: `token_${i}_continuation_sample`,
    };
    ctx.cacheSet(`search_${i}`, searchData, 60000);
  }

  for (let j = 0; j < 10; j++) {
    const streamData = {
      url: `https://rr1---sn-42u-i5olr.googlevideo.com/videoplayback?expire=1793955755&id=${j}`,
      headers: { 'User-Agent': 'VisionOS', Referer: 'https://www.youtube.com/' },
      mimeType: 'audio/webm; codecs="opus"',
      bitrate: 160000,
      expiresAtMs: 1793955755000,
    };
    ctx.cacheSet(`st:vid_${j}`, streamData, 300000);
  }

  assert.ok(totalBytes < QUOTA, `Storage totalBytes (${totalBytes}) must be within quota (${QUOTA})`);
  assert.ok(totalBytes > 0);
  console.log(`  Storage used by 5 search + 10 stream items: ${totalBytes} B (quota: ${QUOTA} B)`);
});

// 7. stream.js: expiresAtMs, fresh bypasses cache, and fresh error evicts cache
test('stream.js: expiresAtMs, fresh bypasses cache, and fresh error evicts cache', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const store = {};
  let fetchCount = 0;
  const baseExpireSec = Math.floor(Date.now() / 1000) + 21600;
  let currentExpireSec = baseExpireSec;
  let currentFormatUrl = `https://rr1.googlevideo.com/videoplayback?expire=${currentExpireSec}&itag=251`;

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: {
      getItem: (k) => store[k] || null,
      setItem: (k, v) => { store[k] = v; },
      removeItem: (k) => { delete store[k]; },
    },
    console: console,
    fetch: () => {
      fetchCount++;
      return {
        status: 200,
        ok: true,
        text: () => '<script>"INNERTUBE_API_KEY":"AIzaTest"</script>',
      };
    },
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  let postPlayerShouldFail = false;
  ctx.postPlayer = () => {
    fetchCount++;
    if (postPlayerShouldFail) {
      return {
        status: 200,
        ok: true,
        json: { playabilityStatus: { status: 'UNPLAYABLE', reason: 'Video bị xoá' } },
      };
    }
    return {
      status: 200,
      ok: true,
      json: {
        playabilityStatus: { status: 'OK' },
        streamingData: {
          adaptiveFormats: [
            { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, url: currentFormatUrl },
          ],
        },
      },
    };
  };

  // 1. Cold call
  fetchCount = 0;
  const coldRes = ctx.execute({ id: 'CHw1b_1LVBA' });
  assert.strictEqual(coldRes.status, 'ok');
  assert.ok(fetchCount > 0, 'Cold call must fetch over network');
  assert.strictEqual(coldRes.data.expiresAtMs, baseExpireSec * 1000, 'expiresAtMs must equal expire * 1000');
  assert.strictEqual(coldRes.data.expiresAt, undefined, 'expiresAt (seconds) must not exist');

  // 2. Warm call without fresh (must use cache, 0 sends)
  fetchCount = 0;
  const warmRes = ctx.execute({ id: 'CHw1b_1LVBA' });
  assert.strictEqual(warmRes.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Warm call must return from cache with 0 sends');
  assert.strictEqual(warmRes.data.expiresAtMs, baseExpireSec * 1000);

  // 3. Fresh call with fresh: true (must bypass cache, fetch over network, overwrite cache)
  fetchCount = 0;
  const renewedExpireSec = baseExpireSec + 3600;
  currentExpireSec = renewedExpireSec;
  currentFormatUrl = `https://rr1.googlevideo.com/videoplayback?expire=${currentExpireSec}&itag=251&renewed=1`;
  const freshRes = ctx.execute({ id: 'CHw1b_1LVBA', fresh: true });
  assert.strictEqual(freshRes.status, 'ok');
  assert.ok(fetchCount > 0, 'Fresh call must bypass cache and fetch over network');
  assert.strictEqual(freshRes.data.expiresAtMs, renewedExpireSec * 1000, 'Fresh call must return newly resolved expiresAtMs');
  assert.ok(freshRes.data.url.includes('renewed=1'));

  // 3b. Next normal call should have the NEW cached result
  fetchCount = 0;
  const warmAfterFresh = ctx.execute({ id: 'CHw1b_1LVBA' });
  assert.strictEqual(warmAfterFresh.status, 'ok');
  assert.strictEqual(fetchCount, 0, 'Subsequent call must hit the updated cache');
  assert.strictEqual(warmAfterFresh.data.expiresAtMs, renewedExpireSec * 1000);

  // 4. Fresh call that fails during resolution (must delete old cache entry)
  postPlayerShouldFail = true;
  const failFreshRes = ctx.execute({ id: 'CHw1b_1LVBA', fresh: true });
  assert.strictEqual(failFreshRes.status, 'scriptError');
  assert.strictEqual(failFreshRes.opts.kind, 'unavailable');
  assert.strictEqual(ctx.cacheGet('st:CHw1b_1LVBA:high'), null, 'Failed fresh resolve must delete old cache entry');

  // 5. Subsequent normal call must NOT return the old URL (cache is gone)
  fetchCount = 0;
  const callAfterEvict = ctx.execute({ id: 'CHw1b_1LVBA' });
  assert.strictEqual(callAfterEvict.status, 'scriptError');
  assert.ok(fetchCount > 0, 'Cache was evicted, must attempt network instead of returning old URL');
});

// 7b. stream.js: YouTube refuses the audio of some visitors
test('stream.js: a refused visitor is replaced, a good one is kept', () => {
  const store = {};
  const refusedVisitors = new Set(['v1', 'v2']);
  const robots = new Set();
  let made = 0;
  let sends = 0;
  assert.strictEqual(fs.readFileSync(path.join(pluginDir, '..', 'youtube-music', 'src', 'stream.js'), 'utf8'), streamCode, 'YouTube Music plays the same way');
  const ctx = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => {}, console, localConfig: { getItem: () => null },
    cacheStorage: { getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    fetch: (url, options) => {
      if (++sends > 10) { const e = new Error('too many'); e.name = 'TooManyRequestsError'; throw e; }
      const answer = (status, body) => ({ status, ok: status < 400, text: () => JSON.stringify(body) });
      if (url.includes('/visitor_id')) return answer(200, { responseContext: { visitorData: 'v' + ++made } });
      if (url.includes('/player')) {
        if (robots.has(options.headers['X-Goog-Visitor-Id'])) return answer(200, { playabilityStatus: { status: 'LOGIN_REQUIRED', reason: 'not a robot' } });
        return answer(200, { playabilityStatus: { status: 'OK' }, streamingData: { adaptiveFormats: [
          { mimeType: 'audio/webm', bitrate: 1, contentLength: '5000', url: 'https://rr1.googlevideo.com/videoplayback?v=' + options.headers['X-Goog-Visitor-Id'] + '&expire=' + (Math.floor(Date.now() / 1000) + 21600) }] } });
      }
      assert.strictEqual(options.headers.Range, 'bytes=4998-4999');
      return answer(refusedVisitors.has(/v=(v\d+)/.exec(url)[1]) ? 403 : 206, '');
    },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);
  const play = (id, fresh) => { sends = 0; return ctx.execute({ id, fresh }); };

  assert.ok(play('CHw1b_1LVBA').data.url.includes('v=v3&'));
  assert.ok(play('dQw4w9WgXcQ').data.url.includes('v=v3&'), 'the good visitor is used for the next song');
  assert.strictEqual(sends, 2);
  refusedVisitors.add('v3');
  assert.ok(play('jaFE9YH3Zmk').data.url.includes('v=v4&'), 'a kept visitor that is refused later is replaced');
  assert.ok(play('jaFE9YH3Zmk', true).data.url.includes('v=v5&'), 'fresh takes a new visitor');
  robots.add('v5');
  assert.ok(play('_4DJkOUU648').data.url.includes('v=v6&'), 'a kept visitor taken for a robot is replaced');
  // Kept one refused, the next too, the third taken for a robot: the refused link, not a crash.
  refusedVisitors.add('v6').add('v7');
  robots.add('v8');
  assert.ok(play('nabLCezmvTE').data.url.includes('v=v7&'));
  assert.strictEqual(ctx.cacheGet('st:nabLCezmvTE:high'), null);
  for (let i = 9; i < 30; i++) robots.add('v' + i);
  assert.strictEqual(play('HUTbH6ywrXk').opts.kind, 'auth', 'a robot each time');
  assert.ok(sends <= 10);
  robots.clear();
  for (let i = 6; i < 30; i++) refusedVisitors.add('v' + i);
  const last = play('kJQP7kiw5Fk');
  assert.strictEqual(last.status, 'ok', 'all refused: the app gets the last link and asks again');
  assert.strictEqual(ctx.cacheGet('st:kJQP7kiw5Fk:high'), null);
  assert.strictEqual(ctx.cacheGet('visitor'), null);
});

// 8. Cache storage: cacheStorage vs localStorage and quota resilience
test('cacheStorage vs localStorage fallback and quota handling', () => {
  const cacheStore = {};
  const localStore = {};

  // Case A: cacheStorage is present -> uses cacheStorage, not localStorage
  const sandboxA = {
    cacheStorage: {
      getItem: (k) => cacheStore[k] || null,
      setItem: (k, v) => { cacheStore[k] = v; },
      removeItem: (k) => { delete cacheStore[k]; },
    },
    localStorage: {
      getItem: (k) => localStore[k] || null,
      setItem: (k, v) => { localStore[k] = v; },
      removeItem: (k) => { delete localStore[k]; },
    },
  };
  const ctxA = vm.createContext(sandboxA);
  vm.runInContext(commonCode, ctxA);
  ctxA.cacheSet('key1', { hello: 'world' }, 60000);
  assert.strictEqual(ctxA.cacheGet('key1')?.hello, 'world');
  assert.ok(cacheStore['yt:key1'], 'Stored in cacheStorage');
  assert.strictEqual(localStore['yt:key1'], undefined, 'Not stored in localStorage when cacheStorage present');

  // Case B: cacheStorage is undefined -> falls back to localStorage
  const sandboxB = {
    localStorage: {
      getItem: (k) => localStore[k] || null,
      setItem: (k, v) => { localStore[k] = v; },
      removeItem: (k) => { delete localStore[k]; },
    },
  };
  const ctxB = vm.createContext(sandboxB);
  vm.runInContext(commonCode, ctxB);
  ctxB.cacheSet('key2', { fallback: true }, 60000);
  assert.strictEqual(ctxB.cacheGet('key2')?.fallback, true);
  assert.ok(localStore['yt:key2'], 'Stored in localStorage when cacheStorage is missing');

  // Case C: setItem throws Quota error -> caught silently, script does not throw
  const sandboxC = {
    cacheStorage: {
      getItem: () => null,
      setItem: () => { throw new Error('QuotaExceededError'); },
      removeItem: () => {},
    },
  };
  const ctxC = vm.createContext(sandboxC);
  vm.runInContext(commonCode, ctxC);
  assert.doesNotThrow(() => {
    ctxC.cacheSet('key3', { test: 123 }, 60000);
  }, 'cacheSet must catch quota error and continue');
});

// 9. Stream URL without expire parameter defaults to now + 5 minutes
test('stream.js: defaults expiresAtMs to now + 5m if URL lacks expire', () => {
  let responseData = null;
  const mockResponse = {
    success: (d) => { responseData = { status: 'ok', data: d }; return responseData; },
    error: (m, o) => { responseData = { status: 'scriptError', message: m, opts: o }; return responseData; },
  };

  const sandbox = {
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    console: { log: () => {} },
    fetch: () => ({
      status: 200,
      ok: true,
      text: () => '<script>"INNERTUBE_API_KEY":"AIzaTest"</script>',
    }),
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  ctx.postPlayer = () => ({
    status: 200,
    ok: true,
    json: {
      playabilityStatus: { status: 'OK' },
      streamingData: {
        adaptiveFormats: [
          { itag: 251, mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, url: 'https://rr1.googlevideo.com/videoplayback?itag=251' },
        ],
      },
    },
  });

  const beforeMs = Date.now();
  const res = ctx.execute({ id: 'CHw1b_1LVBA', fresh: true });
  const afterMs = Date.now();
  assert.strictEqual(res.status, 'ok');
  assert.ok(res.data.expiresAtMs >= beforeMs + 5 * 60 * 1000);
  assert.ok(res.data.expiresAtMs <= afterMs + 5 * 60 * 1000 + 1000);
});

// 10. Check all new scripts: home, genre, playlist, album, artist, related, autocomplete, resolve, page search
test('genre.js returns a list of genres', () => {
  const { runScript } = require('../../harness/source_harness.js');

  const genreRes = runScript('genre.js', {}, { pluginSlug: 'youtube' });
  assert.strictEqual(genreRes.result.status, 'ok');
  assert.ok(Array.isArray(genreRes.result.data));
  assert.ok(genreRes.result.data.length > 0);
  assert.ok(genreRes.result.data[0].title);
  assert.ok(genreRes.result.data[0].input);
  assert.strictEqual(genreRes.result.data[0].script, 'genre.js');
});

if (process.env.LIVE === '1') test('Live: autocomplete and linked items follow the source contract', () => {
  const { runScript } = require('../../harness/source_harness.js');

  // autocomplete
  const autoRes = runScript('autocomplete.js', { query: 'test' }, { pluginSlug: 'youtube' });
  assert.strictEqual(autoRes.result.status, 'ok');
  assert.ok(Array.isArray(autoRes.result.data));


  // resolve video
  const resolveRes = runScript('resolve.js', { url: 'https://youtu.be/CHw1b_1LVBA' }, { pluginSlug: 'youtube' });
  assert.strictEqual(resolveRes.result.status, 'ok');
  assert.strictEqual(resolveRes.result.data.kind, 'track');
  assert.strictEqual(resolveRes.result.data.id, 'CHw1b_1LVBA');
});

// 11. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses discover/chart/new', () => {
  let fetchCalled = 0;
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };
  const homeCtx = vm.createContext({
    Response: mockResponse,
    fetch: () => { fetchCalled++; throw new Error('home.js must not fetch'); },
    localConfig: { getItem: (k) => (k === 'webSession' ? webSession : null) },
  });
  let webSession = null;
  vm.runInContext(homeCode, homeCtx);
  const homeRes = homeCtx.execute({});
  assert.strictEqual(homeRes.status, 'ok');
  assert.strictEqual(fetchCalled, 0);
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['discover', 'chart', 'new']);
  assert.ok(homeRes.data.every((t) => t.script === 'tab' && t.title && t.title.length <= 50));
  webSession = true;
  assert.deepStrictEqual(Array.from(homeCtx.execute({}).data.map((t) => t.input)),
    ['discover', 'chart', 'history', 'subscriptions', 'playlists', 'new']);
  assert.strictEqual(fetchCalled, 0);

  const chartItem = {
    thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [
      { url: 'https://i.ytimg.com/vi/hGu7BVQy5G0/hqdefault.jpg?sqp=abc', width: 400, height: 225 },
    ] } } },
    overlay: { musicItemThumbnailOverlayRenderer: { content: { musicPlayButtonRenderer: {
      playNavigationEndpoint: { watchEndpoint: { videoId: 'hGu7BVQy5G0', playlistId: 'PL4fGSI1pDJn4FPCRZtojwqQro5GPY6cuV' } },
    } } } },
    flexColumns: [
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Như Một Người Rưng' }] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [
        { text: 'Osad và Hà An Huy', navigationEndpoint: { browseEndpoint: {
          browseId: 'UC-artist', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } },
        } } },
      ] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: '3:24' }] } } },
    ],
  };
  const newReleaseItem = {
    thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [
      { url: 'https://i.ytimg.com/vi/yTLrmNMbU2w/hqdefault.jpg?s=1', width: 400, height: 225 },
    ] } } },
    title: { runs: [{ text: 'Single mới' }] },
    subtitle: { runs: [{ text: 'TEMPLE-BOY' }, { text: ' • ' }, { text: '2,3 Tr lượt xem' }] },
    navigationEndpoint: { watchEndpoint: { videoId: 'yTLrmNMbU2w' } },
  };
  const discoverLockup = (id, title) => ({
    contentId: id,
    contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    metadata: { lockupMetadataViewModel: { title: { content: title }, metadata: {
      contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Kênh A' } }] }] },
    } } },
    contentImage: { thumbnailViewModel: { image: { sources: [{ url: 'https://i.ytimg.com/vi/' + id + '/hq720.jpg', width: 800, height: 450 }] } } },
  });
  const discoverJson = {
    contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
      { musicShelfRenderer: { contents: [] } },
      { richSectionRenderer: { content: { richShelfRenderer: {
        title: { runs: [{ text: 'Bạn có thể thích' }] },
        contents: [
          { richItemRenderer: { content: { lockupViewModel: discoverLockup('aaaaaaaaaaa', 'Bài hát A') } } },
          { richItemRenderer: { content: { lockupViewModel: discoverLockup('bbbbbbbbbbb', 'Bài hát B') } } },
        ],
      } } } },
    ] } } } }] } },
  };

  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url, options) => {
      const body = options && options.body ? JSON.parse(options.body) : {};
      if (body.browseId === 'VLPL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM') {
        return { status: 200, ok: true, text: () => JSON.stringify({
          contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: {
            contents: [{ musicShelfRenderer: { contents: [{ musicResponsiveListItemRenderer: chartItem }, { musicResponsiveListItemRenderer: chartItem }] } }],
          } } } }] } },
        }) };
      }
      if (body.browseId === 'FEmusic_new_releases') {
        return { status: 200, ok: true, text: () => JSON.stringify({
          contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: {
            contents: [{ musicCarouselShelfRenderer: { contents: [{ musicTwoRowItemRenderer: newReleaseItem }] } }],
          } } } }] } },
        }) };
      }
      if (body.browseId === 'UC-9-kyTW8ZkZNDHQJ6FgpwQ') {
        return { status: 200, ok: true, text: () => JSON.stringify(discoverJson) };
      }
      return { status: 404, ok: false, text: () => '{}' };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(ytmCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  for (const [browseId, kind] of [['PLtest', 'playlist'], ['VLPLtest', 'playlist'],
    ['VLRDtest', 'playlist'], ['OLAK5uy_test', 'album'], ['VLOLAK5uy_test', 'album']]) {
    const card = tabCtx.parseTwoRowItem({ title: { simpleText: 'Test' }, navigationEndpoint: { browseEndpoint: { browseId } } });
    assert.strictEqual(card.kind, kind);
    assert.strictEqual(card.id, browseId.replace(/^VL/, ''));
  }
  const dis = tabCtx.execute({ input: 'discover' });
  assert.strictEqual(dis.status, 'ok');
  assert.strictEqual(dis.data.sections.length, 1);
  assert.strictEqual(dis.data.sections[0].items.length, 2);
  assert.strictEqual(dis.data.sections[0].title, 'Bạn có thể thích');

  const ch = tabCtx.execute({ input: 'chart' });
  assert.strictEqual(ch.status, 'ok');
  assert.strictEqual(ch.data.rank, true);
  assert.strictEqual(ch.data.items.length, 1, 'duplicate videoId deduped');
  assert.strictEqual(ch.data.items[0].id, 'hGu7BVQy5G0');
  assert.strictEqual(ch.data.items[0].title, 'Như Một Người Rưng');
  assert.strictEqual(ch.data.items[0].artist, 'Osad và Hà An Huy');
  assert.strictEqual(ch.data.items[0].artists[0].id, 'UC-artist');
  assert.strictEqual(ch.data.items[0].artworkUrl, 'https://i.ytimg.com/vi/hGu7BVQy5G0/hqdefault.jpg?sqp=abc');

  const nr = tabCtx.execute({ input: 'new' });
  assert.strictEqual(nr.status, 'ok');
  assert.strictEqual(nr.data.items.length, 1);
  assert.strictEqual(nr.data.items[0].id, 'yTLrmNMbU2w');
  assert.strictEqual(nr.data.items[0].title, 'Single mới');

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 12. Live integration test for tab.js
if (process.env.LIVE === '1') test('Live integration test: tab.js discover, chart, new', () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['discover', 'chart', 'new']) {
    const res = runScript('tab.js', { input: which, next: null }, { pluginSlug: 'youtube', deadlineSec: 40 });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    if (which === 'discover') {
      assert.ok(Array.isArray(res.result.data.sections) && res.result.data.sections.length > 0);
    } else {
      assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0);
      const tracks = res.result.data.items.filter((c) => c.kind === 'track');
      assert.ok(tracks.length > 0, `tab ${which} has track cards`);
      assert.strictEqual(tracks.filter((c) => !(c.durationMs > 0)).map((c) => c.title).length, 0, `tab ${which}: every track card has durationMs`);
      if (which === 'chart') {
        const withPlays = tracks.filter((c) => Number.isInteger(c.plays) && c.plays > 0);
        assert.ok(withPlays.length >= Math.floor(tracks.length * 0.8), `tab chart: expected most tracks to have plays (got ${withPlays.length}/${tracks.length})`);
      }
    }
  }
});


// album.js asks once more when the playlist page has no page data, and caches only a full success.
test('album.js: retries once on a page without data, then errors, caches only success', () => {
  const run = (pages, id = 'OLAK5uy_test', browseId) => {
    let calls = 0;
    const store = {};
    let out;
    const ctx = vm.createContext({
      Response: {
        success: (d) => (out = { status: 'ok', data: d }),
        error: (m, o) => (out = { status: 'scriptError', message: m, opts: o }),
      },
      load: (f) => {
        if (f === 'common.js') vm.runInContext(commonCode, ctx);
        else if (f === 'ytm.js') vm.runInContext(ytmCode, ctx);
      },
      localConfig: { getItem: () => null },
      cacheStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      fetch: () => { const text = pages[Math.min(calls++, pages.length - 1)]; return { status: 200, ok: true, text: () => text }; },
    });
    vm.runInContext(commonCode, ctx);
    vm.runInContext(albumCode, ctx);
    if (browseId) ctx.parseYtmTwoRow({
      title: { simpleText: 'Album X' }, navigationEndpoint: { browseEndpoint: { browseId } }, menu: { playlistId: id },
    });
    ctx.execute({ id });
    return { out, calls, cached: Object.keys(store).length };
  };
  const bad = '<html>no data</html>';
  const good = '<script>var ytInitialData = {"microformat":{"microformatDataRenderer":{"title":"Album X"}},"videoRenderer":{"videoId":"aaaaaaaaaaa","title":{"simpleText":"Song"}}};</script>';
  const retried = run([bad, good]);
  assert.strictEqual(retried.out.status, 'ok');
  assert.strictEqual(retried.out.data.info.title, 'Album X');
  assert.strictEqual(retried.out.data.tracks[0].album, 'Album X');
  assert.strictEqual(retried.out.data.tracks[0].albums[0].id, 'OLAK5uy_test');
  const known = run([good], 'OLAK5uy_test', 'MPREb_known');
  assert.strictEqual(known.out.data.tracks[0].albums[0].id, 'MPREb_known');
  const rejected = run([good], 'PLtest');
  assert.strictEqual(rejected.out.opts.kind, 'unavailable');
  assert.strictEqual(rejected.calls, 0);
  assert.strictEqual(retried.calls, 2);
  assert.strictEqual(retried.cached, 1, 'full success is cached');
  const failed = run([bad, bad]);
  assert.strictEqual(failed.out.status, 'scriptError');
  assert.strictEqual(failed.out.opts.kind, 'invalidResponse');
  assert.strictEqual(failed.calls, 2, 'exactly one retry');
  assert.strictEqual(failed.cached, 0, 'failure is not cached');
});

// Album / playlist detail header: kind prefix stripped, subtitle = owner, never the count.
test('common.js: stripKindPrefix and detailOwner', () => {
  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);
  const strip = vm.runInContext('stripKindPrefix', ctx);
  const owner = vm.runInContext('detailOwner', ctx);
  assert.strictEqual(strip('Đĩa nhạc - Winter\'s Night'), 'Winter\'s Night');
  assert.strictEqual(strip('Album - O_O'), 'O_O');
  assert.strictEqual(strip('Single - X'), 'X');
  assert.strictEqual(strip('EP - X'), 'X');
  assert.strictEqual(strip('Playlist - X'), 'X');
  assert.strictEqual(strip('Album-less'), 'Album-less');
  assert.strictEqual(strip('Single'), 'Single');
  assert.strictEqual(strip('Songs - Album - X'), 'Songs - Album - X');
  const hdr = (subtitle) => ({ header: { playlistHeaderRenderer: { subtitle: { simpleText: subtitle } } } });
  assert.strictEqual(owner(hdr('Ed Sheeran \u2022 Đĩa nhạc')), 'Ed Sheeran');
  assert.strictEqual(owner(hdr('Đĩa nhạc')), '');
  assert.strictEqual(owner(hdr('15 bài hát')), '');
  assert.strictEqual(owner({}), '');
  const drop = vm.runInContext('dropKindParts', ctx);
  assert.strictEqual(drop('Đĩa đơn \u2022 2025'), '2025');
  assert.strictEqual(drop('Đĩa nhạc'), '');
  assert.strictEqual(drop('Album · 2020'), '2020');
});

// The kind prefix is stripped from album / playlist cards only, never from song or video titles.
test('lockup cards: kind prefix stripped for playlists, kept for songs', () => {
  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);
  const parse = vm.runInContext('parseCardFromLockup', ctx);
  const lockup = (id, title, type) => ({ contentId: id, contentType: type, metadata: { lockupMetadataViewModel: { title: { content: title } } } });
  assert.strictEqual(parse(lockup('PLabc', 'Đĩa nhạc - Winter', 'LOCKUP_CONTENT_TYPE_PLAYLIST')).title, 'Winter');
  assert.strictEqual(parse(lockup('abcdefghijk', 'Single - Remix', 'LOCKUP_CONTENT_TYPE_VIDEO')).title, 'Single - Remix');
  assert.strictEqual(parse(lockup('abcdefghijk', 'Album - Live', 'LOCKUP_CONTENT_TYPE_VIDEO')).title, 'Album - Live');
});

// chooseAvatarUrl: largest variant, declared host, always 512 px.
test('common.js: chooseAvatarUrl maps hosts and resizes to 512', () => {
  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);
  const pick = (thumbs) => vm.runInContext('chooseAvatarUrl', ctx)(thumbs);
  assert.strictEqual(pick([{ url: 'https://yt3.ggpht.com/abc=s88-c-k-c0x00ffffff-no-rj', width: 88 }]), 'https://yt3.googleusercontent.com/abc=s512-c');
  assert.strictEqual(pick([{ url: 'https://yt3.googleusercontent.com/abc=s48-c-k', width: 48 }, { url: 'https://yt3.googleusercontent.com/abc=s176-c-k', width: 176 }]), 'https://yt3.googleusercontent.com/abc=s512-c');
  assert.strictEqual(pick([{ url: '//lh3.googleusercontent.com/abc=w544-h544-p-l90-rj', width: 544 }]), 'https://yt3.googleusercontent.com/abc=s512-c');
  assert.strictEqual(pick([{ url: 'https://i.ytimg.com/vi/x/hq720.jpg' }]), 'https://i.ytimg.com/vi/x/hq720.jpg');
  assert.strictEqual(pick([]), '');
});

// artist.js opens the YouTube Music artist page: search an artist, take the
// card's artist id; the title is the artist's name, the top songs are theirs with
// lengths, albums open through album.js, and the shelves' "see all" pages read.
if (process.env.LIVE === '1') test('artist.js opens the YouTube Music artist page of the searched artist (live)', () => {
  const { runScript } = require('../../harness/source_harness.js');
  const { validateDetail } = require('../../harness/validate_source_output');
  for (const q of ['Coldplay', 'Adele', 'Taylor Swift', 'Sơn Tùng M-TP']) {
    // Live search varies from call to call; look up to 3 times for a card by the artist.
    let card;
    for (let attempt = 0; attempt < 3 && !card; attempt++) {
      const s = runScript('search.js', { query: q }, { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true });
      assert.strictEqual(s.result.status, 'ok', `${q}: search failed`);
      const cards = [].concat(...(s.result.data.sections || []).map((x) => x.items || []));
      card = cards.find((c) => c.artists && c.artists[0] && c.artists[0].id && c.artists[0].title.normalize('NFC').toLowerCase().startsWith(q.normalize('NFC').toLowerCase()));
    }
    assert.ok(card, `${q}: no card by the artist in search`);
    const a = runScript('artist.js', { id: card.artists[0].id }, { pluginSlug: 'youtube', deadlineSec: 60 });
    assert.strictEqual(a.result.status, 'ok', `${q}: artist failed`);
    const data = a.result.data;
    // The channel may be called "<artist> Official"; the page is named after the artist.
    assert.ok(data.info.title.toLowerCase().startsWith(q.toLowerCase()) && data.info.title.length <= q.length + 1, `${q}: page title is the artist (${data.info.title})`);
    const cover = new URL(data.info.artworkUrl);
    assert.strictEqual(cover.protocol, 'https:', `${q}: artist cover is https`);
    assert.ok(manifest.metadata.hosts.includes(cover.hostname), `${q}: cover host ${cover.hostname} is declared`);
    assert.ok(/=s512-c$/.test(cover.href), `${q}: cover is rewritten to 512 px`);
    assert.ok(data.info.description.length > 0, `${q}: has a description`);
    const byTitle = (t) => data.sections.find((x) => x.title === t);
    const top = byTitle('Top Songs');
    assert.ok(top && top.items.length >= 3, `${q}: has top songs`);
    assert.ok(top.items.every((t) => t.kind === 'track' && t.artists.some((x) => x.id === card.artists[0].id)), `${q}: top songs belong to the artist`);
    assert.ok(top.items.every((t) => t.durationMs > 0), `${q}: top songs have durations`);
    assert.ok(top.more, `${q}: top songs have a see-all`);
    const albums = byTitle('Albums');
    assert.ok(albums && albums.items.every((c) => c.kind === 'album'), `${q}: has album cards`);
    // The playlist page sometimes comes back without its page data; a retry is enough.
    let al;
    for (let attempt = 0; attempt < 3; attempt++) {
      al = runScript('album.js', { id: albums.items[0].id }, { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true });
      if (al.result.status === 'ok') break;
    }
    assert.strictEqual(al.result.status, 'ok', `${q}: album ${albums.items[0].id} opens`);
    assert.ok(al.result.data.tracks.length > 0, `${q}: album has tracks`);
    const res = validateDetail('youtube', card.artists[0].id, { pages: 2 });
    assert.deepStrictEqual(res.problems, [], `${q}: reader rules`);
  }
});

// Not an artist (a plain channel) and a handle fall back to the channel page.
if (process.env.LIVE === '1') test('artist.js falls back to the channel page for a plain channel (live)', () => {
  const { runScript } = require('../../harness/source_harness.js');
  const a = runScript('artist.js', { id: '@Coldplay' }, { pluginSlug: 'youtube', deadlineSec: 40 });
  assert.strictEqual(a.result.status, 'ok', 'handle: artist failed');
  assert.ok(a.result.data.sections.length > 0 && a.result.data.info.title, 'handle: channel page has sections');
  const bad = runScript('artist.js', { id: 'UC' + 'x'.repeat(22) }, { pluginSlug: 'youtube', deadlineSec: 40 });
  assert.strictEqual(bad.result.status, 'scriptError', 'unknown channel is an error, not an empty page');
  assert.ok(['unavailable', 'network'].includes(bad.result.opts && bad.result.opts.kind), 'error kind is unavailable or network');
});

// 11b. The tabs of the signed-in account
test('history and subscriptions ask for the session, keep nothing and report a missing sign-in', () => {
  const lockup = (id, title) => ({ lockupViewModel: {
    contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    metadata: { lockupMetadataViewModel: { title: { content: title }, metadata: { contentMetadataViewModel: {
      metadataRows: [{ metadataParts: [{ text: { content: 'Some Channel' } }] }] } } } },
  } });
  const day = (title, contents) => ({ itemSectionRenderer: { header: { itemSectionHeaderRenderer: { title: { runs: [{ text: title }] } } }, contents } });
  const video = (id, title) => ({ videoWithContextRenderer: {
    videoId: id, headline: { runs: [{ text: title }] }, shortBylineText: { runs: [{ text: 'Some Channel' }] }, lengthText: { runs: [{ text: '3:05' }] },
  } });
  const page = (data, signedIn = true) => `<script>ytcfg.set({"LOGGED_IN":${signedIn}});</script><script>var ytInitialData = '${JSON.stringify(data).replace(/[{}"\\]/g, (c) => '\\x' + c.charCodeAt(0).toString(16))}';</script>`;
  const history = page({ contents: [
    day('Today', [lockup('aaaaaaaaaaa', 'Song A'), video('bbbbbbbbbbb', 'Song "B" {')]),
    day('Yesterday', [lockup('aaaaaaaaaaa', 'Song A'), lockup('ccccccccccc', 'Song C')]),
    day('Older', []),
  ] });
  const channels = page({ contents: [
    { channelListItemRenderer: { title: { runs: [{ text: 'Artist A' }] }, navigationEndpoint: { browseEndpoint: { browseId: 'UCaaaaaaaaaaaaaaaaaaaaaa' } } } },
    { compactChannelRenderer: { channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa', displayName: { runs: [{ text: 'Artist A' }] } } },
    { channelRenderer: { channelId: 'UCbbbbbbbbbbbbbbbbbbbbbb', title: { simpleText: 'Artist B' } } },
  ] });
  const calls = [];
  const stored = [];
  const store = { getItem: () => null, setItem: (k) => stored.push(k), removeItem: () => {} };
  let answer;
  const ctx = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => {}, localConfig: { getItem: () => null }, cacheStorage: store, localStorage: store,
    fetch: (url, options) => { calls.push({ url, options }); return answer(url); },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'ytm.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'account.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'tab.js'), 'utf8'), ctx);
  ctx.extractInitialDataFromHtml = () => { throw new Error('a long history parsed whole passes the memory limit'); };
  const run = (input) => JSON.parse(JSON.stringify(ctx.execute({ input })));

  answer = (url) => ({ status: 200, text: () => (url.endsWith('/feed/history') ? history : channels) });
  const watched = run('history');
  assert.strictEqual(watched.status, 'ok');
  assert.deepStrictEqual(watched.data.sections.map((s) => [s.title, s.items.map((i) => i.id)]),
    [['Today', ['aaaaaaaaaaa', 'bbbbbbbbbbb']], ['Yesterday', ['ccccccccccc']]]);
  assert.deepStrictEqual(['title', 'artist', 'durationMs'].map((k) => watched.data.sections[0].items[1][k]),
    ['Song "B" {', 'Some Channel', 185000]);
  // A long history goes on: the rest of a page over the app's 200 cards, then YouTube's own next page.
  const more = { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'TOK%3D%3D' } } } };
  const long = JSON.stringify({ contents: [
    day('Today', Array.from({ length: 250 }, (_, i) => video('v' + String(i).padStart(10, '0'), 'Song'))),
    day('Yesterday', [video('zzzzzzzzzzz', 'Song Z')]), more] });
  const second = JSON.stringify({ contents: [day('Yesterday', [video('yyyyyyyyyyy', 'Song Y')]), day('Older', [video('xxxxxxxxxxx', 'Song X')])] });
  answer = (url) => ({ status: 200, text: () => (`<script>var ytInitialData = ${url.includes('ctoken') ? second : long};</script>`) });
  const pages = [];
  for (let next = ''; next !== null && pages.length < 5;) {
    const got = JSON.parse(JSON.stringify(ctx.execute({ input: 'history', next }))).data;
    pages.push(got.sections.map((s) => [s.title, s.items.length]));
    next = got.next;
  }
  assert.deepStrictEqual(pages, [[['Today', 200]], [[undefined, 50], ['Yesterday', 1]], [['Yesterday', 1], ['Older', 1]]]);
  assert.strictEqual(calls[calls.length - 1].url, 'https://m.youtube.com/feed/history?ctoken=TOK%3D%3D&continuation=TOK%3D%3D');
  // A row over the first slice that is read (8 KB).
  const wide = video('wwwwwwwwwww', 'Song W');
  wide.videoWithContextRenderer.menu = 'x'.repeat(20000);
  answer = () => ({ status: 200, text: () => page({ contents: [day('Today', [wide])] }) });
  assert.strictEqual(run('history').data.sections[0].items[0].title, 'Song W');
  const days = JSON.stringify({ contents: Array.from({ length: 25 }, (_, i) => day('Day ' + i, [video('d' + String(i).padStart(10, '0'), 'Song')])) });
  answer = () => ({ status: 200, text: () => `<script>var ytInitialData = ${days};</script>` });
  const first = run('history').data;
  assert.deepStrictEqual([first.sections.length, first.next], [20, 'd0000000019:']);
  assert.strictEqual(ctx.execute({ input: 'history', next: first.next }).data.sections.length, 5);
  calls.length = 1;
  answer = (url) => ({ status: 200, text: () => channels });
  const subs = run('subscriptions');
  assert.deepStrictEqual(subs.data.items.map((i) => [i.kind, i.title]), [['artist', 'Artist A'], ['artist', 'Artist B']]);
  assert.deepStrictEqual(calls.map((c) => c.url), ['https://m.youtube.com/feed/history', 'https://m.youtube.com/feed/channels']);
  for (const { options } of calls) {
    assert.strictEqual(options.headers['X-Hilody-Session'], '1');
    assert.ok(!options.method);
  }
  assert.deepStrictEqual(stored, [], 'nothing of the account is stored');

  calls.length = 0;
  answer = () => ({ ok: false, status: 500, text: () => '' });
  for (const tab of ['discover', 'chart', 'new']) run(tab);
  assert.ok(calls.length >= 3 && calls.every((c) => !(c.options.headers && 'X-Hilody-Session' in c.options.headers)), 'other tabs never ask for the session');

  const signedOut = [
    () => ({ status: 200, text: () => page({ contents: [] }, false) }),
    () => ({ status: 303, text: () => '' }),
    () => { const e = new Error('no'); e.name = 'NotConsentedError'; throw e; },
  ];
  for (const a of signedOut) {
    answer = a;
    assert.strictEqual(run('history').opts.kind, 'auth');
    assert.strictEqual(run('subscriptions').opts.kind, 'auth');
  }
  answer = () => ({ status: 200, text: () => '<html></html>' });
  assert.strictEqual(run('history').opts.kind, 'invalidResponse');
  answer = () => ({ status: 200, text: () => page({ contents: [] }) });
  assert.strictEqual(run('subscriptions').opts.kind, 'unavailable');
});

test('playlists tab lists the account, and a private playlist opens with the session only', () => {
  const html = (data, quoted = true) => `<script>var ytInitialData = ${quoted ? `'${JSON.stringify(data).replace(/[{}"\\]/g, (c) => '\\x' + c.charCodeAt(0).toString(16))}'` : JSON.stringify(data)};</script>`;
  const lockup = (id, type, title, parts) => ({ lockupViewModel: {
    contentId: id, contentType: `LOCKUP_CONTENT_TYPE_${type}`,
    metadata: { lockupMetadataViewModel: { title: { content: title }, metadata: { contentMetadataViewModel: {
      metadataRows: [{ metadataParts: parts.map((content) => ({ text: { content } })) }] } } } },
  } });
  const calls = [];
  const stored = [];
  let webSession = true;
  let answer;
  const ctx = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    localConfig: { getItem: (k) => (k === 'webSession' ? webSession : null) },
    localStorage: { getItem: () => null, setItem: (k) => stored.push(k), removeItem: () => {} },
    fetch: (url, options) => { calls.push({ url, options }); return { ok: true, status: 200, text: () => answer(url) }; },
  });
  ctx.load = (name) => vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', name), 'utf8'), ctx);
  const run = (input) => JSON.parse(JSON.stringify(ctx.execute(input)));
  const asked = () => calls.map((c) => [c.url.split('&hl=')[0], (c.options.headers || {})['X-Hilody-Session']]);

  ctx.load('tab.js');
  answer = () => html({ contents: [
    lockup('PLaaaaaaaaaaaa', 'PLAYLIST', 'Road trip', ['Private', 'Playlist']),
    lockup('vvvvvvvvvvv', 'VIDEO', 'A song', ['Some Channel']),
    { compactPlaylistRenderer: { playlistId: 'WL', title: { runs: [{ text: 'Watch later' }] } } },
  ] });
  const list = run({ input: 'playlists' }).data;
  assert.deepStrictEqual(list.items.map((i) => [i.kind, i.id, i.title, i.artist, i.subtitle]),
    [['playlist', 'PLaaaaaaaaaaaa', 'Road trip', undefined, 'Private'], ['playlist', 'WL', 'Watch later', undefined, undefined]]);
  assert.deepStrictEqual(asked(), [['https://m.youtube.com/feed/playlists', '1']]);
  answer = () => html({ contents: [] });
  assert.strictEqual(run({ input: 'playlists' }).opts.kind, 'unavailable');

  ctx.load('playlist.js');
  const missing = html({ alerts: [{ alertRenderer: { type: 'ERROR', text: { simpleText: 'The playlist does not exist.' } } }] }, false);
  const more = { continuationItemViewModel: { continuationCommand: { innertubeCommand: { continuationCommand: { token: 'TOK' } } } } };
  answer = (url) => (url.startsWith('https://www.') ? missing : url.includes('ctoken')
    ? html({ contents: [lockup('bbbbbbbbbbb', 'VIDEO', 'Song B', ['Artist B'])] })
    : html({ contents: [lockup('aaaaaaaaaaa', 'VIDEO', 'Song A', ['Artist A']), more], header: { pageHeaderRenderer: { pageTitle: 'Road trip' } } }));
  calls.length = 0;
  const first = run({ id: 'PLaaaaaaaaaaaa' }).data;
  assert.deepStrictEqual([first.info.title, first.tracks.map((t) => t.title), first.next], ['Road trip', ['Song A'], 'own::TOK']);
  const second = run({ id: 'PLaaaaaaaaaaaa', next: first.next }).data;
  assert.deepStrictEqual([second.tracks.map((t) => t.title), second.next], [['Song B'], null]);
  assert.deepStrictEqual(asked(), [
    ['https://www.youtube.com/playlist?list=PLaaaaaaaaaaaa', undefined],
    ['https://m.youtube.com/playlist?list=PLaaaaaaaaaaaa', '1'],
    ['https://m.youtube.com/playlist?list=PLaaaaaaaaaaaa&ctoken=TOK&continuation=TOK', '1'],
  ]);
  assert.deepStrictEqual(stored, [], 'nothing of the account is stored');

  // Not allowed for this run: the answer everyone gets, and no session asked for.
  webSession = null;
  calls.length = 0;
  assert.strictEqual(run({ id: 'PLaaaaaaaaaaaa' }).opts.kind, 'unavailable');
  assert.strictEqual(calls.length, 1);
});

// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('youtube');
  assert.deepStrictEqual(home.problems, []);

  if (process.env.LIVE === '1') test('tab.js output passes the app reader rules', () => {
    const tabs = validateTabs('youtube', home.tabs, { pages: 3 });
    if (tabs.skipped) {
      console.log(`  SKIPPED: ${tabs.skipped}`);
      return;
    }
    assert.deepStrictEqual(tabs.problems, []);
  });
});

// Regression test: multi-artist lockup runs ("và X") stay whole in artist,
// and YTM artist-page track columns split plays -> plays (number) and album -> album.
test('common.js & ytm.js: multi-artist runs and artist-page plays/album columns', () => {
  const ctx = vm.createContext({ fetch: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);

  const lockup = (id, title, row0Parts, row1Parts) => ({
    contentId: id,
    metadata: {
      lockupMetadataViewModel: {
        title: { content: title },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [
              { metadataParts: row0Parts.map((t) => ({ text: { content: t } })) },
              { metadataParts: row1Parts.map((t) => ({ text: { content: t } })) },
            ],
          },
        },
      },
    },
  });

  const c1 = ctx.parseCardFromLockup(lockup('vidShakira1', 'Soltera', ['Shakira', 'và 2 người khác'], ['1,4 T', '6 tháng trước']));
  assert.strictEqual(c1.artist, 'Shakira và 2 người khác');
  assert.strictEqual(c1.subtitle, '1,4 T · 6 tháng trước');

  const c2 = ctx.parseCardFromLockup(lockup('vidIllit001', 'Magnetic', ['HYBE LABELS', 'và ILLIT'], ['235 Tr', '1 năm trước']));
  assert.strictEqual(c2.artist, 'HYBE LABELS và ILLIT');
  assert.strictEqual(c2.subtitle, '235 Tr · 1 năm trước');

  const c3 = ctx.parseCardFromLockup(lockup('vidSidemen1', 'Collab', ['Sidemen', 'và Jesser'], ['6,1 Tr', '2 tháng trước']));
  assert.strictEqual(c3.artist, 'Sidemen và Jesser');
  assert.strictEqual(c3.subtitle, '6,1 Tr · 2 tháng trước');

  // YTM artist-page top song: plays -> plays (integer), album column -> album, no subtitle
  const resp = {
    flexColumns: [
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Shape of You', navigationEndpoint: { watchEndpoint: { videoId: 'JGwWNGJdvx8' } } }] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Ed Sheeran' }] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: '9,6\u00a0T lượt phát' }] } } },
      {
        musicResponsiveListItemFlexColumnRenderer: {
          text: {
            runs: [{
              text: 'Shape of You',
              navigationEndpoint: {
                browseEndpoint: {
                  browseId: 'MPREb_shape',
                  browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ALBUM' } },
                },
              },
            }],
          },
        },
      },
    ],
  };
  const song = ctx.parseResponsiveListItem(resp, false);
  assert.strictEqual(song.artist, 'Ed Sheeran');
  assert.strictEqual(song.album, 'Shape of You');
  assert.strictEqual(song.albums[0].id, 'MPREb_shape');
  assert.strictEqual(song.plays, 9600000000);
  assert.strictEqual(song.subtitle, undefined);
});

test('tab.js: chartRegion config selects the regional Top 100 playlist', () => {
  const seenBrowse = [];
  let region = 'ZZ';
  const ctx = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => {},
    localConfig: { getItem: (k) => (k === 'chartRegion' ? region : '') },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url, opts) => {
      const body = JSON.parse(opts.body);
      seenBrowse.push({ browseId: body.browseId, gl: body.context.client.gl, hl: body.context.client.hl });
      return {
        ok: true,
        status: 200,
        text: () => JSON.stringify({
          contents: {
            musicResponsiveListItemRenderer: {
              flexColumns: [
                { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Song', navigationEndpoint: { watchEndpoint: { videoId: 'dQw4w9WgXcQ' } } }] } } },
                { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Artist' }] } } },
              ],
            },
          },
        }),
      };
    },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  vm.runInContext(tabCode, ctx);

  for (const [code, expectedId, expectedGl] of [
    ['ZZ', 'VLPL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM', 'US'],
    ['US', 'VLPL4fGSI1pDJn69On1f-8NAvX_CYlx7QyZc', 'US'],
    ['JP', 'VLPL4fGSI1pDJn5FhDrWnRp2NLzJCoPliNgT', 'JP'],
    ['VN', 'VLPL4fGSI1pDJn4FPCRZtojwqQro5GPY6cuV', 'VN'],
  ]) {
    region = code;
    const res = ctx.execute({ input: 'chart' });
    assert.strictEqual(res.status, 'ok');
    const last = seenBrowse[seenBrowse.length - 1];
    assert.strictEqual(last.browseId, expectedId, `region ${code}`);
    assert.strictEqual(last.gl, expectedGl, `gl for ${code}`);
    assert.strictEqual(last.hl, 'en');
  }
});

// Offline: shelfMoreEndpoint, moreCall, Discover more, artist shelves more, buildMorePage (lists, grids, paging, limits, errors)
test('ytm.js & tab.js & artist.js: shelf more extraction and buildMorePage (offline)', () => {
  const { checkPage, validateHome } = require('../../harness/validate_source_output');
  validateHome('youtube');

  const store = {};
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };

  // 1. shelfMoreEndpoint & moreCall unit checks
  const helperCtx = vm.createContext({
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
  vm.runInContext(commonCode, helperCtx);
  vm.runInContext(ytmCode, helperCtx);

  const epBtn = helperCtx.shelfMoreEndpoint({
    header: {
      musicCarouselShelfBasicHeaderRenderer: {
        moreContentButton: { buttonRenderer: { navigationEndpoint: { browseEndpoint: { browseId: 'MPADUC1', params: 'p1' } } } },
      },
    },
  });
  assert.strictEqual(epBtn.browseEndpoint.browseId, 'MPADUC1');
  const epBottom = helperCtx.shelfMoreEndpoint({ bottomEndpoint: { browseEndpoint: { browseId: 'VLPL1', params: 'p2' } } });
  assert.strictEqual(epBottom.browseEndpoint.browseId, 'VLPL1');
  const epTitle = helperCtx.shelfMoreEndpoint({
    header: {
      musicCarouselShelfBasicHeaderRenderer: {
        title: { runs: [{ text: 'Albums', navigationEndpoint: { browseEndpoint: { browseId: 'MPADUC2' } } }] },
      },
    },
  });
  assert.strictEqual(epTitle.browseEndpoint.browseId, 'MPADUC2');
  const epRich = helperCtx.shelfMoreEndpoint({ endpoint: { browseEndpoint: { browseId: 'VLOL1' } } });
  assert.strictEqual(epRich.browseEndpoint.browseId, 'VLOL1');
  // Non-browse (e.g. watchEndpoint) or missing button -> null
  assert.strictEqual(helperCtx.shelfMoreEndpoint({
    header: { musicCarouselShelfBasicHeaderRenderer: { moreContentButton: { buttonRenderer: { navigationEndpoint: { watchEndpoint: { videoId: 'aaaaaaaaaaa' } } } } } },
  }), null);
  assert.strictEqual(helperCtx.shelfMoreEndpoint({ title: { simpleText: 'No button' } }), null);

  const mcNoOwner = helperCtx.moreCall(epRich);
  assert.strictEqual(mcNoOwner.script, 'tab.js');
  assert.deepStrictEqual(JSON.parse(mcNoOwner.input), { b: 'VLOL1', p: '' });
  const mcWithOwner = helperCtx.moreCall(epBtn, { id: 'UC123', title: 'Artist X' });
  assert.deepStrictEqual(JSON.parse(mcWithOwner.input), { b: 'MPADUC1', p: 'p1', a: { id: 'UC123', title: 'Artist X' } });

  // 2. tab.js buildDiscoverPage & buildMorePage (songs, grids, continuation paging, 200 cap, errors)
  const makeRespRow = (vid, title, artist, album, playsText, dur) => ({
    musicResponsiveListItemRenderer: {
      thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${vid}/hq720.jpg`, width: 800, height: 450 }] } } },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title, navigationEndpoint: { watchEndpoint: { videoId: vid } } }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: artist }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: playsText }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: album, navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_1', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ALBUM' } } } } }] } } },
      ],
      fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { simpleText: dur } } }],
    },
  });

  const makeTwoRowAlbum = (olak, title, sub) => ({
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: title }] },
      subtitle: { runs: [{ text: sub }] },
      thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/aaaaaaaaaaa/hq720.jpg', width: 544, height: 544 }] } } },
      navigationEndpoint: { browseEndpoint: { browseId: 'MPREb_a', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ALBUM' } } } },
      menu: { playlistId: olak },
    },
  });

  const makeTwoRowPlaylist = (plId, title, sub) => ({
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: title }] },
      subtitle: { runs: [{ text: sub }] },
      thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/bbbbbbbbbbb/hq720.jpg', width: 544, height: 544 }] } } },
      navigationEndpoint: { browseEndpoint: { browseId: 'VL' + plId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_PLAYLIST' } } } },
    },
  });

  const makeTwoRowArtist = (ucId, title, sub) => ({
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: title }] },
      subtitle: { runs: [{ text: sub }] },
      thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://yt3.ggpht.com/abc=s176-c', width: 176, height: 176 }] } } },
      navigationEndpoint: { browseEndpoint: { browseId: ucId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } } } },
    },
  });

  const tabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    cacheStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = v; },
      removeItem: (k) => { delete store[k]; },
    },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url, opts) => {
      const body = opts && opts.body ? JSON.parse(opts.body) : {};
      if (body.browseId === 'UC-9-kyTW8ZkZNDHQJ6FgpwQ') {
        const lk = (id, title) => ({
          richItemRenderer: { content: { lockupViewModel: {
            contentId: id,
            contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
            metadata: { lockupMetadataViewModel: { title: { content: title }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Singer A' } }] }] } } } },
            contentImage: { thumbnailViewModel: { image: { sources: [{ url: `https://i.ytimg.com/vi/${id}/hq720.jpg`, width: 800, height: 450 }] } } },
          } } },
        });
        return {
          ok: true, status: 200,
          text: () => JSON.stringify({
            contents: { twoColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
              { richSectionRenderer: { content: { richShelfRenderer: { title: { simpleText: 'No More Shelf' }, contents: [lk('aaaaaaaaaaa', 'Song 1')] } } } },
              { richSectionRenderer: { content: { richShelfRenderer: {
                title: { runs: [{ text: 'Has More Shelf', navigationEndpoint: { browseEndpoint: { browseId: 'VLOL_SONGS' } } }] },
                endpoint: { browseEndpoint: { browseId: 'VLOL_SONGS' } },
                contents: [lk('bbbbbbbbbbb', 'Song 2')],
              } } } },
            ] } } } }] } },
          }),
        };
      }
      if (body.browseId === 'VLOL_SONGS') {
        return {
          ok: true, status: 200,
          text: () => JSON.stringify({
            contents: { items: [
              makeRespRow('ccccccccccc', 'Track 1', 'Artist A', 'Album 1', '1.2M plays', '3:15'),
              makeRespRow('ddddddddddd', 'Track 2', 'Artist B', 'Album 2', '500K plays', '4:00'),
              { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'TOK_PAGE_2' } } } },
            ] },
          }),
        };
      }
      if (body.continuation === 'TOK_PAGE_2') {
        return {
          ok: true, status: 200,
          text: () => JSON.stringify({
            contents: { items: [
              makeRespRow('eeeeeeeeeee', 'Track 3', 'Artist C', 'Album 3', '2M plays', '2:45'),
              // Same token returned again -> buildMorePage must clamp to next: null
              { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'TOK_PAGE_2' } } } },
            ] },
          }),
        };
      }
      if (body.browseId === 'MIXED_GRID') {
        return {
          ok: true, status: 200,
          text: () => JSON.stringify({
            contents: { items: [
              makeTwoRowAlbum('OLAK5uy_alb1', 'Album - Debut', 'Album • Ed Sheeran • 2024'),
              makeTwoRowPlaylist('PL_mix1', 'Playlist - Chill Mix', 'Playlist • YouTube Music • 25 songs'),
              makeTwoRowArtist('UC1234567890123456789012', 'Taylor Swift', '60M subscribers'),
            ] },
          }),
        };
      }
      if (body.browseId === 'HUGE_LIST') {
        const items = [];
        for (let i = 0; i < 230; i++) {
          const id = ('v' + String(i).padStart(10, '0')).slice(0, 11);
          items.push(makeRespRow(id, `Song ${i}`, 'Singer X', 'Alb', '100 plays', '3:00'));
        }
        return { ok: true, status: 200, text: () => JSON.stringify({ contents: { items } }) };
      }
      if (body.browseId === 'EMPTY_LIST') return { ok: true, status: 200, text: () => JSON.stringify({ contents: {} }) };
      if (body.browseId === 'ERR_500') return { ok: false, status: 500, text: () => 'err' };
      if (body.browseId === 'ERR_404') return { ok: false, status: 404, text: () => 'not found' };
      return { ok: false, status: 404, text: () => '{}' };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(ytmCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const disc = tabCtx.execute({ input: 'discover' });
  assert.strictEqual(disc.status, 'ok');
  assert.strictEqual(disc.data.sections.length, 2);
  assert.strictEqual(disc.data.sections[0].more, undefined, 'shelf without endpoint has no more');
  assert.ok(disc.data.sections[1].more, 'shelf with endpoint has more');
  assert.strictEqual(disc.data.sections[1].more.script, 'tab.js');

  // Page 1 & 2 of songs more
  const p1 = tabCtx.execute({ input: disc.data.sections[1].more.input });
  assert.strictEqual(p1.status, 'ok');
  assert.strictEqual(p1.data.items.length, 2);
  assert.strictEqual(p1.data.items[0].plays, 1200000);
  assert.strictEqual(p1.data.items[0].album, 'Album 1');
  assert.strictEqual(p1.data.next, 'TOK_PAGE_2');
  const p1Probs = [];
  checkPage(p1.data, null, 'more p1', p1Probs);
  assert.deepStrictEqual(p1Probs, []);

  const p2 = tabCtx.execute({ input: disc.data.sections[1].more.input, next: p1.data.next });
  assert.strictEqual(p2.status, 'ok');
  assert.strictEqual(p2.data.items.length, 1);
  assert.strictEqual(p2.data.items[0].id, 'eeeeeeeeeee');
  assert.strictEqual(p2.data.next, null, 'repeated continuation token must become null');

  // Mixed grid: album, playlist, artist without owner
  const gridRes = tabCtx.execute({ input: JSON.stringify({ b: 'MIXED_GRID', p: '' }) });
  assert.strictEqual(gridRes.status, 'ok');
  assert.deepStrictEqual(Array.from(gridRes.data.items.map((x) => x.kind)), ['album', 'playlist', 'artist']);
  assert.strictEqual(gridRes.data.items[0].title, 'Debut');
  assert.strictEqual(gridRes.data.items[0].artist, 'Ed Sheeran');
  assert.strictEqual(gridRes.data.items[0].subtitle, '2024');
  assert.strictEqual(gridRes.data.items[1].title, 'Chill Mix');
  assert.strictEqual(gridRes.data.items[1].artist, 'YouTube Music');
  assert.strictEqual(gridRes.data.items[1].subtitle, undefined);
  assert.strictEqual(gridRes.data.items[2].id, 'UC1234567890123456789012');
  const gridProbs = [];
  checkPage(gridRes.data, null, 'grid', gridProbs);
  assert.deepStrictEqual(gridProbs, []);

  // <= 200 card cap
  const huge = tabCtx.execute({ input: JSON.stringify({ b: 'HUGE_LIST', p: '' }) });
  assert.strictEqual(huge.status, 'ok');
  assert.strictEqual(huge.data.items.length, 200, 'capped at 200 cards');

  // Errors & never cached
  const storeCountBefore = Object.keys(store).length;
  const eEmpty = tabCtx.execute({ input: JSON.stringify({ b: 'EMPTY_LIST', p: '' }) });
  assert.strictEqual(eEmpty.status, 'scriptError');
  assert.strictEqual(eEmpty.opts.kind, 'unavailable');
  const e500 = tabCtx.execute({ input: JSON.stringify({ b: 'ERR_500', p: '' }) });
  assert.strictEqual(e500.status, 'scriptError');
  assert.strictEqual(e500.opts.kind, 'network');
  const e404 = tabCtx.execute({ input: JSON.stringify({ b: 'ERR_404', p: '' }) });
  assert.strictEqual(e404.status, 'scriptError');
  assert.strictEqual(e404.opts.kind, 'unavailable');
  const eBad = tabCtx.execute({ input: '{bad json' });
  assert.strictEqual(eBad.status, 'scriptError');
  assert.strictEqual(eBad.opts.kind, 'unavailable');
  assert.strictEqual(Object.keys(store).length, storeCountBefore, 'failed more pages must never be cached');

  // 3. artist.js emits more for Top Songs, Albums (via title run fallback), Singles & EPs, Videos
  const artistCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: () => ({ ok: true, status: 200, text: () => '{}' }),
  });
  vm.runInContext(commonCode, artistCtx);
  vm.runInContext(ytmCode, artistCtx);
  vm.runInContext(artistCode, artistCtx);

  const owner = { id: 'UC1234567890123456789012', title: 'Artist X' };
  const fakeArtistJson = {
    contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
      { musicShelfRenderer: {
        bottomEndpoint: { browseEndpoint: { browseId: 'VLOLAK5uy_songs', params: 'pS' } },
        contents: [makeRespRow('aaaaaaaaaaa', 'Hit 1', 'Artist X', 'Alb', '1M plays', '3:00')],
      } },
      { musicCarouselShelfRenderer: {
        header: { musicCarouselShelfBasicHeaderRenderer: {
          title: { runs: [{ text: 'Albums', navigationEndpoint: { browseEndpoint: { browseId: 'MPADUC_alb', params: 'pA' } } }] },
        } },
        contents: [makeTwoRowAlbum('OLAK5uy_a1', 'Alb 1', 'Album • 2024')],
      } },
      { musicCarouselShelfRenderer: {
        header: { musicCarouselShelfBasicHeaderRenderer: {
          title: { runs: [{ text: 'Singles & EPs' }] },
          moreContentButton: { buttonRenderer: { navigationEndpoint: { browseEndpoint: { browseId: 'MPADUC_sng', params: 'pE' } } } },
        } },
        contents: [makeTwoRowAlbum('OLAK5uy_s1', 'Single 1', 'Single • 2025')],
      } },
    ] } } } }] } },
  };
  const artSections = artistCtx.buildArtistSections(fakeArtistJson, owner);
  assert.strictEqual(artSections.length, 3);
  assert.deepStrictEqual(JSON.parse(artSections[0].more.input), { b: 'VLOLAK5uy_songs', p: 'pS', a: owner });
  assert.deepStrictEqual(JSON.parse(artSections[1].more.input), { b: 'MPADUC_alb', p: 'pA', a: owner });
  assert.deepStrictEqual(JSON.parse(artSections[2].more.input), { b: 'MPADUC_sng', p: 'pE', a: owner });

  // 4. visitorData propagation: artist.js embeds v in more.input, tab.js forwards it on browse & cache ignores messageRenderer
  const vdStore = {};
  const seenRequests = [];
  const vdTabCtx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(vdStore, k) ? vdStore[k] : null),
      setItem: (k, v) => { vdStore[k] = String(v); },
      removeItem: (k) => { delete vdStore[k]; },
    },
    fetch: (url, opts) => {
      const body = JSON.parse(opts.body);
      seenRequests.push({ url, headers: opts.headers, body });
      if (url.includes('get_queue')) return { ok: true, status: 200, text: () => '{}' };
      const vd = body.context && body.context.client && body.context.client.visitorData;
      if (!vd) {
        return {
          ok: true,
          status: 200,
          text: () => JSON.stringify({
            responseContext: { visitorData: 'BAD_MSG_VD' },
            contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
              { itemSectionRenderer: { contents: [{ messageRenderer: { text: { runs: [{ text: "This user doesn't have any public YouTube Music content" }] } } }] } },
            ] } } } }] } },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: () => JSON.stringify({
          contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
            { gridRenderer: { items: [{
              musicTwoRowItemRenderer: {
                title: { runs: [{ text: 'Creator Video 1' }] },
                subtitle: { runs: [{ text: 'Artist X' }, { text: ' • ' }, { text: '73K views' }] },
                thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/7WWCsCKjddg/hq720.jpg', width: 800, height: 450 }] } } },
                navigationEndpoint: { watchEndpoint: { videoId: '7WWCsCKjddg' } },
              },
            }] } },
          ] } } } }] } },
        }),
      };
    },
  });
  vm.runInContext(commonCode, vdTabCtx);
  vm.runInContext(ytmCode, vdTabCtx);
  vm.runInContext(tabCode, vdTabCtx);
  vm.runInContext(artistCode, vdTabCtx);

  const creatorArtistJson = {
    responseContext: { visitorData: 'GOOD_CREATOR_VD' },
    contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [
      { musicCarouselShelfRenderer: {
        header: { musicCarouselShelfBasicHeaderRenderer: {
          title: { runs: [{ text: 'Videos' }] },
          moreContentButton: { buttonRenderer: { navigationEndpoint: { browseEndpoint: { browseId: owner.id, params: '6gPiSnapshot' } } } },
        } },
        contents: [{
          musicTwoRowItemRenderer: {
            title: { runs: [{ text: 'Creator Video 1' }] },
            subtitle: { runs: [{ text: 'Artist X' }, { text: ' • ' }, { text: '73K views' }] },
            thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/7WWCsCKjddg/hq720.jpg', width: 800, height: 450 }] } } },
            navigationEndpoint: { watchEndpoint: { videoId: '7WWCsCKjddg' } },
          },
        }],
      } },
    ] } } } }] } },
  };
  const creatorSections = vdTabCtx.buildArtistSections(creatorArtistJson, owner);
  assert.strictEqual(creatorSections.length, 1);
  assert.strictEqual(creatorSections[0].title, 'Videos');
  const creatorMoreInput = JSON.parse(creatorSections[0].more.input);
  assert.strictEqual(creatorMoreInput.v, 'GOOD_CREATOR_VD');

  // Without visitorData -> Empty list AND messageRenderer's BAD_MSG_VD must not be cached
  const noVdRes = vdTabCtx.buildMorePage(JSON.stringify({ b: owner.id, p: '6gPiSnapshot', a: owner }), '');
  assert.ok(noVdRes.failure && noVdRes.failure.message === 'Empty list');
  assert.strictEqual(vdTabCtx.getYtmVisitorData(), '', 'messageRenderer visitorData must not be cached');

  // With spec.v -> sends visitorData in context.client.visitorData & X-Goog-Visitor-Id and returns items
  const withVdRes = vdTabCtx.buildMorePage(creatorSections[0].more.input, '');
  assert.ok(!withVdRes.failure && withVdRes.page && withVdRes.page.items.length === 1);
  assert.strictEqual(withVdRes.page.items[0].id, '7WWCsCKjddg');
  const browseReq = seenRequests.find((r) => r.url.includes('/browse') && r.body.context.client.visitorData === 'GOOD_CREATOR_VD');
  assert.ok(browseReq, 'browse request must include context.client.visitorData');
  assert.strictEqual(browseReq.headers['X-Goog-Visitor-Id'], 'GOOD_CREATOR_VD');

  // Invalid spec.v rejected
  const badVdRes = vdTabCtx.buildMorePage(JSON.stringify({ b: owner.id, p: 'p', v: 123 }), '');
  assert.ok(badVdRes.failure && badVdRes.failure.opts.kind === 'unavailable');
});

// Live: Discover shelves with `more` (2 pages each) + artist Album shelf `more` (2 pages); offline -> SKIPPED
if (process.env.LIVE === '1') test('Live: Discover section more and artist Album shelf more (2 pages, offline -> SKIPPED)', () => {
  const { runScript } = require('../../harness/source_harness.js');
  const { checkPage, validateHome } = require('../../harness/validate_source_output');
  validateHome('youtube');

  const isNetworkFail = (res) => !res || (res.status !== 'ok' && res.opts && res.opts.kind === 'network');

  // 1. Khám phá / Discover tab
  let discRun;
  try {
    discRun = runScript('tab.js', { input: 'discover', next: null }, { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true });
  } catch (err) {
    console.log(`  SKIPPED (offline): ${err.message}`);
    return;
  }
  if (isNetworkFail(discRun.result)) {
    console.log(`  SKIPPED (offline): ${discRun.result && discRun.result.message}`);
    return;
  }
  assert.strictEqual(discRun.result.status, 'ok', 'discover tab failed');
  const sectionsWithMore = (discRun.result.data.sections || []).filter((s) => s.more);
  assert.ok(sectionsWithMore.length > 0, 'Discover must have at least one section with more');

  for (const s of sectionsWithMore) {
    assert.strictEqual(s.more.script, 'tab.js');
    const seen = new Set();
    let next = null;
    for (let p = 0; p < 2; p++) {
      const moreRun = runScript(
        s.more.script,
        next ? { input: s.more.input, next } : { input: s.more.input },
        { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true },
      );
      if (isNetworkFail(moreRun.result)) {
        console.log(`  SKIPPED (offline on Discover more "${s.title}"): ${moreRun.result && moreRun.result.message}`);
        return;
      }
      assert.strictEqual(moreRun.result.status, 'ok', `Discover more "${s.title}" page ${p} failed`);
      const probs = [];
      const ids = checkPage(moreRun.result.data, next, `Discover more "${s.title}" p${p}`, probs);
      assert.deepStrictEqual(probs, [], `Discover more "${s.title}" p${p} card/page rules`);
      const fresh = ids.filter((id) => !seen.has(id));
      ids.forEach((id) => seen.add(id));
      if (p > 0) assert.ok(fresh.length > 0, `Discover more "${s.title}" p${p} must have new ids`);
      if (!moreRun.result.data.next) break;
      assert.notStrictEqual(moreRun.result.data.next, next, 'next token must not repeat');
      next = moreRun.result.data.next;
    }
  }

  // 2. Artist Album shelf `more` (Taylor Swift has >10 albums so Albums shelf has `more`)
  let artRun;
  try {
    artRun = runScript('artist.js', { id: 'UCqECaJ8Gagnn7YCbPEzWH6g' }, { pluginSlug: 'youtube', deadlineSec: 60, disableCacheStorage: true });
  } catch (err) {
    console.log(`  SKIPPED (offline): ${err.message}`);
    return;
  }
  if (isNetworkFail(artRun.result)) {
    console.log(`  SKIPPED (offline): ${artRun.result && artRun.result.message}`);
    return;
  }
  assert.strictEqual(artRun.result.status, 'ok', 'Taylor Swift artist page failed');
  const albumsSection = (artRun.result.data.sections || []).find((s) => s.title === 'Albums');
  assert.ok(albumsSection && albumsSection.more, 'Taylor Swift Albums shelf must have more');
  const seenAlb = new Set();
  let albNext = null;
  for (let p = 0; p < 2; p++) {
    const mRun = runScript(
      albumsSection.more.script,
      albNext ? { input: albumsSection.more.input, next: albNext } : { input: albumsSection.more.input },
      { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true },
    );
    if (isNetworkFail(mRun.result)) {
      console.log(`  SKIPPED (offline on artist Albums more): ${mRun.result && mRun.result.message}`);
      return;
    }
    assert.strictEqual(mRun.result.status, 'ok', `artist Albums more page ${p} failed`);
    const probs = [];
    const ids = checkPage(mRun.result.data, albNext, `artist Albums more p${p}`, probs);
    assert.deepStrictEqual(probs, [], `artist Albums more p${p} rules`);
    assert.ok(mRun.result.data.items.every((c) => c.kind === 'album'), 'Albums see-all returns album cards');
    const fresh = ids.filter((id) => !seenAlb.has(id));
    ids.forEach((id) => seenAlb.add(id));
    if (p > 0) assert.ok(fresh.length > 0, `artist Albums more p${p} must have new ids`);
    if (!mRun.result.data.next) break;
    assert.notStrictEqual(mRun.result.data.next, albNext, 'next token must not repeat');
    albNext = mRun.result.data.next;
  }

  // 3. Creator channel Videos shelf `more` (requires visitorData on snapshot params)
  let creatorRun;
  try {
    creatorRun = runScript('artist.js', { id: 'UCiZLTDFNOGtM3s76kbudaOQ' }, { pluginSlug: 'youtube', deadlineSec: 60, disableCacheStorage: true });
  } catch (err) {
    console.log(`  SKIPPED (offline on creator artist): ${err.message}`);
    return;
  }
  if (isNetworkFail(creatorRun.result)) {
    console.log(`  SKIPPED (offline on creator artist): ${creatorRun.result && creatorRun.result.message}`);
    return;
  }
  assert.strictEqual(creatorRun.result.status, 'ok', 'creator artist page failed');
  const videosSection = (creatorRun.result.data.sections || []).find((s) => s.title === 'Videos');
  assert.ok(videosSection && videosSection.more, 'creator artist Videos shelf must have more');
  const vMoreRun = runScript(
    videosSection.more.script,
    { input: videosSection.more.input },
    { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true },
  );
  if (isNetworkFail(vMoreRun.result)) {
    console.log(`  SKIPPED (offline on creator Videos more): ${vMoreRun.result && vMoreRun.result.message}`);
    return;
  }
  assert.strictEqual(vMoreRun.result.status, 'ok', 'creator artist Videos see-all failed');
  const vProbs = [];
  checkPage(vMoreRun.result.data, null, 'creator artist Videos more', vProbs);
  assert.deepStrictEqual(vProbs, [], 'creator artist Videos more rules');
  assert.ok(vMoreRun.result.data.items.length > 10, 'creator artist Videos see-all must return full list');
});

if (process.env.LIVE === '1') test('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validateSearchFilters('youtube', 'adele hello', { pages: 2 });
  if (res.skipped || (res.problems.length && res.problems.every((p) => p.includes('(kind network)')))) {
    console.log(`  SKIPPED: ${res.skipped || res.problems.join('; ')}`);
    return;
  }
  assert.ok(res.filters.length >= 3, 'expected search filters');
  assert.deepStrictEqual(res.problems, []);
  const pl = res.results.find((r) => r.input === 'playlists');
  const ch = res.results.find((r) => r.input === 'channels');
  assert.ok(pl && pl.pages[0] && pl.pages[0].count > 1, 'Playlists chip must return multiple items');
  assert.ok(ch && ch.pages[0] && ch.pages[0].count > 0, 'Channels chip must return items');
});

// Regression: real captured fixtures for lockup avatarStack, description rows, multi-artist, playlist links, and channel-linked names
test('offline: real fixtures — avatarStack artist, description row, multi-artist, playlist links, channel-linked names', () => {
  const { checkCard, checkPage, artistProblem, validateHome } = require('../../harness/validate_source_output');
  validateHome('youtube');
  const ctx = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => {},
    localConfig: { getItem: () => null },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: () => {},
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  vm.runInContext(searchCode, ctx);

  const fixturesDir = path.join(__dirname, '..', '..', 'fixtures', 'youtube');

  // 1. Real captured "divide ed sheeran album" lockupViewModel response (avatarStack + description rows)
  const divideLockupData = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'search_divide_lockup.json'), 'utf8'));
  const parsedDivide = ctx.parseAllFromInitialData(divideLockupData);
  const dividePage = ctx.buildPageResult(
    parsedDivide.items,
    parsedDivide.playlists,
    parsedDivide.channels,
    parsedDivide.next,
    '',
    parsedDivide.officialArtist,
  );
  assert.strictEqual(dividePage.sections[0].layout, 'top');
  assert.strictEqual(dividePage.sections[0].title, 'Top Result');
  const topCard = dividePage.sections[0].items[0];
  assert.strictEqual(topCard.id, 'jrGLpWZqZns');
  assert.strictEqual(topCard.artist, 'Collins Music');
  assert.strictEqual(topCard.artists[0].id, 'UCYWQkzBZk9QDHqajhhSBPQQ');
  assert.strictEqual(topCard.subtitle, '25K · 8y ago');
  assert.strictEqual(topCard.durationMs, 3574000);

  const byId = Object.fromEntries(parsedDivide.items.map((c) => [c.id, c]));
  assert.strictEqual(byId.AsSLmm7NE1c.artist, 'Rain Melody');
  assert.strictEqual(byId.AsSLmm7NE1c.subtitle, '1M · 1y ago');
  assert.strictEqual(byId.QL7CnuPcjr0.artist, "SpOoKy Dog's Life");
  assert.strictEqual(byId.QL7CnuPcjr0.subtitle, '13K · 3y ago');
  assert.strictEqual(byId.Wv2rLZmbPMA.artist, 'Ed Sheeran');
  assert.strictEqual(byId.Wv2rLZmbPMA.subtitle, '288M · 9y ago');

  const divideProbs = [];
  checkPage(dividePage, null, 'divideLockupFixture', divideProbs);
  assert.deepStrictEqual(divideProbs, []);

  // 2. Lockup with NO avatarStack and NO channel link, plus a description row -> description must NEVER become artist or subtitle
  const lockupOnlyDesc = ctx.parseCardFromLockup({
    contentId: 'abc12345678',
    contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
    metadata: {
      lockupMetadataViewModel: {
        title: { content: 'Divide Full Album' },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [
              { metadataParts: [{ text: { content: 'Song' } }, { text: { content: '212K' } }, { text: { content: '1y ago' } }] },
              {
                metadataParts: [{ text: { content: 'Music video by Ed Sheeran performing Shape of You. Stream/download the album here.' } }],
                lockupContentMetadataRowExtension: { contentType: 'METADATA_ROW_CONTENT_TYPE_DESCRIPTION' },
              },
              {
                // Even an untagged row with a description sentence must never become artist
                metadataParts: [{ text: { content: 'The official music video for “The Fate of Ophelia” Visit https://TaylorSwift.com to watch.' } }],
              },
            ],
          },
        },
      },
    },
  });
  assert.strictEqual(lockupOnlyDesc.artist, undefined);
  assert.strictEqual(lockupOnlyDesc.subtitle, '212K · 1y ago');

  // 3. Real captured YTM multi-artist fixtures (mixed linked + plain-text co-artists)
  const ytmMulti = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'ytm_chart_multi_artist.json'), 'utf8'));
  const bbyCard = ctx.parseResponsiveListItem(ytmMulti.items[0], true);
  assert.strictEqual(bbyCard.id, 'fRIhCiUVaKs');
  assert.strictEqual(bbyCard.artist, 'KAROL G, Judeline & rusowsky');
  assert.strictEqual(bbyCard.artists[0].id, 'UC7n3gWRN0vQzgiOKc51aZ4w');
  assert.strictEqual(bbyCard.subtitle, undefined);
  const bbyProbs = [];
  checkCard(bbyCard, 'bbyWow', bbyProbs);
  assert.deepStrictEqual(bbyProbs, []);

  const bpCard = ctx.parseResponsiveListItem(ytmMulti.items[1], true);
  assert.strictEqual(bpCard.id, 'bpSupreme01');
  assert.strictEqual(bpCard.artist, '揽佬SKAI ISYOURGOD & AR劉夫陽');
  assert.strictEqual(bpCard.subtitle, undefined);
  const bpProbs = [];
  checkCard(bpCard, 'blueprintSupreme', bpProbs);
  assert.deepStrictEqual(bpProbs, []);

  // Multi-artist with " x " and " và " separators
  const multiSep = ctx.extractCardMetadata(ctx.tokensFromRuns({
    runs: [
      { text: 'Sơn Tùng M-TP', navigationEndpoint: { browseEndpoint: { browseId: 'UClyA28-01x4z60eWQ2kiNbA', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } } } } },
      { text: ' x ' },
      { text: 'Snoop Dogg' },
      { text: ' và ' },
      { text: 'Onionn' },
      { text: ' • ' },
      { text: '212K' },
      { text: ' • ' },
      { text: '1y ago' },
    ],
  }), { allowYtMusic: false });
  assert.strictEqual(multiSep.artist, 'Sơn Tùng M-TP x Snoop Dogg và Onionn');
  assert.deepStrictEqual(Array.from(multiSep.extraParts), ['212K', '1y ago']);

  // 4. Real captured playlist lockup fixture + non-channel link rejection
  const plFixture = JSON.parse(fs.readFileSync(path.join(fixturesDir, 'search_divide_playlist_lockup.json'), 'utf8'));
  const plCard = ctx.parseCardFromLockup(plFixture.lockupViewModel);
  assert.strictEqual(plCard.kind, 'playlist');
  assert.strictEqual(plCard.id, 'PLPPAC_cvchxNV80btGhi6Jw5a6bEOsBZR');
  assert.strictEqual(plCard.artist, 'HOT Music • Playlists & tops');
  assert.strictEqual(plCard.subtitle, undefined);
  const plProbs = [];
  checkCard(plCard, 'dividePlaylistFixture', plProbs);
  assert.deepStrictEqual(plProbs, []);

  // Playlist lockup with a non-channel tab link ("Playlists & tops" linking to /@hotmusic/playlists) must NOT join artist
  const plWithTabLink = ctx.parseCardFromLockup({
    contentId: 'PLtablink00000000000001',
    contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
    metadata: {
      lockupMetadataViewModel: {
        title: { content: 'Divide Playlist' },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: [{
              metadataParts: [
                {
                  text: {
                    content: 'HOT Music',
                    commandRuns: [{
                      startIndex: 0,
                      length: 9,
                      onTap: {
                        innertubeCommand: {
                          commandMetadata: { webCommandMetadata: { url: '/@hotmusic', webPageType: 'WEB_PAGE_TYPE_CHANNEL' } },
                          browseEndpoint: { browseId: 'UCZCXG84TJy_jFdpnJ3mul2w', canonicalBaseUrl: '/@hotmusic' },
                        },
                      },
                    }],
                  },
                },
                {
                  text: {
                    content: 'Playlists & tops',
                    commandRuns: [{
                      startIndex: 0,
                      length: 16,
                      onTap: {
                        innertubeCommand: {
                          commandMetadata: { webCommandMetadata: { url: '/@hotmusic/playlists', webPageType: 'WEB_PAGE_TYPE_BROWSE' } },
                          browseEndpoint: { browseId: 'UCZCXG84TJy_jFdpnJ3mul2w', canonicalBaseUrl: '/@hotmusic/playlists' },
                        },
                      },
                    }],
                  },
                },
              ],
            }],
          },
        },
      },
    },
  });
  assert.strictEqual(plWithTabLink.artist, 'HOT Music');
  assert.strictEqual(plWithTabLink.subtitle, undefined);

  // 5. Channel-linked names like "EP", "Video", "Album", "Single", "1975", "4K" must NOT be dropped
  for (const chName of ['EP', 'Video', 'Album', 'Single', '1975', '4K']) {
    const chCard = ctx.parseCardFromVideoRenderer({
      videoId: 'ch000000001',
      title: { simpleText: 'Track' },
      ownerText: {
        runs: [{
          text: chName,
          navigationEndpoint: {
            commandMetadata: { webCommandMetadata: { webPageType: 'WEB_PAGE_TYPE_CHANNEL' } },
            browseEndpoint: { browseId: 'UC0C-w0YjGpqDXGB8IHb662A' },
          },
        }],
      },
      shortViewCountText: { simpleText: '12K' },
      publishedTimeText: { simpleText: '2y ago' },
      lengthText: { simpleText: '3:10' },
    });
    assert.strictEqual(chCard.artist, chName, `channel-linked artist "${chName}" must not be dropped`);
  }

  // 6. videoRenderer with longBylineText fallback
  const vidLongByline = ctx.parseCardFromVideoRenderer({
    videoId: 'ghi12345678',
    title: { simpleText: 'Divide' },
    longBylineText: {
      runs: [{ text: 'Ed Sheeran', navigationEndpoint: { browseEndpoint: { browseId: 'UC0C-w0YjGpqDXGB8IHb662A' } } }],
    },
    shortViewCountText: { simpleText: '212K' },
    publishedTimeText: { simpleText: '1y ago' },
    lengthText: { simpleText: '3:53' },
  });
  assert.strictEqual(vidLongByline.artist, 'Ed Sheeran');
  assert.strictEqual(vidLongByline.subtitle, '212K · 1y ago');
  assert.strictEqual(artistProblem(vidLongByline.artist, 'YouTube'), null);
});

if (process.env.LIVE === '1') test('Live regression: "divide ed sheeran album" top result has clean artist and passes validator', () => {
  const { validateSearch, artistProblem } = require('../../harness/validate_source_output');
  const syncSleep = (ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {}
  };
  const isTransient = (res) => {
    if (!res) return true;
    if (res.skipped) return true;
    return res.data == null && res.problems.some((p) => /search\.js failed:/i.test(p));
  };

  for (const q of ['divide ed sheeran album', 'blinding lights', 'taylor swift']) {
    let res = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      res = validateSearch('youtube', q);
      if (!isTransient(res)) break;
      if (attempt < 2) syncSleep(1000 * (attempt + 1));
    }
    if (isTransient(res)) {
      console.log(`  SKIPPED (${q} after retries): ${res.skipped || res.problems.join('; ')}`);
      continue;
    }
    assert.deepStrictEqual(res.problems, [], `${q}: validator problems`);
    const topSec = (res.data.sections || []).find((s) => s.layout === 'top');
    assert.ok(topSec && topSec.items && topSec.items.length === 1, `${q}: expected Top Result section`);
    const top = topSec.items[0];
    if (top.artist) {
      assert.strictEqual(artistProblem(top.artist, 'YouTube'), null, `${q}: top result artist "${top.artist}" must pass artistProblem`);
    }
  }
});

test('lyrics.js offline: timed LRC, plain txt, unselectable/missing tab -> null, network error', () => {
  const { runScript: runSrc } = require('../../harness/source_harness');
  const { checkLyricsResult } = require('../../harness/validate_source_output');

  // 1. Timed lyrics with cueRange -> lrc
  const timed = runSrc('lyrics.js', { id: 'dQw4w9WgXcQ' }, {
    pluginSlug: 'youtube',
    mockFetch: (url) => {
      if (url.includes('/youtubei/v1/next')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            contents: {
              singleColumnMusicWatchNextResultsRenderer: {
                tabbedRenderer: {
                  watchNextTabbedResultsRenderer: {
                    tabs: [
                      { tabRenderer: { title: 'Lyrics', endpoint: { browseEndpoint: { browseId: 'MPLYt_test123' } } } },
                    ],
                  },
                },
              },
            },
          }),
        };
      }
      if (url.includes('/youtubei/v1/browse')) {
        return {
          status: 200,
          ok: true,
          text: () => JSON.stringify({
            contents: {
              timedLyricsModel: {
                lyricsData: {
                  timedLyricsData: [
                    { lyricLine: 'Line one', cueRange: { startTimeMilliseconds: '18500' } },
                    { lyricLine: 'Untimed line' },
                    { lyricLine: 'Line two', cueRange: { startTimeMilliseconds: '22000' } },
                  ],
                },
              },
            },
          }),
        };
      }
      throw new Error('unexpected url: ' + url);
    },
  });
  assert.strictEqual(timed.result.status, 'ok');
  assert.strictEqual(timed.result.data.type, 'lrc');
  assert.strictEqual(timed.result.data.data, '[00:18.50]Line one\n[00:18.50]Untimed line\n[00:22.00]Line two');
  const p1 = [];
  checkLyricsResult(timed.result.data, 'ytm-timed', p1);
  assert.deepStrictEqual(p1, []);

  // 1b. Consent/bot wall (200 JSON with zero tabRenderer) -> invalidResponse, never null
  const noTabs = runSrc('lyrics.js', { id: 'dQw4w9WgXcQ' }, {
    pluginSlug: 'youtube',
    mockFetch: () => ({ status: 200, ok: true, text: () => JSON.stringify({ responseContext: {} }) }),
  });
  assert.strictEqual(noTabs.result.status, 'scriptError');
  assert.strictEqual(noTabs.result.opts && noTabs.result.opts.kind, 'invalidResponse');

  // 2. Unselectable lyrics tab -> null without calling browse
  let browseCalled = false;
  const noTab = runSrc('lyrics.js', { id: 'aBkTkxKDduc' }, {
    pluginSlug: 'youtube',
    mockFetch: (url) => {
      if (url.includes('/youtubei/v1/browse')) { browseCalled = true; }
      return {
        status: 200,
        ok: true,
        text: () => JSON.stringify({
          contents: {
            singleColumnMusicWatchNextResultsRenderer: {
              tabbedRenderer: {
                watchNextTabbedResultsRenderer: {
                  tabs: [
                    { tabRenderer: { title: 'Lyrics', unselectable: true, endpoint: { browseEndpoint: { browseId: 'MPLYt_none' } } } },
                  ],
                },
              },
            },
          },
        }),
      };
    },
  });
  assert.strictEqual(noTab.result.status, 'ok');
  assert.strictEqual(noTab.result.data, null);
  assert.strictEqual(browseCalled, false);

  // 3. HTTP 500 -> scriptError, never null
  const err = runSrc('lyrics.js', { id: 'dQw4w9WgXcQ' }, {
    pluginSlug: 'youtube',
    mockFetch: () => ({ status: 500, ok: false, text: () => 'error' }),
  });
  assert.strictEqual(err.result.status, 'scriptError');
});

test('lyrics.js rejects a bare string instead of an object', () => {
  const { runScript: runSrc } = require('../../harness/source_harness');
  const bad = runSrc('lyrics.js', 'dQw4w9WgXcQ', { pluginSlug: 'youtube' });
  assert.strictEqual(bad.result.status, 'scriptError');
});

if (process.env.LIVE === '1') test('lyrics.js live: YouTube Music track with lyrics, real no-lyrics track, and bogus id', () => {
  const { runScript: runSrc } = require('../../harness/source_harness');
  const { validateLyrics } = require('../../harness/validate_source_output');
  const skipped = [];

  // 1. Track with lyrics (Never Gonna Give You Up)
  const withLyrics = validateLyrics('youtube', 'dQw4w9WgXcQ');
  if (withLyrics.skipped) {
    skipped.push(`withLyrics: ${withLyrics.skipped}`);
  } else {
    assert.deepStrictEqual(withLyrics.problems, []);
    assert.ok(withLyrics.data && typeof withLyrics.data.data === 'string' && withLyrics.data.data.length > 0);
  }

  // 2. Real track without lyrics (C418 - Sweden) — verify it resolves via stream
  const exists = runSrc('stream.js', { id: 'aBkTkxKDduc' }, { pluginSlug: 'youtube', deadlineSec: 20 });
  const none = validateLyrics('youtube', 'aBkTkxKDduc');
  if (none.skipped) {
    skipped.push(`no-lyrics: ${none.skipped}`);
  } else {
    assert.strictEqual(exists.result.status, 'ok', 'no-lyrics track id aBkTkxKDduc must exist');
    assert.deepStrictEqual(none.problems, []);
    assert.strictEqual(none.data, null);
  }

  // 3. Made-up video id — YTM next returns watch tabs without an MPLY tab -> null
  const bogus = validateLyrics('youtube', 'ZZZZZZZZZZZ');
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

test('tab.js: chart enriches plays from WEB browse lockupViewModel and falls back gracefully', () => {
  const makeYtmRow = (vid, title, artist) => ({
    musicResponsiveListItemRenderer: {
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: title, navigationEndpoint: { watchEndpoint: { videoId: vid } } }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: artist }] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: {} } },
      ],
      fixedColumns: [
        { musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: '3:30' }] } } },
      ],
    },
  });
  const makeWebLockup = (vid, viewsText) => ({
    lockupViewModel: {
      contentId: vid,
      metadata: {
        lockupMetadataViewModel: {
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [
                { metadataParts: [{ text: { content: 'Channel' } }] },
                { metadataParts: [{ text: { content: viewsText } }, { text: { content: '1 month ago' } }] },
              ],
            },
          },
        },
      },
    },
  });

  const run = (webOk) => {
    const ctx = vm.createContext({
      Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
      load: () => {},
      localConfig: { getItem: () => 'ZZ' },
      cacheStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      fetch: (url) => {
        if (url.indexOf('music.youtube.com') !== -1) {
          return {
            ok: true,
            status: 200,
            text: () => JSON.stringify({
              contents: [
                makeYtmRow('aaaaaaaaaaa', 'Song A', 'Artist A'),
                makeYtmRow('bbbbbbbbbbb', 'Song B', 'Artist B'),
                makeYtmRow('ccccccccccc', 'Song C', 'Artist C'),
              ],
            }),
          };
        }
        if (!webOk) return { ok: false, status: 500, text: () => 'err' };
        return {
          ok: true,
          status: 200,
          text: () => JSON.stringify({
            contents: [
              makeWebLockup('aaaaaaaaaaa', '1.4B views'),
              makeWebLockup('bbbbbbbbbbb', '2,3 Tr lượt xem'),
              makeWebLockup('ccccccccccc', '980K views'),
            ],
          }),
        };
      },
    });
    vm.runInContext(commonCode, ctx);
    vm.runInContext(ytmCode, ctx);
    vm.runInContext(tabCode, ctx);
    return ctx.execute({ input: 'chart' });
  };

  const ok = run(true);
  assert.strictEqual(ok.status, 'ok');
  assert.strictEqual(ok.data.items.length, 3);
  assert.strictEqual(ok.data.items[0].plays, 1400000000);
  assert.strictEqual(ok.data.items[1].plays, 2300000);
  assert.strictEqual(ok.data.items[2].plays, 980000);
  assert.strictEqual(ok.data.items[0].subtitle, undefined);

  const fallback = run(false);
  assert.strictEqual(fallback.status, 'ok');
  assert.strictEqual(fallback.data.items.length, 3);
  assert.strictEqual(fallback.data.items[0].plays, undefined);
});

test('playlist.js & common.js: continuationItemViewModel paging, sibling guard, and lockup videoId regex', () => {
  const playlistCode = fs.readFileSync(path.join(pluginDir, 'src', 'playlist.js'), 'utf8');

  const makeVideoLockup = (id, title) => ({
    lockupViewModel: {
      contentId: id,
      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata: {
        lockupMetadataViewModel: {
          title: { content: title },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [{ metadataParts: [{ text: { content: 'Artist Name' } }] }],
            },
          },
        },
      },
    },
  });
  const makeContVm = (token) => ({
    continuationItemViewModel: {
      continuationCommand: {
        innertubeCommand: {
          continuationCommand: { token },
        },
      },
    },
  });

  const tokPrefix = '4qmFsgKBARIkVkxQTE1DOUtOa0luY0t0UHpnWS01cm1odmo3ZmF4OGZkeG9q_';
  const tokPage2 = tokPrefix + 'PAGE2_SUFFIX';
  const tokPage3 = tokPrefix + 'PAGE3_SUFFIX';
  const tokRecommended = 'RECOMMENDED_SIBLING_TOKEN';

  const store = {};
  const cacheStorage = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  let browseCalls = 0;
  const ctx = vm.createContext({
    Response: {
      success: (d) => ({ status: 'ok', data: d }),
      error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
    },
    load: () => {},
    localConfig: { getItem: () => 'US' },
    cacheStorage,
    localStorage: cacheStorage,
    fetch: (url, opts) => {
      if (url.indexOf('/playlist?list=PL_MULTI') !== -1) {
        const init = {
          microformat: { microformatDataRenderer: { title: 'Big Mix', description: '' } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [
                        {
                          itemSectionRenderer: {
                            contents: [
                              makeVideoLockup('abcPL123456', 'Track With PL In Id'),
                              makeVideoLockup('RD123456789', 'Track Starting With RD'),
                              makeVideoLockup('xyzVL987654', 'Track With VL In Id'),
                              makeContVm(tokPage2),
                            ],
                          },
                        },
                        makeContVm(tokRecommended),
                      ],
                    },
                  },
                },
              }],
            },
          },
        };
        return { ok: true, status: 200, text: () => `<script>var ytInitialData = ${JSON.stringify(init)};</script>` };
      }
      if (url.indexOf('/playlist?list=PL_SINGLE') !== -1) {
        const init = {
          microformat: { microformatDataRenderer: { title: 'Short Mix', description: '' } },
          contents: {
            twoColumnBrowseResultsRenderer: {
              tabs: [{
                tabRenderer: {
                  content: {
                    sectionListRenderer: {
                      contents: [
                        {
                          itemSectionRenderer: {
                            contents: [makeVideoLockup('dQw4w9WgXcQ', 'Only Track')],
                          },
                        },
                        // Sibling continuation for recommended videos must NOT be used
                        makeContVm(tokRecommended),
                      ],
                    },
                  },
                },
              }],
            },
          },
        };
        return { ok: true, status: 200, text: () => `<script>var ytInitialData = ${JSON.stringify(init)};</script>` };
      }
      if (url.indexOf('/youtubei/v1/browse') !== -1) {
        browseCalls++;
        const req = JSON.parse(opts.body);
        if (req.continuation === tokPage2) {
          return {
            ok: true,
            status: 200,
            text: () => JSON.stringify({
              onResponseReceivedActions: [{
                appendContinuationItemsAction: {
                  continuationItems: [
                    makeVideoLockup('page2track1', 'Page 2 Song'),
                    makeContVm(tokPage3),
                  ],
                },
              }],
            }),
          };
        }
        if (req.continuation === tokPage3) {
          return {
            ok: true,
            status: 200,
            text: () => JSON.stringify({
              onResponseReceivedActions: [{
                appendContinuationItemsAction: {
                  continuationItems: [makeVideoLockup('page3track1', 'Page 3 Song')],
                },
              }],
            }),
          };
        }
      }
      throw new Error('Unexpected fetch: ' + url);
    },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  vm.runInContext(playlistCode, ctx);

  // Page 1: all 3 tracks (including PL/VL/RD videoIds) kept as tracks, next = tokPage2
  const p1 = ctx.execute({ id: 'PL_MULTI' });
  assert.strictEqual(p1.status, 'ok');
  assert.strictEqual(p1.data.tracks.length, 3);
  assert.strictEqual(p1.data.next, tokPage2);

  // Page 2: uses browse continuation, does not collide with page 1 cache
  const p2 = ctx.execute({ id: 'PL_MULTI', next: tokPage2 });
  assert.strictEqual(p2.status, 'ok');
  assert.strictEqual(p2.data.tracks.length, 1);
  assert.strictEqual(p2.data.tracks[0].id, 'page2track1');
  assert.strictEqual(p2.data.next, tokPage3);

  // Page 3: token shares >40-char prefix with tokPage2, must not collide in cache
  const p3 = ctx.execute({ id: 'PL_MULTI', next: tokPage3 });
  assert.strictEqual(p3.status, 'ok');
  assert.strictEqual(p3.data.tracks.length, 1);
  assert.strictEqual(p3.data.tracks[0].id, 'page3track1');
  assert.strictEqual(p3.data.next, null);
  assert.strictEqual(browseCalls, 2);

  // Single-page playlist: sibling recommended continuation must be ignored (next === null)
  const single = ctx.execute({ id: 'PL_SINGLE' });
  assert.strictEqual(single.status, 'ok');
  assert.strictEqual(single.data.tracks.length, 1);
  assert.strictEqual(single.data.next, null);

  // Real playlist lockup still classified as playlist
  const plCard = ctx.parseCardFromLockup({
    contentId: 'PL1234567890abcdef',
    contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
    metadata: { lockupMetadataViewModel: { title: { content: 'Playlist - Hits' } } },
  });
  assert.strictEqual(plCard.kind, 'playlist');
});

test('playlist.js: playlistVideoRenderer pages, commandExecutorCommand token, unreadable vs empty', () => {
  const playlistCode = fs.readFileSync(path.join(pluginDir, 'src', 'playlist.js'), 'utf8');
  const video = (id, title) => ({
    playlistVideoRenderer: {
      videoId: id,
      title: { runs: [{ text: title }] },
      shortBylineText: {
        runs: [{ text: 'Roga', navigationEndpoint: { browseEndpoint: { browseId: 'UCeMnVyDHSxwOV6oAanh0_WA' } } }],
      },
      lengthText: { simpleText: '1:42' },
    },
  });
  // Shape of the real page: the token follows an unrelated popup command.
  const more = (token) => ({
    continuationItemRenderer: {
      continuationEndpoint: {
        commandExecutorCommand: {
          commands: [{ playlistVotingRefreshPopupCommand: {} }, { continuationCommand: { token } }],
        },
      },
    },
  });
  const section = (item) => ({
    contents: {
      sectionListRenderer: {
        contents: [
          { itemSectionRenderer: { contents: [item] } },
          { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'SIBLING' } } } },
        ],
      },
    },
  });
  const pages = {
    PL_OLD: section({ playlistVideoListRenderer: { contents: [video('tOq_kHo6jNc', 'First'), video('b0c9A74BmcU', 'Second'), more('PAGE2')] } }),
    PL_UNKNOWN: section({ brandNewRenderer: { videoId: 'tOq_kHo6jNc' } }),
    PL_EMPTY: section({ messageRenderer: { text: { simpleText: 'No videos' } } }),
  };
  const ctx = vm.createContext({
    Response: {
      success: (d) => ({ status: 'ok', data: d }),
      error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
    },
    load: () => {},
    localConfig: { getItem: () => 'US' },
    fetch: (url, opts) => {
      if (url.indexOf('/youtubei/v1/browse') !== -1) {
        assert.strictEqual(JSON.parse(opts.body).continuation, 'PAGE2');
        const json = { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [video('wHzziE3alVc', 'Third')] } }] };
        return { ok: true, status: 200, text: () => JSON.stringify(json) };
      }
      const init = pages[/list=([A-Z_]+)/.exec(url)[1]];
      return { ok: true, status: 200, text: () => `<script>var ytInitialData = ${JSON.stringify(init)};</script>` };
    },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  vm.runInContext(playlistCode, ctx);

  const p1 = ctx.execute({ id: 'PL_OLD' });
  assert.strictEqual(p1.status, 'ok');
  assert.strictEqual(p1.data.tracks.map((t) => t.id).join(), 'tOq_kHo6jNc,b0c9A74BmcU');
  assert.strictEqual(p1.data.tracks[0].title, 'First');
  assert.strictEqual(p1.data.tracks[0].artist, 'Roga');
  assert.strictEqual(p1.data.tracks[0].durationMs, 102000);
  assert.strictEqual(p1.data.next, 'PAGE2');

  const p2 = ctx.execute({ id: 'PL_OLD', next: 'PAGE2' });
  assert.strictEqual(p2.data.tracks.map((t) => t.id).join(), 'wHzziE3alVc');
  assert.strictEqual(p2.data.next, null);

  const unknown = ctx.execute({ id: 'PL_UNKNOWN' });
  assert.strictEqual(unknown.status, 'scriptError');
  assert.strictEqual(unknown.opts.kind, 'invalidResponse');

  const empty = ctx.execute({ id: 'PL_EMPTY' });
  assert.strictEqual(empty.status, 'ok');
  assert.strictEqual(empty.data.tracks.length, 0);
});

test('related.js: YTM Mix with pagination, unplayable filter, and WEB fallback with fillDurations', () => {
  const relatedCode = fs.readFileSync(path.join(pluginDir, 'src', 'related.js'), 'utf8');

  const makePanel = (id, title, artist, len, extra) => ({
    playlistPanelVideoRenderer: Object.assign({
      videoId: id,
      title: { runs: [{ text: title }] },
      longBylineText: {
        runs: [{
          text: artist,
          navigationEndpoint: {
            browseEndpoint: {
              browseId: 'UC1234567890123456789012',
              browseEndpointContextSupportedConfigs: {
                browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' },
              },
            },
          },
        }],
      },
      lengthText: { runs: [{ text: len }] },
      thumbnail: { thumbnails: [{ url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, width: 480, height: 360 }] },
    }, extra || {}),
  });

  // 1. YTM Mix page 1 + page 2 pagination
  const store1 = {};
  const cache1 = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store1, k) ? store1[k] : null),
    setItem: (k, v) => { store1[k] = String(v); },
    removeItem: (k) => { delete store1[k]; },
  };
  let ytmCalls = 0;
  const ctx1 = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => {},
    localConfig: { getItem: () => 'US' },
    cacheStorage: cache1,
    localStorage: cache1,
    fetch: (url, opts) => {
      assert.ok(url.indexOf('music.youtube.com/youtubei/v1/next') !== -1, 'expected YTM next URL');
      ytmCalls++;
      const req = JSON.parse(opts.body);
      if (!req.continuation) {
        assert.strictEqual(req.playlistId, 'RDAMVMseed1234567');
        return {
          ok: true,
          status: 200,
          text: () => JSON.stringify({
            contents: [
              makePanel('seed1234567', 'Seed Track', 'Seed Artist', '3:00'),
              makePanel('mixTrack001', 'Mix Song 1', 'Artist 1', '3:25'),
              makePanel('badTrack001', 'Unavailable', 'Artist X', '2:00', { unplayableText: { simpleText: 'Unavailable' } }),
              { nextRadioContinuationData: { continuation: 'YTM_TOK_2' } },
            ],
          }),
        };
      }
      assert.strictEqual(req.continuation, 'YTM_TOK_2');
      return {
        ok: true,
        status: 200,
        text: () => JSON.stringify({
          contents: [
            makePanel('mixTrack002', 'Mix Song 2', 'Artist 2', '4:10'),
          ],
        }),
      };
    },
  });
  vm.runInContext(commonCode, ctx1);
  vm.runInContext(ytmCode, ctx1);
  vm.runInContext(relatedCode, ctx1);

  const r1 = ctx1.execute({ id: 'seed1234567' });
  assert.strictEqual(r1.status, 'ok');
  assert.strictEqual(r1.data.items.length, 1);
  assert.strictEqual(r1.data.items[0].id, 'mixTrack001');
  assert.strictEqual(r1.data.items[0].artist, 'Artist 1');
  assert.strictEqual(r1.data.items[0].durationMs, 205000);
  assert.strictEqual(r1.data.next, 'ytm:YTM_TOK_2');

  const r2 = ctx1.execute({ id: 'seed1234567', next: r1.data.next });
  assert.strictEqual(r2.status, 'ok');
  assert.strictEqual(r2.data.items.length, 1);
  assert.strictEqual(r2.data.items[0].id, 'mixTrack002');
  assert.strictEqual(r2.data.items[0].durationMs, 250000);
  assert.strictEqual(r2.data.next, null);
  assert.strictEqual(ytmCalls, 2);

  // 2. Fallback to WEB next + fillDurations + web: continuation when YTM fails
  const store2 = {};
  const cache2 = {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store2, k) ? store2[k] : null),
    setItem: (k, v) => { store2[k] = String(v); },
    removeItem: (k) => { delete store2[k]; },
  };
  const ctx2 = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => {},
    localConfig: { getItem: () => 'US' },
    cacheStorage: cache2,
    localStorage: cache2,
    fetch: (url, opts) => {
      if (url.indexOf('music.youtube.com/youtubei/v1/next') !== -1) {
        return { ok: false, status: 500, text: () => 'err' };
      }
      if (url.indexOf('music.youtube.com/youtubei/v1/music/get_queue') !== -1) {
        return {
          ok: true,
          status: 200,
          text: () => JSON.stringify({
            queueDatas: [{ content: { playlistPanelVideoRenderer: { videoId: 'webTrack001', lengthText: { runs: [{ text: '2:45' }] } } } }],
          }),
        };
      }
      if (url.indexOf('www.youtube.com/youtubei/v1/next') !== -1) {
        const req = JSON.parse(opts.body);
        if (!req.continuation) {
          return {
            ok: true,
            status: 200,
            text: () => JSON.stringify({
              contents: [
                {
                  lockupViewModel: {
                    contentId: 'webTrack001',
                    contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
                    metadata: {
                      lockupMetadataViewModel: {
                        title: { content: 'Web Fallback Song' },
                        metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: 'Web Artist' } }] }] } },
                      },
                    },
                  },
                },
                {
                  continuationItemViewModel: {
                    continuationCommand: { innertubeCommand: { continuationCommand: { token: 'WEB_TOK_2' } } },
                  },
                },
              ],
            }),
          };
        }
        assert.strictEqual(req.continuation, 'WEB_TOK_2');
        return {
          ok: true,
          status: 200,
          text: () => JSON.stringify({
            contents: [{ compactVideoRenderer: { videoId: 'webTrack002', title: { simpleText: 'Web Page 2' }, shortBylineText: { simpleText: 'Web Artist 2' }, lengthText: { simpleText: '3:15' } } }],
          }),
        };
      }
      throw new Error('Unexpected fetch: ' + url);
    },
  });
  vm.runInContext(commonCode, ctx2);
  vm.runInContext(ytmCode, ctx2);
  vm.runInContext(relatedCode, ctx2);

  const w1 = ctx2.execute({ id: 'seed1234567' });
  assert.strictEqual(w1.status, 'ok');
  assert.strictEqual(w1.data.items.length, 1);
  assert.strictEqual(w1.data.items[0].id, 'webTrack001');
  assert.strictEqual(w1.data.items[0].durationMs, 165000);
  assert.strictEqual(w1.data.next, 'web:WEB_TOK_2');

  const w2 = ctx2.execute({ id: 'seed1234567', next: w1.data.next });
  assert.strictEqual(w2.status, 'ok');
  assert.strictEqual(w2.data.items.length, 1);
  assert.strictEqual(w2.data.items[0].id, 'webTrack002');
  assert.strictEqual(w2.data.items[0].durationMs, 195000);
  assert.strictEqual(w2.data.next, null);
});

test('playlist.js: RD Mix playlists use YTM next API with pagination', () => {
  const playlistCode = fs.readFileSync(path.join(pluginDir, 'src', 'playlist.js'), 'utf8');
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };

  const store = {};
  const seenBodies = [];
  const ctx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    fetch: (url, opts) => {
      assert.ok(url.includes('music.youtube.com/youtubei/v1/next'), 'RD mix must call YTM next: ' + url);
      const body = JSON.parse(opts.body);
      seenBodies.push(body);
      if (body.continuation === 'RADIO_TOK_2') {
        return {
          ok: true,
          status: 200,
          text: () => JSON.stringify({
            contents: {
              playlistPanelRenderer: {
                contents: [
                  { playlistPanelVideoRenderer: { videoId: 'mixTrack002', title: { runs: [{ text: 'Mix Song 2' }] }, shortBylineText: { runs: [{ text: 'Artist 2' }] }, lengthText: { runs: [{ text: '3:30' }] }, thumbnail: { thumbnails: [{ url: 'https://i.ytimg.com/vi/mixTrack002/hq720.jpg', width: 720, height: 404 }] } } },
                ],
              },
            },
          }),
        };
      }
      if (body.playlistId === 'RDEMempty') {
        return { ok: true, status: 200, text: () => JSON.stringify({ contents: {} }) };
      }
      return {
        ok: true,
        status: 200,
        text: () => JSON.stringify({
          contents: {
            header: { musicQueueHeaderRenderer: { title: { runs: [{ text: 'Playing from' }] }, subtitle: { runs: [{ text: 'Sơn Tùng M-TP Mix' }] } } },
            playlistPanelRenderer: {
              contents: [
                { playlistPanelVideoRenderer: { videoId: 'mixTrack001', title: { runs: [{ text: 'Mix Song 1' }] }, longBylineText: { runs: [{ text: 'Sơn Tùng M-TP', navigationEndpoint: { browseEndpoint: { browseId: 'UC3muIvzjhubNpJ4Pn_0kCQw' } } }] }, lengthText: { runs: [{ text: '4:05' }] }, thumbnail: { thumbnails: [{ url: 'https://yt3.googleusercontent.com/abc=w544-h544-l90-rj', width: 544, height: 544 }] } } },
              ],
              continuations: [{ nextRadioContinuationData: { continuation: 'RADIO_TOK_2' } }],
            },
          },
        }),
      };
    },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  vm.runInContext(playlistCode, ctx);

  assert.strictEqual(ctx.isMixPlaylistId('RDEMeyKnYmm7ScRhnRO9nwOSNA'), true);
  assert.strictEqual(ctx.isMixPlaylistId('RD7zh2QCjp818'), true);
  assert.strictEqual(ctx.isMixPlaylistId('RDAMVM7zh2QCjp818'), true);
  assert.strictEqual(ctx.isMixPlaylistId('RDCLAK5uy_abc123'), false, 'curated RDCLAK5uy_ stays on HTML playlist');
  assert.strictEqual(ctx.isMixPlaylistId('PL12345'), false);

  const p1 = ctx.execute({ id: 'RDEMeyKnYmm7ScRhnRO9nwOSNA' });
  assert.strictEqual(p1.status, 'ok');
  assert.strictEqual(p1.data.info.title, 'Sơn Tùng M-TP Mix');
  assert.strictEqual(p1.data.tracks.length, 1);
  assert.strictEqual(p1.data.tracks[0].id, 'mixTrack001');
  assert.strictEqual(p1.data.tracks[0].durationMs, 245000);
  assert.strictEqual(p1.data.next, 'ytm:RADIO_TOK_2');

  const p2 = ctx.execute({ id: 'RDEMeyKnYmm7ScRhnRO9nwOSNA', next: p1.data.next });
  assert.strictEqual(p2.status, 'ok');
  assert.strictEqual(p2.data.tracks.length, 1);
  assert.strictEqual(p2.data.tracks[0].id, 'mixTrack002');
  assert.strictEqual(p2.data.next, null);

  // RD<videoId> also passes videoId seed
  const pVid = ctx.execute({ id: 'RD7zh2QCjp818' });
  assert.strictEqual(pVid.status, 'ok');
  assert.strictEqual(seenBodies[seenBodies.length - 1].videoId, '7zh2QCjp818');

  // Empty mix -> unavailable
  const pEmpty = ctx.execute({ id: 'RDEMempty' });
  assert.strictEqual(pEmpty.status, 'scriptError');
  assert.strictEqual(pEmpty.opts.kind, 'unavailable');
});

if (process.env.LIVE === '1') test('Live: RD Mix playlist returns tracks', () => {
  const { runScript } = require('../../harness/source_harness.js');
  let live;
  try {
    live = runScript('playlist.js', { id: 'RDEMeyKnYmm7ScRhnRO9nwOSNA' }, { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true });
  } catch (err) {
    console.log(`  SKIPPED (offline): ${err.message}`);
    return;
  }
  if (!live.result || (live.result.status !== 'ok' && live.result.opts && live.result.opts.kind === 'network')) {
    console.log(`  SKIPPED (offline): ${live.result && live.result.message}`);
    return;
  }
  assert.strictEqual(live.result.status, 'ok', 'live RDEM mix failed');
  assert.ok(live.result.data.tracks.length >= 10, 'live RDEM mix should return tracks');
  assert.ok(live.result.data.info.title, 'live RDEM mix should have a title');
});

test('album.js: MPREb_ YTM album browseId loads tracks, artist, year, and cover', () => {
  const mockResponse = {
    success: (d) => ({ status: 'ok', data: d }),
    error: (m, o) => ({ status: 'scriptError', message: m, opts: o }),
  };
  const store = {};
  const ctx = vm.createContext({
    Response: mockResponse,
    load: () => {},
    localConfig: { getItem: () => null },
    localStorage: {
      getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    fetch: (url, opts) => {
      assert.ok(url.includes('music.youtube.com/youtubei/v1/browse'), 'MPREb_ must call YTM browse');
      const body = JSON.parse(opts.body);
      if (body.browseId === 'MPREb_empty') {
        return { ok: true, status: 200, text: () => JSON.stringify({ contents: {} }) };
      }
      return {
        ok: true,
        status: 200,
        text: () => JSON.stringify({
          microformat: { microformatDataRenderer: { urlCanonical: 'https://music.youtube.com/playlist?list=OLAK5uy_test', title: 'Đừng Làm Trái Tim Anh Đau' } },
          contents: {
            header: {
              musicResponsiveHeaderRenderer: {
                title: { runs: [{ text: 'Đừng Làm Trái Tim Anh Đau' }] },
                subtitle: { runs: [{ text: 'Single' }, { text: ' • ' }, { text: '2024' }] },
                straplineTextOne: { runs: [{ text: 'Sơn Tùng M-TP', navigationEndpoint: { browseEndpoint: { browseId: 'UC3muIvzjhubNpJ4Pn_0kCQw' } } }] },
                thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: 'https://yt3.googleusercontent.com/cover=w544-h544-l90-rj', width: 544, height: 544 }] } } },
              },
            },
            musicShelfRenderer: {
              contents: [{
                musicResponsiveListItemRenderer: {
                  flexColumns: [
                    { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: 'Đừng Làm Trái Tim Anh Đau', navigationEndpoint: { watchEndpoint: { videoId: 'abPmZCZZrFA' } } }] } } },
                  ],
                  fixedColumns: [
                    { musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: '4:40' }] } } },
                  ],
                },
              }],
            },
          },
        }),
      };
    },
  });
  vm.runInContext(commonCode, ctx);
  vm.runInContext(ytmCode, ctx);
  vm.runInContext(albumCode, ctx);

  const r = ctx.execute({ id: 'MPREb_bg9WRhcMwsj' });
  assert.strictEqual(r.status, 'ok');
  assert.strictEqual(r.data.info.title, 'Đừng Làm Trái Tim Anh Đau');
  assert.strictEqual(r.data.info.subtitle, 'Sơn Tùng M-TP');
  assert.strictEqual(r.data.info.year, 2024);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.data.info.artists)), [{ id: 'UC3muIvzjhubNpJ4Pn_0kCQw', title: 'Sơn Tùng M-TP' }]);
  assert.strictEqual(r.data.tracks.length, 1);
  assert.strictEqual(r.data.tracks[0].id, 'abPmZCZZrFA');
  assert.strictEqual(r.data.tracks[0].artist, 'Sơn Tùng M-TP');
  assert.strictEqual(r.data.tracks[0].durationMs, 280000);
  assert.strictEqual(r.data.tracks[0].artworkUrl, 'https://yt3.googleusercontent.com/cover=w544-h544-l90-rj');

  const e = ctx.execute({ id: 'MPREb_empty' });
  assert.strictEqual(e.status, 'scriptError');
  assert.strictEqual(e.opts.kind, 'unavailable');
});

if (process.env.LIVE === '1') test('Live: MPREb_ album returns tracks', () => {
  const { runScript } = require('../../harness/source_harness.js');
  let live;
  try {
    live = runScript('album.js', { id: 'MPREb_bg9WRhcMwsj' }, { pluginSlug: 'youtube', deadlineSec: 40, disableCacheStorage: true });
  } catch (err) {
    console.log(`  SKIPPED (offline): ${err.message}`);
    return;
  }
  if (!live.result || (live.result.status !== 'ok' && live.result.opts && live.result.opts.kind === 'network')) {
    console.log(`  SKIPPED (offline): ${live.result && live.result.message}`);
    return;
  }
  assert.strictEqual(live.result.status, 'ok', 'live MPREb_ album failed');
  assert.ok(live.result.data.tracks.length >= 1, 'live MPREb_ album should return tracks');
  assert.strictEqual(live.result.data.info.title, 'Đừng Làm Trái Tim Anh Đau');
});

console.log(`\nAll ${passedTests} tests passed successfully.`);
