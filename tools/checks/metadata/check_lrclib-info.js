'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const manifest = require('../../../src/metadata/lrclib-info/plugin.json');
assert.strictEqual(manifest.metadata.type, 'metadata');
assert.strictEqual(manifest.config, undefined);
assert.deepStrictEqual(manifest.metadata.hosts, ['lrclib.net']);
const query = { title: 'Nàng Thơ', artist: 'Hoàng Dũng' };
const row = { id: 3851835, trackName: 'Nàng Thơ', artistName: 'Hoàng Dũng', albumName: 'Nàng Thơ - Single', duration: 254 };
function run(reply, input = query) {
  const { result, calls } = runScript('metadata/lrclib-info', 'song.js', input, () => {
    if (!reply) throw new Error('offline');
    return reply;
  });
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://lrclib.net/api/v2/search');
  assert.match(calls[0].options.headers['User-Agent'], /^Hilody-LRCLIB-Info/);
  assert.strictEqual(calls[0].options.queries.track_name, input.title.normalize('NFC'));
  assert.strictEqual(calls[0].options.queries.artist_name, input.artist || undefined);
  return result;
}
const rows = [null, {}, { ...row, id: 1, trackName: 'Nàng Thơ (Live)' }, row, row];
assert.deepStrictEqual(run({ json: rows }).data, [
  { id: '3851835', title: query.title, artists: [query.artist], durationMs: 254000, version: '', releases: [{ album: row.albumName }] },
  { id: '1', title: 'Nàng Thơ (Live)', artists: [query.artist], durationMs: 254000, version: 'live', releases: [{ album: row.albumName }] }
]);
const extra = run({ json: [{ ...row, duration: 86400, albumName: null }] }, { title: query.title.normalize('NFD'), artist: '' });
assert.deepStrictEqual(extra.data[0].releases, []);
assert.strictEqual(extra.data[0].durationMs, undefined);
assert.strictEqual(run({ json: Array.from({ length: 20 }, (_, i) => ({ ...row, id: i + 1 })) }).data.length, 10);
assert.deepStrictEqual(run({ json: [] }), { ok: true, data: [] });
for (const reply of [{ text: '<html>' }, { json: {} }, { json: [{ ...row, artistName: null }] }]) {
  assert.strictEqual(run(reply).kind, 'invalidResponse');
}
assert.strictEqual(run(null).kind, 'network');
assert.strictEqual(run({ status: 500 }).kind, 'server');
const busy = run({ status: 429, headers: { 'retry-after': '45' } });
assert.strictEqual(busy.kind, 'rateLimited');
assert.strictEqual(busy.retryAfterSec, 45);
console.log('ok LRCLIB Info');
