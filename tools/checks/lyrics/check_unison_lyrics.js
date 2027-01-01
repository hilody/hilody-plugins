// Offline unit tests for src/lyrics/unison: `node tools/checks/lyrics/check_unison_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
for (const id of ['title=', '../a/b']) {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('lyrics/unison', 'lyrics.js', { id }, () => assert.fail('invalid ID reached fetch'));
  assert.strictEqual(result.kind, 'invalidResponse');
}


const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'unison');
const FIXTURE_DIR = path.join(__dirname, '..', '..', 'fixtures', 'unison');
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

const blindingLightsFixture = JSON.parse(
  fs.readFileSync(path.join(FIXTURE_DIR, 'blinding_lights.json'), 'utf8')
);

// The app's word tag; `baseline` files are what version 3 returned.
const stripTags = (s) => s.replace(/<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g, '');
const read = (name) => fs.readFileSync(path.join(FIXTURE_DIR, name), 'utf8');
const baseline = (name) => read(name + '.baseline.lrc').replace(/\n$/, '');
const format = (fmt, lyrics) =>
  loadModule(lyricsCode, {
    fetch: () => mockResponse(200, { success: true, data: { id: 9, format: fmt, lyrics } }),
  }).execute({ id: '9' }).ok.data;

const Response = {
  success: (data) => ({ ok: data === undefined ? null : data }),
  error: (message, options) => ({ error: String(message), ...(options || {}) }),
};

function loadModule(code, { fetch }) {
  const inlined = code.replace(/^\s*load\(['"]common\.js['"]\);?\s*$/gm, commonCode);
  const factory = new Function(
    'Response',
    'fetch',
    inlined + '\nreturn { execute, parseTtmlLines, ttmlToLyrics, cleanLrc, decodeXmlEntities, parseTtmlTime, formatLrcTime, writeWords };'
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
  assert.strictEqual(manifest.metadata.name, 'Unison');
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.version, 6);
  assert.strictEqual(manifest.metadata.author, 'hilody');
  assert.deepStrictEqual(manifest.metadata.languages, ['*']);
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

t('search.js parses the recorded TTML shape (own words)', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, blindingLightsFixture);
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({
    title: 'Blinding Lights',
    artist: 'The Weeknd',
    album: 'Blinding Lights',
    durationMs: 200000,
  });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(
    calls[0],
    'https://unison.betterlyrics.org/lyrics?song=Blinding%20Lights&artist=The%20Weeknd&duration=200&album=Blinding%20Lights'
  );
  assert.strictEqual(res.ok.length, 1);
  const item = res.ok[0];
  assert.strictEqual(item.id, '19301');
  assert.strictEqual(item.title, 'Blinding Lights');
  assert.strictEqual(item.artist, 'The Weeknd');
  assert.strictEqual(item.album, 'Blinding Lights');
  assert.strictEqual(item.durationMs, 201573);
  assert.ok(typeof item.lyrics === 'string' && item.lyrics.length > 100);

  assert.strictEqual(stripTags(item.lyrics), baseline('blinding_lights'));
  assert.ok(item.lyrics.startsWith('[00:27.44] <00:27.44>Seven '), item.lyrics.slice(0, 80));
  const lines = stripTags(item.lyrics).split('\n');
  assert.strictEqual(lines[0], '[00:27.44] Seven paper boxes wait');
  assert.strictEqual(lines[1], '[00:30.23] beside the quiet window while two green lampscount');
  assert.strictEqual(lines[2], '[00:32.92] the slow rain over an empty street and nobodyhurries');
});

t('lyrics.js fetches by ID and returns LRC', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    return mockResponse(200, blindingLightsFixture);
  };
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '19301' });

  assert.deepStrictEqual(calls, ['https://unison.betterlyrics.org/lyrics/19301']);
  assert.strictEqual(res.ok.type, 'lrc');
  assert.ok(stripTags(res.ok.data).startsWith('[00:27.44] Seven paper boxes wait'));
});

t('TTML edge cases: no-space spans, background vocals, entities, timestamps, instrumental gaps', () => {
  const ttml = `
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
  <head><metadata><ttm:title>Edge Case &amp; Test</ttm:title></metadata></head>
  <body dur="00:02:10.500">
    <div begin="0:05.000" end="2:00.000">
      <!-- instrumental gap self-closing and empty -->
      <p begin="0:05.000" end="0:10.000"/>
      <p begin="0:10.000" end="0:12.000">   </p>
      <!-- words without spaces between spans + line start from first word -->
      <p begin="0:12.000" end="0:15.000" ttm:agent="v1"><span begin="0:12.345" end="0:12.600">to</span><span begin="0:12.600" end="0:13.000">gether</span> <span begin="0:13.100" end="0:13.500">for</span><span begin="0:13.500" end="0:14.000">ever</span></p>
      <!-- background vocals nested inside main line -->
      <p begin="1:02.345" end="1:06.000" ttm:agent="v1"><span begin="1:02.345" end="1:03.000">Hello</span> <span ttm:role="x-bg">(<span begin="1:03.100" end="1:03.500">yeah</span> <span begin="1:03.500" end="1:04.000">oh</span>)</span> <span begin="1:04.100" end="1:05.000">world</span></p>
      <!-- background-vocal-only line should be omitted -->
      <p begin="1:06.500" end="1:08.000"><span ttm:role="x-bg">(<span begin="1:06.500" end="1:08.000">ooh</span>)</span></p>
      <!-- XML entities and single-pass &amp;lt; -->
      <p begin="62.345" end="65.000"><span begin="62.345" end="63.000">Rock &amp; Roll</span> <span begin="63.100" end="63.500">&lt;3</span> <span begin="63.600" end="64.000">&quot;It&apos;s&#x20;OK&quot;</span> <span begin="64.100" end="64.500">&amp;lt;raw&amp;gt;</span></p>
      <!-- hh:mm:ss.fff timestamp and translation span ignored -->
      <p begin="00:01:09.999" end="00:01:12.000"><span begin="00:01:09.999" end="00:01:11.000">Carry</span><span ttm:role="x-translation">Ignored translation</span></p>
      <!-- line-synced p with no spans -->
      <p begin="75.500" end="78.000">Plain line synced &amp; clean</p>
      <!-- nested timed spans with spaces between children -->
      <p begin="80.000" end="83.000"><span begin="80.000" end="83.000"><span begin="80.100" end="81.000">Nested</span> <span begin="81.100" end="82.000">spans</span></span></p>
    </div>
  </body>
</tt>`;

  const mod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, { success: true, data: { id: 1, format: 'ttml', lyrics: ttml } }),
  });

  const parsed = mod.parseTtmlLines(ttml);
  assert.strictEqual(parsed.length, 6);
  assert.strictEqual(parsed[0].words.length, 4);
  assert.strictEqual(parsed[1].bgWords.length, 2);

  const res = mod.execute({ id: '1' });
  assert.strictEqual(res.ok.type, 'lrc');
  assert.deepStrictEqual(stripTags(res.ok.data).split('\n'), [
    '[00:12.35] together forever',
    '[01:02.35] Hello world',
    '[01:02.35] Rock & Roll <3 "It\'s OK" &lt;raw&gt;',
    '[01:10.00] Carry',
    '[01:15.50] Plain line synced & clean',
    '[01:20.10] Nested spans',
  ]);
});

t('enhanced LRC format keeps word tags', () => {
  const enhanced = '[00:10.00] <00:10.00>Hello <00:10.50>world <00:11.00>again\n[00:15.20] <00:15.200>Second line\n[00:20.00]   \n';
  const mod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, { success: true, data: { id: 2, format: 'lrc', lyrics: enhanced } }),
  });
  const res = mod.execute({ id: '2' });
  assert.deepStrictEqual(res.ok, {
    data: '[00:10.00] <00:10.00>Hello <00:10.50>world <00:11.00>again\n[00:15.20] <00:15.200>Second line',
    type: 'lrc',
  });
});

t('plain text format returns txt', () => {
  const mod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, { success: true, data: { id: 3, format: 'plain', lyrics: 'Line one\r\nLine two\n' } }),
  });
  const res = mod.execute({ id: '3' });
  assert.deepStrictEqual(res.ok, {
    data: 'Line one\nLine two',
    type: 'txt',
  });
});

t('404 and empty results handled cleanly', () => {
  const fetch404 = () => mockResponse(404, { success: false, error: 'Lyrics not found' });
  const searchMod = loadModule(searchCode, { fetch: fetch404 });
  assert.deepStrictEqual(searchMod.execute({ title: 'No Song', artist: 'No Artist' }).ok, []);

  const lyricsMod = loadModule(lyricsCode, { fetch: fetch404 });
  assert.strictEqual(lyricsMod.execute({ id: '999999' }).ok, null);

  const emptyLyricsMod = loadModule(lyricsCode, {
    fetch: () => mockResponse(200, { success: true, data: { id: 4, format: 'ttml', lyrics: '<tt><body></body></tt>' } }),
  });
  assert.strictEqual(emptyLyricsMod.execute({ id: '4' }).ok, null);
});

t('manual text search splits on dash and falls back to swapped order', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    if (url.includes('song=Blinding%20Lights&artist=The%20Weeknd')) {
      return mockResponse(200, blindingLightsFixture);
    }
    return mockResponse(404, { success: false });
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ text: 'The Weeknd - Blinding Lights' });
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].id, '19301');

  const noDash = mod.execute({ text: 'Blinding Lights' });
  assert.deepStrictEqual(noDash.ok, []);
});

t('handles rate limit 429', () => {
  const fetch = () => mockResponse(429, {}, { 'retry-after': '7' });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '19301' });
  assert.strictEqual(res.kind, 'rateLimited');
  assert.strictEqual(res.retryAfterSec, 7);
});

t('inline and keyed Apple readings inherit original times', () => {
  const mod = loadModule(lyricsCode, {});
  const head = '<head><itunes:transliterations><transliteration><text for="L2"><span>ha</span>ko</text>' +
    '<text for="L9">ignore</text></transliteration></itunes:transliterations></head>';
  const body = '<p begin="1s">紙<span ttm:role="x-roman"><span>kami</span></span></p>' +
    '<p begin="2s" itunes:key="L2">箱</p><p begin="3s"><odd>窓</odd></p>';
  const result = mod.ttmlToLyrics('<tt>' + head + '<body>' + body + '</body></tt>');
  assert.strictEqual(result.data, '[00:01.00] 紙\n[00:02.00] 箱\n[00:03.00] 窓');
  assert.strictEqual(result.romanized.data, '[00:01.00] kami\n[00:02.00] hako');
  assert.strictEqual(mod.ttmlToLyrics(body.replace(/ begin=".*?"/g, '')).romanized, undefined);
});

t('unprefixed Apple readings reach both lyrics and inline search', () => {
  const ttml = '<tt><head><metadata><iTunesMetadata xmlns="urn:sample">' +
    '<translations><translation><text for="L1">Paper</text></translation></translations>' +
    '<transliterations><transliteration><text for="L1">kami</text></transliteration></transliterations>' +
    '</iTunesMetadata></metadata></head><body><p begin="1s" itunes:key="L1">紙</p></body></tt>';
  const fetch = () => mockResponse(200, { success: true,
    data: { id: 7, song: 'A', artist: 'B', format: 'ttml', lyrics: ttml } });
  const lyrics = loadModule(lyricsCode, { fetch }).execute({ id: '7' }).ok;
  assert.strictEqual(lyrics.romanized.data, '[00:01.00] kami');
  const inline = loadModule(searchCode, { fetch }).execute({ title: 'A', artist: 'B' }).ok[0];
  assert.strictEqual(inline.lyrics, lyrics.data);
  assert.deepStrictEqual(inline.romanized, lyrics.romanized);
});

t('application errors are not empty results', () => {
  const fetch = () => mockResponse(200, { success: false, error: { status: 500 } });
  assert.strictEqual(loadModule(lyricsCode, { fetch }).execute({ id: '1' }).kind, 'server');
});

t('search.js never echoes the input duration', () => {
  const data = { id: 1, song: 'Source Song', artist: 'Source Artist', format: 'lrc', lyrics: '[00:01.00] a' };
  const mod = loadModule(searchCode, { fetch: () => mockResponse(200, { success: true, data }) });
  const res = mod.execute({ title: 'A', artist: 'B', durationMs: 200000 });
  assert.strictEqual(res.ok[0].title, 'Source Song');
  assert.ok(!('durationMs' in res.ok[0]));
});

t('TTML word times: repeats, Japanese, pauses, untimed text, backwards times', () => {
  const data = format('ttml', read('word_timing.ttml'));
  assert.strictEqual(stripTags(data), baseline('word_timing'));
  assert.deepStrictEqual(data.split('\n'), [
    // 99 ms of silence gets no closing mark, 100 ms does.
    '[00:01.00] <00:01.00>Blue <00:01.50>tin <00:01.80>blue<00:02.00> <00:02.10>tin<00:02.50>',
    '[00:04.00] <00:04.00>青い<00:04.30>はこ<00:04.60><00:04.70>と <00:05.00>かみ<00:05.50>',
    '[00:06.50] <00:06.50>oh <00:06.50>paper and<00:06.70> <00:07.00>string',
    '[00:09.50] late early',
    '[00:12.00] no spans here',
  ]);
});

t('word tags stay at their place around collapsed and trimmed spaces', () => {
  const data = format('lrc', read('enhanced.lrc'));
  assert.strictEqual(stripTags(data), stripTags(baseline('enhanced')));
  assert.deepStrictEqual(data.split('\n'), [
    '[00:10.00] <00:10.00>Blue <00:10.50>tin <00:11.00>box<00:11.40>',
    '[00:12.00] <00:12.00>Paper <00:12.50>and <00:12.90><00:13.00>string',
    '[00:14.00][00:30.00] <00:14.00>twice <00:14.50>over',
    '[00:16.00] <0:16>old <00:16:50>marks <00:16.900>here',
    '[00:21.00] <00:21.00>wide　<00:21.50>gap',
    'untimed row',
    '[00:23.00] 1 <2 <00:23.10>3',
    '[00:24.00] no tags at all',
  ]);
});

t('a source tag cut between two words is left alone', () => {
  const ttml = '<tt><body><div><p begin="1.0s" end="3.0s"><span begin="1.0s" end="1.5s">a&lt;00:</span>' +
    '<span begin="1.5s" end="2.0s">05.00&gt;b</span></p></div></body></tt>';
  assert.strictEqual(format('ttml', ttml), '[00:01.00] a<00:05.00>b');
});

t('a word tag before the line time drops the word tags of that line', () => {
  assert.strictEqual(format('lrc', '<00:09.00>[00:10.00] Blue <00:10.50>tin'), '[00:10.00] Blue tin');
});

t('a TTML line the words do not cover, or with a literal tag, stays untagged', () => {
  const { writeWords } = loadModule(lyricsCode, {});
  const word = (text, beginMs) => ({ text, beginMs, endMs: beginMs + 100 });
  assert.strictEqual(writeWords(0, 'paper string', [word('paper', 0), word('tin', 200)]), 'paper string');
  assert.strictEqual(writeWords(0, 'paper string', [word('paper', 0)]), 'paper string');
  assert.strictEqual(writeWords(0, 'paper string', [word('string', 0)]), 'paper string');
  assert.strictEqual(writeWords(0, 'a <00:01> b', [word('a', 0), word('<00:01>', 200), word('b', 400)]), 'a <00:01> b');
});

console.log('check_unison_lyrics: ' + n + ' tests passed');
console.log('ok');
