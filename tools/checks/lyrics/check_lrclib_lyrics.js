// Offline unit tests for src/lyrics/lrclib: `node tools/checks/lyrics/check_lrclib_lyrics.js`.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
{
  const { runScript } = require('../../harness/script_runner');
  const lookup = records => runScript('lyrics/lrclib', 'search.js', { title: 'T', artist: 'A' },
    url => ({ json: url.includes('track_name=') ? {} : records })).result;
  assert.strictEqual(lookup([]).kind, 'invalidResponse');
  const track = { id: 101, artistName: 'A', trackName: 'T', plainLyrics: 'line' };
  assert.strictEqual(lookup([track]).data[0].id, '101');
}

for (const id of ['title=', '../a/b']) {
  const { runScript } = require('../../harness/script_runner');
  const { result } = runScript('lyrics/lrclib', 'lyrics.js', { id }, () => assert.fail('invalid ID reached fetch'));
  assert.strictEqual(result.kind, 'invalidResponse');
}


const DIR = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'lrclib');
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
  const factory = new Function('Response', 'fetch', inlined + '\nreturn { execute };');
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
  assert.strictEqual(manifest.metadata.name, 'LRCLIB');
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

t('search by text query', () => {
  const calls = [];
  const fetch = (url, opts) => {
    calls.push({ url, opts });
    return mockResponse(200, [
      {
        id: 101,
        trackName: 'Shape of You',
        artistName: 'Ed Sheeran',
        albumName: 'Divide',
        duration: 235.1,
        syncedLyrics: '[00:10.00] Club line',
        plainLyrics: 'Club line',
      },
    ]);
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ text: 'Shape of You' });

  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].url, 'https://lrclib.net/api/search?q=Shape%20of%20You');
  assert.deepStrictEqual(res.ok, [
    {
      id: '101',
      title: 'Shape of You',
      artist: 'Ed Sheeran',
      album: 'Divide',
      durationMs: 235100,
      lyrics: '[00:10.00] Club line',
    },
  ]);
});

t('search by tags fallback chain', () => {
  const calls = [];
  const fetch = (url) => {
    calls.push(url);
    if (url.includes('track_name=')) {
      return mockResponse(200, []); // empty first
    }
    return mockResponse(200, [
      {
        id: 202,
        trackName: 'Bad Habits',
        artistName: 'Ed Sheeran',
        instrumental: false,
        plainLyrics: 'Bad habits lead to late nights',
      },
    ]);
  };
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ title: 'Bad Habits', artist: 'Ed Sheeran' });

  assert.strictEqual(calls.length, 2);
  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].title, 'Bad Habits');
  assert.strictEqual(res.ok[0].lyrics, 'Bad habits lead to late nights');
});

t('search leaves lyrics out for instrumental items', () => {
  const fetch = () => mockResponse(200, [
    { id: 404, trackName: 'Intro', artistName: 'Band', instrumental: true, plainLyrics: '' },
  ]);
  const mod = loadModule(searchCode, { fetch });
  const res = mod.execute({ text: 'Intro' });
  assert.strictEqual(res.ok.length, 1);
  assert.strictEqual(res.ok[0].lyrics, undefined);
});

t('lyrics.js fetches synced lyrics', () => {
  const fetch = (url) => {
    assert.strictEqual(url, 'https://lrclib.net/api/get/101');
    return mockResponse(200, {
      id: 101,
      trackName: 'Song',
      syncedLyrics: '[00:05.00] Hello world',
    });
  };
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '101' });
  assert.deepStrictEqual(res.ok, {
    data: '[00:05.00] Hello world',
    type: 'lrc',
  });
});

t('lyrics.js handles instrumental', () => {
  const fetch = () => mockResponse(200, { id: 303, instrumental: true });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '303' });
  assert.deepStrictEqual(res.ok, { instrumental: true });
});

t('lyrics.js handles 404 not found', () => {
  const fetch = () => mockResponse(404, { message: 'Not found' });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '999999' });
  assert.strictEqual(res.ok, null);
});

t('handles rate limit 429', () => {
  const fetch = () => mockResponse(429, {}, { 'retry-after': '5' });
  const mod = loadModule(lyricsCode, { fetch });
  const res = mod.execute({ id: '101' });
  assert.strictEqual(res.kind, 'rateLimited');
  assert.strictEqual(res.retryAfterSec, 5);
});

// Invented fixtures; baseline.json is what version 4 answered for them.
const FIX = path.join(__dirname, '..', '..', 'fixtures', 'lrclib');
const items = JSON.parse(fs.readFileSync(path.join(FIX, 'search.json'), 'utf8'));
const baseline = JSON.parse(fs.readFileSync(path.join(FIX, 'baseline.json'), 'utf8'));
const strip = (s) => s.replace(/<\d{2}:\d{2}\.\d{2}>/g, '');
// The one fixture line that arrives already tagged keeps that tag in both.
const stripAll = (o) => JSON.parse(JSON.stringify(o), (k, v) => (typeof v === 'string' ? strip(v) : v));
const answer = (code, body, arg) => loadModule(code, { fetch: () => mockResponse(200, body) }).execute(arg).ok;
const lyricsOf = (item) => answer(lyricsCode, item, { id: String(item.id) });

t('without tags, both scripts answer as version 4 did', () => {
  assert.deepStrictEqual(stripAll(answer(searchCode, items, { text: 'x' })), stripAll(baseline.search));
  assert.deepStrictEqual(stripAll(items.map(lyricsOf)), stripAll(baseline.lyrics));
});

t('only agreeing lines get word times', () => {
  const lines = lyricsOf(items[0]).data.split('\n');
  const old = baseline.lyrics[0].data.split('\n');
  assert.strictEqual(lines[0], '[00:01.00] <00:01.00>green <00:01.30>lanterns <00:01.60>drift<00:03.00>');
  assert.strictEqual(lines[1], "[00:05.00] <00:05.00>don't <00:05.30>wake <00:05.60>the <00:05.90>harbour<00:07.00>");
  assert.strictEqual(lines[2], '[00:09.00] <00:09.04>"quiet" <00:09.34>tin <00:09.64>moon<00:11.04>');
  assert.strictEqual(lines[3], '[00:13.00] <00:13.00>seven <00:13.20>paper <00:13.50>boats<00:14.90>');
  assert.strictEqual(lines[10], '[00:41.00] <00:41.00>twin <00:41.30>line<00:43.00>');
  assert.strictEqual(lines[12], '[00:45.00] <00:45.00>no <00:45.30>ending <00:45.60>here');
  assert.strictEqual(lines[14], '[00:53.00] <00:53.00>last <00:53.30>amber <00:53.60>kite<00:55.00>');
  [4, 5, 6, 7, 8, 9, 11, 13, 15].forEach((i) => assert.strictEqual(lines[i], old[i], 'line ' + i));
});

t('search carries the same tagged lyrics as lyrics.js', () => {
  const found = answer(searchCode, items, { text: 'x' });
  assert.strictEqual(found[0].lyrics, lyricsOf(items[0]).data);
});

t('no word times, no file or an unreadable file keep the old answer', () => {
  [1, 2, 3, 4, 5].forEach((i) => assert.deepStrictEqual(lyricsOf(items[i]), baseline.lyrics[i]));
  assert.deepStrictEqual(lyricsOf({ ...items[0], lyricsfile: 7 }), baseline.lyrics[0]);
});

t('tagged data over 1 MiB falls back', () => {
  const big = (n) => {
    const text = 'x'.repeat(n);
    return {
      id: 9,
      trackName: 'Big',
      syncedLyrics: '[00:01.00] ' + text,
      lyricsfile: 'lines:\n- text: ' + text + '\n  start_ms: 1000\n  words:\n  - text: ' + text + '\n    start_ms: 1000\n',
    };
  };
  const limit = 1024 * 1024;
  const fits = big(limit - 21);
  assert.strictEqual(lyricsOf(fits).data.length, limit);
  const over = big(limit - 20);
  assert.strictEqual(lyricsOf(over).data, over.syncedLyrics);
});

const record = (synced, file) => ({ id: 9, trackName: 'T', syncedLyrics: synced, lyricsfile: file });
const oneWord = (text, ms) => '  start_ms: ' + ms + '\n  words:\n  - text: ' + text + '\n    start_ms: ' + ms + '\n';

t('a line that starts with another key does not change the one before', () => {
  const file = 'lines:\n- text: a\n' + oneWord('a', 1000) + '  end_ms: 1900\n- start_ms: 5000\n  text: b\n  end_ms: 6000\n';
  assert.strictEqual(lyricsOf(record('[00:01.00] a', file)).data, '[00:01.00] <00:01.00>a<00:01.90>');
});

t('a file over 1000 lines is left alone', () => {
  const file = (n) => 'lines:\n' + ('- text: a\n' + oneWord('a', 1000)).repeat(n);
  assert.ok(lyricsOf(record('[00:01.00] a', file(1000))).data.includes('<'));
  assert.strictEqual(lyricsOf(record('[00:01.00] a', file(1001))).data, '[00:01.00] a');
});

t('CRLF file, keys after the lines block, and an untimed first word', () => {
  const crlf = ('lines:\n- text: a\n' + oneWord('a', 1000)).replace(/\n/g, '\r\n');
  assert.strictEqual(lyricsOf(record('[00:01.00] a', crlf)).data, '[00:01.00] <00:01.00>a');
  const after = 'lines:\n- text: a\n' + oneWord('a', 1000) + 'plain:\n  end_ms: 2000\n';
  assert.strictEqual(lyricsOf(record('[00:01.00] a', after)).data, '[00:01.00] <00:01.00>a');
  const untimed = "lines:\n- text: a b\n  start_ms: 1000\n  words:\n  - text: 'a '\n  - text: b\n    start_ms: 1500\n";
  assert.strictEqual(lyricsOf(record('[00:01.00] a b', untimed)).data, '[00:01.00] <00:01.00>a <00:01.50>b');
});

t('a source tag cut between two words is left alone', () => {
  const file = "lines:\n- text: a<00:05.00>b\n  start_ms: 1000\n  words:\n  - text: 'a<00:'\n    start_ms: 1000\n  - text: 05.00>b\n    start_ms: 1500\n";
  assert.strictEqual(lyricsOf(record('[00:01.00] a<00:05.00>b', file)).data, '[00:01.00] a<00:05.00>b');
});

t('search stays under the 2 MiB answer cap', () => {
  const line = 'word '.repeat(20).trim();
  const times = Array.from({ length: 800 }, (_, i) => i);
  const stamp = (i) => String(Math.floor(i / 60)).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + '.00';
  const item = {
    trackName: 'Big',
    syncedLyrics: times.map((i) => '[' + stamp(i) + '] ' + line).join('\n'),
    lyricsfile:
      'lines:\n' +
      times
        .map((i) => '- text: ' + line + '\n  start_ms: ' + i * 1000 + '\n  words:\n' +
          line.split(' ').map((w) => "  - text: '" + w + " '\n    start_ms: " + i * 1000 + '\n').join(''))
        .join(''),
  };
  const many = Array.from({ length: 20 }, (_, i) => ({ ...item, id: i + 1 }));
  const found = answer(searchCode, many, { text: 'x' });
  assert.ok(Buffer.byteLength(JSON.stringify(found)) <= 2 * 1024 * 1024);
  assert.ok(found[0].lyrics.includes('<00:00.00>'));
  assert.strictEqual(found[19].lyrics, item.syncedLyrics);
});

console.log('check_lrclib_lyrics: ' + n + ' tests passed');
