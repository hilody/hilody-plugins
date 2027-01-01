'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const manifest = require('../../../src/metadata/jiosaavn-info/plugin.json');
assert.strictEqual(manifest.metadata.author, 'hilody');
assert.strictEqual(manifest.config, undefined);
assert.deepStrictEqual(manifest.script, { 'info.search': 'song.js' });
const input = {"title":"Tum Hi Ho","artist":"Arijit Singh"};
function run(reply, query = input) {
  const { result, calls } = runScript('metadata/jiosaavn-info', manifest.script['info.search'], query, (url, opts) => {
    if (!reply) throw new Error('offline');
    return typeof reply === 'function' ? reply(url, opts) : reply;
  });
  assert(calls.length >= 1 && calls.length <= 3);
  assert(calls.every(c => c.url.startsWith('https://') && ['www.jiosaavn.com'].includes(new URL(c.url).hostname)));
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
const row = { id: 'aRZbUYD7', type: 'song', title: 'Tum Hi Ho', year: '2013',
  image: 'https://c.saavncdn.com/430/Aashiqui-2-Hindi-2013-150x150.jpg',
  more_info: { album: 'Aashiqui 2', duration: '262', artistMap: {
    primary_artists: [{ name: 'Mithoon' }, { name: 'Arijit Singh' }],
    featured_artists: [{ name: 'Mithoon' }] } } };
const response = run((url, opts) => {
  assert.strictEqual(opts.queries.__call, 'search.getResults');
  assert.strictEqual(opts.queries.q, 'Tum Hi Ho Arijit Singh');
  return { json: { results: [null, row, row] } };
});
assert.deepStrictEqual(response.data, [{ id: row.id, title: row.title, artists: ['Mithoon', 'Arijit Singh'],
  durationMs: 262000, version: '', releases: [{ album: 'Aashiqui 2', date: '2013', artworkUrl: row.image.replace('150x150', '500x500') }] }]);
assert.deepStrictEqual(run({ json: { results: [] } }).data, []);
assert.strictEqual(run({ json: { results: [{}] } }).kind, 'invalidResponse');
const changed = run({ json: { results: [{ ...row, title: 'A &amp; B', image: 'https://external.org/img' }] } }).data[0];
assert.strictEqual(changed.title, 'A & B');
assert.strictEqual(changed.releases[0].artworkUrl, undefined);

console.log('ok jiosaavn-info');
