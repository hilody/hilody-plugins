// Offline tests for src/lyrics/lyricalnonsense:
//   node tools/checks/lyrics/check_lyricalnonsense_lyrics.js
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'lyricalnonsense');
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

const iconPath = path.join(pluginDir, 'icon.png');

const Html = require('./html_host');

const Response = {
  success: (data) => ({ ok: true, data: data === undefined ? null : data }),
  error: (message, options) => ({ ok: false, message: String(message), ...(options || {}) }),
};

function createRunner(entryCode, { fetch, config = {} }) {
  const htmlHost = Html;
  const localConfig = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(config, key) ? config[key] : null),
  };
  const inlined = entryCode.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const factory = new Function(
    'Response', 'fetch', 'localConfig', 'Html',
    inlined + '\nreturn { execute, hrefToId, idToUrl, lnFetch };'
  );
  const mod = factory(Response, fetch, localConfig, htmlHost);
  return mod;
}

function mockRes(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers,
    header(name) {
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === lower) return v;
      }
      return null;
    },
    text: () => body,
  };
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

// 1. Manifest & icon checks
test('plugin.json manifest, config schema, and icon.png checks', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Lyrical Nonsense');
  assert.strictEqual(manifest.metadata.version, 4);
  assert.deepStrictEqual(manifest.metadata.languages, ['ja', 'ko', 'en']);
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');

  assert.strictEqual(manifest.config, undefined);
  assert.ok(fs.existsSync(iconPath), 'icon.png exists');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length <= 64 * 1024, 'icon.png <= 64 KB');
  assert.deepStrictEqual(iconBuf.slice(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), 'valid PNG signature');
});

// 2. ID conversion & validation
test('hrefToId and idToUrl produce safe non-URL-shaped IDs and reject invalid inputs', () => {
  const mod = createRunner(lyricsCode, { fetch: () => mockRes(200, '') });

  assert.strictEqual(mod.hrefToId('https://www.utatime.com/global/lyrics/yoasobi/idol/'), 'global:yoasobi/idol');
  assert.strictEqual(mod.hrefToId('https://www.lyrical-nonsense.com/global/lyrics/yoasobi/idol/'), 'global:yoasobi/idol');
  assert.strictEqual(mod.hrefToId('https://www.utatime.com/lyrics/yoasobi/idol/'), 'jp:yoasobi/idol');
  assert.strictEqual(mod.hrefToId('/global/lyrics/newjeans/ditto/'), 'global:newjeans/ditto');
  assert.strictEqual(mod.hrefToId('https://www.utatime.com/global/lyrics/yoasobi/'), null);
  assert.strictEqual(mod.hrefToId('https://www.utatime.com/global/lyrics/yoasobi/idol/english/'), null);
  assert.strictEqual(mod.hrefToId('https://evil.example.com/global/lyrics/yoasobi/idol/'), null);

  assert.strictEqual(mod.idToUrl('global:yoasobi/idol'), 'https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(mod.idToUrl('jp:yoasobi/idol'), 'https://www.utatime.com/lyrics/yoasobi/idol/');
  assert.strictEqual(mod.idToUrl('yoasobi/idol'), 'https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(mod.idToUrl('https://www.utatime.com/global/lyrics/yoasobi/idol/'), null);
  assert.strictEqual(mod.idToUrl('//www.utatime.com/global/lyrics/yoasobi/idol/'), null);
  assert.strictEqual(mod.idToUrl('global:../etc/passwd'), null);
  assert.strictEqual(mod.idToUrl('other:yoasobi/idol'), null);
});

// 3. Redirect, 404, 429, and Cloudflare challenge handling
test('lnFetch follows allowed redirects and classifies 404, 429, and challenge errors', () => {
  const calls = [];
  const fetchRedirect = (url) => {
    calls.push(url);
    if (url.includes('lyrical-nonsense.com')) {
      return mockRes(301, '', { location: 'https://www.utatime.com/global/lyrics/yoasobi/idol/' });
    }
    return mockRes(200, 'OK');
  };
  const mod1 = createRunner(lyricsCode, { fetch: fetchRedirect });
  const r1 = mod1.lnFetch('https://www.lyrical-nonsense.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.text, 'OK');
  assert.strictEqual(calls.length, 2);

  const mod429 = createRunner(lyricsCode, {
    fetch: () => mockRes(429, 'slow down', { 'retry-after': '12' }),
  });
  const r429 = mod429.lnFetch('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(r429.failure.kind, 'rateLimited');
  assert.strictEqual(r429.failure.retryAfterSec, 12);

  const modChl = createRunner(lyricsCode, {
    fetch: () => mockRes(403, '<title>Checking your browser...</title><script>window._cf_chl_opt={}</script>', { 'cf-mitigated': 'challenge' }),
  });
  const rChl = modChl.lnFetch('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(rChl.failure.kind, 'server');
  assert.ok(rChl.failure.message.includes('challenge'));

  const modExtRedir = createRunner(lyricsCode, {
    fetch: () => mockRes(302, '', { location: 'https://evil.example.com/phish' }),
  });
  const rExt = modExtRedir.lnFetch('https://www.utatime.com/global/lyrics/yoasobi/idol/');
  assert.strictEqual(rExt.failure.kind, 'server');
});

// 4. Offline search parsing, deduplication, filtering, and fallback
test('search.js parses lyric results, deduplicates, ignores artists, and decodes entities', () => {
  const sampleSearchHtml = `
    <div class="search-page-results">
      <section class="search-group">
        <h2 class="search-group-title">Songs</h2>
        <div class="search-group-results">
          <a class="search-result search-result-lyric" href="https://www.utatime.com/global/lyrics/yoasobi/idol/">
            <div class="search-result-text">
              <div class="search-title">Idol</div>
              <div class="search-secondary search-secondary-artist">YOASOBI</div>
              <div class="search-secondary search-secondary-tiein">&quot;Oshi no Ko&quot; Opening</div>
            </div>
          </a>
          <a class="search-result search-result-lyric" href="https://www.utatime.com/global/lyrics/yoasobi/idol/">
            <div class="search-result-text">
              <div class="search-title">Idol</div>
              <div class="search-secondary search-secondary-artist">YOASOBI</div>
            </div>
          </a>
          <a class="search-result search-result-lyric" href="https://www.utatime.com/global/lyrics/utada-hikaru/dont-think-twice/">
            <div class="search-result-text">
              <div class="search-title">Don&#039;t Think Twice</div>
              <div class="search-secondary search-secondary-artist">Hikaru Utada &amp; Friends</div>
            </div>
          </a>
        </div>
      </section>
      <section class="search-group">
        <h2 class="search-group-title">Artists</h2>
        <a class="search-result search-result-artist" href="https://www.utatime.com/global/lyrics/yoasobi/">
          <div class="search-title">YOASOBI</div>
        </a>
      </section>
    </div>
  `;

  const requestedUrls = [];
  const mod = createRunner(searchCode, {
    fetch: (url) => {
      requestedUrls.push(url);
      return mockRes(200, JSON.stringify({ html: sampleSearchHtml }));
    },
  });

  const res = mod.execute({ title: 'Idol (feat. Guest)', artist: 'YOASOBI' });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.data.length, 2);
  assert.deepStrictEqual(res.data[0], {
    id: 'global:yoasobi/idol',
    title: 'Idol',
    artist: 'YOASOBI',
  });
  assert.deepStrictEqual(res.data[1], {
    id: 'global:utada-hikaru/dont-think-twice',
    title: "Don't Think Twice",
    artist: 'Hikaru Utada & Friends',
  });
  assert.ok(requestedUrls[0].includes('q=Idol%20YOASOBI&site=global'));
});

test('search uses the song thumbnail without requesting images', () => {
  const art = 'https://www.utatime.com/wp-content/uploads/2023/04/YOASOBI-Idol-90x90.jpg';
  const images = [art, art.replace('YOASOBI-Idol', 'no-image'), art.replace('www.utatime.com', 'example.org'), ''];
  const html = images.map((src, i) =>
    '<a class="search-result-lyric" href="https://www.utatime.com/global/lyrics/a/song-' + i + '/">' +
    '<div class="search-title">Song</div><img src="' + art + '">' +
    '<div class="search-thumbnail"><img src="' + src + '"></div></a>').join('');
  let calls = 0;
  const mod = createRunner(searchCode, { fetch: () => {
    calls++;
    return mockRes(200, JSON.stringify({ html }));
  } });
  const res = mod.execute({ text: 'Song' });
  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(res.data.map(i => i.artworkUrl),
    [art.replace('90x90', '300x300'), undefined, undefined, undefined]);
});

// 5. Offline lyrics extraction: multi-version Japanese with furigana, ads, credits

test('line markup, native ruby, span ruby and retired section settings', () => {
  const block = (id, text) => '<div id="' + id + '"><div class="olyrictext">' + text + '</div></div>';
  const read = (original, romaji, preferredSection = 'english') => {
    const html = block('Original', original) + block('Romaji', romaji) + block('EnglishOff', 'Paper');
    return createRunner(lyricsCode, { config: { preferredSection }, fetch: () => mockRes(200, html) })
      .execute({ id: 'global:a/b' }).data;
  };
  const lines = '<span class="line-number">1.</span><span class="line-text"><ruby>紙<rt>かみ</rt></ruby>の</span>' +
    '<div>ad</div><span class="line-text"><span class="ruby"><span class="rb">箱</span><span class="rt">はこ</span></span></span>';
  const result = read(lines, 'kami no<br>hako', 'romaji');
  assert.strictEqual(result.data, '紙の\n箱');
  assert.strictEqual(result.romanized.data, 'kami no\nhako');
  assert.deepStrictEqual(result.ruby, [
    { text: '紙の', segments: [{ text: '紙', ruby: 'かみ' }, { text: 'の' }] },
    { text: '箱', segments: [{ text: '箱', ruby: 'はこ' }] }
  ]);
  assert.strictEqual(read(lines, 'kami').romanized, undefined);
  assert.deepStrictEqual(read('<odd>紙</odd>', ''), { data: '紙', type: 'txt' });
  assert.deepStrictEqual(read('', 'kami'), { data: 'kami', type: 'txt' });
  assert.strictEqual(read('', ''), null);
  const english = block('EnglishOfficial', 'Paper<br>Box');
  assert.deepStrictEqual(createRunner(lyricsCode, { fetch: () => mockRes(200, english) })
    .execute({ id: 'global:a/b' }).data, { data: 'Paper\nBox', type: 'txt' });
  const runner = createRunner(lyricsCode, { fetch: () => mockRes(404, '') });
  assert.strictEqual(runner.execute({ id: 'global:a/b' }).data, null);
  assert.strictEqual(runner.execute({ id: '' }).kind, 'invalidResponse');
  assert.strictEqual(runner.execute({ id: 'bad:id' }).kind, 'invalidResponse');
});

console.log('ok', passed);
