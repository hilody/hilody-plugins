'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const { validate } = require('../../../skills/hilody-plugin/scripts/run');
const { checkPage } = require('../../harness/validate_source_output');
const { script, metadata } = require('../../../src/streaming/deezer/plugin.json');
const manifest = { kind: metadata.type, scripts: script };
assert.strictEqual(metadata.type, 'streaming');
assert(!('stream' in script));
for (const file of ['plugins.json', 'plugins-streaming.json']) {
  const entries = require('../../../' + file).data.filter(e => e.slug === 'deezer');
  assert.strictEqual(entries.length, 1);
  assert.deepStrictEqual(entries[0].features, ['browse-only']);
}

function run(key, input, answer) {
  const { result, calls } = runScript('streaming/deezer', script[key], input, answer, { globals: { sleep: () => {} } });
  assert(calls.length <= 10);
  for (const { url } of calls) {
    assert(url.startsWith('https://') && metadata.hosts.includes(new URL(url).hostname));
  }
  if (result.ok) {
    const out = { refused: [], dropped: [], notes: [] };
    validate(manifest, key, { manifest, input, host: manifest, out }, result.data, JSON.stringify(result.data));
    assert.deepStrictEqual([...out.refused, ...out.dropped], []);
    assert(!/"(?:url|preview|stream|streamUrl|track_token|audioUrl)"\s*:/i.test(JSON.stringify(result.data)));
    if (key === 'search' || key === 'tab') {
      const problems = [];
      checkPage(result.data, input.next, key, problems);
      assert.deepStrictEqual(problems, []);
    }
  }
  return { ...result, calls };
}
const query = { query: 'example' };
const home = run('home', {});
assert.strictEqual(home.calls.length, 0);
assert(home.data.length >= 3);
for (const [answer, kind] of [
  [() => { throw new Error('offline'); }, 'network'],
  [() => ({ status: 403 }), 'unavailable'],
  [() => ({ status: 500 }), 'server'],
  [() => ({ status: 429 }), 'rateLimited'],
  [() => ({ text: '<html>blocked</html>' }), 'invalidResponse']
]) assert.strictEqual(run('search', query, answer).kind, kind);
assert.strictEqual(run('album', { id: '../bad' }).kind, 'unsupported');
assert.strictEqual(run('tab', { input: 'constructor' }).kind, 'unsupported');
assert.strictEqual(run('search', { ...query, filter: '__proto__' }).kind, 'unsupported');

const artist = { type: 'artist', id: 384236, name: 'Ed Sheeran' };
const album = { type: 'album', id: 14996073, title: 'Shape of You', artist, release_date: '2017-01-06',
  cover_big: 'https://cdn-images.dzcdn.net/images/cover/a.jpg' };
const playlist = { type: 'playlist', id: 10292968542, title: 'Ed Sheeran' };
const track = { type: 'track', id: 139470659, title: 'Shape of You', artist, album, duration: 233, preview: 'omit' };
const rows = { track, album, artist, playlist };
const empty = () => ({ json: { data: [], total: 0 } });
function serve(url) {
  const parts = new URL(url).pathname.split('/').slice(1);
  if (parts[0] === 'search' || parts[0] === 'chart') {
    const kind = parts[0] === 'search' ? parts[1] || 'track' : parts[2].slice(0, -1);
    return { json: { data: [rows[kind], rows[kind], {}], total: 25, next: 'https://example.org/path' } };
  }
  if (parts.length === 2) return { json: rows[parts[0]] };
  return { json: { data: [{ ...track, album: undefined }], total: 1 } };
}

const all = run('search', query, serve);
assert.deepStrictEqual(all.data.filters.map(f => f.kind), ['track', 'album', 'artist', 'playlist']);
for (const f of all.data.filters) {
  const section = all.data.sections.find(s => s.more.filter === f.input);
  assert(section.items.length && section.items.every(c => c.kind === f.kind));
  const page = run('search', { ...query, filter: f.input }, serve);
  assert.deepStrictEqual(page.data.items, section.items);
}
assert.deepStrictEqual(run('search', query, empty).data.items, []);
for (const t of home.data) assert(run(t.script, { input: t.input }, serve).data.items.length);

assert.strictEqual(all.calls.length, 4);
assert.strictEqual(all.data.sections[0].items[0].durationMs, 233000);
for (const row of [album, artist, playlist]) {
  const details = run(row.type, { id: String(row.id) }, serve).data;
  assert.strictEqual(details.info.title, row.title || row.name);
  assert.strictEqual(details.tracks[0].id, String(track.id));
  if (row === album) {
    assert.strictEqual(details.tracks[0].album, album.title);
    assert.strictEqual(details.info.year, 2017);
  }
}
const more = run('search', { ...query, filter: 'track', next: '3' }, serve);
assert.strictEqual(more.calls.length, 1);
assert.strictEqual(more.calls[0].options.queries.index, 3);
assert.strictEqual(more.data.items.length, 1);
assert.strictEqual(more.data.next, '6');
assert.strictEqual(run('search', query, () => ({ json: { error: { code: 4 } } })).kind, 'rateLimited');
assert.strictEqual(run('search', query, () => ({ json: { data: [{}] } })).kind, 'invalidResponse');
console.log('ok Deezer browse-only');
