// Offline tests for src/metadata/bugs: `node tools/checks/metadata/check_bugs.js`.
// The fixture is a real answer cut down.
'use strict';

const assert = require('assert');
const { ok, fixture, test, plugin, errors, done } = require('./harness');

const { run } = plugin('bugs', ['m.bugs.co.kr', 'image.bugsm.co.kr']);
const list = (rows) => ({ ret_code: 0, list: rows });
const row = (id, extra) => ({ track_id: id, track_title: 'Song', len: '03:20', artists: [{ artist_nm: 'Band' }],
  track_no: 7, disc_id: 2, album: { title: 'Album', release_ymd: '20180824' }, ...extra });
const asked = { title: 'Song', artist: 'Band' };
const songs = (...rows) => run(asked, ok(list(rows))).result.data;
const one = (extra) => songs(row(1, extra))[0];

test('one request, its parameters', () => {
  assert.deepStrictEqual(run(asked, ok(list([]))).calls, [{ url: 'https://m.bugs.co.kr/api/getSearchList',
    type: 'track', query: 'Song Band', page: 1, size: 30 }]);
  assert.strictEqual(run({ title: 'Song', artist: '' }, ok(list([]))).calls[0].query, 'Song');
});

test('real answer: the original first; covers and MR are noted', () => {
  const found = run({ title: '밤편지', artist: '아이유' }, ok(fixture('bugs', 'bam'))).result.data;
  assert.deepStrictEqual(found[0], { id: '30598121', title: '밤편지', artists: ['아이유'], version: '',
    releases: [{ album: '밤편지', date: '2017-03-24', trackNo: 1, discNo: 1 }], durationMs: 253000 });
  assert.deepStrictEqual(found.filter((c) => c.title.includes('MR')).map((c) => c.version), ['karaoke', 'karaoke']);
  assert.strictEqual(found.find((c) => c.title.includes('Cover')).version, 'cover');
});

test('a Korean name with a Latin one: the Korean one unless the Latin was searched', () => {
  const name = (artist_nm, artist = '') =>
    run({ title: 'Song', artist }, ok(list([row(1, { artists: [{ artist_nm }] })]))).result.data[0].artists[0];
  assert.strictEqual(name('아이유(IU)'), '아이유');
  assert.strictEqual(name('아이유(IU)', 'iu'), 'IU');
  assert.strictEqual(name('플라워디어(Flour Deer)'), '플라워디어');
  assert.strictEqual(name('(여자)아이들'), '(여자)아이들');
  assert.strictEqual(name('Day by Piano (Kim)'), 'Day by Piano (Kim)');
});

test('karaoke and cover marks', () => {
  const version = (track_title, title = 'A') => one({ track_title, album: { title } }).version;
  assert.strictEqual(version('Song (MR -1키)'), 'karaoke');
  assert.strictEqual(version('Song', 'MR반주 2017'), 'karaoke');
  assert.strictEqual(version('Song', '반주 MR 모음'), 'karaoke');
  assert.strictEqual(version('Song 커버'), 'cover');
  assert.strictEqual(version('Song (Inst.) 커버'), 'instrumental');
  assert.strictEqual(version('Mr. Simple', 'MR. SIMPLE'), '');
  assert.strictEqual(version('Song', '2019 아이유 콘서트'), 'live');
  assert.strictEqual(version('Song (라이브)'), 'live');
  assert.strictEqual(version('Song', '라이브 앨범'), 'live');
  assert.strictEqual(version('Song', '라이브러리'), '');
});

test('dates, length, numbers, missing fields', () => {
  const date = (release_ymd) => one({ album: { title: 'A', release_ymd } }).releases[0].date;
  for (const [from, to] of [['20180824', '2018-08-24'], ['201808', '2018-08'], ['20180800', '2018-08'],
    ['2018', '2018'], ['20180000', '2018'], ['18990101', undefined], ['', undefined], ['soon', undefined]]) {
    assert.strictEqual(date(from), to, from);
  }
  assert.deepStrictEqual(one({}).releases, [{ album: 'Album', date: '2018-08-24', trackNo: 7, discNo: 2 }]);
  assert.strictEqual(one({ len: '1:02:03' }).durationMs, 3723000);
  assert.deepStrictEqual(songs({ track_id: 1, track_title: 'Song', artists: [{ artist_nm: 'Band' }] }),
    [{ id: '1', title: 'Song', artists: ['Band'], version: '', releases: [] }]);
  assert.strictEqual(songs(null, row(1, { artists: [] }), row(2)).length, 1);
});

test('an error in the body, no list', () => {
  assert.strictEqual(run(asked, ok({ ret_code: 300, list: [] })).result.kind, 'server');
  assert.strictEqual(run(asked, ok({ ret_code: 0 })).result.kind, 'invalidResponse');
});

errors('bugs', run, asked, list);
done('check_bugs');
