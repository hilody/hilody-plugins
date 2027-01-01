// Offline unit tests for src/lyrics/kuwo: `node tools/checks/lyrics/check_kuwo_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'kuwo');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(DIR, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(DIR, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(DIR, 'src', 'lyrics.js'), 'utf8');

// A bad call must never be cached as a song without lyrics.
{
  const get = new Function('load', 'Response', 'fetch', lyricsCode + '\nreturn execute;')(
    () => {}, { error: (_, options) => options, success: () => assert.fail('unexpected success') },
    () => assert.fail('invalid input reached fetch'));
  for (const input of [undefined, null, '123', {}, { id: null }, { id: 123 }, { id: ['123'] }, { id: '' }, { id: ' ' }]) {
    assert.strictEqual(get(input).kind, 'invalidResponse');
  }
}

const Response = {
  success: (data) => ({ ok: data === undefined ? null : data }),
  error: (message, options) => ({ error: String(message), ...(options || {}) }),
};

function loadModule(code, { fetch }) {
  const inlined = code.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const factory = new Function('Response', 'fetch', inlined + '\nreturn { execute, formatLrcTime, isCredit, decodeHtml };');
  return factory(Response, fetch);
}

const mockResponse = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: () => (typeof body === 'string' ? JSON.parse(body) : body),
});

let n = 0;
const t = (name, f) => {
  try {
    f();
    n++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
};

t('a song without lyrics returns success(null)', () => {
  const mod = loadModule(lyricsCode, { fetch: () => mockResponse(200, { code: 200, data: { lrclist: [] } }) });
  assert.deepStrictEqual(mod.execute({ id: '228908' }), { ok: null });
});

t('plugin manifest structure', () => {
  assert.strictEqual(manifest.metadata.name, 'Kuwo Music');
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

t('formatLrcTime converts seconds float to [mm:ss.xx]', () => {
  const mod = loadModule(searchCode, { fetch: () => {} });
  assert.strictEqual(mod.formatLrcTime('0.0'), '[00:00.00]');
  assert.strictEqual(mod.formatLrcTime('2.25'), '[00:02.25]');
  assert.strictEqual(mod.formatLrcTime('125.75'), '[02:05.75]');
});

t('search maps abslist and decodes entities', () => {
  const fetch = (url) => {
    assert.ok(url.includes('all=%E6%99%B4%E5%A4%A9'));
    return mockResponse(200, {
      abslist: [
        {
          DC_TARGETID: '228908',
          SONGNAME: '&#26228;&#22825;',
          ARTIST: '&#21608;&#26480;&#20262;',
          ALBUM: '&#21494;&#24800;&#32654;',
          DURATION: '269',
        },
      ],
    });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ title: '晴天' });

  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].id, '228908');
  assert.strictEqual(res.ok[0].title, '晴天');
  assert.strictEqual(res.ok[0].artist, '周杰伦');
  assert.strictEqual(res.ok[0].album, '叶惠美');
  assert.strictEqual(res.ok[0].durationMs, 269000);
});

t('lyrics.js converts lrclist into synced LRC and strips opening credits', () => {
  const fetch = () => mockResponse(200, {
    code: 200,
    data: {
      lrclist: [
        { lineLyric: '起风了 (原版) - 买辣椒也用券', time: '0.0' },
        { lineLyric: '词：米果', time: '1.0' },
        { lineLyric: '曲：高桥优', time: '2.0' },
        { lineLyric: '编曲：池洼浩一', time: '3.0' },
        { lineLyric: '（未经著作人许可，不得翻唱、翻录或使用）', time: '3.5' },
        { lineLyric: '故事的小黄花 &nbsp;&amp;lt;tag&amp;gt;', time: '4.5' },
        { lineLyric: '从出生那年就飘着', time: '8.2' },
        { lineLyric: '制作人：张三', time: '12.0' },
      ],
    },
  });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '228908' });

  assert.strictEqual(res.ok.type, 'lrc');
  assert.ok(!res.ok.data.includes('词：米果'));
  assert.ok(!res.ok.data.includes('曲：高桥优'));
  assert.ok(!res.ok.data.includes('编曲：'));
  assert.ok(!res.ok.data.includes('未经著作人许可'));
  assert.ok(!res.ok.data.includes('制作人：'));
  assert.ok(!res.ok.data.includes('&nbsp;'));
  assert.ok(res.ok.data.includes('[00:04.50] 故事的小黄花  &lt;tag&gt;'));
  assert.ok(res.ok.data.includes('[00:08.20] 从出生那年就飘着'));
});

t('lyrics.js detects instrumental tracks', () => {
  const fetch = () => mockResponse(200, {
    code: 200,
    data: {
      lrclist: [
        { lineLyric: '纯音乐，请欣赏', time: '0.0' },
      ],
    },
  });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '999' });
  assert.deepStrictEqual(res.ok, { instrumental: true });
});

t('lyrics.js rejects non-200 API code as invalidResponse, never null', () => {
  const fetch = () => mockResponse(200, { code: -1, msg: 'blocked', data: null });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '228908' });
  assert.ok(res.error, 'expected error for code !== 200');
  assert.strictEqual(res.kind, 'invalidResponse');
});

t('decodeHtml decodes &nbsp; and does not double-decode &amp;lt;', () => {
  const mod = loadModule(lyricsCode, { fetch: () => {} });
  assert.strictEqual(mod.decodeHtml('real &nbsp;line &amp;lt;x&amp;gt; &#39;ok&#39;'), "real  line &lt;x&gt; 'ok'");
});

t('search uses only album paths from the same response', () => {
  let calls = 0;
  const abslist = ['120/s3s94/93/211513640.jpg', '120/93/73/748674768.jpg',
    undefined, '120/../album.jpg', '120/93/default.jpg', '120/93/0.jpg'].map(
    (web_albumpic_short, i) => ({ MUSICRID: 'MUSIC_' + (i + 1), SONGNAME: 'T', web_albumpic_short })
  );
  const mod = loadModule(searchCode, { fetch: () => {
    calls++;
    return mockResponse(200, { abslist });
  } });
  const items = mod.execute({ title: '晴天' }).ok;
  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(items.map(i => i.artworkUrl), [
    'https://img1.kuwo.cn/star/albumcover/300/s3s94/93/211513640.jpg',
    'https://img1.kuwo.cn/star/albumcover/300/93/73/748674768.jpg', undefined, undefined, undefined, undefined
  ]);
});

console.log('check_kuwo_lyrics: ' + n + ' tests passed');
