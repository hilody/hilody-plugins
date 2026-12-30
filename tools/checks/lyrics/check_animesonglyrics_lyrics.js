// Offline unit tests for src/lyrics/animesonglyrics: `node tools/checks/lyrics/check_animesonglyrics_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'animesonglyrics');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(DIR, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(DIR, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(DIR, 'src', 'lyrics.js'), 'utf8');

const Response = {
  success: (data) => ({ ok: data === undefined ? null : data }),
  error: (message, options) => ({ error: String(message), ...(options || {}) }),
};

const Html = require('./html_host');

function loadModule(code, { fetch, config = {} }) {
  const inlined = code.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const localConfig = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(config, key) ? config[key] : null),
  };
  const factory = new Function('Response', 'fetch', 'localConfig', 'Html', inlined + '\nreturn { execute };');
  return factory(Response, fetch, localConfig, Html);
}

const mockResponse = (status, text) => ({
  status,
  ok: status >= 200 && status < 300,
  text: () => text,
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

t('plugin manifest structure and hosts', () => {
  assert.strictEqual(manifest.metadata.name, 'Anime Song Lyrics');
  assert.strictEqual(manifest.metadata.type, 'lyrics');
  assert.ok(manifest.metadata.hosts.includes('www.animesonglyrics.com'));
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.lyrics, 'lyrics.js');
});

t('search parses song list items and extracts artist/title', () => {
  const sampleHtml = `
    <a href="https://www.animesonglyrics.com/kimetsu-no-yaiba" class="list-group-item">Anime Series (filter)</a>
    <a href="https://www.animesonglyrics.com/kimetsu-no-yaiba/gurenge" class="list-group-item">
      Demon Slayer : LiSA - Gurenge
      [TV Version] Kami no hako
    </a>
  `;
  const fetch = () => mockResponse(200, sampleHtml);
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ title: 'Gurenge' });

  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].id, 'kimetsu-no-yaiba/gurenge');
  assert.strictEqual(res.ok[0].title, 'Gurenge');
  assert.strictEqual(res.ok[0].artist, 'LiSA');
});

t('original with matching Romaji, even for retired preferences', () => {
  const read = (jp, rom, preferredSection = 'romaji') => {
    const html = '<div class="englishlyrics-sbs">Paper</div>' +
      '<div class="kanjilyrics-sbs">' + jp + '</div><div class="romajilyrics-sbs">' + rom + '</div>';
    return loadModule(lyricsCode, { fetch: () => mockResponse(200, html), config: { preferredSection } }).execute('a/b').ok;
  };
  for (const pref of ['romaji', 'english', 'all']) {
    assert.deepStrictEqual(read('<odd>紙</odd><br>箱', 'kami<br>hako', pref),
      { data: '紙\n箱', type: 'txt', romanized: { language: 'ja-Latn', data: 'kami\nhako' } });
  }
  assert.deepStrictEqual(read('', 'kami'), { data: 'kami', type: 'txt' });
  assert.deepStrictEqual(read('紙', ''), { data: '紙', type: 'txt' });
  assert.strictEqual(read('紙', 'kami<br>hako').romanized, undefined);
  assert.deepStrictEqual(read('N/A', 'Seven<br>boxes'), { data: 'Seven\nboxes', type: 'txt' });
  assert.deepStrictEqual(read('N/A', 'N/A'), { data: 'Paper', type: 'txt' });
  assert.deepStrictEqual(read('<ruby>紙<rp>(</rp><rt>かみ</rt><rp>)</rp></ruby>の<ruby>箱<rt>(はこ)</rt></ruby>', ''),
    { data: '紙の箱', type: 'txt', ruby: [{ text: '紙の箱', segments: [
      { text: '紙', ruby: 'かみ' }, { text: 'の' }, { text: '箱', ruby: 'はこ' }] }] });
});

console.log('check_animesonglyrics_lyrics: ' + n + ' tests passed');
