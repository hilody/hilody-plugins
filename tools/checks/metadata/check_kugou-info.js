// Offline tests for src/metadata/kugou-info: `node tools/checks/metadata/check_kugou-info.js`.
// The fixture is a real answer cut down.
'use strict';

const assert = require('assert');
const { ok, fixture, test, plugin, errors, done } = require('./harness');

const { run } = plugin('kugou-info', ['mobiles.kugou.com', 'imge.kugou.com', 'www.kugou.com']);
const list = (info, total = info.length) => ({ status: 1, errcode: 0, data: { total, info } });
const row = (id, extra) => ({ album_audio_id: id, songname: 'Song', singername: 'Band',
  album_name: `Album ${id}`, duration: 200, ...extra });
const asked = { title: 'Song', artist: 'Band' };
const songs = (...rows) => run(asked, ok(list(rows))).result.data;

test('one request, its parameters', () => {
  assert.deepStrictEqual(run(asked, ok(list([]))).calls, [{ url: 'https://mobiles.kugou.com/api/v3/search/song',
    keyword: 'Song Band', format: 'json', page: 1, pagesize: 30 }]);
  assert.strictEqual(run({ title: 'Song', artist: '' }, ok(list([]))).calls[0].keyword, 'Song');
});

test('real answer: the searched singer first, the live take after plain ones', () => {
  const found = run({ title: '晴天', artist: '周杰伦' }, ok(fixture('kugou-info', 'qingtian'))).result.data;
  assert.deepStrictEqual(found[0], { id: '32100650', title: '晴天', artists: ['周杰伦'], version: '',
    releases: [{ album: '叶惠美' }], durationMs: 269000 });
  assert.strictEqual(found.find((c) => c.title === '晴天 (Live)').version, 'live');
});

test('highlight tags and entities are removed, singers split on 、', () => {
  const [song] = songs(row(1, { songname: '<em>Song</em> &amp; &#39;&#x41;&nbsp;&bogus;', singername: '<em>Band</em>、Guest',
    album_name: 'A &lt;B&gt; &#1114112;' }));
  assert.strictEqual(song.title, "Song & 'A &bogus;");
  assert.deepStrictEqual(song.artists, ['Band', 'Guest']);
  assert.strictEqual(song.releases[0].album, 'A <B> &#1114112;');
});

test('the same song in other albums, from `group` too, is one candidate', () => {
  const found = songs(row(1, { group: [row(2, { duration: 202 }), row(3, { album_name: 'Album 1' }), row(4, { duration: 203 })] }));
  assert.deepStrictEqual(found.map((c) => c.releases.map((r) => r.album)), [['Album 1', 'Album 2'], ['Album 4']]);
  assert.strictEqual(songs(row(1), row(2, { singername: 'Other' })).length, 2);
  assert.strictEqual(songs(row(1), row(2, { songname: 'Song (Live)' })).length, 2);
  assert.strictEqual(songs(...Array.from({ length: 60 }, (_, i) => row(i + 1)))[0].releases.length, 50);
});

test('a take named in the file name only takes that name', () => {
  const title = (filename, songname = '稻香') => songs(row(1, { songname, filename }))[0].title;
  assert.strictEqual(title('周杰伦 - 稻香 (DJ Ray版)'), '稻香 (DJ Ray版)');
  assert.strictEqual(title('<em>周杰伦</em> - <em>稻香</em>'), '稻香');
  assert.strictEqual(title('周杰伦 - 另一首歌 (DJ版)'), '稻香');
  assert.strictEqual(title('稻香 (DJ版)'), '稻香');
  assert.strictEqual(title(undefined), '稻香');
});

test('merging picks the nearest length', () => {
  const found = songs(row(1), row(2, { duration: 203 }), row(3, { duration: 201.6 }));
  assert.deepStrictEqual(found.map((c) => c.releases.length), [1, 2]);
});

test('missing fields', () => {
  assert.deepStrictEqual(songs({ hash: 'abc', songname: 'Song', singername: 'Band' }),
    [{ id: 'abc', title: 'Song', artists: ['Band'], version: '', releases: [] }]);
  assert.strictEqual(songs(null, row(1, { singername: '' }), row(2)).length, 1);
});

test('an error in the body, a count without songs', () => {
  const kind = (body) => run(asked, ok(body)).result.kind;
  assert.strictEqual(kind({ status: 0, errcode: 0, data: { info: [] } }), 'server');
  assert.strictEqual(kind({ status: 1, errcode: 20010 }), 'server');
  assert.strictEqual(kind({ status: 1, errcode: 0 }), 'invalidResponse');
  assert.strictEqual(kind(list([], 5)), 'invalidResponse');
});

errors('kugou-info', run, asked, list);
done('check_kugou');
