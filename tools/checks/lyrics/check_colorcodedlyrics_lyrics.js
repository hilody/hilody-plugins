// Smoke test of Color Coded Lyrics plugin: `node tools/checks/lyrics/check_colorcodedlyrics_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
for (const id of ['title=', '../a/b']) {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('lyrics/colorcodedlyrics', 'lyrics.js', { id }, () => assert.fail('invalid ID reached fetch'));
  assert.strictEqual(result.kind, 'invalidResponse');
}


const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'colorcodedlyrics');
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

function assertJsonEqual(actual, expected) {
  assert.deepStrictEqual(JSON.parse(JSON.stringify(actual)), JSON.parse(JSON.stringify(expected)));
}

let n = 0;
function test(name, fn) {
  fn();
  n++;
  console.log(`✓ ${name}`);
}

// 1. Manifest structure check
test('plugin.json structure and config schema', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Color Coded Lyrics');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');

  assert.strictEqual(manifest.config, undefined);
});

// 2. Unit tests for helpers: htmlDecode, parsePostTitle, cleanHtmlSection
test('common.js helpers parse titles, decode entities, and clean HTML', () => {
  const g = {};
  const env = new Function(...Object.keys(g), commonCode + '\nreturn { htmlDecode, parsePostTitle, cleanHtmlSection, extractSections, formatSections };')(...Object.values(g));

  // htmlDecode
  assert.strictEqual(env.htmlDecode('&amp; &#8211; &#8217; &quot; &nbsp; &#65;'), "& – ' \"   A");

  // parsePostTitle
  assertJsonEqual(env.parsePostTitle('BTS (방탄소년단) &#8211; Life Goes On'), {
    artist: 'BTS (방탄소년단)',
    title: 'Life Goes On'
  });
  assertJsonEqual(env.parsePostTitle('TWICE &#8211; TT'), {
    artist: 'TWICE',
    title: 'TT'
  });
  assertJsonEqual(env.parsePostTitle('NewJeans (뉴진스) – Super Shy'), {
    artist: 'NewJeans (뉴진스)',
    title: 'Super Shy'
  });
  assertJsonEqual(env.parsePostTitle('SingleTitleWithoutDash'), {
    artist: 'Unknown',
    title: 'SingleTitleWithoutDash'
  });

  // cleanHtmlSection
  const rawHtml = `<span style="color: #c03f44">Two blue windows</span><br />\n<span style="color: #c03f44">Seven green boxes</span></p>\n<p><span style="color: #b7c185">Counting paper cats</span>`;
  const cleaned = env.cleanHtmlSection(rawHtml);
  assert.strictEqual(cleaned, 'Two blue windows\nSeven green boxes\n\nCounting paper cats');
});

// 4. search.js mapping and filtering
test('search.js maps candidates and filters index/discography posts', () => {
  const mockPosts = [
    { id: 181473, title: { rendered: 'NewJeans (뉴진스) Profile &amp; Lyrics Index' } },
    { id: 190952, title: { rendered: 'NewJeans (뉴진스) – Super Shy' } },
    { id: 177745, title: { rendered: 'NewJeans (뉴진스) &#8211; Hype Boy' } }
  ];

  const Response = {
    success: (v) => ({ ok: true, data: v }),
    error: (m, o) => ({ ok: false, message: m, ...(o || {}) })
  };

  const g = {
    load: () => {},
    Response,
    fetch: () => ({
      status: 200,
      text: () => JSON.stringify(mockPosts),
      header: () => null
    })
  };

  const fullSearch = commonCode + '\n' + searchCode;
  const fn = new Function(...Object.keys(g), fullSearch + '\nreturn execute;')(...Object.values(g));

  const res = fn({ title: 'Super Shy', artist: 'NewJeans' });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 2); // 181473 filtered out
  assertJsonEqual(res.data[0], {
    id: '190952',
    title: 'Super Shy',
    artist: 'NewJeans (뉴진스)'
  });
  assertJsonEqual(res.data[1], {
    id: '177745',
    title: 'Hype Boy',
    artist: 'NewJeans (뉴진스)'
  });
});

test('lyrics use language of original section despite old preference', () => {
  function read(html, status = 200) {
    const fetch = () => ({ status, text: () => JSON.stringify({ content: { rendered: html } }) });
    const response = { success: data => data, error: (_, opts) => opts };
    return new Function('load', 'Response', 'fetch', 'localConfig',
      commonCode + '\n' + lyricsCode + '\nreturn execute;')(() => {}, response, fetch, { getItem: () => 'rom' })({ id: '1' });
  }
  const latin = '<h2>Romanization</h2>hako';
  assert.deepStrictEqual(read('<h2>Japanese</h2><odd>箱</odd>' + latin + '<h2>English</h2>Box'),
    { data: '箱', type: 'txt', romanized: { language: 'ja-Latn', data: 'hako' } });
  assert.strictEqual(read('<strong>Hangul</strong>종이<strong>Romanization</strong>jongi').romanized.language, 'ko-Latn');
  const table = '<table><tr><th>Chinese</th><th>Pinyin</th></tr><tr><td>纸</td><td>zhi</td></tr></table>';
  assert.strictEqual(read(table).romanized.language, 'zh-Latn');
  assert.deepStrictEqual(read(latin), { data: 'hako', type: 'txt' });
  assert.deepStrictEqual(read('<h2>Japanese</h2>箱'), { data: '箱', type: 'txt' });
  assert.strictEqual(read('<h2>Japanese</h2>箱<br>紙' + latin).romanized, undefined);
  assert.deepStrictEqual(read('<h2>Translation</h2>Box'), { data: 'Box', type: 'txt' });
  assert.deepStrictEqual(read('<h2>English</h2>Box<br>Paper'), { data: 'Box\nPaper', type: 'txt' });
  assert.strictEqual(read('', 404), null);
  assert.strictEqual(read('', 500).kind, 'server');
});

test('search reads medium covers from posts without a media request', () => {
  const art = 'https://i0.wp.com/colorcodedlyrics.com/wp-content/uploads/2026/03/TXT-Free-Falling.jpeg?fit=300%2C300&ssl=1';
  const other = 'https://i2.wp.com/colorcodedlyrics.com/covers/album.v2.jpg';
  const posts = [art.replace('300%2C300', '544%2C544'), other, null, 'https://example.org/default.jpg']
    .map((featured_image_src, i) => ({ id: i + 1, title: { rendered: 'TXT – Song ' + i }, featured_image_src }));
  const calls = [];
  const fetch = url => {
    calls.push(url);
    return { status: 200, text: () => JSON.stringify(posts) };
  };
  const execute = new Function('load', 'Response', 'fetch',
    commonCode + '\n' + searchCode + '\nreturn execute;')(() => {}, { success: v => v }, fetch);
  const items = execute({ title: 'Free Falling', artist: 'TXT' });
  assert.deepStrictEqual(items.map(i => i.artworkUrl), [art, other, undefined, undefined]);
  assert.strictEqual(calls.length, 1);
  assert.ok(!calls[0].includes('_embed'));
});

console.log('ok', n);
