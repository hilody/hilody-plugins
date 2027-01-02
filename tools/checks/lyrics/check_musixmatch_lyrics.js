// Smoke test of src/lyrics/musixmatch/src/lyrics.js and search.js: `node tools/checks/lyrics/check_musixmatch_lyrics.js`.
// Set LIVE=1 to run the live network tests too.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'musixmatch');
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

async function testAsync(name, fn) {
  await fn();
  n++;
  console.log(`✓ ${name}`);
}

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Musixmatch');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

// 2. Token management
test('token management: config override > storage > default', () => {
  const store = {};
  const mockConfig = {};
  const Response = {
    error: (msg, opts) => ({ error: msg, ...opts }),
    success: (v) => ({ ok: v }),
  };
  const g = {
    Response,
    localConfig: { getItem: (k) => mockConfig[k] || null },
    localStorage: {
      getItem: (k) => store[k] || null,
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    fetch: () => ({ status: 401 }),
  };

  const env = new Function(...Object.keys(g), commonCode + '\nreturn { getToken, DEFAULT_TOKEN };')(...Object.values(g));
  
  // Default fallback when fetch fails and no cache/config
  const tok1 = env.getToken(false);
  assert.strictEqual(tok1, env.DEFAULT_TOKEN);
  assert.strictEqual(store.mxm_token, undefined);

  // Cached token in localStorage
  store.mxm_token = 'cached_token_123';
  const tok2 = env.getToken(false);
  assert.strictEqual(tok2, 'cached_token_123');

  // Config override takes priority
  mockConfig.userToken = 'custom_user_token';
  const tok3 = env.getToken(false);
  assert.strictEqual(tok3, 'custom_user_token');
});

// 3. stripCredits and cleanLrc
test('stripCredits removes disclaimers and headers but preserves content', () => {
  const Response = {
    error: (msg, opts) => ({ error: msg, ...opts }),
    success: (v) => ({ ok: v }),
  };
  const g = {
    Response,
    localConfig: { getItem: () => null },
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  };

  const env = new Function(...Object.keys(g), commonCode + '\nreturn { stripCredits, cleanLrc };')(...Object.values(g));

  const sample = 
`[ti:Song Title]
[ar:Artist]
[00:01.00] Lyrics by: John Doe
[00:04.00] Hello world
[00:08.00] In the end
[00:15.00] ******* This Lyrics is NOT for Commercial use *******
[00:20.00] (1409618588523)`;

  const cleaned = env.stripCredits(sample);
  assert.ok(cleaned.includes('[00:04.00] Hello world'));
  assert.ok(cleaned.includes('[00:08.00] In the end'));
  assert.ok(!cleaned.includes('Lyrics by: John Doe'));
  assert.ok(!cleaned.includes('This Lyrics is NOT for Commercial use'));
  assert.ok(!cleaned.includes('1409618588523'));
});

test('search keeps songs without covers and makes no image requests', () => {
  const { runScript } = require('../../harness/script_runner');
  const art = 'https://s.mxmcdn.net/images-storage/albums5/0/4/9/5/9/4/82495940_350_350.jpg';
  const images = [art, '', undefined, 'https://s.mxmcdn.net/images-storage/albums5/0/4/9/5/9/4/nocover.png',
    art.replace('https:', 'http:'), art.replace('s.mxmcdn.net', 'example.org')];
  const rows = images.map((album_coverart_350x350, i) => ({
    track: { track_id: i + 1, track_name: 'T', artist_name: 'A', has_lyrics: 1, album_coverart_350x350 }
  }));
  const found = runScript('lyrics/musixmatch', 'search.js', { text: 'T' },
    () => ({ json: { message: { header: { status_code: 200 }, body: { track_list: rows } } } }), { storage: { mxm_token: 't' } });
  assert.strictEqual(found.calls.length, 1);
  assert.deepStrictEqual(found.result.data.map(i => i.artworkUrl),
    [art, undefined, undefined, undefined, undefined, undefined]);
});

// 4. search.js mapping and filtering
test('search.js maps tracks and filters tracks without lyrics', () => {
  const mockTrackList = [
    {
      track: {
        commontrack_id: 101,
        track_name: 'Has Lyrics',
        artist_name: 'Artist 1',
        album_name: 'Album 1',
        track_length: 180,
        has_subtitles: 1,
        has_lyrics: 1,
        instrumental: 0,
      }
    },
    {
      track: {
        commontrack_id: 102,
        track_name: 'Instrumental Track',
        artist_name: 'Artist 2',
        track_length: 210,
        has_subtitles: 0,
        has_lyrics: 0,
        instrumental: 1,
      }
    },
    {
      track: {
        commontrack_id: 103,
        track_name: 'No Lyrics At All',
        artist_name: 'Artist 3',
        has_subtitles: 0,
        has_lyrics: 0,
        instrumental: 0,
      }
    }
  ];

  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };

  const g = {
    load() {},
    Response,
    localConfig: { getItem: () => null },
    localStorage: { getItem: () => 'valid_token', setItem: () => {}, removeItem: () => {} },
    fetch: (url, opts) => ({
      status: 200,
      json: () => ({
        message: {
          header: { status_code: 200 },
          body: { track_list: mockTrackList }
        }
      })
    })
  };

  const fullSearch = commonCode + '\n' + searchCode;
  const fn = new Function(...Object.keys(g), fullSearch + '\nreturn execute;')(...Object.values(g));
  const res = fn({ title: 'Song', artist: 'Artist' });

  assert.strictEqual(res.ok.length, 2);
  assert.deepStrictEqual(res.ok[0], {
    id: '101',
    title: 'Has Lyrics',
    artist: 'Artist 1',
    album: 'Album 1',
    durationMs: 180000,
  });
  assert.deepStrictEqual(res.ok[1], {
    id: '102',
    title: 'Instrumental Track',
    artist: 'Artist 2',
    durationMs: 210000,
  });
});

// 5. lyrics.js execution (timed, plain, instrumental, null)
test('lyrics.js correctly handles timed, plain, instrumental, and 404', () => {
  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };

  function createEnv(fetchFn) {
    const g = {
      load() {},
      Response,
      localConfig: { getItem: () => null },
      localStorage: { getItem: () => 'token_123', setItem: () => {}, removeItem: () => {} },
      fetch: fetchFn,
    };
    const fullLyrics = commonCode + '\n' + lyricsCode;
    return new Function(...Object.keys(g), fullLyrics + '\nreturn execute;')(...Object.values(g));
  }

  // Case A: Timed subtitle available
  {
    const fn = createEnv((url) => {
      if (url.includes('track.subtitle.get')) {
        return {
          status: 200,
          json: () => ({
            message: {
              header: { status_code: 200 },
              body: { subtitle: { subtitle_body: '[00:05.00] Hello\n[00:10.00] World' } }
            }
          })
        };
      }
      return { status: 404, json: () => ({ message: { header: { status_code: 404 } } }) };
    });
    const res = fn({ id: '101' });
    assert.deepStrictEqual(res, { ok: { data: '[00:05.00] Hello\n[00:10.00] World', type: 'lrc' } });
  }

  // Case B: Instrumental header in subtitle response
  {
    const fn = createEnv((url) => {
      if (url.includes('track.subtitle.get')) {
        return {
          status: 200,
          json: () => ({
            message: {
              header: { status_code: 404, instrumental: 1 },
              body: {}
            }
          })
        };
      }
      return { status: 404, json: () => ({ message: { header: { status_code: 404 } } }) };
    });
    const res = fn({ id: '102' });
    assert.deepStrictEqual(res, { ok: { instrumental: true } });
  }

  // Case C: Subtitle 404, plain lyrics available
  {
    const fn = createEnv((url) => {
      if (url.includes('track.subtitle.get')) {
        return {
          status: 200,
          json: () => ({ message: { header: { status_code: 404 } }, body: {} })
        };
      }
      if (url.includes('track.lyrics.get')) {
        return {
          status: 200,
          json: () => ({
            message: {
              header: { status_code: 200 },
              body: { lyrics: { lyrics_body: 'Line 1\nLine 2', instrumental: 0 } }
            }
          })
        };
      }
      return { status: 404, json: () => ({ message: { header: { status_code: 404 } } }) };
    });
    const res = fn({ id: '103' });
    assert.deepStrictEqual(res, { ok: { data: 'Line 1\nLine 2', type: 'txt' } });
  }

  const fallback = createEnv(url => ({
    status: 200,
    json: () => ({ message: {
      header: { status_code: 200 },
      body: url.includes('track.lyrics.get') ? { lyrics: { lyrics_body: 'backup' } } : undefined,
    } }),
  }));
  assert.deepStrictEqual(fallback({ id: '101' }).ok, { type: 'txt', data: 'backup' });

  const missingHeader = createEnv(url => url.includes('track.subtitle.get')
    ? { status: 200, json: () => ({}) }
    : reply({ lyrics: { lyrics_body: 'backup' } }));
  assert.deepStrictEqual(missingHeader({ id: '101' }).ok, { type: 'txt', data: 'backup' });

  // Case D: Both 404
  {
    const fn = createEnv(() => ({
      status: 200,
      json: () => ({ message: { header: { status_code: 404 } }, body: {} })
    }));
    const res = fn({ id: '104' });
    assert.deepStrictEqual(res, { ok: null });
  }
});

// Word times. The baseline is the output of the plugin before word times.
const fixtureDir = path.join(__dirname, '..', '..', 'fixtures', 'musixmatch');
const fixture = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'word_timing.json'), 'utf8'));
const baseline = fs.readFileSync(path.join(fixtureDir, 'word_timing.baseline.lrc'), 'utf8');
const stripTags = (s) => s.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '');

function reply(body, status = 200, code = 200) {
  return { status, header: () => null, json: () => ({ message: { header: { status_code: code }, body } }) };
}

function wordEnv({ subtitle = fixture.subtitle, rich, store = { mxm_token: 't', mxm_richsync: '["7"]' } } = {}) {
  const calls = [];
  const timeouts = [];
  const g = {
    load() {},
    Response: { success: (v) => ({ ok: v }), error: (m, o) => ({ error: m, ...o }) },
    localConfig: { getItem: () => null },
    localStorage: {
      getItem: (k) => store[k] || null,
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: (k) => { delete store[k]; },
    },
    fetch: (url, o) => {
      const name = url.split('/').pop();
      calls.push(name);
      timeouts.push(o.timeout);
      if (name === 'track.subtitle.get') return reply({ subtitle: { subtitle_body: subtitle } });
      if (rich) return rich();
      return reply({ richsync: { richsync_body: JSON.stringify(fixture.richsync) } });
    },
  };
  const run = (code) => new Function(...Object.keys(g), commonCode + '\n' + code + '\nreturn execute;')(...Object.values(g));
  return { calls, timeouts, store, lyrics: run(lyricsCode), search: run(searchCode) };
}

test('word times: only matching lines are tagged, stripping tags gives the old text', () => {
  const env = wordEnv();
  const res = env.lyrics({ id: '7' });
  assert.strictEqual(res.ok.type, 'lrc');
  assert.strictEqual(stripTags(res.ok.data.replace('Say <00:01.00>', 'Say ')), baseline.replace('Say <00:01.00>', 'Say '));
  const got = res.ok.data.split('\n');
  const old = baseline.split('\n');
  assert.strictEqual(got[0], '[00:01.00] <00:01.00>Paper <00:01.45>boats<00:01.90> <00:02.20>drift<00:02.45>');
  assert.strictEqual(got[1], '[00:03.00]<00:03.00>Under <00:03.50>tin <00:03.70>moons<00:04.00>');
  for (const i of [2, 3, 4, 5, 6]) assert.strictEqual(got[i], old[i], 'line ' + i);
  assert.strictEqual(got[7], '[01:01.00] <01:01.00>Ngọn <01:01.55>đèn<01:01.90> <01:02.00>🌙<01:02.50>');
  assert.deepStrictEqual(env.calls, ['track.subtitle.get', 'track.richsync.get']);
});

test('word times: no request unless search said has_richsync and the subtitle is timed', () => {
  for (const env of [wordEnv({ store: { mxm_token: 't' } }), wordEnv({ store: { mxm_token: 't', mxm_richsync: 'bad' } })]) {
    assert.strictEqual(env.lyrics({ id: '7' }).ok.data, baseline);
    assert.deepStrictEqual(env.calls, ['track.subtitle.get']);
  }
  const plain = wordEnv({ subtitle: 'No times here' });
  assert.deepStrictEqual(plain.lyrics({ id: '7' }), { ok: { data: 'No times here', type: 'txt' } });
  assert.deepStrictEqual(plain.calls, ['track.subtitle.get']);
});

test('word times: every richsync failure keeps the old result and the token', () => {
  const failures = [
    () => { throw new Error('network'); },
    () => reply({}, 500),
    () => reply({}, 429),
    () => reply({}, 200, 401),
    () => reply({}, 200, 402),
    () => reply({}, 200, 404),
    () => reply({ richsync: { richsync_body: '{broken' } }),
    () => reply({ richsync: { richsync_body: '{}' } }),
  ];
  for (const rich of failures) {
    const env = wordEnv({ rich });
    assert.deepStrictEqual(env.lyrics({ id: '7' }), { ok: { data: baseline, type: 'lrc' } });
    assert.strictEqual(env.store.mxm_token, 't');
    assert.deepStrictEqual(env.calls, ['track.subtitle.get', 'track.richsync.get']);
  }
});

test('word times: only the extra richsync request has a short timeout', () => {
  const env = wordEnv();
  env.lyrics({ id: '7' });
  assert.deepStrictEqual(env.timeouts, [undefined, 5000]);
});

test('word times: a line end before its last word drops only the closing tag; string times add up', () => {
  const tagged = (line) => wordEnv({
    subtitle: '[00:01.00] ab cd',
    rich: () => reply({ richsync: { richsync_body: JSON.stringify([line]) } }),
  }).lyrics({ id: '7' }).ok.data;
  const l = [{ c: 'ab', o: 0 }, { c: ' ', o: 0.2 }, { c: 'cd', o: 0.5 }];
  const x = 'ab cd';
  assert.strictEqual(tagged({ ts: 1, te: 1.2, x, l }), '[00:01.00] <00:01.00>ab<00:01.20> <00:01.50>cd');
  const strings = l.map((t) => ({ c: t.c, o: String(t.o) }));
  assert.strictEqual(tagged({ ts: '1', te: '2', x, l: strings }), tagged({ ts: 1, te: 2, x, l }));
});

test('word times: a source tag cut between two words is left alone', () => {
  const rich = () => reply({ richsync: { richsync_body: JSON.stringify(
    [{ ts: 1, te: 2, x: 'a<00:05.00>b', l: [{ c: 'a<00:', o: 0 }, { c: '05.00>b', o: 0.5 }] }]) } });
  const subtitle = '[00:01.00] a<00:05.00>b';
  assert.strictEqual(wordEnv({ subtitle, rich }).lyrics({ id: '7' }).ok.data, subtitle);
});

test('word times: a tagged result over 1 MiB keeps the old one', () => {
  const big = baseline + '\n[02:00.00] ' + 'é'.repeat((1024 * 1024 - Buffer.byteLength(baseline) - 40) / 2 | 0);
  assert.strictEqual(wordEnv({ subtitle: big }).lyrics({ id: '7' }).ok.data, big);
});

test('search remembers has_richsync ids, at most 500, and survives a failing write', () => {
  const tracks = [[11, 1], [12, 0]].map(([id, has]) => ({
    track: { commontrack_id: id, track_name: 'T', artist_name: 'A', has_lyrics: 1, has_richsync: has },
  }));
  const old = Array.from({ length: 500 }, (_, i) => 'o' + i);
  const env = wordEnv({ rich: () => reply({ track_list: tracks }), store: { mxm_token: 't', mxm_richsync: JSON.stringify(old) } });
  assert.strictEqual(env.search({ text: 'x' }).ok.length, 2);
  const kept = JSON.parse(env.store.mxm_richsync);
  assert.strictEqual(kept.length, 500);
  assert.deepStrictEqual([kept[0], kept[499]], ['o1', '11']);

  const frozen = Object.freeze({ mxm_token: 't' });
  const env2 = wordEnv({ rich: () => reply({ track_list: tracks }), store: new Proxy({ ...frozen }, { set() { throw new Error('full'); } }) });
  assert.strictEqual(env2.search({ text: 'x' }).ok.length, 2);
});

// 6. Live network smoke test
const cp = require('child_process');
function syncLiveFetch(url, opts = {}) {
  let fullUrl = url;
  if (opts.queries) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(opts.queries)) {
      u.searchParams.set(k, v);
    }
    fullUrl = u.toString();
  }
  const args = ['-s', '-i'];
  if (opts.headers) {
    for (const [k, v] of Object.entries(opts.headers)) {
      args.push('-H', `${k}: ${v}`);
    }
  }
  args.push(fullUrl);
  const raw = cp.execFileSync('curl', args, { encoding: 'utf8' });
  const parts = raw.split(/\r?\n\r?\n/);
  // Find the last HTTP header section in case of 100 Continue
  let headerIndex = 0;
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i].startsWith('HTTP/')) headerIndex = i;
  }
  const headerLines = parts[headerIndex].split(/\r?\n/);
  const statusLine = headerLines[0] || '';
  const statusMatch = statusLine.match(/HTTP\/\S+\s+(\d+)/);
  const status = statusMatch ? parseInt(statusMatch[1], 10) : 0;
  const headers = {};
  for (let i = 1; i < headerLines.length; i++) {
    const idx = headerLines[i].indexOf(':');
    if (idx > 0) {
      const k = headerLines[i].slice(0, idx).trim().toLowerCase();
      const v = headerLines[i].slice(idx + 1).trim();
      headers[k] = v;
    }
  }
  const body = parts.slice(headerIndex + 1).join('\n\n');
  return {
    status,
    header: (h) => headers[h.toLowerCase()] || null,
    text: () => body,
    json: () => JSON.parse(body),
  };
}

if (process.env.LIVE) test('live Musixmatch API search and lyrics smoke test', () => {
  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };

  const storage = {};
  const g = {
    load() {},
    Response,
    localConfig: { getItem: () => null },
    localStorage: {
      getItem: (k) => storage[k] || null,
      setItem: (k, v) => { storage[k] = String(v); },
      removeItem: (k) => { delete storage[k]; },
    },
    fetch: syncLiveFetch,
  };

  // Run search for "Yesterday - The Beatles"
  const searchFn = new Function(...Object.keys(g), commonCode + '\n' + searchCode + '\nreturn execute;')(...Object.values(g));
  const searchRes = searchFn({ title: 'Yesterday', artist: 'The Beatles' });
  assert.ok(searchRes && searchRes.ok && searchRes.ok.length > 0, 'Should find tracks for Yesterday');
  const firstTrack = searchRes.ok[0];
  assert.ok(firstTrack.id, 'Should have track id');
  assert.strictEqual(firstTrack.artist, 'The Beatles');

  // Run lyrics for the found track
  const lyricsFn = new Function(...Object.keys(g), commonCode + '\n' + lyricsCode + '\nreturn execute;')(...Object.values(g));
  const lyrRes = lyricsFn({ id: firstTrack.id });
  assert.ok(lyrRes && lyrRes.ok && lyrRes.ok.data, 'Should return lyrics data');
  assert.strictEqual(lyrRes.ok.type, 'lrc');
  assert.ok(lyrRes.ok.data.includes('Yesterday'), 'Lyrics should contain "Yesterday"');

  // Test instrumental: "River Flows In You - Yiruma"
  const instSearch = searchFn({ title: 'River Flows In You', artist: 'Yiruma' });
  assert.ok(instSearch && instSearch.ok && instSearch.ok.length > 0);
  const instLyr = lyricsFn({ id: instSearch.ok[0].id });
  assert.ok(instLyr && instLyr.ok && (instLyr.ok.instrumental === true || instLyr.ok.data), 'Instrumental track handled');
});

console.log(`\nAll ${n} tests passed successfully!`);

