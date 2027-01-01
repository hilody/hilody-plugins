'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const { checkPage } = require('../../harness/validate_source_output');
const { validate } = require('../../../skills/hilody-plugin/scripts/run');
const { script, metadata } = require('../../../src/streaming/jellyfin/plugin.json');
assert.strictEqual(metadata.author, 'hilody');
assert.deepStrictEqual(Object.keys(script).sort(), ['music.album', 'music.artist', 'music.home', 'music.search', 'tab']);
const manifest = { kind: 'streaming', scripts: script };
const config = { server: 'https://library.example.org:8443/base/', accessToken: require('crypto').randomUUID() };
const artist = { Id: '6330eeddf969d120c0c4c054770f0ee0', Name: 'Joshua Boniface', Type: 'MusicArtist' };
const album = { Id: '9f4119bdf8257b3f75141745432d0171', Name: 'Thraximundar', Type: 'MusicAlbum',
  Artists: [artist.Name], ArtistItems: [artist], ProductionYear: 2013 };
const song = { Id: '84f8c616561f3d3d5c82ae6796be204b', Name: 'Thraximundar (He Who Paints The Earth Red)',
  Type: 'Audio', Artists: [artist.Name], ArtistItems: [artist], RunTimeTicks: 3254508839,
  Album: album.Name, AlbumId: album.Id, AlbumPrimaryImageTag: 'picture', Path: 'private', MediaSources: [{}] };
const rows = { Audio: song, MusicArtist: artist, MusicAlbum: album };
const page = (Items, TotalRecordCount = Items.length) => ({ json: { Items, TotalRecordCount } });
function serve(url, options) {
  if (url.endsWith('/Items')) return page([rows[options.queries.IncludeItemTypes]]);
  return { json: url.endsWith(artist.Id) ? artist : album };
}
function run(key, input, reply = serve, settings = config) {
  const { result, calls, storage } = runScript('streaming/jellyfin', script[key], input, reply, { config: settings });
  assert.deepStrictEqual(storage, {});
  assert(!JSON.stringify(result).includes(config.accessToken));
  for (const call of calls) {
    assert(call.url.startsWith(settings.server.replace(/\/+$/, '') + '/Items'));
    assert(!call.url.includes(config.accessToken));
    assert(call.options.headers.Authorization.includes(config.accessToken));
  }
  if (result.ok) {
    const out = { refused: [], dropped: [], notes: [] };
    validate(manifest, key, { manifest, input, host: manifest, out }, result.data, JSON.stringify(result.data));
    assert.deepStrictEqual([...out.refused, ...out.dropped], []);
    assert(!/"(?:url|stream|preview|Path|MediaSources)"\s*:/.test(JSON.stringify(result.data)));
    if (key === 'music.search' || key === 'tab') {
      const problems = [];
      checkPage(result.data, input.next, key, problems);
      assert.deepStrictEqual(problems, []);
    }
  }
  return { ...result, calls };
}

const home = run('music.home', {});
assert.strictEqual(home.calls.length, 0);
assert.strictEqual(home.data.length, 3);
for (const tab of home.data) {
  const r = run(tab.script, { input: tab.input });
  assert.strictEqual(r.data.items[0].kind, tab.input);
  assert.strictEqual(r.calls[0].options.queries.SortBy, tab.input === 'track' ? 'DateCreated' : 'SortName');
}
const query = { query: 'Thraximundar' };
const all = run('music.search', query);
assert.strictEqual(all.calls.length, 3);
assert.deepStrictEqual(all.data.filters.map(f => f.kind), ['track', 'album', 'artist']);
for (const f of all.data.filters) {
  const section = all.data.sections.find(s => s.title === f.title);
  assert.strictEqual(section.more, undefined);
  assert.strictEqual(section.items[0].kind, f.kind);
  const r = run('music.search', { ...query, filter: f.input });
  assert.deepStrictEqual(r.data.items, section.items);
  assert.strictEqual(r.calls.length, 1);
  assert.strictEqual(r.calls[0].options.queries.SearchTerm, query.query);
}
const track = all.data.sections[0].items[0];
assert.strictEqual(track.durationMs, 325451);
assert.strictEqual(track.artist, artist.Name);
assert.strictEqual(track.artists[0].id, artist.Id);
assert.deepStrictEqual(track.album, { title: album.Name, id: album.Id });
assert.strictEqual(track.albums, undefined);
const noAlbumId = run('tab', { input: 'track' }, () => page([{ ...song, AlbumId: null }]));
assert.deepStrictEqual(noAlbumId.data.items[0].album, { title: album.Name });
assert.strictEqual(track.artworkUrl, config.server + 'Items/' + album.Id + '/Images/Primary?maxWidth=600');
assert.deepStrictEqual(run('music.search', query, () => page([])).data.items, []);
for (const [kind, row, field] of [['artist', artist, 'ArtistIds'], ['album', album, 'ParentId']]) {
  const r = run(`music.${kind}`, { id: row.Id });
  assert.strictEqual(r.data.info.title, row.Name);
  assert.deepStrictEqual(r.data.tracks, [track]);
  assert.strictEqual(r.calls[1].options.queries[field], row.Id);
  const more = run(`music.${kind}`, { id: row.Id, next: '20' }, () => page([song], 21));
  assert.strictEqual(more.calls.length, 1);
  assert.strictEqual(more.calls[0].options.queries.StartIndex, 20);
  assert.strictEqual(more.data.next, null);
  assert.strictEqual(more.data.info, undefined);
  const wrong = run(`music.${kind}`, { id: row.Id }, () => ({ json: { ...row, Id: song.Id } }));
  assert.strictEqual(wrong.kind, 'invalidResponse');
  assert.strictEqual(wrong.calls.length, 1);
  const failed = run(`music.${kind}`, { id: row.Id }, url =>
    url.endsWith(row.Id) ? { json: row } : { status: 503 });
  assert.strictEqual(failed.calls.length, 2);
  assert.strictEqual(failed.kind, 'rateLimited');
  const invalidId = run(`music.${kind}`, { id: '../Users' });
  assert.strictEqual(invalidId.calls.length, 0);
  assert.strictEqual(invalidId.kind, 'unsupported');
}
const songs = { ...query, filter: 'track' };
const paged = run('music.search', songs, () => page([null, song, song], 8));
assert.strictEqual(paged.data.next, '3');
assert.deepStrictEqual(paged.data.items, [track]);
for (const [reply, kind] of [
  [{ status: 401 }, 'auth'], [{ status: 404 }, 'unavailable'], [{ status: 500 }, 'server'],
  [{ status: 403 }, 'unavailable'], [{ status: 503 }, 'rateLimited'],
  [{ status: 302 }, 'server'], [{ text: '<html>' }, 'invalidResponse'],
  [page([{}]), 'invalidResponse'], [{ json: {} }, 'invalidResponse']
]) assert.strictEqual(run('music.search', songs, () => reply).kind, kind);
assert.strictEqual(run('music.search', query, () => { throw new Error('offline'); }).kind, 'network');
const busy = run('music.search', query, () => ({ status: 429, headers: { 'retry-after': '17' } }));
assert.strictEqual(busy.kind, 'rateLimited');
assert.strictEqual(busy.retryAfterSec, 17);
const lan = { ...config, server: 'http://192.168.1.5:8096/base/' };
const local = run('music.search', songs, serve, lan);
assert.strictEqual(local.calls.length, 1);
assert.strictEqual(local.data.items[0].artworkUrl, lan.server + 'Items/' + album.Id + '/Images/Primary?maxWidth=600');
const named = run('music.search', songs, () => page([]), { ...config, server: 'http://nas.lan:8096' });
assert.strictEqual(named.calls[0].url, 'http://nas.lan:8096/Items');
// Only the host can decide whether a name resolves to a local address.
const publicHttp = require('../../../skills/hilody-plugin/scripts/run').run(
  require('path').resolve(__dirname, '../../../src/streaming/jellyfin'), 'music.search', songs,
  { config: { ...config, server: 'http://example.org' }, fake: [] });
assert.strictEqual(publicHttp.requests.length, 1);
assert.strictEqual(publicHttp.requests[0].blocked, true);
assert.strictEqual(publicHttp.error.kind, 'network');
for (const server of ['ftp://example.org', 'http://u@site.com', 'https://u@site.com', 'https://site.com/?x', 'https://site.com/#x']) {
  assert.strictEqual(run('music.search', query, serve, { ...config, server }).calls.length, 0);
}
for (const invalid of [
  run('music.search', { ...query, filter: '__proto__' }),
  run('tab', { input: 'track', next: 'bad' }),
]) {
  assert.strictEqual(invalid.calls.length, 0);
  assert.strictEqual(invalid.kind, 'unsupported');
}
assert.strictEqual(run('music.search', query, serve, {}).kind, 'auth');

// A failure in any one category must leave both other categories reachable.
for (const type of Object.keys(rows)) {
  const partial = run('music.search', query, (url, options) =>
    options.queries.IncludeItemTypes === type ? { status: 500 } : serve(url, options));
  assert.strictEqual(partial.calls.length, 3);
  assert.deepStrictEqual(partial.data.sections.map(s => s.items[0].id),
    [song, album, artist].filter(row => row.Type !== type).map(row => row.Id));
  assert(partial.calls.every(c => c.options.timeout > 0));
  assert(partial.calls.reduce((ms, c) => ms + c.options.timeout, 0) < 20000);
}
const none = run('music.search', query, (_, options) =>
  options.queries.IncludeItemTypes === 'MusicAlbum' ? { status: 500 } : page([]));
assert.strictEqual(none.kind, 'server');
for (const [status, kind] of [[401, 'auth'], [429, 'rateLimited']]) {
  const stop = run('music.search', query, () => ({ status }));
  assert.strictEqual(stop.calls.length, 1);
  assert.strictEqual(stop.kind, kind);
  const afterSong = run('music.search', query, (url, options) =>
    options.queries.IncludeItemTypes === 'Audio' ? serve(url, options) : { status });
  assert.strictEqual(afterSong.calls.length, 2);
  assert.deepStrictEqual(afterSong.data.sections.map(s => s.items), [[track]]);
  const afterError = run('music.search', query, (_, options) =>
    ({ status: options.queries.IncludeItemTypes === 'Audio' ? 500 : status }));
  assert.strictEqual(afterError.calls.length, 2);
  assert.strictEqual(afterError.kind, kind);
}

// An entire page of home recordings can lack artist tags.
const untagged = Array.from({ length: 20 }, (_, i) => ({
  Id: i.toString(16).padStart(32, '0'), Type: 'Audio', Name: 'Recording ' + i
}));
const recordings = run('tab', { input: 'track' }, () => page(untagged, 21));
assert.strictEqual(recordings.data.next, '20');
assert.deepStrictEqual(recordings.data.items, untagged.map(row => ({
  id: row.Id, title: row.Name, kind: 'track'
})));
const mixed = run('music.search', songs, () => page([song, untagged[0], {}]));
assert.deepStrictEqual(mixed.data.items, [track, recordings.data.items[0]]);
const uncredited = { Id: album.Id, Type: album.Type, Name: album.Name };
assert.deepStrictEqual(run('tab', { input: 'album' }, () => page([uncredited])).data.items,
  [{ id: album.Id, title: album.Name, kind: 'album' }]);

console.log('ok Jellyfin');
