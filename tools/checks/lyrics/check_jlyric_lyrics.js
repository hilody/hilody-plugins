// Smoke test of J-Lyric plugin: `node tools/checks/lyrics/check_jlyric_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
for (const id of ['title=', '../a/b']) {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('lyrics/jlyric', 'lyrics.js', { id }, () => assert.fail('invalid ID reached fetch'));
  assert.strictEqual(result.kind, 'invalidResponse');
}


const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'jlyric');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(pluginDir, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(pluginDir, 'src', 'lyrics.js'), 'utf8');

// A bad call must never be cached as a song without lyrics.
{
  const get = new Function('load', 'Response', 'fetch', lyricsCode + '\nreturn execute;')(
    () => {}, { error: (_, options) => options, success: () => assert.fail('unexpected success') },
    () => assert.fail('invalid input reached fetch'));
  for (const input of [undefined, null, '123', {}, { id: null }, { id: 123 }, { id: ['123'] }, { id: '' }, { id: ' ' }]) {
    assert.strictEqual(get(input).kind, 'invalidResponse');
  }
}

let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log(`✓ ${name}`);
}

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'J-Lyric');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

const Html = require('./html_host');

// 3. search.js candidate mapping
test('search.js maps song search results correctly', () => {
  const sampleSearchHtml = `
    <div id="mnb">
      <div class="cap"><h2>検索結果.</h2></div>
      <div class="bdy">
        <p class="mid"><a href="/artist/a061652/l05c79f.html" title="YOASOBI アイドル 歌詞">アイドル</a></p>
        <p class="sml">歌：<a href="/artist/a061652/" title="YOASOBI 歌詞リスト">YOASOBI</a></p>
      </div>
      <div class="bdy">
        <p class="mid"><a href="/artist/a002b56/l05d189.html" title="筋肉少女帯 50を過ぎたらバンドはアイドル 歌詞">50を過ぎたらバンドはアイドル</a></p>
        <p class="sml">歌：筋肉少女帯</p>
      </div>
    </div>
  `;

  const Response = {
    success: (v) => ({ ok: true, data: v }),
    error: (m, o) => ({ ok: false, message: m, ...(o || {}) })
  };

  const g = {
    load: () => {},
    Response,
    fetch: () => ({
      status: 200,
      text: () => sampleSearchHtml,
      header: () => null
    })
  };

  const fullSearch = commonCode + '\n' + searchCode;
  const fn = new Function(...Object.keys(g), fullSearch + '\nreturn execute;')(...Object.values(g));

  const res = fn({ title: 'アイドル', artist: 'YOASOBI' });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 2);
  assert.deepStrictEqual(res.data[0], {
    id: '/artist/a061652/l05c79f.html',
    title: 'アイドル',
    artist: 'YOASOBI'
  });
  assert.deepStrictEqual(res.data[1], {
    id: '/artist/a002b56/l05d189.html',
    title: '50を過ぎたらバンドはアイドル',
    artist: '筋肉少女帯'
  });
});

// 4. lyrics.js execution (valid text, 404)
test('lyrics.js fetches and parses lyric body', () => {
  const sampleSongHtml = `
    <!DOCTYPE html><html><body>
    <div id="mnb">
      <p id="Lyric">青い箱が七つ<br>小さな窓が三つ<br><br>箱の上の猫</p>
    </div>
    </body></html>
  `;

  const Response = {
    success: (v) => ({ ok: true, data: v }),
    error: (m, o) => ({ ok: false, message: m, ...(o || {}) })
  };

  function createEnv(status, html) {
    const g = {
      load: () => {},
      Response,
      Html,
      fetch: () => ({
        status: status,
        text: () => html || '',
        header: () => null
      })
    };
    const fullLyrics = commonCode + '\n' + lyricsCode;
    return new Function(...Object.keys(g), fullLyrics + '\nreturn execute;')(...Object.values(g));
  }

  // Case A: 200 OK
  const fn200 = createEnv(200, sampleSongHtml);
  const res200 = fn200({ id: '/artist/a061652/l05c79f.html' });
  assert.strictEqual(res200.ok, true);
  assert.strictEqual(res200.data.type, 'txt');
  assert.ok(res200.data.data.includes('青い箱が七つ'));
  assert.ok(res200.data.data.includes('箱の上の猫'));

  assert.strictEqual(res200.data.ruby, undefined);
  const html = '<p id="Lyric">青い<ruby><b>箱</b><rp>(</rp><rt>はこ</rt><rp>)</rp></ruby>だ<br>' +
    '<odd>紙</odd><ruby>窓</ruby></p>';
  const result = createEnv(200, html)({ id: '/artist/a123/l123.html' }).data;
  assert.strictEqual(result.data, '青い箱だ\n紙窓');
  assert.deepStrictEqual(result.ruby, [{ text: '青い箱だ',
    segments: [{ text: '青い' }, { text: '箱', ruby: 'はこ' }, { text: 'だ' }] }]);
  assert.strictEqual(createEnv(500, '')({ id: '/artist/a123/l123.html' }).kind, 'server');

  // Case B: 404 Not Found
  const fn404 = createEnv(404, '');
  const res404 = fn404({ id: '/artist/a123/l000.html' });
  assert.strictEqual(res404.ok, true);
  assert.strictEqual(res404.data, null);
});

console.log('ok', n);
