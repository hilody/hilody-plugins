// Offline tests for src/metadata/theaudiodb:
// `node tools/checks/metadata/check_theaudiodb.js`. Fixtures are real answers cut down.
'use strict';

const assert = require('assert');
const { ok, fixture, test, plugin, errors, done } = require('./harness');

const { run } = plugin('theaudiodb', ['www.theaudiodb.com', 'r2.theaudiodb.com']);
const list = (track) => ({ track });
const row = (id, extra) => ({ idTrack: id, strTrack: 'Song', strArtist: 'Band', strAlbum: 'Album', ...extra });
const asked = { title: 'Song', artist: 'Band' };
const songs = (...rows) => run(asked, ok(list(rows))).result.data;

test('one request; without an artist none at all', () => {
  assert.deepStrictEqual(run(asked, ok(list(null))).calls,
    [{ url: 'https://www.theaudiodb.com/api/v1/json/123/searchtrack.php', s: 'Band', t: 'Song' }]);
  const none = run({ title: 'Song', artist: '' }, ok(list(null)));
  assert.deepStrictEqual([none.calls, none.result], [[], { data: [] }]);
  assert.deepStrictEqual(run(asked, ok(list(null))).result, { data: [] });
});

test('real answers: numbers from strings, no date', () => {
  const real = (name, title, artist) => run({ title, artist }, ok(fixture('theaudiodb', name))).result.data;
  assert.deepStrictEqual(real('yellow', 'Yellow', 'Coldplay'), [{ id: '32724184', title: 'Yellow', artists: ['Coldplay'],
    version: '', releases: [{ album: 'Parachutes', trackNo: 5, discNo: 1 }], durationMs: 269240 }]);
  assert.deepStrictEqual(real('numb', 'Comfortably Numb', 'Pink Floyd')[0].releases,
    [{ album: 'Pulse', trackNo: 12, discNo: 2 }]);
});

test('missing and zero fields, takes, broken rows', () => {
  assert.deepStrictEqual(songs(row('1', { strAlbum: null, intDuration: '0' })),
    [{ id: '1', title: 'Song', artists: ['Band'], version: '', releases: [] }]);
  assert.deepStrictEqual(songs(row('1', { intTrackNumber: '0', intCD: null }))[0].releases, [{ album: 'Album' }]);
  assert.deepStrictEqual(songs(row('1', { intTrackNumber: '-1' }))[0].releases, [{ album: 'Album' }]);
  assert.strictEqual(songs(row('1', { strAlbum: 'Live at X' }))[0].version, 'live');
  assert.strictEqual(songs(null, row('', {}), row('2')).length, 1);
  assert.strictEqual(run(asked, ok({})).result.kind, 'invalidResponse');
});

errors('theaudiodb', run, asked, list);
done('check_theaudiodb');
