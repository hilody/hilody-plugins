// Offline tests for src/metadata/itunes: `node tools/checks/metadata/check_itunes.js`.
// Fixtures are real answers cut down to a few lines.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..', '..');
const DIR = path.join(ROOT, 'src', 'metadata', 'itunes');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const code = fs.readFileSync(path.join(DIR, 'src', 'song.js'), 'utf8');
const fixture = (name) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'itunes', `${name}.json`), 'utf8'));

const Response = {
  success: (data) => ({ data }),
  error: (message, options) => ({ error: String(message), ...options }),
};
const ok = (body, status = 200, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  header: (name) => headers[name.toLowerCase()] ?? null,
  json: () => (typeof body === 'string' ? JSON.parse(body) : structuredClone(body)),
});

let passed = 0;
function test(name, fn) {
  try {
    // A promise here would be a test whose failure nobody sees.
    assert.ok(typeof fn()?.then !== 'function', 'tests must be synchronous');
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

test('manifest', () => {
  assert.strictEqual(manifest.metadata.type, 'metadata');
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.version, 2);
  assert.deepStrictEqual(manifest.metadata.hosts,
    ['itunes.apple.com', 'is1-ssl.mzstatic.com', 'is2-ssl.mzstatic.com', 'is3-ssl.mzstatic.com',
     'is4-ssl.mzstatic.com', 'is5-ssl.mzstatic.com', 'music.apple.com']);
  assert.deepStrictEqual(manifest.script, { song: 'song.js' });
  assert.strictEqual(manifest.config, undefined);
});

// Each search answer is used once, in order, and `albums` answers the one
// lookup; a thrown Error stands for a failed fetch.
function run(input, answers, albums = ok({ results: [] }), clock = Date) {
  const calls = [];
  const lookups = [];
  const timeouts = [];
  const fetch = (url, options) => {
    const lookup = url.endsWith('/lookup');
    (lookup ? lookups : calls).push({ url, ...options.queries });
    if (lookup) timeouts.push(options.timeout);
    assert.ok(lookups.length <= 1, 'one lookup only');
    const answer = lookup ? albums : answers[calls.length - 1];
    assert.ok(answer, 'one request too many');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const execute = new Function('Response', 'fetch', 'Date', `${code}\nreturn execute;`)(Response, fetch, clock);
  return { result: execute(input), calls, lookups, timeouts };
}
const results = (...rows) => ok({ results: rows });
const line = (id, extra) => ({ kind: 'song', trackId: id, trackName: 'Song', artistName: 'Band',
  collectionName: `Album ${id}`, trackTimeMillis: 200000, ...extra });
const asked = { title: 'Song', artist: 'Band' };
const songs = (...rows) => run(asked, [results(...rows)]).result.data;

test('one request, its parameters', () => {
  const { calls } = run(asked, [results(line(1))]);
  assert.deepStrictEqual(calls, [{ url: 'https://itunes.apple.com/search', term: 'Song Band',
    country: 'vn', media: 'music', entity: 'song', limit: 50 }]);
  assert.strictEqual(run({ title: 'Song', artist: '' }, [results(line(1))]).calls[0].term, 'Song');
});

test('storefront by script, and the one second try', () => {
  const stores = (title, artist) =>
    run({ title, artist }, [results(), results()]).calls.map((c) => c.country);
  assert.deepStrictEqual(stores('花束を君に', '宇多田ヒカル'), ['jp', 'us']);
  assert.deepStrictEqual(run({ title: '봄날', artist: '방탄소년단' }, [results()]).calls.map((c) => c.country), ['us']);
  assert.deepStrictEqual(stores('晴天', '周杰伦'), ['tw', 'jp']);
  assert.deepStrictEqual(stores('Hello', 'Adele'), ['vn', 'us']);
  assert.deepStrictEqual(run(asked, [results(), results()]).result, { data: [] });
  assert.strictEqual(run(asked, [results(), results(line(1))]).result.data.length, 1);
});

test('real lines of one song in several albums merge into one candidate', () => {
  const albums = ok({ results: [{ wrapperType: 'collection', collectionId: fixture('taylor').results
    .find((r) => r.collectionName === 'Fearless').collectionId, releaseDate: '2008-11-11T08:00:00Z' }] });
  const list = run({ title: 'You Belong With Me', artist: 'Taylor Swift' }, [ok(fixture('taylor'))], albums).result.data;
  const song = list[0];
  assert.strictEqual(song.title, 'You Belong With Me');
  assert.deepStrictEqual(song.artists, ['Taylor Swift']);
  assert.strictEqual(song.version, '');
  assert.strictEqual(song.releases.length, 4);
  // The Various Artists album goes last and says so.
  assert.strictEqual(song.releases[3].compilation, true);
  assert.deepStrictEqual(song.releases[3].albumArtists, ['Various Artists']);
  assert.ok(song.releases.slice(0, 3).every((r) => !r.compilation));
  assert.deepStrictEqual(song.releases.find((r) => r.album === 'Fearless'), {
    album: 'Fearless', albumArtists: ['Taylor Swift'], date: '2008-11-11',
    trackNo: 6, trackTotal: 13, discNo: 1, discTotal: 1,
  });
  // Other titles stay apart.
  assert.ok(list.some((c) => c.title === 'You Belong With Me (Radio Mix)'));
});

test('two seconds apart, another note or another artist stay apart', () => {
  assert.strictEqual(songs(line(1), line(2, { trackTimeMillis: 202000 })).length, 1);
  assert.strictEqual(songs(line(1), line(2, { trackTimeMillis: 202001 })).length, 2);
  assert.strictEqual(songs(line(1), line(2, { artistName: 'Other' })).length, 2);
  const list = songs(line(1, { collectionName: 'Album (Karaoke Version)' }), line(2));
  assert.deepStrictEqual(list.map((c) => c.version), ['', 'karaoke']);
});

test('notes for other takes', () => {
  const version = (trackName, collectionName = 'A') => songs(line(1, { trackName, collectionName }))[0].version;
  assert.strictEqual(version('Song (Live Version)'), 'live');
  assert.strictEqual(version('Song - Live'), 'live');
  assert.strictEqual(version('Song', "BLACKPINK 2021 'THE SHOW' LIVE"), 'live');
  assert.strictEqual(version('Song', 'Live at Wembley'), 'live');
  assert.strictEqual(version('Song (Instrumental)'), 'instrumental');
  assert.strictEqual(version('Song (カラオケ)'), 'karaoke');
  assert.strictEqual(version('Song', 'Fearless (Karaoke Version)'), 'karaoke');
  assert.strictEqual(version('Live and Let Die'), '');
  assert.strictEqual(version('Alive (Alive Mix)', 'Alive'), '');
  assert.strictEqual(version('Cover Me'), '');
});

test('the single suffix stays, a joined artist is not split', () => {
  const [song] = songs(line(1, { artistName: 'Simon & Garfunkel', collectionName: 'Song - Single' }));
  assert.strictEqual(song.releases[0].album, 'Song - Single');
  assert.deepStrictEqual(song.artists, ['Simon & Garfunkel']);
});

const album = (collectionId, releaseDate) => ({ wrapperType: 'collection', collectionId, releaseDate });
const dated = (albums, ...rows) => run(asked, [results(...rows)], albums);

test('album dates come from one lookup in the storefront that answered', () => {
  const rows = [line(1, { collectionId: 11 }), line(2, { collectionId: 11 }), line(3, { collectionId: 12 })];
  const found = run(asked, [results(), results(...rows)], ok({ results: [album(11, '2014-10-27T07:00:00Z')] }));
  assert.deepStrictEqual(found.lookups, [{ url: 'https://itunes.apple.com/lookup', id: '11,12', country: 'us' }]);
  assert.deepStrictEqual(found.result.data[0].releases,
    [{ album: 'Album 1', albumArtists: ['Band'], date: '2014-10-27' }, { album: 'Album 2', albumArtists: ['Band'], date: '2014-10-27' },
      { album: 'Album 3', albumArtists: ['Band'] }]);
  assert.strictEqual(run(asked, [results(line(1))]).lookups.length, 0);
});

test('a song date is never an album date; January 1 is a year; filler dates', () => {
  const date = (releaseDate) =>
    dated(ok({ results: [album(5, releaseDate)] }), line(1, { collectionId: 5, releaseDate: '2014-08-18' }))
      .result.data[0].releases[0].date;
  assert.strictEqual(date('2014-01-01T08:00:00Z'), '2014');
  assert.strictEqual(date('2014-01-02T08:00:00Z'), '2014-01-02');
  for (const bad of ['1905-06-28T12:00:00Z', '1899-05-05T00:00:00Z', 'soon', undefined]) {
    assert.strictEqual(date(bad), undefined, String(bad));
  }
});

test('a failed lookup costs the dates only', () => {
  for (const answer of [ok('', 429), ok({ results: [album(5, '2014-10-27')] }, 500), ok('<html>'), ok({}), new Error('NetworkError')]) {
    const [song] = dated(answer, line(1, { collectionId: 5 })).result.data;
    assert.deepStrictEqual(song.releases, [{ album: 'Album 1', albumArtists: ['Band'] }]);
  }
});

test('the lookup has its own time limit and is skipped after a slow search', () => {
  const after = (ms) => {
    let now = 0;
    const clock = { now: () => now };
    const search = { ...results(line(1, { collectionId: 5 })), json: () => {
      now = ms;
      return { results: [line(1, { collectionId: 5 })] };
    } };
    return run(asked, [search], ok({ results: [album(5, '2014-10-27')] }), clock);
  };
  assert.deepStrictEqual(after(18000).timeouts, [8000]);
  const slow = after(18001);
  assert.strictEqual(slow.lookups.length, 0);
  assert.deepStrictEqual(slow.result.data[0].releases, [{ album: 'Album 1', albumArtists: ['Band'] }]);
});

test('only an album line of the lookup dates an album', () => {
  const [song] = dated(ok({ results: [{ wrapperType: 'track', collectionId: 5, releaseDate: '2014-10-27' }] }),
    line(1, { collectionId: 5 })).result.data;
  assert.strictEqual(song.releases[0].date, undefined);
});

test('at most 100 ids, and dates do not push the answer over the limit', () => {
  const rows = Array.from({ length: 600 }, (_, i) =>
    line(i + 1, { trackName: `Song ${i % 10}`, collectionId: i + 1, collectionName: `${'é'.repeat(226)} ${i}` }));
  const albums = ok({ results: rows.map((r) => album(r.collectionId, '2014-10-27')) });
  const found = dated(albums, ...rows);
  assert.strictEqual(found.lookups[0].id.split(',').length, 100);
  assert.ok(Buffer.byteLength(JSON.stringify(found.result.data)) <= 250 * 1024);
  assert.ok(!JSON.stringify(found.result.data).includes('albumId'));
});

test('various artists in other languages, one line per release, compilations last, 50 at most', () => {
  for (const name of ['ヴァリアス・アーティスト', '여러 아티스트', '群星', '華語群星', '华语群星', '華語羣星', 'Nhiều Nghệ Sĩ']) {
    assert.strictEqual(songs(line(1, { collectionArtistName: name }))[0].releases[0].compilation, true, name);
  }
  const [song] = songs(line(1, { collectionName: 'Hits', collectionArtistName: 'Various Artists' }),
    line(2, { collectionName: 'A' }), line(3, { collectionName: 'A' }));
  assert.deepStrictEqual(song.releases.map((r) => r.album), ['A', 'Hits']);
  assert.strictEqual(songs(...Array.from({ length: 60 }, (_, i) => line(i + 1)))[0].releases.length, 50);
});

test('merging: the nearest length wins; a missing length stays apart', () => {
  const list = songs(line(1), line(2, { trackTimeMillis: 203000 }), line(3, { trackTimeMillis: 201600 }));
  assert.deepStrictEqual(list.map((c) => c.releases.length), [1, 2]);
  assert.strictEqual(songs(line(1), line(2, { trackTimeMillis: undefined })).length, 2);
  assert.strictEqual(songs(line(1, { trackTimeMillis: undefined }), line(2, { trackTimeMillis: undefined })).length, 1);
});

test('missing fields and videos', () => {
  const [bare] = songs({ trackId: 1, trackName: 'Song', artistName: 'Band' });
  assert.deepStrictEqual(bare.releases, []);
  assert.ok(!('durationMs' in bare));
  assert.deepStrictEqual(run(asked, [results(line(1, { kind: 'music-video' })), results()]).result, { data: [] });
});

test('order: matching first, noted takes after plain ones, 10 at most', () => {
  const list = songs(line(1, { trackName: 'Another' }), line(2, { trackName: 'Song', artistName: 'Band (Live)' }),
    line(3, { collectionName: 'Live at X' }), line(4),
    ...Array.from({ length: 10 }, (_, i) => line(10 + i, { trackName: `Other ${i}` })));
  assert.deepStrictEqual(list.slice(0, 2).map((c) => c.id), ['4', '3']);
  assert.strictEqual(list.length, 10);
});

test('the answer stays under the size the app accepts', () => {
  const rows = Array.from({ length: 600 }, (_, i) =>
    line(i + 1, { trackName: `Song ${i % 10}`, collectionName: `${'é'.repeat(400)} ${i}` }));
  const list = songs(...rows);
  const bytes = Buffer.byteLength(JSON.stringify(list));
  assert.ok(bytes <= 250 * 1024 && bytes > 240 * 1024, String(bytes));
});

test('broken lines lose only themselves; all broken is an error', () => {
  assert.strictEqual(songs(null, { trackId: 'x' }, line(2)).length, 1);
  assert.strictEqual(run(asked, [results(null, {})]).result.kind, 'invalidResponse');
});

test('errors', () => {
  for (const status of [403, 429, 503]) {
    const { result, calls } = run(asked, [ok('', status, { 'retry-after': '30' })]);
    assert.deepStrictEqual([result.kind, result.retryAfterSec, calls.length], ['rateLimited', 30, 1]);
  }
  assert.strictEqual(run(asked, [ok('', 403)]).result.retryAfterSec, 60);
  const kind = (...answers) => run(asked, answers).result.kind;
  assert.strictEqual(kind(ok('', 500)), 'server');
  assert.strictEqual(kind(ok({ results: [] }, 400)), 'invalidResponse');
  assert.strictEqual(kind(ok('<html>')), 'invalidResponse');
  assert.strictEqual(kind(ok({})), 'invalidResponse');
  // A failure of the second request is never "not found".
  assert.strictEqual(kind(results(), ok('', 429)), 'rateLimited');
  assert.throws(() => run(asked, [new Error('NetworkError')]), /NetworkError/);
});

console.log(`check_itunes: ${passed} tests passed`);
