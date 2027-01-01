// Smoke and offline unit tests for Uta-Net lyrics plugin:
//   node tools/checks/lyrics/check_utanet_lyrics.js
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'utanet');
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

const Html = require('./html_host');

const Response = {
  success: (v) => ({ ok: true, data: v }),
  error: (m, o) => ({ ok: false, message: m, ...(o || {}) })
};

function createRunner(code, fetchImpl) {
  const g = {
    load: () => {},
    Response,
    Html,
    fetch: fetchImpl
  };
  return new Function(...Object.keys(g), commonCode + '\n' + code + '\nreturn execute;')(...Object.values(g));
}

// ---------------------------------------------------------------------------
// Test harness
// ---------------------------------------------------------------------------
let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log(`✓ ${name}`);
}

// 1. Manifest & icon checks
test('plugin.json metadata and icon.png meet Hilody requirements', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Uta-Net');
  assert.strictEqual(manifest.metadata.version, 3);
  assert.deepStrictEqual(manifest.metadata.languages, ['ja']);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.ok(typeof manifest.metadata.description === 'string' && manifest.metadata.description.length > 20);
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');

  const iconPath = path.join(pluginDir, 'icon.png');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length} bytes`);
  assert.deepStrictEqual(iconBuf.subarray(0, 8), Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]));
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256 && height > 0 && height <= 256, `Invalid PNG size: ${width}x${height}`);
});

// 2. QuickJS script hygiene check
test('scripts obey QuickJS global script rules (no modules/promises)', () => {
  for (const [label, src] of [['common.js', commonCode], ['search.js', searchCode], ['lyrics.js', lyricsCode]]) {
    assert.ok(!/^\s*(?:import|export)\b/m.test(src), `${label} must not use import/export`);
    assert.ok(!/\basync\s+function\b|\bawait\b|\bnew\s+Promise\b/.test(src), `${label} must not use async/await/Promise`);
    assert.ok(!/\brequire\s*\(/.test(src), `${label} must not use require()`);
  }
});

// 3. Offline unit tests for common helpers
test('common.js helpers normalize text, strip decorations, and clean lyrics', () => {
  const env = new Function('Html', commonCode + '\nreturn { normalizeMatchText, compactMatchText, stripTitleDecorations, cleanLyricsText, parseSongSearchHtml };')(Html);

  assert.strictEqual(env.normalizeMatchText('　Ｆｉｒｓｔ　Ｌｏｖｅ　'), 'first love');
  assert.strictEqual(env.compactMatchText('Mr. Children'), 'mrchildren');
  assert.strictEqual(env.stripTitleDecorations('アイドル (TV Size)'), 'アイドル');
  assert.strictEqual(env.stripTitleDecorations('Lemon - Instrumental'), 'Lemon');
  assert.strictEqual(env.stripTitleDecorations('アイドル'), 'アイドル');

  const raw = '\uFEFF  青い箱が七つ  \r\n日の悲しみさえ\u3000あの日の苦しみさえ\r\n\r\n\r\n箱の上の猫&nbsp;\r\n  ';
  const cleaned = env.cleanLyricsText(raw.replace('&nbsp;', '\u00A0'));
  assert.strictEqual(cleaned, '青い箱が七つ\n日の悲しみさえ\u3000あの日の苦しみさえ\n\n箱の上の猫');
});

// 4. Offline search.js tests (ranking across multi-tbody, >20 cap, artist fallback, manual splits, errors)
test('search.js parses multi-tbody HTML, ranks artist match first, and caps at 20', () => {
  const extraRows = [];
  for (let i = 1; i <= 25; i++) {
    extraRows.push(
      `<tr class="border-bottom"><td><a href="/song/${10000 + i}/"><span class="fw-bold songlist-title">アイドル Song ${i}</span></a></td><td><a href="/artist/${i}/">Artist ${i}</a></td></tr>`
    );
  }
  const sampleHtml = `
    <html><body>
      <table><tbody class="songlist-table-body">
        <tr class="border-bottom">
          <td><a href="/song/240940/"><span class="fw-bold songlist-title">アイドル</span></a></td>
          <td><a href="/artist/21392/">Ivy to Fraudulent Game</a></td>
        </tr>
        ${extraRows.slice(0, 15).join('\n')}
      </tbody></table>
      <table><tbody class="songlist-table-body">
        ${extraRows.slice(15).join('\n')}
        <tr class="border-bottom">
          <td><a href="/song/335761/"><span class="fw-bold songlist-title">アイドル</span></a></td>
          <td><a href="/artist/28370/">YOASOBI</a></td>
        </tr>
        <tr class="border-bottom">
          <td><a href="/song/335761/"><span class="fw-bold songlist-title">アイドル</span></a></td>
          <td><a href="/artist/28370/">YOASOBI</a></td>
        </tr>
      </tbody></table>
    </body></html>
  `;

  const fn = createRunner(searchCode, () => ({ status: 200, text: () => sampleHtml, header: () => null }));

  const res = fn({ title: 'アイドル', artist: 'YOASOBI', artists: ['YOASOBI'] });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 20);
  assert.deepStrictEqual(res.data[0], { id: '335761', title: 'アイドル', artist: 'YOASOBI' });
  assert.deepStrictEqual(res.data[1], { id: '240940', title: 'アイドル', artist: 'Ivy to Fraudulent Game' });
  // Ensure deduplication
  assert.strictEqual(res.data.filter((x) => x.id === '335761').length, 1);
});

test('search.js handles manual split, artist fallback, 404, 429, and 500', () => {
  const songListHtml = `
    <table><tbody class="songlist-table-body">
      <tr><td><a href="/song/335761/"><span class="songlist-title">アイドル</span></a></td><td><a href="/artist/28370/">YOASOBI</a></td></tr>
      <tr><td><a href="/song/240940/"><span class="songlist-title">アイドル</span></a></td><td><a href="/artist/21392/">Ivy to Fraudulent Game</a></td></tr>
    </tbody></table>
  `;
  const artistSearchHtml = `
    <table><tbody class="songlist-table-body">
      <tr><td><a href="/artist/28370/"><span class="fw-bold">YOASOBI</span><br><span class="song-count">歌詞：70</span></a></td></tr>
    </tbody></table>
  `;
  const artistPageHtml = `
    <html><head><title>YOASOBIの歌詞一覧リスト - 歌ネット</title></head><body>
    <table><tbody class="songlist-table-body">
      <tr><td><a href="/song/335761/"><span class="songlist-title">アイドル</span></a></td></tr>
      <tr><td><a href="/song/284748/"><span class="songlist-title">夜に駆ける</span></a></td></tr>
    </tbody></table></body></html>
  `;

  // Manual search: "YOASOBI アイドル" -> full title search 404 -> split finds YOASOBI #1
  const fnSplit = createRunner(searchCode, (url) => {
    if (url.includes('Aselect=2') && url.includes(encodeURIComponent('YOASOBI アイドル'))) {
      return { status: 404, text: () => '', header: () => null };
    }
    if (url.includes('Aselect=2') && url.includes(encodeURIComponent('アイドル'))) {
      return { status: 200, text: () => songListHtml, header: () => null };
    }
    return { status: 404, text: () => '', header: () => null };
  });
  const splitRes = fnSplit({ text: 'YOASOBI アイドル' });
  assert.strictEqual(splitRes.ok, true);
  assert.strictEqual(splitRes.data[0].id, '335761');
  assert.strictEqual(splitRes.data[0].artist, 'YOASOBI');

  // Manual search: artist name only ("YOASOBI") -> title 404 -> artist search -> artist page
  const fnArtist = createRunner(searchCode, (url) => {
    if (url.includes('Aselect=2')) return { status: 404, text: () => '', header: () => null };
    if (url.includes('Aselect=1')) return { status: 200, text: () => artistSearchHtml, header: () => null };
    if (url.includes('/artist/28370/')) return { status: 200, text: () => artistPageHtml, header: () => null };
    return { status: 404, text: () => '', header: () => null };
  });
  const artistRes = fnArtist({ text: 'YOASOBI' });
  assert.strictEqual(artistRes.ok, true);
  assert.strictEqual(artistRes.data.length, 2);
  assert.deepStrictEqual(artistRes.data[1], { id: '284748', title: '夜に駆ける', artist: 'YOASOBI' });

  // 404 returns empty success list
  const fn404 = createRunner(searchCode, () => ({ status: 404, text: () => '', header: () => null }));
  const r404 = fn404({ title: 'DoesNotExist' });
  assert.strictEqual(r404.ok, true);
  assert.deepStrictEqual(r404.data, []);

  // 429 returns rateLimited with retryAfterSec
  const fn429 = createRunner(searchCode, () => ({
    status: 429,
    text: () => '',
    header: (h) => (h.toLowerCase() === 'retry-after' ? '30' : null)
  }));
  const r429 = fn429({ title: 'アイドル' });
  assert.strictEqual(r429.ok, false);
  assert.strictEqual(r429.kind, 'rateLimited');
  assert.strictEqual(r429.retryAfterSec, 30);

  // 500 returns server error
  const fn500 = createRunner(searchCode, () => ({ status: 500, text: () => '', header: () => null }));
  const r500 = fn500({ title: 'アイドル' });
  assert.strictEqual(r500.ok, false);
  assert.strictEqual(r500.kind, 'server');
});

// 5. Offline lyrics.js tests
test('lyrics.js parses #kashi_area with line breaks, stanza breaks, entities, ruby, and 404', () => {
  const sampleSongHtml = `
    <!DOCTYPE html><html><body>
      <div id="kashi_area" itemprop="text">\uFEFF青い箱が七つ<br />小さな窓が三つ<br /><br />I won&#039;t &amp; &quot;you&quot;\u3000ずっと<br /><br /><br />紙の猫を数えた<br /></div>
    </body></html>
  `;
  const fn200 = createRunner(lyricsCode, (url) => {
    assert.strictEqual(url, 'https://www.uta-net.com/song/335761/');
    return { status: 200, text: () => sampleSongHtml, header: () => null };
  });
  const res200 = fn200({ id: '335761' });
  assert.strictEqual(res200.ok, true);
  assert.strictEqual(res200.data.type, 'txt');
  assert.strictEqual(
    res200.data.data,
    '青い箱が七つ\n小さな窓が三つ\n\nI won\'t & "you"\u3000ずっと\n\n紙の猫を数えた'
  );

  assert.strictEqual(res200.data.ruby, undefined);
  const rubyHtml = `
    <html><body><div id="kashi_area"><ruby>漢<rt>かん</rt>字<rt>じ</rt></ruby><br />テスト<br /><br />二番</div></body></html>
  `;
  const fnRuby = createRunner(lyricsCode, () => ({ status: 200, text: () => rubyHtml, header: () => null }));
  const resRuby = fnRuby({ id: '12345' });
  assert.strictEqual(resRuby.ok, true);
  assert.strictEqual(resRuby.data.data, '漢字\nテスト\n\n二番');

  assert.deepStrictEqual(resRuby.data.ruby, [{ text: '漢字',
    segments: [{ text: '漢', ruby: 'かん' }, { text: '字', ruby: 'じ' }] }]);
  const partial = '<div id="kashi_area"><ruby>紙</ruby><br><odd>と</odd><ruby>箱<rt>はこ</rt></ruby></div>';
  const result = createRunner(lyricsCode, () => ({ status: 200, text: () => partial }))({ id: '12' }).data;
  assert.strictEqual(result.data, '紙\nと箱');
  assert.deepStrictEqual(result.ruby, [{ text: 'と箱', segments: [{ text: 'と' }, { text: '箱', ruby: 'はこ' }] }]);

  // 404 -> null
  const fn404 = createRunner(lyricsCode, () => ({ status: 404, text: () => '<div id="kashi_area">err</div>', header: () => null }));
  const res404 = fn404({ id: '999999999' });
  assert.strictEqual(res404.ok, true);
  assert.strictEqual(res404.data, null);

  // Missing #kashi_area is a schema error
  const fnMissing = createRunner(lyricsCode, () => ({ status: 200, text: () => '<html><body>no lyrics</body></html>', header: () => null }));
  const resMissing = fnMissing({ id: '12345' });
  assert.strictEqual(resMissing.ok, false);
  assert.strictEqual(resMissing.kind, 'invalidResponse');

  // Invalid id -> error without fetch
  let fetched = false;
  const fnBadId = createRunner(lyricsCode, () => { fetched = true; return { status: 200, text: () => '', header: () => null }; });
  assert.strictEqual(fnBadId({ id: 'not-a-song-id' }).kind, 'invalidResponse');
  assert.strictEqual(fetched, false);
});

console.log('ok', n);
