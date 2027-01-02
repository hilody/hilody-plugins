'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { runScript } = require('../../harness/script_runner');
const { createCacheStorage, validate } = require('../../../skills/hilody-plugin/scripts/run');
const { checkPage } = require('../../harness/validate_source_output');
const { script, metadata } = require('../../../src/streaming/apple-music/plugin.json');

assert.strictEqual(metadata.author, 'hilody');
assert.deepStrictEqual(Object.keys(script).sort(), ['music.album', 'music.artist', 'music.home', 'music.search', 'tab']);
assert(!('music.stream' in script));
const root = path.resolve(__dirname, '../../../tools/fixtures/apple-music');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const manifest = { kind: 'streaming', scripts: script };
function run(key, input, answer, options = {}) {
  const result = runScript('streaming/apple-music', script[key], input, answer, options);
  if (result.result.ok && options.validate !== false) {
    const out = { refused: [], dropped: [], notes: [] };
    validate(manifest, key, { manifest, input, host: manifest, out }, result.result.data, JSON.stringify(result.result.data));
    assert.deepStrictEqual([...out.refused, ...out.dropped], []);
    assert(!/(?:previewUrl|preview|stream|streamUrl)\s*:/i.test(JSON.stringify(result.result.data)));
    if (key === 'music.search' || key === 'tab') {
      const problems = [];
      checkPage(result.result.data, input.next, key, problems);
      assert.deepStrictEqual(problems, []);
    }
  }
  return { ...result.result, calls: result.calls, storage: options.storage };
}
function fixture(name) { return { json: read(name) }; }
function searchAnswer(url, options) {
  if (url.includes('/search')) {
    const entity = options.queries.entity;
    return entity === 'song' ? fixture('search-song.json') : entity === 'album' ? fixture('search-album.json') : fixture('search-artist.json');
  }
  return { status: 500 };
}
function fakeDate(ms) {
  class Clock extends Date { static now() { return ms; } }
  return Clock;
}

const home = run('music.home', {}, () => ({ json: [] }));
assert.strictEqual(home.calls.length, 0);
assert.deepStrictEqual(home.data.map(x => x.title), ['Top songs', 'Top albums']);

const all = run('music.search', { query: 'Sơn Tùng' }, searchAnswer);
assert.strictEqual(all.calls.length, 3);
assert.deepStrictEqual(all.data.filters.map(x => x.kind), ['track', 'album', 'artist']);
assert.deepStrictEqual(all.calls.map(x => x.options.queries.limit), [25, 10, 10]);
assert.strictEqual(all.data.sections.every(s => !s.more), true);
for (const f of all.data.filters) {
  const page = run('music.search', { query: 'Sơn Tùng', filter: f.input }, searchAnswer);
  assert.strictEqual(page.calls.length, 1);
  assert.strictEqual(page.calls[0].options.queries.limit, 50);
  assert(page.data.items.length > 0);
  assert(page.data.items.every(x => x.kind === f.kind));
}
assert.strictEqual(all.data.sections[0].items[0].title, 'Buông Đôi Tay Nhau Ra');
assert(all.data.sections[0].items.some(x => x.title.includes('feat.')));
assert.strictEqual(run('music.search', { query: 'Sơn Tùng', filter: 'bad' }, searchAnswer).kind, 'unsupported');
assert.strictEqual(run('music.search', { query: 'Sơn Tùng' }, url => ({ status: 429, headers: { 'retry-after': '17' } })).retryAfterSec, 17);
assert.strictEqual(run('music.search', { query: 'Sơn Tùng' }, () => { throw new Error('offline'); }).kind, 'network');
const viCall = run('music.search', { query: 'Sơn Tùng', filter: 'songs' }, searchAnswer).calls[0];
assert.strictEqual(viCall.options.queries.country, 'vn');
const japanese = run('music.search', { query: 'アイドル', filter: 'songs' }, searchAnswer);
assert.strictEqual(japanese.calls[0].options.queries.country, 'jp');
assert(japanese.data.items[0].id.startsWith('jp:'));
assert(japanese.data.items[0].artists[0].id.startsWith('jp:'));
assert(japanese.data.items[0].album.id.startsWith('jp:'));

const storage = {};
const cache = createCacheStorage();
let clock = 100000;
const chartAnswer = url => url.includes('rss.') ? fixture('songs.json') : fixture('lookup-songs.json');
let chart = run('tab', { input: 'songs' }, chartAnswer, { storage, cacheStorage: cache, globals: { Date: fakeDate(clock) } });
assert.strictEqual(chart.data.items.length, 100);
assert.strictEqual(chart.data.rank, true);
assert.strictEqual(chart.data.items[0].rank, 1);
assert(chart.data.items.some(x => x.album && x.durationMs));
assert.strictEqual(chart.calls.length, 2);
clock += 299999;
chart = run('tab', { input: 'songs' }, () => { throw new Error('cache miss'); }, { storage, cacheStorage: cache, globals: { Date: fakeDate(clock) } });
assert.strictEqual(chart.calls.length, 0);
clock += 1;
chart = run('tab', { input: 'songs' }, chartAnswer, { storage, cacheStorage: cache, globals: { Date: fakeDate(clock) } });
assert.strictEqual(chart.calls.length, 2);
clock = 100000;
chart = run('tab', { input: 'songs' }, chartAnswer, { storage, cacheStorage: cache, globals: { Date: fakeDate(clock) } });
assert.strictEqual(chart.calls.length, 2, 'a clock before save must miss the cache');
assert.deepStrictEqual(storage, {}, 'Apple Music must not use localStorage');

const albumCache = createCacheStorage();
const firstAlbums = run('tab', { input: 'albums' }, () => fixture('albums.json'), { cacheStorage: albumCache, globals: { Date: fakeDate(1) } });
assert.strictEqual(firstAlbums.data.items.length, 50);
const secondAlbums = run('tab', { input: 'albums' }, () => { throw new Error('album cache miss'); }, { cacheStorage: albumCache, globals: { Date: fakeDate(299999) } });
assert.strictEqual(secondAlbums.calls.length, 0);
const thirdAlbums = run('tab', { input: 'albums' }, () => fixture('albums.json'), { cacheStorage: albumCache, globals: { Date: fakeDate(300001) } });
assert.strictEqual(thirdAlbums.calls.length, 1);

const failedCache = createCacheStorage();
const failedOnce = run('tab', { input: 'songs' }, url => url.includes('rss.') ? fixture('songs.json') : ({ status: 503 }), { cacheStorage: failedCache, globals: { Date: fakeDate(9) } });
assert.strictEqual(failedOnce.data.items.length, 100);
assert.strictEqual(failedOnce.data.items.some(x => x.durationMs === undefined), true);
const failedTwice = run('tab', { input: 'songs' }, url => url.includes('rss.') ? fixture('songs.json') : ({ status: 503 }), { cacheStorage: failedCache, globals: { Date: fakeDate(9) } });
assert.strictEqual(failedTwice.calls.length, 2, 'lookup failure must not cache the chart');

for (const status of [403, 429, 503]) {
  const error = run('tab', { input: 'albums' }, () => ({ status, headers: { 'retry-after': '23' } }));
  assert.strictEqual(error.kind, 'rateLimited');
  assert.strictEqual(error.retryAfterSec, 23);
}
const invalidRows = { json: { resultCount: 1, results: [{ wrapperType: 'track', trackId: '1', trackName: 'x', artistName: 'a', trackTimeMillis: 0 }] } };
assert.strictEqual(run('tab', { input: 'songs' }, url => url.includes('rss.') ? fixture('songs.json') : invalidRows).data.items.length, 100);

const album = run('music.album', { id: '6850654821' }, () => fixture('lookup-album.json'));
assert.strictEqual(album.data.info.title, 'Nhân Ngã');
assert(album.data.tracks.length > 0);
assert(album.data.tracks.some(x => x.title.includes('feat.')));
assert.strictEqual(run('music.album', { id: '6850654821' }, () => ({ json: { resultCount: 0, results: [] } })).kind, 'unavailable');

const artist = run('music.artist', { id: '705007874' }, (url, options) => options.queries.entity === 'album' ? fixture('lookup-artist-albums.json') : fixture('lookup-artist-songs.json'));
assert.strictEqual(artist.data.info.title, 'Sơn Tùng M-TP');
assert(artist.data.tracks.length > 0);
assert(artist.data.sections[0].items.length > 0);
assert.strictEqual(run('music.artist', { id: '../bad' }, () => ({ json: {} })).kind, 'unsupported');
for (const entity of ['album', 'song']) {
  const partial = run('music.artist', { id: '705007874' }, (url, options) => options.queries.entity === entity ? ({ status: 429, headers: { 'retry-after': '8' } }) : fixture(entity === 'album' ? 'lookup-artist-albums.json' : 'lookup-artist-songs.json'));
  assert.strictEqual(partial.kind, 'rateLimited');
  assert.strictEqual(partial.retryAfterSec, 8);
}
const artistCountry = run('music.artist', { id: 'jp:705007874' }, (url, options) => {
  assert.strictEqual(options.queries.country, 'JP');
  const value = options.queries.entity === 'album' ? fixture('lookup-artist-albums.json') : fixture('lookup-artist-songs.json');
  return { json: JSON.parse(JSON.stringify(value.json).replaceAll('/vn/', '/jp/')) };
});
assert(artistCountry.data.info.webUrl.includes('/jp/'));

assert.strictEqual(run('music.search', { query: 'x', filter: 'songs' }, () => ({ json: { results: {} } })).kind, 'invalidResponse');
const noArtistId = run('music.search', { query: 'x', filter: 'artists' }, () => ({ json: { results: [
  { wrapperType: 'artist', artistName: 'Nameless', artistLinkUrl: 'https://music.apple.com/vn/artist/nameless' },
  { wrapperType: 'artist', artistName: 'Named', artistId: 7 }
] } }));
assert.deepStrictEqual(noArtistId.data.items.map(x => x.title), ['Named'], 'an artist that cannot be opened is left out');
const songNoArtistId = run('music.search', { query: 'x', filter: 'songs' }, () => ({ json: { results: [{ wrapperType: 'track', trackId: 1, trackName: 't', artistName: 'a' }] } }));
assert(!('id' in songNoArtistId.data.items[0].artists[0]));
const badDurations = run('music.search', { query: 'x', filter: 'songs' }, () => ({ json: { results: [
  { wrapperType: 'track', trackId: '1', trackName: 'zero', artistName: 'a', trackTimeMillis: 0 },
  { wrapperType: 'track', trackId: '2', trackName: 'negative', artistName: 'a', trackTimeMillis: -1 },
  { wrapperType: 'track', trackId: '3', trackName: 'string', artistName: 'a', trackTimeMillis: '20' },
  { wrapperType: 'track', trackId: '4', trackName: 'long', artistName: 'a', trackTimeMillis: 86400000 }
] } }));
assert(badDurations.data.items.every(x => x.durationMs === undefined));

const twice = { wrapperType: 'track', trackId: 5, trackName: 'Twice', artistName: 'a', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg' };
const once = run('music.search', { query: 'x', filter: 'songs' }, () => ({ json: { results: [twice, twice] } })).data.items;
assert.deepStrictEqual(once.map(x => x.artworkUrl), ['https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg']);

console.log('ok Apple Music');
