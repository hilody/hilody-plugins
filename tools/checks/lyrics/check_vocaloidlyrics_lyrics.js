// Offline unit tests for src/lyrics/vocaloidlyrics: `node tools/checks/lyrics/check_vocaloidlyrics_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'vocaloidlyrics');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(DIR, 'src', 'common.js'), 'utf8');
const searchCode = fs.readFileSync(path.join(DIR, 'src', 'search.js'), 'utf8');
const lyricsCode = fs.readFileSync(path.join(DIR, 'src', 'lyrics.js'), 'utf8');

const Response = {
  success: (data) => ({ ok: data === undefined ? null : data }),
  error: (message, options) => ({ error: String(message), ...(options || {}) }),
};

function loadModule(code, { fetch, config = {} }) {
  const inlined = code.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const localConfig = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(config, key) ? config[key] : null),
  };
  const factory = new Function('Response', 'fetch', 'localConfig', inlined + '\nreturn { execute, cleanWikitext };');
  return factory(Response, fetch, localConfig);
}

const mockResponse = (status, body) => ({
  status,
  ok: status >= 200 && status < 300,
  json: () => (typeof body === 'string' ? JSON.parse(body) : body),
  text: () => (typeof body === 'string' ? body : JSON.stringify(body)),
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
  assert.strictEqual(manifest.metadata.name, 'Vocaloid Lyrics Wiki');
  assert.strictEqual(manifest.metadata.type, 'lyrics');
  assert.ok(manifest.metadata.hosts.includes('vocaloidlyrics.miraheze.org'));
  assert.strictEqual(manifest.script.search, 'search.js');
  assert.strictEqual(manifest.script.lyrics, 'lyrics.js');
});

t('search maps search results and filters non-songs', () => {
  const fetch = (url) => {
    assert.ok(url.includes('srsearch=Melt'));
    return mockResponse(200, {
      query: {
        search: [
          { pageid: 1234, title: 'Melt (ryo)' },
          { pageid: 5678, title: 'Supercell (album)' }, // filter
          { pageid: 9012, title: 'Melt feat. Hatsune Miku' },
        ],
      },
    });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ title: 'Melt' });

  assert.strictEqual(res.ok.length, 2);
  assert.strictEqual(res.ok[0].id, '1234');
  assert.strictEqual(res.ok[0].title, 'Melt');
  assert.strictEqual(res.ok[1].id, '9012');
});

t('wikitext ruby and Romaji stay on their own rows', () => {
  const read = rows => {
    const body = { parse: { wikitext: { '*': '{|\n|-\n' + rows + '\n|}' } } };
    return loadModule(lyricsCode, { fetch: () => mockResponse(200, body),
      config: { preferredSection: 'romaji' } }).execute('3').ok;
  };
  const result = read('|紙の{{ruby|箱|はこ}}だ\n|kami no hako da\n|Box\n|-\n|窓 || mado || Window');
  assert.strictEqual(result.data, '紙の箱だ\n窓');
  // No language: the app detects it, so a Pinyin table is not called Japanese.
  assert.deepStrictEqual(result.romanized, { data: 'kami no hako da\nmado' });
  assert.deepStrictEqual(result.ruby, [{ text: '紙の箱だ',
    segments: [{ text: '紙の' }, { text: '箱', ruby: 'はこ' }, { text: 'だ' }] }]);
  assert.deepStrictEqual(read('|紙 ||\n|-\n| || hako'), { data: '紙', type: 'txt' });
  assert.deepStrictEqual(read('| || hako'), { data: 'hako', type: 'txt' });
  assert.strictEqual(read('||紙 || kami').data, '紙');
  assert.deepStrictEqual(read('|<odd>紙</odd>'), { data: '紙', type: 'txt' });
});

console.log('check_vocaloidlyrics_lyrics: ' + n + ' tests passed');
