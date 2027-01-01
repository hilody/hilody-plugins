// A failed load is an error, not an empty page; detail pages opened by ID ask by
// ID: `node tools/checks/streaming/check_load_errors.js`.
'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.error(`✗ ${name}: ${e.message}`); }
}

const down = () => ({ status: 500, text: 'down' });
// `good` for the first matching part of the URL, HTTP 500 for every other one.
const only = (table) => (url) => {
  const key = Object.keys(table).find((k) => url.includes(k));
  return key ? { json: table[key] } : down();
};
// A live session, so only the API calls go out; new storage each time.
const zing = () => ({
  storage: { zmp3_rqid: 'r', zmp3_rqidAt: String(Date.now()) },
  globals: { CryptoJS: { SHA256: () => 'h', HmacSHA512: () => 's' } },
});
const zingAnswer = (table) => (url) => {
  const key = Object.keys(table).find((k) => url.includes(k));
  return key
    ? { json: { err: 0, data: table[key] } }
    : down();
};

function fails(name, plugin, script, input, answer, options) {
  test(name, () => {
    const { result } = runScript(plugin, script, input, answer || down, options);
    assert.strictEqual(result.ok, false, JSON.stringify(result));
  });
}

const S = 'streaming/';
fails('audius genre', S + 'audius', 'genre.js', { input: 'Pop' });
for (const script of ['album.js', 'playlist.js']) {
  fails(`audius ${script} tracks`, S + 'audius', script, { id: 'x' },
    (url) => (url.includes('/tracks') ? down() : { json: { data: { playlist_name: 'P' } } }));
}
fails('audius artist tracks', S + 'audius', 'artist.js', { id: 'x' },
  (url) => (url.includes('/tracks') ? down() : { json: { data: { id: '1', name: 'A' } } }));
fails('soundcloud genre', S + 'soundcloud', 'genre.js', { input: 'pop' }, down, { config: { clientId: 'c' } });
fails('soundcloud artist tracks', S + 'soundcloud', 'artist.js', { id: '1' },
  (url) => (url.includes('/tracks') ? down() : { json: { id: 1, username: 'A' } }), { config: { clientId: 'c' } });
fails('soundcloud related, not JSON', S + 'soundcloud', 'related.js', { id: '1' },
  () => ({ text: '<html>' }), { config: { clientId: 'c' } });
fails('bilibili genre', S + 'bilibili', 'genre.js', { input: 'x' });
fails('kuwo genre', S + 'kuwo-source', 'genre.js', { input: 'x' });
fails('youtube genre', S + 'youtube', 'genre.js', { input: 'x' });
fails('youtube resolve video', S + 'youtube', 'resolve.js', { url: 'https://youtu.be/dQw4w9WgXcQ' });
fails('youtube resolve playlist', S + 'youtube', 'resolve.js', { url: 'https://www.youtube.com/playlist?list=PL1234567890' });
fails('nhaccuatui genre', S + 'nhaccuatui-source', 'genre.js', { input: 'x' });
fails('nhaccuatui artist by ID', S + 'nhaccuatui-source', 'artist.js', { id: '5' });
fails('nhaccuatui artist by name', S + 'nhaccuatui-source', 'artist.js', { id: 'name' });
fails('nhaccuatui related', S + 'nhaccuatui-source', 'related.js', { id: 'abcDEF123456' });
fails('zingmp3 genre', S + 'zingmp3-source', 'genre.js', { input: 'x' }, down, zing());
fails('zingmp3 related, song info', S + 'zingmp3-source', 'related.js', { id: 'ZW123456' }, down, zing());
fails('zingmp3 related, search', S + 'zingmp3-source', 'related.js', { id: 'ZW123456' },
  zingAnswer({ '/song/get/info': { artistsNames: 'A' } }), zing());
fails('jamendo artist by name', S + 'jamendo', 'artist.js', { id: 'name' });

test('youtube keeps a card for a video that may not be embedded', () => {
  const { result } = runScript(S + 'youtube', 'resolve.js', { url: 'https://youtu.be/dQw4w9WgXcQ' },
    () => ({ status: 401, text: 'Unauthorized' }));
  assert.strictEqual(result.data.id, 'dQw4w9WgXcQ');
});

test('zingmp3 related without an artist is empty, not another artist', () => {
  const { result, calls } = runScript(S + 'zingmp3-source', 'related.js', { id: 'ZW123456' },
    zingAnswer({ '/song/get/info': {} }), zing());
  assert.deepStrictEqual(result.data.items, []);
  assert.strictEqual(calls.length, 1);
});

test('kuwo related looks the song up by ID, then asks for that artist', () => {
  const { result, calls } = runScript(S + 'kuwo-source', 'related.js', { id: '228908' }, only({
    'music.pay?op=query&action=play&ids=228908': { songs: [{ artistid: 336 }] },
    'stype=artist2music&artistid=336': { musiclist: [
      { musicrid: '228908', name: 'Same' }, { musicrid: '2', name: 'Other', artist: 'A' },
    ] },
  }));
  assert.deepStrictEqual(result.data.items.map((c) => c.id), ['2'], JSON.stringify(calls));
});

test('bilibili artist by mid lists that account, not a search for the number', () => {
  const { result, calls } = runScript(S + 'bilibili', 'artist.js', { id: '546195' }, only({
    '/x/web-interface/card?mid=546195': { code: 0, data: { card: { name: 'Up', face: '' } } },
    '/x/series/recArchivesByKeywords?mid=546195': { code: 0, data: { archives: [
      { bvid: 'BV1xx411c7mD', title: 'Song', duration: 61 },
    ] } },
  }));
  assert.strictEqual(result.ok, true, JSON.stringify([result, calls]));
  assert.strictEqual(result.data.info.title, 'Up');
  const track = result.data.sections[0].items[0];
  assert.deepStrictEqual([track.artists, track.durationMs], [[{ id: '546195', title: 'Up' }], 61000]);
});

const found = { results: [
  { type: 'b', id: 7, name: 'The Band', url: 'https://theband.bandcamp.com' },
  { type: 'a', band_id: 7, name: 'Album', url: 'https://theband.bandcamp.com/album/a' },
  { type: 't', band_id: 7, name: 'Track', url: 'https://theband.bandcamp.com/track/t' },
  { type: 't', band_id: 8, name: 'Not theirs', url: 'https://other.bandcamp.com/track/t' },
] };
const page = '<div data-band="{&quot;id&quot;:7,&quot;name&quot;:&quot;The Band&quot;}"></div>';
for (const id of ['theband.bandcamp.com', '7']) {
  test(`bandcamp artist page from ${id}`, () => {
    const { result, calls } = runScript(S + 'bandcamp-source', 'artist.js', { id }, (url) => {
      if (url === 'https://theband.bandcamp.com/music') return { text: page };
      if (url.endsWith('/band_details')) return { json: { name: 'The Band' } };
      return url.includes('q=The%20Band') ? { json: found } : down();
    });
    assert.strictEqual(result.ok, true, JSON.stringify([result, calls]));
    // With "music.artist" the header is in "info" and the list is "tracks".
    const renamed = require('../../../src/streaming/bandcamp-source/plugin.json').script['music.artist'];
    const { data } = result;
    assert.deepStrictEqual((renamed ? data.tracks : data.items).map((c) => c.title), ['Track']);
    assert.deepStrictEqual(result.data.sections.map((s) => [s.title, s.items.length]), [['Albums', 1]]);
    assert.strictEqual((renamed ? data.info : data).title, 'The Band');
  });
}

console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
