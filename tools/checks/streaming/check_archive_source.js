// Smoke test and offline unit test for Internet Archive source plugin: `node tools/checks/streaming/check_archive_source.js`
const fs = require('fs');
const path = require('path');
const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, pass, summary } = createTests();
const assert = require('assert');
const vm = require('vm');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/archive-source/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://archive.org/details/gd1977-05-08',
    'https://archive.org/details/audio_item_1?tab=about',
    'https://archive.org/details/movies2',
    'https://archive.org/download/item',
    'https://archive.org/download/item/track%201.mp3',
    'https://www.archive.org/details/item',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://archive.org/',
    'https://archive.org/search?query=a',
    'https://archive.org/details/audio',
    'https://archive.org/details/etree/',
    'https://archive.org/details/netlabels?sort=x',
    'https://archive.org/details/@someone',
    'https://archive.org/account/login',
    'https://archive.org/browse/audio',
    'https://archive.org/metadata/item',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  pass('regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'archive-source');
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
  assert.strictEqual(manifest.metadata.name, 'Internet Archive');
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
  assert.ok(manifest.config && manifest.config.audioFormat);
});

// 2. Unit tests for common helpers & ID extraction
test('common.js: extractArchiveId and helpers', () => {
  const sandbox = {
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);

  // Pure identifier
  const id1 = ctx.extractArchiveId('gd77-05-08.sbd.hicks.4982.sbeok.shnf');
  assert.strictEqual(id1.identifier, 'gd77-05-08.sbd.hicks.4982.sbeok.shnf');
  assert.strictEqual(id1.filename, '');

  // Compound identifier:filename
  const id2 = ctx.extractArchiveId('item123:track01.mp3');
  assert.strictEqual(id2.identifier, 'item123');
  assert.strictEqual(id2.filename, 'track01.mp3');

  // URL details
  const id3 = ctx.extractArchiveId('https://archive.org/details/mozart_symphony_40');
  assert.strictEqual(id3.identifier, 'mozart_symphony_40');

  // URL download
  const id4 = ctx.extractArchiveId('https://archive.org/download/test_item/song.mp3');
  assert.strictEqual(id4.identifier, 'test_item');
  assert.strictEqual(id4.filename, 'song.mp3');

  // Audio file detection
  assert.ok(ctx.isAudioFile({ name: 'track.mp3', format: 'VBR MP3' }));
  assert.ok(ctx.isAudioFile({ name: 'song.flac', format: 'FLAC' }));
  assert.ok(!ctx.isAudioFile({ name: 'cover.jpg', format: 'JPEG' }));
  assert.ok(!ctx.isAudioFile({ name: 'show.ffp', format: 'Flac FingerPrint' }));
  assert.ok(!ctx.isAudioFile({ name: 'show.ffp.txt', format: 'Flac FingerPrint' }));
  // The checksum list comes first in the metadata of a real item.
  const files = [
    { name: 'show.ffp', format: 'Flac FingerPrint' },
    { name: 'show.mp3', format: 'VBR MP3' },
    { name: 'show.flac', format: 'Flac' },
  ];
  assert.strictEqual(ctx.findBestAudioFile(files, 'FLAC').name, 'show.flac');
  assert.strictEqual(ctx.findBestAudioFile(files, null).name, 'show.mp3');
  assert.ok(!ctx.isAudioFile({ name: 'meta.xml', format: 'Metadata' }));
});

// 3. stream.js metadata lookup and stream URL construction
test('cards list each creator, and only those the 100-character line holds', () => {
  const ctx = vm.createContext({ localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const card = (creator) => JSON.parse(JSON.stringify(ctx.parseArchiveDoc({ identifier: 'i', title: 't', creator })));
  const two = card(['Louis Armstrong', 'Ella &amp; Duke']);
  assert.strictEqual(two.artist, 'Louis Armstrong, Ella & Duke');
  assert.deepStrictEqual(two.artists, [{ title: 'Louis Armstrong' }, { title: 'Ella & Duke' }]);
  assert.deepStrictEqual(card('Simon, Paul').artists, [{ title: 'Simon, Paul' }]);
  const long = card(['A'.repeat(50), 'B'.repeat(40), 'C'.repeat(40)]);
  assert.strictEqual(long.artist, `${'A'.repeat(50)}, ${'B'.repeat(40)}`);
  assert.strictEqual(long.artists.length, 2);
  assert.deepStrictEqual(card('Internet Archive').artists, []);
  assert.strictEqual(card('http://a.example.com/- Old Tapes').artist, 'Old Tapes');
  assert.strictEqual(card('Friedrich Nietzsche (transl. Helen Zimmern)').artist, 'Friedrich Nietzsche');
});

test('creators: no repeats, a name glued to a link stays whole, a link-only file takes the album\'s', () => {
  const ctx = vm.createContext({ localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(commonCode, ctx);
  const names = (creator) => ctx.archiveArtists(creator).map((a) => a.title).join('|');
  assert.strictEqual(names(['A', 'A']), 'A');
  assert.strictEqual(names('http://x.com/-Old Tapes'), 'Old Tapes');
  const { runScript } = require('../../harness/source_harness');
  const meta = { metadata: { title: 'Al', creator: 'Band' }, files: [{ name: '1.mp3', format: 'VBR MP3', creator: 'http://x.com/me' }] };
  for (const script of ['album.js', 'playlist.js']) {
    const data = runScript(script, { id: 'item' }, {
      pluginSlug: 'archive-source',
      mockFetch: () => ({ status: 200, ok: true, json: () => meta, text: () => JSON.stringify(meta) }),
    }).result.data;
    const track = data.tracks[0];
    assert.strictEqual(track.artist, 'Band', script);
  }
});

test('stream.js: direct compound ID and metadata lookup', () => {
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
    localConfig: { getItem: () => 'VBR MP3' },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      if (url.includes('/metadata/test_item/files')) {
        return {
          status: 200,
          ok: true,
          header: () => null,
          json: () => ({
            result: [
              { name: 'cover.jpg', format: 'JPEG' },
              { name: '01_symphony.mp3', format: 'VBR MP3', length: '320.5', bitrate: '192' },
              { name: '01_symphony.flac', format: 'FLAC', length: '320.5' }
            ]
          })
        };
      }
      return { status: 404, ok: false, header: () => null, json: () => ({}) };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(streamCode, ctx);

  // 1. Direct compound ID
  const resDirect = ctx.execute({ id: 'test_item:disc1/track01.mp3' });
  assert.strictEqual(resDirect.status, 'ok');
  assert.strictEqual(resDirect.data.url, 'https://archive.org/download/test_item/disc1/track01.mp3');
  assert.strictEqual(resDirect.data.expiresAtMs, null);

  // 2. Metadata lookup (VBR MP3)
  const resLookup = ctx.execute({ id: 'test_item', fresh: true });
  assert.strictEqual(resLookup.status, 'ok');
  assert.strictEqual(resLookup.data.url, 'https://archive.org/download/test_item/01_symphony.mp3');
  assert.strictEqual(resLookup.data.mimeType, 'audio/mpeg');
  assert.strictEqual(resLookup.data.bitrate, 192000);
});

test('related.js: an item with several creators searches by the first', () => {
  const asked = [];
  const ctx = vm.createContext({
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => vm.runInContext(commonCode, ctx),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: (url) => {
      asked.push(decodeURIComponent(url));
      const json = url.includes('/metadata/')
        ? { result: { creator: ['Ed Sheeran', 'Taylor Swift'] } }
        : { response: { docs: [{ identifier: 'other', title: 'Shape of You' }] } };
      return { status: 200, ok: true, header: () => null, json: () => json };
    },
  });
  vm.runInContext(relatedCode, ctx);
  const res = ctx.execute({ id: 'duet' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.items.length, 1);
  assert.ok(asked[1].includes('creator:("Ed Sheeran")'), asked[1]);
});

// 4. search.js parser & multi-filter support
test('search.js: offline search parsing and filters', () => {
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
          response: {
            numFound: 1,
            docs: [
              { identifier: 'item_bach', title: 'Bach Fugue', creator: 'J.S. Bach', year: 1720 }
            ]
          }
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(searchCode, ctx);

  const res = ctx.execute({ query: 'Bach' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.sections[0].items.length, 1);
  assert.strictEqual(res.data.sections[0].items[0].id, 'item_bach');
  assert.strictEqual(res.data.sections[0].items[0].title, 'Bach Fugue');
  assert.strictEqual(res.data.filters.length, 3);
  assert.ok(res.data.filters.every((f) => typeof f.input === 'string' && f.input.length > 0 && typeof f.title === 'string' && f.title.length > 0));
});

// 5. album.js and playlist.js parsing
test('album.js & playlist.js multi-track parsing', () => {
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
          metadata: {
            identifier: 'grateful_dead_cornell',
            title: 'Live at Cornell 5/8/77',
            creator: 'Grateful Dead'
          },
          files: [
            { name: 'gd77-05-08d1t01.mp3', title: 'New Minglewood Blues', length: '280.4', format: 'VBR MP3' },
            { name: 'gd77-05-08d1t02.mp3', title: 'Loser', length: '450.2', format: 'VBR MP3' }
          ]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(albumCode, ctx);

  const res = ctx.execute({ id: 'grateful_dead_cornell' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.info.title, 'Live at Cornell 5/8/77');
  assert.strictEqual(res.data.tracks.length, 2);
  assert.strictEqual(res.data.tracks[0].id, 'grateful_dead_cornell:gd77-05-08d1t01.mp3');
  assert.strictEqual(res.data.tracks[0].durationMs, 280400);
});

// 6. resolve.js URL routing
test('resolve.js: detects archive.org URL and returns unified metadata', () => {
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
          metadata: { identifier: 'single_track_item', title: 'Solo Piano', creator: 'Chopin' },
          files: [
            { name: 'nocturne.mp3', title: 'Nocturne op.9 no.2', length: '260', format: 'VBR MP3' }
          ]
        })
      };
    }
  };

  const ctx = vm.createContext(sandbox);
  vm.runInContext(commonCode, ctx);
  vm.runInContext(resolveCode, ctx);

  const res = ctx.execute({ url: 'https://archive.org/details/single_track_item' });
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.kind, 'track');
  assert.strictEqual(res.data.id, 'single_track_item:nocturne.mp3');
});

test('resolve.js: a collection page is refused, not opened as a track', () => {
  const ctx = vm.createContext({
    Response: { success: (d) => ({ status: 'ok', data: d }), error: (m, o) => ({ status: 'scriptError', message: m, opts: o }) },
    load: () => vm.runInContext(commonCode, ctx),
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    cacheStorage: require('../../../skills/hilody-plugin/scripts/run').createCacheStorage(),
    localConfig: { getItem: () => null },
    fetch: () => ({
      status: 200, ok: true, header: () => null,
      json: () => ({ metadata: { identifier: 'GratefulDead', mediatype: 'collection' }, files: [] }),
    }),
  });
  vm.runInContext(resolveCode, ctx);
  const res = ctx.execute({ url: 'https://archive.org/details/GratefulDead' });
  assert.strictEqual(res.status, 'scriptError');
  assert.strictEqual(res.opts.kind, ctx.ERROR_KIND.UNSUPPORTED);
});

// Real `files` entries of oar2006-01-14.mix.flac16 and art_of_war_librivox.
const SONG_FILES = [
  { name: 'oar2006-01-14d1t01.mix.flac', source: 'original', format: 'Flac', length: '96.98', title: 'Introduction' },
  { name: 'oar2006-01-14d1t01.mix.mp3', source: 'derivative', format: 'VBR MP3', original: 'oar2006-01-14d1t01.mix.flac', length: '01:37', title: 'Introduction' },
  { name: 'oar2006-01-14d1t01.mix.ogg', source: 'derivative', format: 'Ogg Vorbis', original: 'oar2006-01-14d1t01.mix.flac', length: '96.99' },
  { name: 'art_of_war_01-02_sun_tzu.mp3', source: 'original', format: 'VBR MP3', length: '507.1', title: '1 Laying Plans - 2 Waging War' },
  { name: 'art_of_war_01-02_sun_tzu.ogg', source: 'derivative', format: 'Ogg Vorbis', original: 'art_of_war_01-02_sun_tzu.mp3', length: '506.3' },
  { name: 'art_of_war_01-02_sun_tzu_64kb.mp3', source: 'derivative', format: '64Kbps MP3', original: 'art_of_war_01-02_sun_tzu.mp3', length: '08:26' },
];

function runArchive(script, input, files, config) {
  const { runScript } = require('../../harness/source_harness');
  const meta = { metadata: { title: 'Al', creator: 'Band' }, files };
  return runScript(script, input, {
    pluginSlug: 'archive-source',
    config,
    mockFetch: () => ({ status: 200, ok: true, json: () => meta, text: () => JSON.stringify(meta) }),
  }).result.data;
}

test('length is read as seconds or a clock, anything else is no duration', () => {
  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);
  for (const [length, ms] of [['243.04', 243040], ['04:03', 243000], ['1:02:03', 3723000], ['', 0], [undefined, 0], ['4 min', 0], ['04:', 0], ['-3', 0]]) {
    assert.strictEqual(ctx.parseDurationMs(length), ms, String(length));
  }
});

test('one row per song, in the preferred format, with ids that are real files', () => {
  for (const script of ['album.js', 'playlist.js']) {
    const items = runArchive(script, { id: 'item' }, SONG_FILES).tracks;
    assert.deepStrictEqual(Array.from(items, (t) => [t.id, t.title, t.durationMs]), [
      ['item:oar2006-01-14d1t01.mix.mp3', 'Introduction', 97000],
      ['item:art_of_war_01-02_sun_tzu.mp3', '1 Laying Plans - 2 Waging War', 507100],
    ], script);
  }
  const flac = runArchive('album.js', { id: 'item' }, SONG_FILES, { audioFormat: 'FLAC' }).tracks;
  assert.strictEqual(flac[0].id, 'item:oar2006-01-14d1t01.mix.flac');
});

test('resolve.js: one song in several formats is a track, a saved ogg link keeps its file', () => {
  const one = runArchive('resolve.js', { url: 'https://archive.org/details/item' }, SONG_FILES.slice(0, 3));
  assert.deepStrictEqual([one.kind, one.id, one.durationMs], ['track', 'item:oar2006-01-14d1t01.mix.mp3', 97000]);
  const saved = runArchive('resolve.js', { url: 'https://archive.org/download/item/oar2006-01-14d1t01.mix.ogg' }, SONG_FILES);
  assert.deepStrictEqual([saved.id, saved.durationMs], ['item:oar2006-01-14d1t01.mix.ogg', 96990]);
});

test('autocomplete.js returns an array of strings, as the app reader requires', () => {
  const { runScript } = require('../../harness/source_harness');
  const run = (input, opts) => runScript('autocomplete.js', input, { pluginSlug: 'archive-source', ...opts });
  const found = run({ query: 'bach' }, {
    mockFetch: () => ({ status: 200, ok: true, json: () => ({ response: { docs: [{ title: 'Bach Fugue', creator: 'J.S. Bach' }] } }) }),
  });
  assert.ok(Array.isArray(found.result.data));
  assert.deepStrictEqual(Array.from(found.result.data), ['Bach Fugue', 'J.S. Bach']);
  const cached = run({ query: 'bach' }, { initialCacheStorage: found.cacheStorage, mockFetch: () => { throw new Error('cached'); } });
  assert.deepStrictEqual(Array.from(cached.result.data), ['Bach Fugue', 'J.S. Bach']);
  const failed = run({ query: 'bach' }, { mockFetch: () => ({ status: 500, ok: false }) });
  const short = run({ query: 'a' }, { mockFetch: () => { throw new Error('no fetch'); } });
  assert.ok(Array.isArray(failed.result.data) && failed.result.data.length === 0);
  assert.ok(Array.isArray(short.result.data) && short.result.data.length === 0);
});

// 8. Offline home.js tabs & tab.js tests
test('home.js returns tabs with no fetch and tab.js parses each collection', () => {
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
  assert.deepStrictEqual(Array.from(homeRes.data.map((t) => t.input)), ['etree', 'rpm78', 'classical', 'audiobooks']);

  const docs = Array.from({ length: 20 }, (_, i) => ({
    identifier: `item_${i}`,
    title: `Archive Item ${i}`,
    creator: 'Archive Creator',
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
      return { status: 200, ok: true, json: () => ({ response: { docs, numFound: 100 } }) };
    },
  });
  vm.runInContext(commonCode, tabCtx);
  vm.runInContext(tabCode, tabCtx);

  const et = tabCtx.execute({ input: 'etree', next: null });
  assert.strictEqual(et.status, 'ok');
  assert.strictEqual(et.data.items.length, 20);
  assert.strictEqual(et.data.next, '2');
  assert.ok(decodeURIComponent(requests[requests.length - 1]).includes('collection:(etree)'));

  const cl = tabCtx.execute({ input: 'classical', next: '3' });
  assert.strictEqual(cl.status, 'ok');
  assert.ok(requests[requests.length - 1].includes('page=3'));

  const bad = tabCtx.execute({ input: 'nope' });
  assert.strictEqual(bad.status, 'scriptError');
});

// 9. Live integration test for tab.js
liveTest('Internet Archive live tab.js etree/rpm78/classical/audiobooks', () => {
  const { runScript } = require('../../harness/source_harness.js');
  for (const which of ['etree', 'rpm78', 'classical', 'audiobooks']) {
    const res = runLive(runScript, 'tab.js', { input: which, next: null }, { pluginSlug: 'archive-source' });
    assert.strictEqual(res.result.status, 'ok', `tab ${which} failed`);
    assert.ok(Array.isArray(res.result.data.items) && res.result.data.items.length > 0, `tab ${which} empty`);
  }
});


// The app's own reader rules for home.js and every tab (ids, layouts, card
// fields, next progress over 2-3 pages).
test('home.js passes the app reader rules', () => {
  const { validateHome, validateTabs } = require('../../harness/validate_source_output');
  const home = validateHome('archive-source');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('tab.js output passes the app reader rules', () => {
    validated(validateTabs('archive-source', home.tabs, { pages: 3 }), 'Tabs');
  });
});

// Genre home is an array of {title, group, input, script} (shape A, no color) and one
// genre answer passes the app reader rules, paging included.
test('genre.js returns a valid genre list', () => {
  const { validateGenreHome, validateGenreAnswer } = require('../../harness/validate_source_output');
  const home = validateGenreHome('archive-source');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.genres.every((g) => g.group), 'every genre has a group');

  liveTest('Live: genre pages pass the app reader rules', () => {
    validated(validateGenreAnswer('archive-source', home.genres, { pages: 1 }), 'GenreAnswer');
  });
});

liveTest('search.js filters pass the app reader rules (unfiltered + each chip, 2 pages)', () => {
  const { validateSearchFilters } = require('../../harness/validate_source_output');
  const res = validated(validateSearchFilters('archive-source', 'grateful dead', { pages: 2 }), 'SearchFilters');
  assert.ok(res.filters.length > 0, 'expected search filters');
});

test('no matches return an empty items page without sections', () => {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('streaming/archive-source', 'search.js', { query: 'zzqx' },
    () => ({ json: { response: { docs: [] } } }));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(result.data.sections, undefined);
});

test('a failed fresh lookup cannot revive the previous stream', () => {
  const { runScript } = require('../../harness/script_runner');
  const sample = require('../../fixtures/archive-source/contract.json').cases.find(c => c.script === 'music.stream' && !c.error);
  const cacheStorage = require('../../../skills/hilody-plugin/scripts/run').createCacheStorage();
  const play = (fresh, answer) => runScript('streaming/archive-source', 'stream.js',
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

summary(passed => `\nAll ${passed} unit tests passed for Internet Archive!`);
