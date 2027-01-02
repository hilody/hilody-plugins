// What the lyrics plugins report when a request fails, and what they store:
// `node tools/checks/lyrics/check_lyric_errors.js`.
'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');

let passed = 0;
let failed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.error(`✗ ${name}: ${e.message}`); }
}
const down = { status: 500, text: 'down' };

// Spotify: CryptoJS is the host's, so a stand-in that marks what was hashed.
const crypto = {
  SHA256: (v) => ({ toString: () => 'sha:' + v.length }),
  HmacSHA1: () => ({ toString: () => '0'.repeat(40) }),
  lib: { WordArray: { create: () => ({}) } },
  enc: { Utf8: { parse: () => ({}) }, Hex: {} },
};
const spotify = (config, token, storage = {}) =>
  runScript('lyrics/spotify', 'search.js', { title: 'T', artist: 'A' }, (url) => {
    if (url.includes('server-time')) return { json: { serverTime: 1 } };
    if (url.includes('/api/token')) return token;
    return { json: { tracks: { items: [] } } };
  }, { config, storage, globals: { CryptoJS: crypto } });

test('spotify reports a missing, refused or anonymous cookie as auth', () => {
  assert.strictEqual(spotify({}, down).result.kind, 'auth');
  assert.strictEqual(spotify({ spDc: 'c' }, { status: 401, text: '' }).result.kind, 'auth');
  assert.strictEqual(spotify({ spDc: 'c' }, { json: { accessToken: 't', isAnonymous: true } }).result.kind, 'auth');
});

test('spotify stores a hash of the cookie, never the cookie', () => {
  const storage = {};
  spotify({ spDc: 'secret-cookie' }, { json: { accessToken: 't' } }, storage);
  assert.ok(!Object.values(storage).some((v) => v.includes('secret-cookie')), JSON.stringify(storage));
  assert.strictEqual(storage.spotify_sp_dc_hash, 'sha:13');
});

const mxm = (config, answer, storage = {}) =>
  runScript('lyrics/musixmatch', 'search.js', { text: 'x' }, answer, { config, storage });
const refused = { json: { message: { header: { status_code: 401 } } } };

test('musixmatch reports a refused user token as auth', () => {
  assert.strictEqual(mxm({ userToken: 'u' }, () => refused).result.kind, 'auth');
  assert.strictEqual(mxm({ userToken: 'u' }, () => ({ status: 402, text: '' })).result.kind, 'auth');
});

test('musixmatch does not save the shared token when token.get fails', () => {
  const run = mxm({}, (url) => (url.includes('token.get') ? down
    : { json: { message: { header: { status_code: 200 }, body: { track_list: [] } } } }));
  assert.strictEqual(run.storage.mxm_token, undefined);
  assert.strictEqual(run.calls.filter((c) => c.url.includes('token.get')).length, 1);
});

// "lyrics.get" takes {id}; a manifest not yet renamed takes the id alone.
const petitId = require('../../../src/lyrics/petitlyrics/plugin.json').script['lyrics.get'] ? { id: '1' } : '1';
const petit = (answer) => runScript('lyrics/petitlyrics', 'lyrics.js', petitId, answer).result;

test('petitlyrics does not answer "no lyrics" to an error', () => {
  assert.strictEqual(petit(() => ({ text: '<response><status>8150f001</status></response>' })).ok, false);
  assert.strictEqual(petit(() => ({ text: '<html>maintenance</html>' })).ok, false);
  assert.strictEqual(petit(() => ({ text: '<response><status>00000000</status></response>' })).kind, 'invalidResponse');
  assert.deepStrictEqual(petit(() => ({ text: '<response><status>00000000</status><songs/></response>' })),
    { ok: true, data: null });
});

test('colorcodedlyrics and jlyric report a later lookup that failed', () => {
  // The first request answers "nothing"; every later one fails.
  for (const [plugin, first] of [['colorcodedlyrics', { json: [] }], ['jlyric', { text: '<html></html>' }]]) {
    let n = 0;
    const { result } = runScript('lyrics/' + plugin, 'search.js', { text: 'one two' },
      () => (n++ ? down : first));
    assert.strictEqual(result.ok, false, `${plugin}: ${JSON.stringify(result)}`);
  }
});

console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
