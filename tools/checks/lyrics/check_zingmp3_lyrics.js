// Offline unit tests for src/lyrics/zingmp3: `node tools/checks/lyrics/check_zingmp3_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..', '..');
const SRC = path.join(ROOT, 'src', 'lyrics', 'zingmp3', 'src');
const FIXTURES = path.join(ROOT, 'tools', 'fixtures', 'zingmp3');
const read = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');
const code = ['common.js', 'lyrics.js']
  .map((f) => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/^load\(.*$/gm, ''))
  .join('\n');

// A bad call must never be cached as a song without lyrics.
{
  const get = new Function('load', 'Response', 'fetch', code + '\nreturn execute;')(
    () => {}, { error: (_, options) => options, success: () => assert.fail('unexpected success') },
    () => assert.fail('invalid input reached fetch'));
  for (const input of [undefined, null, '123', {}, { id: null }, { id: 123 }, { id: ['123'] }, { id: '' }, { id: ' ' }]) {
    assert.strictEqual(get(input).kind, 'invalidResponse');
  }
}

// The app's word tag; `baseline` files are what version 4 returned.
const strip = (s) => s.replace(/<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g, '');

function run(fixture) {
  const calls = [];
  const file = fixture.lrc === undefined ? undefined : 'https://static-zmp3.zmdcdn.me/x.lrc';
  let signed;
  const fetch = (url, options) => {
    calls.push(url);
    if (url === file) return { status: 200, header: () => fixture.mime, text: () => fixture.lrc };
    const home = url === 'https://zingmp3.vn/';
    if (!home) {
      assert.strictEqual(options.queries.id, 'abc');
      assert.strictEqual(signed, 'ctime=' + options.queries.ctime + 'id=abcversion=x');
    }
    return {
      status: 200,
      header: (n) => (n === 'set-cookie' ? 'zmp3_rqid=a' : home ? 'text/html' : 'application/json'),
      json: () => ({ err: 0, data: { file, sentences: fixture.sentences, lyric: fixture.lyric } }),
    };
  };
  const hash = { toString: () => 'h' };
  const execute = new Function('Response', 'fetch', 'CryptoJS', 'localStorage', 'localConfig', code + '\nreturn execute;')(
    { success: (v) => ({ ok: v }), error: (m, o) => ({ error: m, kind: o.kind }) },
    fetch,
    { SHA256: (value) => { signed = value; return hash; }, HmacSHA512: () => hash },
    { getItem: () => null, setItem: () => {} },
    { getItem: () => 'x' },
  );
  const out = execute({ id: 'abc' });
  assert.strictEqual(calls.length, file ? 3 : 2, 'no extra request');
  return out.kind || out.ok;
}

assert.strictEqual(run({ sentences: [] }), null);
assert.strictEqual(run({}), 'invalidResponse');
assert.strictEqual(run({ lrc: '' }), 'invalidResponse');
assert.strictEqual(run({ sentences: [{ words: [null] }] }), 'invalidResponse');

const fileFixture = JSON.parse(read('file.json'));
const sentencesFixture = JSON.parse(read('sentences.json'));

// .lrc file as the base.
let got = run(fileFixture);
assert.strictEqual(got.type, 'lrc');
// The fixture has one tag-like text of its own, so both sides are stripped.
assert.strictEqual(strip(got.data), strip(read('file.baseline.lrc')));
assert.deepStrictEqual(got.data.split('\n'), [
  // A zero-length word has no known end: no pause mark after it.
  '[00:01.00]<00:01.00>mèo <00:01.40>xanh <00:01.90>nhảy dây<00:02.30>',
  '[00:03.00] <00:03.05>trời<00:03.40> <00:03.60>tím<00:04.00> ',
  '[00:05.00]<00:05.00>bánh <00:05.30>đa<00:05.60>',
  '[00:08.00]<00:08.00>la <00:08.30>la<00:08.80>',
  '[00:10.00]khác giờ',
  '[00:13.00]chữlạ',
  '[00:14.00]lùi giờ',
  '[00:15.00]<00:01.00> thẻ',
  '[00:16.00]không có câu',
  '[00:20.00]<00:20.00>la <00:20.30>la<00:20.80>',
]);

// Sentence timings as the base.
got = run(sentencesFixture);
assert.strictEqual(strip(got.data), read('sentences.baseline.lrc'));
assert.strictEqual(got.data.split('\n')[2], '[00:04.96]<00:04.96>bánh <00:05.30>đa<00:05.60>');

for (const file of [{ lrc: '<title>Verify you are human</title>' }, { lrc: 'blocked', mime: 'text/html' }]) {
  assert.strictEqual(run(file), 'server');
  assert.deepStrictEqual(run({ ...file, ...sentencesFixture }), got);
  assert.deepStrictEqual(run({ ...file, lyric: 'backup' }), { type: 'txt', data: 'backup' });
}

// The limit of 100 ms is inclusive; each sentence serves one line, in order.
const two = [0, 1].map((i) => ({ words: [{ startTime: 1100 + i * 50, endTime: 1500, data: 'la' }] }));
assert.strictEqual(run({ lrc: '[00:01.00]la\n[00:01.05]la\n[00:01.10]la', sentences: two }).data,
  '[00:01.00]<00:01.10>la<00:01.50>\n[00:01.05]<00:01.15>la<00:01.50>\n[00:01.10]la');
assert.strictEqual(run({ lrc: '[00:00.99]la', sentences: two.slice(0, 1) }).data, '[00:00.99]la');

// No word times, a file without time tags, a plain text field: as before.
assert.strictEqual(run({ lrc: '[00:01.00]la', sentences: undefined }).data, '[00:01.00]la');
assert.strictEqual(run({ lrc: '[00:01.00]la', sentences: [null, {}, { words: [null] }] }).data, '[00:01.00]la');
assert.deepStrictEqual(run({ lrc: 'la', sentences: two }), { data: 'la', type: 'txt' });
assert.deepStrictEqual(run({ lyric: 'la' }), { data: 'la', type: 'txt' });

// Tagged data over 1 MiB: the old text.
const long = 'ơ'.repeat(524280);
const big = '[00:01.00]' + long;
assert.strictEqual(run({ lrc: big, sentences: [{ words: [{ startTime: 1000, endTime: 1500, data: long }] }] }).data, big);

// Search uses the existing response even for songs without artwork.
{
  const { runScript } = require('../../harness/script_runner');
  const art = 'https://photo-resize-zmp3.zmdcdn.me/w240_r1x1_jpeg/covers/9/8/album.jpg';
  const images = [art, '', undefined, 'https://photo-resize-zmp3.zmdcdn.me/w240_r1x1_jpeg/covers/9/8/default.jpg',
    art.replace('https:', 'http:'), art.replace('photo-resize-zmp3.zmdcdn.me', 'example.org')];
  const rows = images.map((thumbnailM, i) => ({
    encodeId: String(i), title: 'T', artistsNames: 'A', hasLyric: true, thumbnailM
  }));
  const found = runScript('lyrics/zingmp3', 'search.js', { text: 'T' },
    () => ({ headers: { 'content-type': 'application/json' }, json: { err: 0, data: { items: rows } } }), {
      storage: { rqid: 'test', rqidAt: Date.now() },
      config: { apiKey: 'test', secretKey: 'test', version: 'test' },
      globals: { CryptoJS: { SHA256: () => 'h', HmacSHA512: () => 'h' } },
    });
  assert.strictEqual(found.calls.length, 1);
  assert.deepStrictEqual(found.result.data.map(i => i.artworkUrl),
    [art, undefined, undefined, undefined, undefined, undefined]);
}

const manifest = JSON.parse(fs.readFileSync(path.join(SRC, '..', 'plugin.json'), 'utf8'));
assert.strictEqual(manifest.metadata.version, 8);
console.log('ok');
