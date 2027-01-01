// Offline tests for src/metadata/{vocadb,utaitedb,touhoudb}, which run the same
// software: `node tools/checks/metadata/check_vocadb.js`. Fixtures are real
// answers cut down.
'use strict';

const assert = require('assert');
const { ok, fixture, test, plugin, errors, done, Response } = require('./harness');

const SITES = [['vocadb', 'VocaDB', 'vocadb.net'], ['utaitedb', 'UtaiteDB', 'utaitedb.net'], ['touhoudb', 'TouhouDB', 'touhoudb.com']];
// Where the three sites' pictures live.
const PICTURES = ['nicovideo.cdn.nimg.jp', 'i.ytimg.com', 'i1.ytimg.com', 'i0.hdslb.com',
                  'i1.hdslb.com', 'i2.hdslb.com', 'i1.sndcdn.com', 'f4.bcbits.com'];
const plugins = SITES.map(([slug, name, host]) => ({ slug, name, host, ...plugin(slug, [host, ...PICTURES]) }));

test('the three files differ in the site only', () => {
  // Code only: each file's comments may say how its own manifest looks.
  const [first, ...rest] = plugins.map((p) =>
    p.code.replace(/^\s*\/\/.*\n/gm, '').replace(`'https://${p.host}/api/songs'`, "''").replace(`var SITE = '${p.name}'`, ''));
  for (const other of rest) assert.strictEqual(other, first);
});

const list = (items) => ({ items });
const row = (id, extra) => ({ id, name: 'Song', artistString: 'Band', songType: 'Original', lengthSeconds: 200, ...extra });
const album = (name, extra) => ({ name, discType: 'Album', artistString: 'Band',
  releaseDate: { year: 2012, month: 3, day: 4, isEmpty: false }, ...extra });
const asked = { title: 'Song', artist: 'Band' };

for (const { slug, name, host, run, code } of plugins) {
  const songs = (...rows) => run(asked, ok(list(rows))).result.data;
  const one = (extra) => songs(row(1, { artistString: 'Other', ...extra }))[0];

  test(`${slug}: one request, the title only; the site names its errors`, () => {
    assert.deepStrictEqual(run(asked, ok(list([]))).calls, [{ url: `https://${host}/api/songs`, query: 'Song',
      maxResults: 50, fields: 'Albums,ThumbUrl', nameMatchMode: 'Auto', sort: 'RatingScore', lang: 'Default' }]);
    for (const status of [429, 500, 404]) assert.ok(run(asked, ok('', status)).result.error.startsWith(name));
  });

  test(`${slug}: artists, song types, albums`, () => {
    assert.deepStrictEqual(one({ artistString: 'A, B feat. C, A, various' }).artists, ['A', 'B', 'C']);
    for (const type of ['Cover', 'Remix', 'Remaster', 'Instrumental', 'Live', 'Arrangement', 'Rearrangement', 'Mashup', 'MusicPV']) {
      assert.strictEqual(one({ songType: type }).version, type.toLowerCase(), type);
    }
    for (const type of ['Original', 'Unspecified']) assert.strictEqual(one({ songType: type }).version, '', type);
    assert.strictEqual(one({ songType: 'Other', name: 'Song (Live)' }).version, 'live');
    const { releases } = one({ albums: [album('Various', { artistString: 'Various artists' }),
      album('Late', { releaseDate: { year: 2015 } }), album('None', { releaseDate: { isEmpty: true } }),
      album('Hits', { discType: 'Compilation', releaseDate: { year: 2010, month: 1 } }),
      album('Early', { artistString: 'P, Q feat. various' }), null, {}] });
    assert.deepStrictEqual(releases.map((r) => [r.album, r.date, r.compilation]), [['Early', '2012-03-04', undefined],
      ['Late', '2015', undefined], ['None', undefined, undefined], ['Hits', '2010-01', true], ['Various', '2012-03-04', true]]);
    assert.deepStrictEqual(releases[0].albumArtists, ['P', 'Q']);
    assert.strictEqual(one({ albums: Array.from({ length: 60 }, (_, i) => album(`A${i}`)) }).releases.length, 50);
  });

  test(`${slug}: an upload date dates nothing; missing fields; broken rows`, () => {
    assert.deepStrictEqual(songs({ id: 1, name: 'Song', artistString: 'Band', publishDate: '2011-09-17T00:00:00Z' }),
      [{ id: '1', title: 'Song', artists: ['Band'], version: '', releases: [] }]);
    assert.strictEqual(songs(null, row(1, { artistString: '' }), row(2)).length, 1);
    assert.strictEqual(run(asked, ok({})).result.kind, 'invalidResponse');
  });

  errors(slug, run, asked, list);

  const found = (artist, ...rows) =>
    Object.fromEntries(run({ title: 'Song', artist }, ok(list(rows))).result.data.map((c) => [c.id, c.version]));

  test(`${slug}: an arrangement by the searched artist is plain unless they have an original`, () => {
    for (const type of ['Arrangement', 'Rearrangement']) {
      const theirs = row(1, { songType: type, artistString: 'Circle feat. Band' });
      assert.deepStrictEqual(found('Band', theirs), { 1: '' });
      assert.deepStrictEqual(found('Circle', theirs), { 1: '' });
      assert.deepStrictEqual(found('Other', theirs), { 1: type.toLowerCase() });
      assert.deepStrictEqual(found('', theirs), { 1: type.toLowerCase() });
      assert.deepStrictEqual(found('Band', theirs, row(2)), { 1: type.toLowerCase(), 2: '' });
      assert.deepStrictEqual(found('Band', theirs, row(2, { artistString: 'Other' }))[1], '');
    }
    // What the name itself says stays.
    assert.deepStrictEqual(found('Band', row(1, { songType: 'Arrangement', name: 'Song (Live)' })), { 1: 'live' });
  });

  test(`${slug}: a cover is plain for its singer only`, () => {
    const cover = row(1, { songType: 'Cover', artistString: 'Writer feat. Band' });
    assert.deepStrictEqual(found('Band', cover), { 1: '' });
    assert.deepStrictEqual(found('Writer', cover), { 1: 'cover' });
    assert.deepStrictEqual(found('Band', row(1, { songType: 'Cover' })), { 1: 'cover' });
    assert.deepStrictEqual(found('Band', cover, row(2))[1], 'cover');
    for (const type of ['Remix', 'Remaster', 'Instrumental', 'Live', 'Mashup', 'MusicPV']) {
      assert.deepStrictEqual(found('Band', row(1, { songType: type, artistString: 'Writer feat. Band' })),
        { 1: type.toLowerCase() }, type);
    }
  });

  test(`${slug}: "feat." at the end of a name is not part of it`, () => {
    const title = (name) => one({ name }).title;
    assert.strictEqual(title('Song feat.Singer'), 'Song');
    assert.strictEqual(title('Song feat. A, B'), 'Song');
    for (const name of ['Song (feat. A)', 'Song feat.A (Remix)', 'Defeat.', 'feat.A']) assert.strictEqual(title(name), name);
  });

  // Answers in turn to a full first page: the search, the artists, the artist's songs.
  const page = (n) => Array.from({ length: n }, (_, i) => row(i + 1, { artistString: 'Other' }));
  const asks = (answers, artist = 'Band', clock = Date) => {
    const calls = [];
    const fetch = (url, options) => {
      calls.push({ url, ...options.queries, timeout: options.timeout });
      const answer = answers[calls.length - 1];
      assert.ok(answer, 'one request too many');
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const execute = new Function('Response', 'fetch', 'Date', `${code}\nreturn execute;`)(Response, fetch, clock);
    return { data: execute({ title: 'Song', artist }).data, calls };
  };
  const artists = ok(list([{ id: 7, name: 'Band 2' }, { id: 8, name: 'band' }]));
  const own = ok(list([row(99, { songType: 'Arrangement' }), row(1, { artistString: 'Other' })]));

  test(`${slug}: a full page without the artist asks for their songs`, () => {
    const { data, calls } = asks([ok(list(page(50))), artists, own]);
    assert.deepStrictEqual(calls[1], { url: `https://${host}/api/artists`, query: 'Band', nameMatchMode: 'Exact',
      lang: 'Default', timeout: 5000 });
    assert.deepStrictEqual([calls[2].url, calls[2]['artistId[]'], calls[2].query, calls[2].timeout],
      [`https://${host}/api/songs`, 8, 'Song', 5000]);
    assert.deepStrictEqual([data[0].id, data[0].version], ['99', '']);
    assert.strictEqual(data.filter((c) => c.id === '1').length, 1);
  });

  test(`${slug}: no extra request otherwise, and a failed one keeps the first answer`, () => {
    assert.strictEqual(asks([ok(list(page(49)))]).calls.length, 1);
    assert.strictEqual(asks([ok(list(page(50)))], '').calls.length, 1);
    assert.strictEqual(asks([ok(list([...page(49), row(50)]))]).calls.length, 1);
    let now = 0;
    const slow = { ...ok(list(page(50))), json: () => {
      now = 18001;
      return list(page(50));
    } };
    assert.strictEqual(asks([slow], 'Band', { now: () => now }).calls.length, 1);
    for (const answers of [[new Error('NetworkError')], [ok('', 500)], [ok('<html>')], [ok({})], [ok(list([null]))],
      [ok(list([{ id: 7, name: 'Band 2' }]))], [artists, new Error('NetworkError')], [artists, ok('', 429)], [artists, ok({})]]) {
      assert.strictEqual(asks([ok(list(page(50))), ...answers]).data.length, 10);
    }
  });
}

test('real answers', () => {
  const real = (i, name, title, artist) =>
    plugins[i].run({ title, artist }, ok(fixture(plugins[i].slug, name))).result.data;
  const [first, ...others] = real(0, 'senbonzakura', '千本桜', '初音ミク');
  assert.deepStrictEqual([first.id, first.artists, first.version], ['8394', ['黒うさP', '初音ミク'], '']);
  assert.ok(others.every((c) => c.version));
  assert.strictEqual(real(1, 'songs', '千本桜', '初音ミク')[0].artists[1], '初音ミク');
  assert.strictEqual(real(2, 'songs', 'Bad Apple!!', 'ZUN')[0].id, '289');
  const bad = real(2, 'songs', 'Bad Apple!!', 'nomico')[0];
  assert.deepStrictEqual([bad.id, bad.title, bad.version], ['1041', 'Bad Apple!!', '']);
});

done('check_vocadb');
