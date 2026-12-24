// Offline tests for src/metadata/musicbrainz: `node tools/checks/metadata/check_musicbrainz.js`.
// Fixtures are real MusicBrainz answers cut down to a few recordings.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..', '..');
const DIR = path.join(ROOT, 'src', 'metadata', 'musicbrainz');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const code = fs.readFileSync(path.join(DIR, 'src', 'song.js'), 'utf8');
const fixture = (name) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'musicbrainz', `${name}.json`), 'utf8'));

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
const busy = (headers) => ok('busy', 503, headers);

// Each answer is used once, in order; a thrown Error stands for a failed fetch.
// `seconds` is how long each request takes on the fake clock.
function run(input, answers, seconds = 0, json = JSON) {
  const calls = [];
  const waits = [];
  let now = 0;
  const fetch = (url, options) => {
    calls.push({ url, options });
    now += seconds * 1000;
    const answer = answers[calls.length - 1];
    assert.ok(answer, 'one request too many');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const sleep = (ms) => { waits.push(ms); now += ms; };
  const execute = new Function('Response', 'fetch', 'sleep', 'Date', 'JSON', `${code}\nreturn execute;`)(
    Response, fetch, sleep, { now: () => now }, json);
  return { result: execute(input), calls, waits };
}

const songs = (body, input) => run(input, [ok(body)]).result.data;
const credit = (name) => [{ name, artist: { id: name, name } }];
const recording = (id, extra) => ({ id, title: 'Song', 'artist-credit': credit('Band'), ...extra });
const release = (title, extra) => ({ title, status: 'Official', ...extra });
const asked = { title: 'Song', artist: 'Band' };
const none = () => ok({ recordings: [] });
const queries = (calls) => calls.map((c) => c.options.queries.query);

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
  assert.strictEqual(manifest.metadata.version, 1);
  assert.deepStrictEqual(manifest.metadata.hosts,
    ['musicbrainz.org', 'coverartarchive.org']);
  assert.deepStrictEqual(manifest.script, { song: 'song.js' });
  assert.strictEqual(manifest.config, undefined);
});

test('one request, escaped, without a User-Agent', () => {
  const { calls } = run({ title: 'The "Big" \\ One', artist: 'AC\\DC' }, [ok({ recordings: [recording('a', {})] })]);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://musicbrainz.org/ws/2/recording');
  assert.deepStrictEqual(calls[0].options, {
    queries: { query: 'recording:"The \\"Big\\" \\\\ One" AND artist:"AC\\\\DC" AND NOT comment:live', fmt: 'json', limit: 25 },
  });
});

test('no artist, no artist clause', () => {
  const { calls } = run({ title: 'Song', artist: '' }, [none(), none()]);
  assert.deepStrictEqual(queries(calls), ['recording:"Song" AND NOT comment:live', 'recording:"Song"']);
});

test('live takes are left out unless the title says "live"', () => {
  const clause = (title) =>
    run({ title, artist: '' }, [ok({ recordings: [recording('a', {})] })]).calls[0]
      .options.queries.query.endsWith(' AND NOT comment:live');
  for (const title of ['Live and Let Die', 'Song (LIVE)', 'song - Live']) assert.ok(!clause(title), title);
  for (const title of ["It's Alive!", 'Deliver', 'Lives', 'Olivélive']) assert.ok(clause(title), title);
  // With "live" in the title an empty answer is final.
  assert.strictEqual(run({ title: 'Live', artist: '' }, [none()]).calls.length, 1);
});

test('nothing without a live note: asked once more, over a second later', () => {
  const only = recording('a', { disambiguation: 'live' });
  const { result, calls, waits } = run(asked, [none(), ok({ recordings: [only] })]);
  assert.deepStrictEqual(result.data.map((c) => c.id), ['a']);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(queries(calls)[1], 'recording:"Song" AND artist:"Band"');
  assert.ok(waits.length === 1 && waits[0] > 1000);
});

test('a failure of the second query is never "not found"', () => {
  assert.strictEqual(run(asked, [none(), ok({}, 500)]).result.kind, 'server');
  assert.strictEqual(run(asked, [none(), ok('<html>')]).result.kind, 'invalidResponse');
  assert.throws(() => run(asked, [none(), new Error('NetworkError')]), /NetworkError/);
  // No room left for a second request.
  const slow = run(asked, [none()], 24);
  assert.strictEqual(slow.result.kind, 'server');
  assert.deepStrictEqual(slow.waits, []);
});

test('both queries share the 503 limit and the 30 seconds', () => {
  const limit = run(asked, [busy(), busy(), none(), busy(), busy()]);
  assert.strictEqual(limit.result.kind, 'rateLimited');
  assert.deepStrictEqual(limit.waits, [3000, 4000, 1100, 6000]);
  const time = run(asked, [none(), busy()], 12);
  assert.strictEqual(time.result.kind, 'rateLimited');
  assert.deepStrictEqual(time.waits, [1100]);
});

test('Vietnamese song with its album', () => {
  const list = songs(fixture('vietnamese'), { title: 'Muộn Màng Là Từ Lúc', artist: 'Mỹ Tâm' });
  const song = list.find((c) => c.id.startsWith('a09e947f'));
  assert.strictEqual(song.title, 'Muộn màng là từ lúc');
  assert.deepStrictEqual(song.artists, ['Mỹ Tâm']);
  assert.strictEqual(song.durationMs, 237080);
  assert.strictEqual(song.version, '');
  assert.deepStrictEqual(song.releases[0], {
    album: 'Tâm 9', albumArtists: ['Mỹ Tâm'], date: '2017-11-09',
    trackNo: 8, trackTotal: 13, discNo: 1, discTotal: 1,
    artworkUrl: 'https://coverartarchive.org/release-group/82df1000-0d64-4e43-99d4-e450fe371291/front-250',
  });
  // The two 2017-11-09 editions are one line; the later one stays.
  assert.deepStrictEqual(song.releases.map((r) => r.date), ['2017-11-09', '2017-12-03']);
});

test('more than 50 releases', () => {
  const body = fixture('many-releases');
  const source = body.recordings.find((r) => r.id.startsWith('028efe7f'));
  assert.ok(source.releases.length > 50);
  assert.strictEqual(source.releases[0]['release-group']['secondary-types'][0], 'Compilation');
  const song = songs(body, { title: 'Someone Like You', artist: 'Adele' }).find((c) => c.id === source.id);
  assert.strictEqual(song.releases.length, 50);
  // A compilation was first in the answer; an official album leads now.
  assert.strictEqual(song.releases[0].compilation, undefined);
  assert.ok(song.releases.some((r) => r.compilation === true));
  // Each album has a line before any album has a second.
  const keys = song.releases.map((r) => JSON.stringify([r.album, r.albumArtists]));
  const firstRepeat = keys.findIndex((k, i) => keys.indexOf(k) < i);
  assert.ok(firstRepeat > 0);
  assert.strictEqual(new Set(keys).size, firstRepeat);
});

test('track number from the offset, not from a number like "A1"', () => {
  const body = fixture('many-releases');
  const source = body.recordings.find((r) => r.id.startsWith('028efe7f'));
  const vinyl = source.releases.find((r) => !/^\d+$/.test(r.media[0].track[0].number));
  const [song] = songs({ recordings: [{ ...source, releases: [vinyl] }] }, asked);
  assert.strictEqual(song.releases[0].trackNo, vinyl.media[0]['track-offset'] + 1);
  assert.strictEqual(song.releases[0].trackTotal, vinyl.media[0]['track-count']);
});

test('same album name on two discs stays two lines', () => {
  const [song] = songs(fixture('two-discs'), { title: '花束を君に', artist: '宇多田ヒカル' });
  assert.deepStrictEqual(
    song.releases.map((r) => [r.discNo, r.discTotal, r.trackNo, r.trackTotal]).sort(),
    [[1, 1, 18, 24], [3, 4, 3, 9]]);
  assert.strictEqual(song.releases[0].album, song.releases[1].album);
});

test('videos are left out', () => {
  const body = fixture('video');
  assert.strictEqual(body.recordings[0].video, true);
  const list = songs(body, { title: '花束を君に', artist: '宇多田ヒカル' });
  assert.deepStrictEqual(list.map((c) => c.id), [body.recordings[1].id]);
  assert.deepStrictEqual(run(asked, [ok({ recordings: [body.recordings[0]] }), none()]).result, { data: [] });
});

test('a release without artist-credit or date leaves those fields out', () => {
  const body = fixture('vietnamese');
  const bare = body.recordings[0].releases[0];
  delete bare['artist-credit'];
  delete bare.date;
  const [song] = songs({ recordings: [body.recordings[0]] }, asked);
  assert.ok(!('albumArtists' in song.releases[0]));
  assert.ok(!('date' in song.releases[0]));
});

test('release order and compilation', () => {
  const group = (type) => ({ 'release-group': { 'secondary-types': [type] } });
  const [song] = songs({ recordings: [recording('a', { releases: [
    release('Bootleg', { status: 'Bootleg', date: '1990' }),
    release('Live', { date: '1991', ...group('Live') }),
    release('Various', { date: '1992', 'artist-credit': credit('Various Artists') }),
    release('Undated'),
    release('Late', { date: '2001' }),
    release('Early', { date: '2000' }),
  ] })] }, asked);
  assert.deepStrictEqual(song.releases.map((r) => r.album), ['Early', 'Late', 'Undated', 'Live', 'Various', 'Bootleg']);
  assert.deepStrictEqual(song.releases.filter((r) => r.compilation).map((r) => r.album), ['Various']);
});

test('candidate order and the limit of 10', () => {
  const official = { releases: [release('Album')] };
  const list = songs({ recordings: [
    recording('other', { title: 'Another', ...official }),
    recording('live', { disambiguation: 'live', ...official }),
    recording('bare', {}),
    recording('best', official),
    recording('accent', { title: 'Sóng', ...official }),
    ...Array.from({ length: 8 }, (_, i) => recording(`x${i}`, { title: 'Another' })),
  ] }, asked);
  assert.deepStrictEqual(list.map((c) => c.id),
    ['best', 'bare', 'live', 'other', 'accent', 'x0', 'x1', 'x2', 'x3', 'x4']);
  assert.strictEqual(list[2].version, 'live');
});

test('a joined or single artist name matches', () => {
  const duet = recording('duet', { 'artist-credit': [
    { name: 'A', joinphrase: ' & ' }, { name: 'B' },
  ] });
  for (const artist of ['A & B', 'B']) {
    const list = songs({ recordings: [recording('other', {}), duet] }, { title: 'song!', artist });
    assert.strictEqual(list[0].id, 'duet', artist);
  }
});

test('the answer stays under the size the app accepts', () => {
  const releases = Array.from({ length: 50 }, (_, i) => release(`${'é'.repeat(400)} ${i}`));
  const list = songs({ recordings: Array.from({ length: 10 }, (_, i) => recording(`r${i}`, { releases })) }, asked);
  assert.strictEqual(list.length, 10);
  const bytes = Buffer.byteLength(JSON.stringify(list));
  assert.ok(bytes <= 250 * 1024 && bytes > 240 * 1024, String(bytes));
});

test('cutting to size counts the whole answer once', () => {
  let counted = 0;
  const json = { parse: JSON.parse, stringify: (v) => { const s = JSON.stringify(v); counted += s.length; return s; } };
  const releases = Array.from({ length: 50 }, (_, i) => release(`${'é'.repeat(400)} ${i}`));
  const body = { recordings: Array.from({ length: 10 }, (_, i) => recording(`r${i}`, { releases })) };
  const out = run(asked, [ok(body)], 0, json).result.data;
  assert.ok(out.some((c) => c.releases.length < 50));
  assert.ok(counted < 4 * 500 * 450, String(counted));
});

test('broken data loses only that recording or field', () => {
  const good = recording('good', {});
  for (const extra of [{ 'artist-credit': [null] }, { 'artist-credit': 'Band' },
    { 'artist-credit': [{ name: { toString: 1 } }] }]) {
    const list = songs({ recordings: [recording('bad', extra), good] }, asked);
    assert.deepStrictEqual(list.map((c) => c.id), ['good'], JSON.stringify(extra));
  }
  for (const releases of [{}, 'x', [null]]) {
    const [song] = songs({ recordings: [recording('a', { releases })] }, asked);
    assert.deepStrictEqual(song.releases, []);
  }
  const [song] = songs({ recordings: [recording('a', { releases: [
    release('Album', { 'artist-credit': [null], 'release-group': { 'secondary-types': 5 } }),
  ] })] }, asked);
  assert.deepStrictEqual(song.releases, [{ album: 'Album' }]);
});

test('a null recording is bad data, not "not found"', () => {
  assert.strictEqual(run(asked, [ok({ recordings: [null] })]).result.kind, 'invalidResponse');
  assert.deepStrictEqual(songs({ recordings: [null, recording('a', {})] }, asked).map((c) => c.id), ['a']);
});

test('a name made of punctuation is compared as written', () => {
  const by = (id, name) => recording(id, { title: 'Song', 'artist-credit': credit(name) });
  const list = songs({ recordings: [by('other', '?'), by('same', '!!!')] }, { title: 'Song', artist: '!!!' });
  assert.strictEqual(list[0].id, 'same');
});

test('a request that would not leave room after the wait is not made', () => {
  assert.deepStrictEqual(run(asked, [busy({ 'retry-after': '28' })]).waits, []);
});

test('an official compilation does not count as an official album', () => {
  const only = (id, type) => recording(id, { releases: [
    release('A', { 'release-group': { 'secondary-types': type } })] });
  const list = songs({ recordings: [only('comp', ['Compilation']), only('album', [])] }, asked);
  assert.deepStrictEqual(list.map((c) => c.id), ['album', 'comp']);
});

test('compilation by type, or by the id of Various Artists', () => {
  const various = [{ name: 'VA', artist: { id: '89ad4ac3-39f7-470e-963a-56509c546377', name: 'VA' } }];
  for (const extra of [{ 'release-group': { 'secondary-types': ['Compilation'] } }, { 'artist-credit': various }]) {
    const [song] = songs({ recordings: [recording('a', { releases: [release('A', extra)] })] }, asked);
    assert.strictEqual(song.releases[0].compilation, true, JSON.stringify(extra));
  }
});

test('another disc or album artist is another line', () => {
  const lines = (releases) => songs({ recordings: [recording('a', { releases })] }, asked)[0].releases.length;
  assert.strictEqual(lines([1, 2].map((position) => release('A', { media: [{ position }] }))), 2);
  assert.strictEqual(lines(['X', 'Y'].map((name) => release('A', { 'artist-credit': credit(name) }))), 2);
});

test('composed and decomposed accents are the same name', () => {
  const list = songs({ recordings: [recording('other', {}), recording('same', { title: 'Sóng'.normalize('NFC') })] },
    { title: 'Sóng'.normalize('NFD'), artist: 'Band' });
  assert.strictEqual(list[0].id, 'same');
});

test('nothing found', () => {
  assert.deepStrictEqual(run(asked, [ok({ count: 0, recordings: [] }), none()]).result, { data: [] });
});

test('503 then an answer', () => {
  const { result, waits } = run(asked, [busy(), ok({ recordings: [recording('a', {})] })]);
  assert.strictEqual(result.data.length, 1);
  assert.deepStrictEqual(waits, [3000]);
});

test('503 then an empty answer is "not found"', () => {
  assert.deepStrictEqual(run(asked, [busy(), none(), none()]).result, { data: [] });
});

test('503 four times', () => {
  const { result, calls, waits } = run(asked, [busy(), busy(), busy(), busy()]);
  assert.strictEqual(result.kind, 'rateLimited');
  assert.strictEqual(result.retryAfterSec, 10);
  assert.strictEqual(calls.length, 4);
  assert.deepStrictEqual(waits, [3000, 4000, 6000]);
});

test('a longer Retry-After is followed', () => {
  const { waits } = run(asked, [busy({ 'retry-after': '8' }), busy({ 'retry-after': '1' }), ok({ recordings: [recording('a', {})] })]);
  assert.deepStrictEqual(waits, [8000, 4000]);
});

test('a wait that does not fit in the run is not started', () => {
  const long = run(asked, [busy({ 'retry-after': '60' })]);
  assert.deepStrictEqual(long.waits, []);
  assert.strictEqual(long.result.retryAfterSec, 60);
  const slow = run(asked, [busy(), busy(), busy()], 8);
  assert.deepStrictEqual(slow.waits, [3000, 4000]);
  assert.strictEqual(slow.result.kind, 'rateLimited');
});

test('429 stops at once', () => {
  const { result, calls } = run(asked, [ok('', 429, { 'retry-after': '30' })]);
  assert.deepStrictEqual([result.kind, result.retryAfterSec, calls.length], ['rateLimited', 30, 1]);
  assert.strictEqual(run(asked, [ok('', 429)]).result.retryAfterSec, 10);
});

test('a failed fetch is left to the app', () => {
  const lost = new Error('NetworkError');
  assert.throws(() => run(asked, [lost]), /NetworkError/);
  assert.throws(() => run(asked, [busy(), lost]), /NetworkError/);
});

test('other failures are errors, never an empty answer', () => {
  const kind = (answer) => {
    const { result } = run(asked, [answer]);
    assert.strictEqual(result.data, undefined);
    return result.kind;
  };
  assert.strictEqual(kind(ok({}, 500)), 'server');
  assert.strictEqual(kind(ok({}, 502)), 'server');
  // Bodies that would read fine: the status alone makes these errors.
  assert.strictEqual(kind(ok({ recordings: [] }, 400)), 'invalidResponse');
  assert.strictEqual(kind(ok({ recordings: [] }, 302)), 'invalidResponse');
  assert.strictEqual(kind(ok('<html>')), 'invalidResponse');
  assert.strictEqual(kind(ok('null')), 'invalidResponse');
  assert.strictEqual(kind(ok({ error: 'x' })), 'invalidResponse');
  assert.strictEqual(kind(ok({ recordings: [{ id: 'a', title: 'Song' }] })), 'invalidResponse');
});

console.log(`check_musicbrainz: ${passed} tests passed`);
