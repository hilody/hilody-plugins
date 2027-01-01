'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const manifest = require('../../../src/metadata/deezer-info/plugin.json');
assert.strictEqual(manifest.metadata.author, 'hilody');
assert.strictEqual(manifest.config, undefined);
assert.deepStrictEqual(manifest.script, { 'info.search': 'song.js' });
const input = {"title":"Shape of You","artist":"Ed Sheeran"};
function run(reply, query = input) {
  const { result, calls } = runScript('metadata/deezer-info', manifest.script['info.search'], query, (url, opts) => {
    if (!reply) throw new Error('offline');
    return typeof reply === 'function' ? reply(url, opts) : reply;
  }, { globals: { sleep: () => {} } });
  assert(calls.length >= 1 && calls.length <= 3);
  assert(calls.every(c => c.url.startsWith('https://') && ['api.deezer.com'].includes(new URL(c.url).hostname)));
  assert(!/preview|encrypted_media|streamUrl|track_token/i.test(JSON.stringify(result)));
  return result;
}
assert.strictEqual(run(null).kind, 'network');
assert.strictEqual(run({ status: 500 }).kind, 'server');
assert.strictEqual(run({ status: 403 }).kind, 'unavailable');
const busy = run({ status: 429, headers: { 'retry-after': '23' } });
assert.strictEqual(busy.kind, 'rateLimited');
assert.strictEqual(busy.retryAfterSec, 23);
assert.strictEqual(run({ text: '<html>blocked</html>' }).kind, 'invalidResponse');
const row = { id: 139470659, type: 'track', title: input.title, duration: 233,
  artist: { name: input.artist }, album: { title: 'Shape of You', cover_xl: 'https://cdn-images.dzcdn.net/images/cover/a.jpg' } };
const detail = { ...row, track_position: 1, disk_number: 1,
  album: { ...row.album, release_date: '2017-01-06' },
  contributors: [{ name: input.artist, role: 'Main' }, { name: 'Producer', role: 'Producer' }] };
const search = { json: { data: [null, { ...row, id: 4, title: 'Shape of You (Live)' }, row, row] } };
const result = run((url, opts) => {
  if (url.endsWith('/search')) {
    assert.strictEqual(opts.queries.q, 'Shape of You Ed Sheeran');
    return search;
  }
  assert(url.endsWith('/track/139470659'));
  return { json: detail };
});
assert.strictEqual(result.data.length, 2);
assert.deepStrictEqual(result.data[0], { id: '139470659', title: input.title, artists: [input.artist], durationMs: 233000,
  version: '', releases: [{ album: 'Shape of You', artworkUrl: row.album.cover_xl, date: '2017-01-06', trackNo: 1, discNo: 1 }] });
assert.deepStrictEqual(run({ json: { data: [] } }).data, []);
assert.strictEqual(run({ json: { data: [{}] } }).kind, 'invalidResponse');
assert.strictEqual(run({ json: { error: { code: 4 } } }).kind, 'rateLimited');
assert.strictEqual(run(url => url.endsWith('/search') ? search : { status: 503 }).data.length, 2);
assert.strictEqual(run(url => url.endsWith('/search') ? search : { json: { ...detail, id: 5 } }).data[0].releases[0].date, undefined);
console.log('ok deezer-info');
