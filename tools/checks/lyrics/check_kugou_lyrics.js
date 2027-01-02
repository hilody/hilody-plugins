// Smoke test of src/lyrics/kugou/src/lyrics.js and search.js: `node tools/checks/lyrics/check_kugou_lyrics.js`.
// Set LIVE=1 to run the live network tests too.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
{
  const { runScript } = require('../../harness/script_runner');
  const { calls } = runScript('lyrics/kugou', 'lyrics.js', { id: '101_KEY_AAA' },
    () => ({ json: { status: 200, content: Buffer.from('[00:01]Hello').toString('base64') } }));
  assert.deepStrictEqual(calls.map(({ options: { queries: q } }) => [q.fmt, q.id, q.accesskey]),
    [['lrc', '101', 'KEY_AAA'], ['krc', '101', 'KEY_AAA']]);
}

const cp = require('child_process');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'kugou');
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

// 1. Manifest structure check
test('plugin.json structure and fields', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.usesAi, undefined);
  assert.strictEqual(manifest.metadata.name, 'Kugou Music');
  assert.strictEqual(typeof manifest.metadata.version, 'number');
  assert.strictEqual(manifest.script['lyrics.search'], 'search.js');
  assert.strictEqual(manifest.script['lyrics.get'], 'lyrics.js');
});

// 2. Unit tests for Base64, UTF-8, and stripCredits
test('base64ToString, stripCredits and PURE_MUSIC', () => {
  const Response = {
    error: (msg, opts) => ({ error: msg, ...opts }),
    success: (v) => ({ ok: v }),
  };
  const g = { Response };
  const env = new Function(...Object.keys(g), commonCode + '\nreturn { base64ToString, stripCredits, PURE_MUSIC };')(...Object.values(g));

  const sampleText = '故事的小黄花 晴天 🌸';
  const sampleB64 = Buffer.from(sampleText, 'utf8').toString('base64');
  assert.strictEqual(env.base64ToString(sampleB64), sampleText);

  const sample =
`[id:$00000000]
[ti:晴天]
[ar:周杰伦]
[by:krc转qrc工具]
[00:00.00]词：周杰伦
[00:02.00]曲：周杰伦
[00:05.00]故事的小黄花
[00:10.00]从出生那年就飘着
[03:50.00]混音：杨大纬`;

  const cleaned = env.stripCredits(sample);
  assert.ok(cleaned.includes('[00:05.00]故事的小黄花'));
  assert.ok(cleaned.includes('[00:10.00]从出生那年就飘着'));
  assert.ok(!cleaned.includes('词：周杰伦'));
  assert.ok(!cleaned.includes('曲：周杰伦'));
  assert.ok(!cleaned.includes('混音：杨大纬'));

  assert.ok(env.PURE_MUSIC.test('此歌曲为没有填词的纯音乐，请您欣赏'));
  assert.ok(env.PURE_MUSIC.test('纯音乐，请欣赏'));
});

test('a "title - artist" header goes with the credits under it', () => {
  const stripCredits = new Function(commonCode + '\nreturn stripCredits;')();
  const sung = '[00:09.55]The club is not the best place';
  const head = [
    '[ti:Shape of You]',
    '[00:00.00]Shape of You - Ed Sheeran (艾德·希兰)',
    '[00:02.12]Lyrics by：Ed Sheeran',
    '[00:04.24]Composed by：Ed Sheeran',
    '[00:06.36]Produced by：Steve Mac',
  ];
  assert.strictEqual(stripCredits(head.concat(sung).join('\n')), sung);

  const lyric = '[00:01.00]Oh - oh\n' + sung;
  assert.strictEqual(stripCredits(lyric), lyric);
  const second = '[00:01.00]词：A\n[00:02.00]Oh - oh\n' + sung;
  assert.strictEqual(stripCredits(second), '[00:02.00]Oh - oh\n' + sung);
});

// 3. search.js candidate mapping and deduplication
test('search.js maps candidates correctly', () => {
  const mockCandidates = [
    {
      id: 101,
      accesskey: 'KEY_AAA',
      song: 'Song &amp; One',
      singer: 'Singer A',
      duration: 180000,
    },
    {
      id: 101, // duplicate id and key
      accesskey: 'KEY_AAA',
      song: 'Song One Duplicate',
      singer: 'Singer A',
      duration: 180000,
    },
    {
      id: 102,
      accesskey: 'KEY_BBB',
      song: 'Song Two',
      singer: 'Singer B',
      duration: 210000,
    }
  ];

  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };

  const g = {
    load() {},
    Response,
    fetch: () => ({
      status: 200,
      json: () => ({
        status: 200,
        candidates: mockCandidates,
      })
    })
  };

  const fullSearch = commonCode + '\n' + searchCode;
  const fn = new Function(...Object.keys(g), fullSearch + '\nreturn execute;')(...Object.values(g));
  const res = fn({ title: 'Song', artist: 'Singer' });

  assert.strictEqual(res.ok.length, 2);
  assert.deepStrictEqual(res.ok[0], {
    id: '101_KEY_AAA',
    title: 'Song & One',
    artist: 'Singer A',
    durationMs: 180000,
  });
  assert.deepStrictEqual(res.ok[1], {
    id: '102_KEY_BBB',
    title: 'Song Two',
    artist: 'Singer B',
    durationMs: 210000,
  });
});

test('typed "title artist" is retried as "artist - title", typed text first', () => {
  const Response = { success: (v) => ({ ok: v }), error: (m, o) => ({ error: m, ...o }) };
  const search = (text, known) => {
    const asked = [];
    const fetch = (url, opts) => {
      asked.push(opts.queries.keyword);
      const candidates = opts.queries.keyword === known
        ? [{ id: 1, accesskey: 'K', song: 'Shape of You', singer: 'Ed Sheeran' }]
        : [];
      return { status: 200, json: () => ({ candidates }) };
    };
    const fn = new Function('load', 'Response', 'fetch', commonCode + '\n' + searchCode + '\nreturn execute;')(() => {}, Response, fetch);
    return { found: fn({ text }).ok.length, asked };
  };

  const known = 'Ed Sheeran - Shape of You';
  assert.deepStrictEqual(search('Shape of You Ed Sheeran', known), {
    found: 1,
    asked: ['Shape of You Ed Sheeran', 'Sheeran - Shape of You Ed', known],
  });
  assert.deepStrictEqual(search(known, known), { found: 1, asked: [known] });
  assert.deepStrictEqual(search('Nothing - at all', known), { found: 0, asked: ['Nothing - at all'] });
  assert.strictEqual(search('one two three four five six', known).asked.length, 5);
});

// 4. lyrics.js execution (timed, instrumental, null)
test('lyrics.js executes and decodes lyrics by id_accesskey', () => {
  const sampleLrc = '[00:01.00]Line One\n[00:05.00]Line Two';
  const lrcB64 = Buffer.from(sampleLrc, 'utf8').toString('base64');

  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };

  function createEnv(resJson) {
    const g = {
      load() {},
      Response,
      fetch: () => ({
        status: 200,
        json: () => resJson,
      }),
    };
    const fullLyrics = commonCode + '\n' + lyricsCode;
    return new Function(...Object.keys(g), fullLyrics + '\nreturn execute;')(...Object.values(g));
  }

  // Case A: Valid LRC
  {
    const fn = createEnv({ status: 200, content: lrcB64 });
    const res = fn({ id: '101_KEY_AAA' });
    assert.deepStrictEqual(res, { ok: { data: sampleLrc, type: 'lrc' } });
  }

  // Case B: Instrumental text
  {
    const instB64 = Buffer.from('[00:00.00]此歌曲为没有填词的纯音乐，请您欣赏', 'utf8').toString('base64');
    const fn = createEnv({ status: 200, content: instB64 });
    const res = fn({ id: '102_KEY_BBB' });
    assert.deepStrictEqual(res, { ok: { instrumental: true } });
  }

  // Case C: Status != 200 / not found
  {
    const fn = createEnv({ status: 404 });
    const res = fn({ id: '103_KEY_CCC' });
    assert.deepStrictEqual(res, { ok: null });
  }
});

// 5. Word times (krc). Invented words; baseline.json is what the plugin
// returned for song.lrc before it asked for krc.
const zlib = require('zlib');
const fixture = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'fixtures', 'kugou', f), 'utf8');
const lrcText = fixture('song.lrc');
const krcText = fixture('song.krc');
const baseline = JSON.parse(fixture('baseline.json'));
const KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];
const krcFile = (packed) => Buffer.concat([Buffer.from('krc1'), Buffer.from(packed.map((b, i) => b ^ KEY[i % 16]))]).toString('base64');
const makeKrc = (text, opts) => krcFile(zlib.deflateSync(Buffer.from(text, 'utf8'), opts));
const strip = (s) => s.replace(/<\d{1,3}:\d{2}\.\d{2}>/g, '');
const lib = new Function('Response', commonCode + '\nreturn { inflate, addWordTimes, decodeKrc };')({});

// `krc` is the body of the krc request, or a function that answers it.
function run(krc, lrc = lrcText) {
  const asked = [];
  const timeouts = [];
  const fetch = (url, o) => {
    asked.push(o.queries.fmt);
    timeouts.push(o.timeout);
    if (o.queries.fmt === 'krc' && typeof krc === 'function') return krc();
    const content = o.queries.fmt === 'krc' ? krc : Buffer.from(lrc).toString('base64');
    return { status: 200, header: () => null, json: () => ({ status: 200, content }) };
  };
  const Response = { success: (v) => ({ ok: v }), error: (m, o) => ({ error: m, ...o }) };
  const fn = new Function('load', 'Response', 'fetch', commonCode + '\n' + lyricsCode + '\nreturn execute;')(() => {}, Response, fetch);
  return { res: fn({ id: '1_A' }).ok, asked, timeouts };
}

const lineAt = (data, time) => data.split('\n').find((l) => l.startsWith(time));

test('krc adds word tags and removing them gives the old answer', () => {
  const { res, asked } = run(makeKrc(krcText));
  assert.deepStrictEqual(asked, ['lrc', 'krc']);
  assert.strictEqual(res.type, 'lrc');
  assert.strictEqual(strip(res.data), strip(baseline.data));
  const got = (t) => lineAt(res.data, t);
  assert.strictEqual(got('[00:01.00]'),
    '[00:01.00]<00:01.01>Blue <00:01.41>lantern<00:01.81> <00:02.11>over <00:02.46>the <00:02.76>hill<00:03.26>');
  assert.strictEqual(got('[00:05.23]'), '[00:05.23]<00:05.24>纸<00:05.54>风筝<00:05.84>飞过<00:06.14>屋顶<00:06.74>');
  assert.strictEqual(got('[00:09.00]'), "[00:09.00]<00:09.00>Tom <00:09.30>& <00:09.60>Jerry's <00:09.90>teapot<00:10.20>");
  assert.ok(got('[00:33.00]').endsWith('here<00:33.90>'));
  // Different words, 11 ms apart, times backwards, a tag in the words, a word
  // before its line: each stays as it was.
  for (const t of ['[00:13.00]', '[00:17.00]', '[00:21.00]', '[00:25.00]', '[00:30.00]']) {
    assert.strictEqual(got(t), lineAt(baseline.data, t), t);
  }
});

test('different [offset:] leaves the old answer, the same one is tagged', () => {
  const shifted = (s) => s.replace('[offset:0]', '[offset:500]');
  assert.deepStrictEqual(run(makeKrc(shifted(krcText))).res, baseline);
  assert.deepStrictEqual(run(makeKrc(krcText), shifted(lrcText)).res, baseline);
  assert.ok(run(makeKrc(shifted(krcText)), shifted(lrcText)).res.data.includes('<00:01.01>'));
});

test('a failing krc request or a bad krc file leaves the old answer', () => {
  const packed = zlib.deflateSync(Buffer.from(krcText));
  const bad = Buffer.from(packed);
  bad[bad.length - 1] ^= 1;
  const cases = [
    () => { throw new Error('network'); },
    () => ({ status: 500, header: () => null }),
    () => ({ status: 429, header: () => '5' }),
    () => ({ status: 200, json: () => { throw new Error('json'); } }),
    '', 'AAAA', Buffer.from(krcText).toString('base64'),
    krcFile(packed.subarray(0, packed.length >> 1)), krcFile(bad),
  ];
  for (const c of cases) assert.deepStrictEqual(run(c).res, baseline);
});

test('only the extra krc request has a short timeout', () => {
  assert.deepStrictEqual(run(makeKrc(krcText)).timeouts, [undefined, 5000]);
});

test('a source tag cut between two words stays as it was', () => {
  const text = '[00:01.00]a<00:05.00>b';
  const krc = '[1000,20]<0,10,0>a<00:<10,10,0>05.00>b';
  assert.strictEqual(lib.addWordTimes(text, krc, 0), text);
});

test('an oversized or many-block krc leaves the old answer', () => {
  const huge = makeKrc(krcText + '\n' + require('crypto').randomBytes(200 * 1024).toString('base64'));
  assert.ok(huge.length > 256 * 1024);
  assert.deepStrictEqual(run(huge).res, baseline);
  // 100 empty stored blocks in front of an otherwise good stream.
  const good = zlib.deflateSync(Buffer.from(krcText));
  const empty = Buffer.from([0, 0, 0, 0xff, 0xff]);
  const many = Buffer.concat([good.subarray(0, 2), ...Array(100).fill(empty), good.subarray(2)]);
  assert.deepStrictEqual(run(krcFile(many)).res, baseline);
});

test('krc is asked only for synced lyrics', () => {
  for (const lrc of ['', 'plain words only', '[00:00.00]纯音乐，请欣赏']) {
    assert.deepStrictEqual(run(makeKrc(krcText), lrc).asked, ['lrc']);
  }
});

test('a tagged answer over 1 MiB is not used', () => {
  const lines = Array.from({ length: 6000 }, (_, i) => i);
  const word = 'x'.repeat(150);
  const lrc = lines.map((i) => `[00:01.00]${word}`).join('\n');
  const krc = `[1000,10]<0,10,0>${word}`;
  assert.ok(Buffer.byteLength(lrc) < 1048576);
  assert.strictEqual(lib.addWordTimes(lrc, krc, 0), lrc);
});

test('inflate: stored, fixed and dynamic blocks, truncated, broken, too large', () => {
  const inflate = (buf) => Buffer.from(lib.inflate(Array.from(buf)));
  const words = 'amber kite river lantern teapot 纸风筝 '.split(' ');
  let seed = 1;
  const big = Buffer.from(Array.from({ length: 20000 }, () => words[(seed = (seed * 48271) % 2147483647) % words.length]).join(' '));
  const kinds = [[{ level: 0 }, 0], [{ strategy: zlib.constants.Z_FIXED }, 1], [{ level: 9 }, 2]];
  for (const [opts, type] of kinds) {
    const packed = zlib.deflateSync(big, opts);
    assert.strictEqual((packed[2] >> 1) & 3, type);
    assert.ok(inflate(packed).equals(big));
    for (const cut of [0, 3]) assert.throws(() => inflate(packed.subarray(0, cut)), /not zlib/);
    for (const cut of [10, packed.length >> 1, packed.length - 1]) {
      assert.throws(() => inflate(packed.subarray(0, cut)), /truncated/);
    }
    for (let i = 0; i < packed.length; i += 97) {
      const broken = Buffer.from(packed);
      broken[i] ^= 0x55;
      // Either refused, or (a flip in unused bits) the very same bytes.
      try { assert.ok(inflate(broken).equals(big)); } catch (e) { assert.match(e.message, /^inflate/); }
    }
  }
  assert.ok(inflate(zlib.deflateSync(Buffer.alloc(1048576))).length === 1048576);
  assert.throws(() => inflate(zlib.deflateSync(Buffer.alloc(1048577))), /too large/);
  // Stored block with a wrong length check; a match reaching before the start.
  assert.throws(() => inflate([0x78, 0x9c, 1, 1, 0, 0, 0, 65, 0, 0, 0, 0]), /stored/);
  assert.throws(() => inflate([0x78, 0x9c, 0x03, 0x02, 0, 0, 0, 0]), /distance/);
});

// 6. Live network test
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

if (process.env.LIVE) test('live Kugou Music API search and lyrics smoke test', () => {
  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };

  const g = {
    load() {},
    Response,
    fetch: syncLiveFetch,
  };

  // Search "The Beatles - Yesterday"
  const searchFn = new Function(...Object.keys(g), commonCode + '\n' + searchCode + '\nreturn execute;')(...Object.values(g));
  const searchRes = searchFn({ title: 'Yesterday', artist: 'The Beatles', durationMs: 125000 });
  assert.ok(searchRes && searchRes.ok && searchRes.ok.length > 0, 'Should find tracks for Yesterday');
  const firstTrack = searchRes.ok[0];
  assert.ok(firstTrack.id.includes('_'), 'Should contain id_accesskey');
  assert.strictEqual(firstTrack.title, 'Yesterday');
  assert.strictEqual(firstTrack.artist, 'The Beatles');

  // Lyrics for the found track
  const lyricsFn = new Function(...Object.keys(g), commonCode + '\n' + lyricsCode + '\nreturn execute;')(...Object.values(g));
  const lyrRes = lyricsFn({ id: firstTrack.id });
  assert.ok(lyrRes && lyrRes.ok && lyrRes.ok.data, 'Should return lyrics data');
  assert.strictEqual(lyrRes.ok.type, 'lrc');
  assert.ok(lyrRes.ok.data.includes('Yesterday'), 'Lyrics should contain "Yesterday"');

  // Test "晴天 - 周杰伦"
  const qingTianSearch = searchFn({ title: '晴天', artist: '周杰伦', durationMs: 269000 });
  assert.ok(qingTianSearch && qingTianSearch.ok && qingTianSearch.ok.length > 0);
  const qingTianLyr = lyricsFn({ id: qingTianSearch.ok[0].id });
  assert.ok(qingTianLyr && qingTianLyr.ok && qingTianLyr.ok.data);
});

console.log(`\nAll ${n} tests passed successfully!`);
