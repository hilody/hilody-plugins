// Offline unit tests for src/lyrics/binilyrics: `node tools/checks/lyrics/check_binilyrics_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
for (const id of ['title=', 'title=%20', 'notitle=x', 'isrc=%ZZ']) {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('lyrics/binilyrics', 'lyrics.js', { id }, () => assert.fail('invalid ID reached fetch'));
  assert.strictEqual(result.kind, 'invalidResponse');
}


const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'binilyrics');
const FIXTURE_DIR = path.join(__dirname, '..', '..', 'fixtures', 'binilyrics');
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

const searchFixture = JSON.parse(
  fs.readFileSync(path.join(FIXTURE_DIR, 'search_blinding_lights.json'), 'utf8')
);
const lyricsFixture = JSON.parse(
  fs.readFileSync(path.join(FIXTURE_DIR, 'lyrics_shape_of_you.json'), 'utf8')
);

// The app's word tag; `baseline` files are what version 3 returned.
const stripTags = (s) => s.replace(/<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g, '');
const baseline = (name) =>
  fs.readFileSync(path.join(FIXTURE_DIR, name + '.baseline.lrc'), 'utf8').replace(/\n$/, '');

const Response = {
  success: (data) => ({ ok: data === undefined ? null : data }),
  error: (message, options) => ({ error: String(message), ...(options || {}) }),
};

function loadModule(code, { fetch }) {
  const inlined = code.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const factory = new Function(
    'Response',
    'fetch',
    inlined + '\nreturn { execute, parseLyricsPlusLines, formatLyricsPlus, buildTrackId, formatLrcTime, writeWords };'
  );
  return factory(Response, fetch);
}

const mockResponse = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers,
  header: (name) => headers[name.toLowerCase()] || null,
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

t('plugin manifest structure', () => {
  assert.strictEqual(manifest.metadata.name, 'BiniLyrics');
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.version, 7);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.deepStrictEqual(manifest.metadata.languages, ['*']);
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

t('search.js parses recorded Blinding Lights songlist fixture and builds valid IDs', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, searchFixture);
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    durationMs: 200000,
  });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(
    calls[0],
    'https://lyricsplus.binimum.org/v1/songlist/search?q=Blinding%20Lights%20The%20Weeknd'
  );
  assert.strictEqual(res.ok.length, 20);

  const first = res.ok[0];
  assert.strictEqual(first.title, 'Blinding Lights');
  assert.strictEqual(first.artist, 'The Weeknd');
  assert.strictEqual(first.durationMs, 201570);
  assert.ok(first.id.includes('title=Blinding%20Lights'));
  assert.ok(first.id.includes('artist=The%20Weeknd'));
  assert.ok(first.id.includes('isrc=USUG11904206'));
  assert.ok(first.id.length <= 256);

  // Item with parentheses/brackets in title must also pass lyrics.js ID validation.
  const remix = res.ok[1];
  assert.ok(remix.title.includes('(feat. Major Lazer)'));
  const lyricsMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, lyricsFixture),
  });
  const remixRes = lyricsMod.execute({ id: remix.id });
  assert.strictEqual(remixRes.ok.type, 'lrc');
});

t('lyrics.js parses the recorded word-synced shape (own words) into line-synced LRC', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, lyricsFixture);
  };
  const mod = loadModule(lyricsCode, { fetch });
  const id = mod.buildTrackId({
    title: 'Shape of You',
    artist: 'Ed Sheeran',
    durationMs: 233712,
    isrc: 'GBAHS1600463',
  });
  const res = mod.execute({ id });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0], 'https://lyricsplus.binimum.org/v2/lyrics/get?' + id);
  assert.strictEqual(res.ok.type, 'lrc');

  assert.strictEqual(stripTags(res.ok.data), baseline('lyrics_shape_of_you'));
  const tagged = res.ok.data.split('\n')[0];
  assert.ok(tagged.startsWith('[00:09.85] <00:09.85>Seven <00:09.95>paper <00:10.35>boxes'), tagged);
  assert.ok(tagged.includes('wait<00:10.55> <00:10.78>beside'), tagged);
  assert.ok(tagged.endsWith('two<00:12.08>'), tagged);

  const lines = stripTags(res.ok.data).split('\n');
  assert.strictEqual(lines[0], '[00:09.85] Seven paper boxes wait beside the quiet window while two');
  assert.strictEqual(lines[1], '[00:12.18] green lamps count the slow rain over');
  assert.strictEqual(lines[lines.length - 1], '[03:48.46] an empty street and nobody hurries Seven paper');
});

t('word/syllable edge cases: no-space syllables, background vocals, instrumental gaps, line & static types', () => {
  const payload = {
    type: 'Word',
    lyrics: [
      // Instrumental / empty line omitted
      { time: 1000, duration: 3000, text: '   ', syllabus: [] },
      // Multi-syllable words without spaces + line start from first word
      {
        time: 12000,
        duration: 3000,
        text: 'together forever',
        syllabus: [
          { time: 12345, duration: 250, text: 'to' },
          { time: 12600, duration: 400, text: 'gether ' },
          { time: 13100, duration: 400, text: 'for' },
          { time: 13500, duration: 500, text: 'ever' },
        ],
      },
      // Mixed main + background vocal syllables (bg excluded)
      {
        time: 62345,
        duration: 3000,
        text: 'Hello (yeah oh) world',
        syllabus: [
          { time: 62345, duration: 600, text: 'Hello ' },
          { time: 63100, duration: 400, text: '(yeah ', isBackground: true },
          { time: 63500, duration: 400, text: 'oh) ', isBackground: true },
          { time: 64100, duration: 900, text: 'world' },
        ],
      },
      // Background-vocal-only line via syllabus omitted
      {
        time: 66500,
        duration: 1500,
        text: '(ooh)',
        syllabus: [{ time: 66500, duration: 1500, text: '(ooh)', isBackground: true }],
      },
      // Background-vocal-only line via element.isBackground omitted
      {
        time: 68000,
        duration: 1500,
        text: '(aah)',
        syllabus: [],
        element: { isBackground: true },
      },
      // Line without syllabus falls back to entry.text
      {
        time: 75500,
        duration: 2500,
        text: 'Plain & simple "line"',
        syllabus: [],
      },
    ],
  };

  const mod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, payload),
  });
  const parsed = mod.parseLyricsPlusLines(payload);
  assert.strictEqual(parsed.lines.length, 3);
  assert.strictEqual(parsed.lines[0].words.length, 4);
  assert.strictEqual(parsed.lines[1].bgWords.length, 2);

  const res = mod.execute({ id: 'title=Edge&artist=Test' });
  assert.strictEqual(res.ok.type, 'lrc');
  assert.deepStrictEqual(stripTags(res.ok.data).split('\n'), [
    '[00:12.35] together forever',
    '[01:02.35] Hello world',
    '[01:15.50] Plain & simple "line"',
  ]);

  // Line-synced type
  const lineMod = loadModule(lyricsCode, {
    fetch: () =>
      mockResponse(200, {
        type: 'Line',
        lyrics: [
          { time: 5000, duration: 2000, text: 'Line one' },
          { time: 8500, duration: 2000, text: 'Line two' },
        ],
      }),
  });
  assert.deepStrictEqual(lineMod.execute({ id: 'title=Line&artist=Test' }).ok, {
    data: '[00:05.00] Line one\n[00:08.50] Line two',
    type: 'lrc',
  });

  // Static / plain type
  const staticMod = loadModule(lyricsCode, {
    fetch: () =>
      mockResponse(200, {
        type: 'Static',
        lyrics: [{ text: 'First plain line' }, { text: 'Second plain line' }],
      }),
  });
  assert.deepStrictEqual(staticMod.execute({ id: 'title=Plain&artist=Test' }).ok, {
    data: 'First plain line\nSecond plain line',
    type: 'txt',
  });
});

t('404, empty results, and direct fallback in search.js', () => {
  const fetch404 = () => mockResponse(404, { error: { status: 404, message: 'Not found' } });
  const searchMod = loadModule(searchCode, { fetch: fetch404 });
  assert.deepStrictEqual(searchMod.execute({ title: 'No Song', artist: 'No Artist' }).ok, []);

  const lyricsMod = loadModule(lyricsCode, { fetch: fetch404 });
  assert.strictEqual(lyricsMod.execute({ id: 'title=No%20Song&artist=No%20Artist' }).ok, null);

  // Songlist empty -> falls back to direct /v2/lyrics/get
  const fallbackCalls = [];
  const fallbackMod = loadModule(searchCode, {
    fetch: (url) => {
      fallbackCalls.push(url);
      if (url.includes('/v1/songlist/search')) {
        return mockResponse(200, { results: [] });
      }
      return mockResponse(200, lyricsFixture);
    },
  });
  const fbRes = fallbackMod.execute({
    title: "Don't Stop",
    artist: 'Artist (Live)',
    durationMs: 200000,
  });
  assert.strictEqual(fallbackCalls.length, 3); // title+artist, title, direct /v2/lyrics/get
  assert.strictEqual(fbRes.ok.length, 1);
  assert.ok(typeof fbRes.ok[0].lyrics === 'string' && fbRes.ok[0].lyrics.startsWith('[00:09.85]'));
});

t('ID length stays <= 256 chars for very long metadata and rejects invalid IDs', () => {
  const mod = loadModule(lyricsCode, { fetch: () => mockResponse(404, {}) });
  const longId = mod.buildTrackId({
    title: 'A very long song title '.repeat(15),
    artist: 'A very long artist name '.repeat(15),
    album: 'A very long album name '.repeat(15),
    durationMs: 210000,
    isrc: 'USUG11904206',
  });
  assert.ok(longId.length > 0 && longId.length <= 256);

  const badRes = mod.execute({ id: '../../../etc/passwd' });
  assert.strictEqual(badRes.kind, 'invalidResponse');
});

t('handles rate limit 429', () => {
  const fetch = () => mockResponse(429, {}, { 'retry-after': '5' });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: 'title=Test&artist=Test' });
  assert.strictEqual(res.kind, 'rateLimited');
  assert.strictEqual(res.retryAfterSec, 5);
});

t('transliteration follows each delivered line including search fallback', () => {
  const payload = { type: 'line', lyrics: [
    { time: 1000, text: '箱', transliteration: { text: 'hako', lang: 'ja-Latn' } },
    { time: 2000, text: '紙', transliteration: { bad: 'kami' } }
  ] };
  const fetch = url => mockResponse(200, url.includes('songlist') ? [] : payload);
  const mod = loadModule(lyricsCode, { fetch });
  const result = mod.execute({ id: 'title=A' }).ok;
  assert.strictEqual(result.data, '[00:01.00] 箱\n[00:02.00] 紙');
  assert.deepStrictEqual(result.romanized, { data: '[00:01.00] hako' });
  const inline = loadModule(searchCode, { fetch }).execute({ title: 'A', artist: 'B' }).ok[0];
  assert.strictEqual(inline.lyrics, result.data);
  assert.deepStrictEqual(inline.romanized, result.romanized);
  payload.type = 'static';
  assert.strictEqual(mod.formatLyricsPlus(payload).romanized, undefined);
  payload.lyrics[1].transliteration = { text: 'kami' };
  assert.strictEqual(mod.formatLyricsPlus(payload).romanized.data, 'hako\nkami');
});

t('application errors are not empty results', () => {
  const fetch = () => mockResponse(200, { success: false, error: { status: 500 } });
  assert.strictEqual(loadModule(lyricsCode, { fetch }).execute({ id: 'title=A' }).kind, 'server');
});

t('direct fallback takes length, title and artist from the service, never our echo', () => {
  const payload = {
    type: 'line',
    lyrics: [{ time: 1000, text: 'a' }],
    // The live service repeats the queried duration here.
    processingTime: { selectedSongMetadata: { title: 'Picked Song', artist: 'Picked Artist', duration: 200 } },
  };
  const fetch = (url) => mockResponse(200, url.includes('songlist') ? { results: [] } : payload);
  const run = () => loadModule(searchCode, { fetch }).execute({ title: 'a', artist: 'b', durationMs: 200000 }).ok[0];

  const picked = run();
  assert.strictEqual(picked.title, 'Picked Song');
  assert.strictEqual(picked.artist, 'Picked Artist');
  assert.ok(!('durationMs' in picked));

  payload.metadata = { title: 'Meta Song', artist: 'Meta Artist', totalDuration: '3:21.570' };
  const meta = run();
  assert.strictEqual(meta.title, 'Meta Song');
  assert.strictEqual(meta.artist, 'Meta Artist');
  assert.strictEqual(meta.durationMs, 201570);
});

t('word times: repeats, Japanese, pauses, untimed syllables, backwards times', () => {
  const payload = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_DIR, 'lyrics_word_timing.json'), 'utf8')
  );
  const data = loadModule(lyricsCode, {}).formatLyricsPlus(payload).data;
  assert.strictEqual(stripTags(data), baseline('lyrics_word_timing'));
  assert.deepStrictEqual(data.split('\n'), [
    // 99 ms of silence gets no closing mark, 100 ms does.
    '[00:01.00] <00:01.00>Blue <00:01.50>tin <00:01.80>blue<00:02.00> <00:02.10>tin<00:02.50>',
    '[00:04.00] <00:04.00>青い<00:04.30>はこ<00:04.60><00:04.70>と　<00:05.00>かみ<00:05.50>',
    '[00:06.00] <00:06.00>oh <00:06.50>paper and<00:06.70> <00:07.00>string',
    '[00:09.50] late early',
    '[00:12.00] no syllables here',
  ]);
});

t('a line the words do not cover, or with a literal tag, stays untagged', () => {
  const { writeWords } = loadModule(lyricsCode, {});
  const word = (text, beginMs) => ({ text, beginMs, endMs: beginMs + 100, timed: true });
  assert.strictEqual(writeWords(0, 'paper string', [word('paper ', 0), word('tin', 200)]), 'paper string');
  assert.strictEqual(writeWords(0, 'paper string', [word('paper', 0)]), 'paper string');
  assert.strictEqual(writeWords(0, 'paper string', [word('string', 0)]), 'paper string');
  assert.strictEqual(writeWords(0, 'a <00:01> b', [word('a ', 0), word('<00:01> ', 200), word('b', 400)]), 'a <00:01> b');
});

t('songlist keeps entries without usable artwork and requests no images', () => {
  const apple = 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/3b/c3/0f/album.jpg/300x300bb.jpg';
  const deezer = searchFixture.results[0].albumArtUrl;
  const rgb = apple.replace('album.jpg', '23UM1IM10682.rgb.jpg');
  const png = apple.replace('is1-', 'is2-').replace('album.jpg', '692531730350.png');
  const empty = deezer.replace(/[a-f0-9]{32}/, '0'.repeat(32));
  const results = [apple, rgb, png, deezer, empty, undefined, 'https://example.org/default.jpg'].map(
    (albumArtUrl, i) => ({ title: 'T' + i, artist: 'A', albumArtUrl })
  );
  let calls = 0;
  const mod = loadModule(searchCode, { fetch: () => {
    calls++;
    return mockResponse(200, { results });
  } });
  const items = mod.execute({ title: 'T', artist: 'A' }).ok;
  assert.strictEqual(calls, 1);
  assert.deepStrictEqual(items.map(i => i.artworkUrl), [
    apple, rgb, png, deezer.replace('1000x1000', '250x250'), undefined, undefined, undefined
  ]);
});

console.log('check_binilyrics_lyrics: ' + n + ' tests passed');
console.log('ok');
