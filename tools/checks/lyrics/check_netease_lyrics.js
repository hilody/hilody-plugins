// Smoke test of src/lyrics/netease/src/lyrics.js: `node tools/checks/lyrics/check_netease_lyrics.js`.
// The cases stub neteaseGet; the last one stubs only fetch.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');

const src = path.join(__dirname, '..', '..', '..', 'src', 'lyrics', 'netease', 'src', 'lyrics.js');
const code = fs.readFileSync(src, 'utf8');

// A bad call must never be cached as a song without lyrics.
{
  const get = new Function('load', 'Response', 'fetch', code + '\nreturn execute;')(
    () => {}, { error: (_, options) => options, success: () => assert.fail('unexpected success') },
    () => assert.fail('invalid input reached fetch'));
  for (const input of [undefined, null, '123', {}, { id: null }, { id: 123 }, { id: ['123'] }, { id: '' }, { id: ' ' }]) {
    assert.strictEqual(get(input).kind, 'invalidResponse');
  }
}

// `old` and `v1` are what neteaseGet gives per endpoint; a function may throw.
function serve({ old, v1 }, calls = []) {
  const Response = {
    success: (v) => ({ ok: v }),
    error: (m, o) => ({ error: m, ...o }),
  };
  const g = {
    load() {},
    Response,
    invalidResponse: (why) => Response.error(why, { kind: 'invalidResponse' }),
    neteaseGet: (p, query, timeout) => {
      // Only the extra request has a short timeout.
      assert.strictEqual(timeout, p.endsWith('/v1') ? 5000 : undefined);
      calls.push(p.endsWith('/v1') ? 'v1' : 'old');
      assert.strictEqual(query.rv, p.endsWith('/v1') ? 0 : -1);
      const answer = p.endsWith('/v1') ? v1 : old;
      return typeof answer === 'function' ? answer() : answer;
    },
  };
  const fn = new Function(...Object.keys(g), code + '\nreturn execute;')(...Object.values(g));
  return fn({ id: '1' });
}
const run = (json) => serve({ old: { json }, v1: { json } });
const lrc = (lyric, extra = {}) => ({ code: 200, lrc: { version: 1, lyric }, ...extra });

let n = 0;
function t(name, f) { f(); n++; }

t('exact reported payload is no lyrics', () => {
  assert.deepStrictEqual(
    run({ lrc: { version: 1, lyric: '[00:00.00-1] 作曲 : Châu Đăng Khoa\n' }, code: 200 }),
    { ok: null });
});
t('credits with plain stamps are no lyrics', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00] 作词 : a\n[00:01.00] 作曲 : b\n')), { ok: null });
});
t('-1 stamps on several credit lines are no lyrics', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00-1] 作词 : a\n[00:00.00-1] 作曲 : b')), { ok: null });
});
t('placeholder with -1 stamp is no lyrics', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00-1]暂无歌词')), { ok: null });
});
t('lyrics kept, leading credits dropped, -1 stamps normalized', () => {
  const r = run(lrc('[00:00.00-1] 作曲 : x\n[00:00.00-1] 作词 : y\n[00:12.34]hello\n[00:15.5-2]world\n'));
  assert.deepStrictEqual(r, { ok: { type: 'lrc', data: '[00:12.34]hello\n[00:15.5]world' } });
});
t('trailing credits dropped', () => {
  assert.deepStrictEqual(run(lrc('[00:01.00]a\n[00:02.00]b\n[03:00.00] 混音 : m\n[03:01.00-1]制作人：p\n')),
    { ok: { type: 'lrc', data: '[00:01.00]a\n[00:02.00]b' } });
});
t('mid-song credit-looking line kept', () => {
  const text = '[00:01.00]a\n[00:30.00]词：x\n[00:40.00]b';
  assert.deepStrictEqual(run(lrc(text)), { ok: { type: 'lrc', data: text } });
});
t('leading and trailing credits around a mid line', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00]作词 : a\n[00:01.00]x\n[00:30.00]曲：m\n[00:40.00]y\n[04:00.00]编曲 : e')),
    { ok: { type: 'lrc', data: '[00:01.00]x\n[00:30.00]曲：m\n[00:40.00]y' } });
});
t('plain text with leading credits is txt without them', () => {
  assert.deepStrictEqual(run(lrc('作词 : a\n作曲 : b\nline one\nline two')),
    { ok: { type: 'txt', data: 'line one\nline two' } });
});
// Rule: the leading block is every credit/metadata/blank line before the first
// real line, cut after its last credit line. Metadata or blanks before or
// between credits go with it; metadata after the last credit stays.
t('metadata and blanks before and inside the credit block are dropped', () => {
  assert.deepStrictEqual(run(lrc('[ti:t]\n[ar:a]\n\n[00:00.00]作词 : a\n\n[by:x]\n[00:01.00]作曲 : b\n[00:02.00]hi\n')),
    { ok: { type: 'lrc', data: '[00:02.00]hi' } });
});
t('metadata after the credit block stays', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00]作词 : a\n[offset:100]\n[00:02.00]hi')),
    { ok: { type: 'lrc', data: '[offset:100]\n[00:02.00]hi' } });
});
t('metadata without credits stays', () => {
  const text = '[ti:t]\n[00:02.00]hi';
  assert.deepStrictEqual(run(lrc(text)), { ok: { type: 'lrc', data: text } });
});
t('fullwidth colon and new roles', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00]作詞：a\n[00:00.00]編曲：b\n[00:00.00]监制：c\n[00:00.00]词：d\n[00:00.00]曲：e\n[00:01.00]go')),
    { ok: { type: 'lrc', data: '[00:01.00]go' } });
});
t('a line without colon is not a credit', () => {
  const text = '[00:10.00]曲终人散\n[00:20.00]词不达意';
  assert.deepStrictEqual(run(lrc(text)), { ok: { type: 'lrc', data: text } });
});
t('CRLF input drops leading credits and the final blank', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00] 作词 : a\r\n[00:01.00]hello\r\n')),
    { ok: { type: 'lrc', data: '[00:01.00]hello' } });
});
t('credit line with several stamps is stripped', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00][00:20.00]词：x\n[00:01.00]la')),
    { ok: { type: 'lrc', data: '[00:01.00]la' } });
});
t('trailing credit followed by a final newline is stripped', () => {
  assert.deepStrictEqual(run(lrc('[00:01.00]la\n[03:00.00]制作人：y\n')),
    { ok: { type: 'lrc', data: '[00:01.00]la' } });
});
t('section header before a credit-looking line keeps both', () => {
  assert.deepStrictEqual(run(lrc('[Chorus]\n词：x\nla')),
    { ok: { type: 'txt', data: '[Chorus]\n词：x\nla' } });
});
t('long NetEase credit block (十年) is cut, lyrics start at the first line', () => {
  const head = '[00:00.00] 作曲 : 陈小霞\n[00:01.00] 编曲 : 梁翘柏\n[00:02.00] 制作人 : 陈奕迅\n' +
    '[00:03.00] 录音师 : 陈忠宏/亚祥 (HK)\n[00:04.00] 录音室 : 白金/AVON (HK)\n' +
    '[00:05.00] 混音工程师 : 王家栋\n[00:06.00] 混音录音室 : 节奏\n';
  assert.deepStrictEqual(run(lrc(head + '[00:15.54]蓝盒子有七个角\n[00:20.00]小猫在数纸箱')),
    { ok: { type: 'lrc', data: '[00:15.54]蓝盒子有七个角\n[00:20.00]小猫在数纸箱' } });
});
t('credits-only text with long roles is no lyrics', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00] 录音师 : a\n[00:01.00] 混音工程师 : b\n')), { ok: null });
});
t('mid-song long-role credit-looking line kept', () => {
  const text = '[00:01.00]a\n[01:00.00]录音师 : x\n[01:10.00]b';
  assert.deepStrictEqual(run(lrc(text)), { ok: { type: 'lrc', data: text } });
});
t('single-char roles take no suffix', () => {
  const text = '[00:10.00]曲终人散\n[00:20.00]词不达意：x';
  assert.deepStrictEqual(run(lrc(text)), { ok: { type: 'lrc', data: text } });
});

t('normal lyric untouched', () => {
  const text = '[00:01.00]a\n[00:02.000]b\n[01:02:03]c';
  assert.deepStrictEqual(run(lrc(text)), { ok: { type: 'lrc', data: text } });
});
t('plain text stays txt', () => {
  assert.deepStrictEqual(run(lrc('line one\nline two')), { ok: { type: 'txt', data: 'line one\nline two' } });
});
t('bracket section header is lyrics', () => {
  assert.deepStrictEqual(run(lrc('[Chorus]\nla')).ok.type, 'txt');
});
t('pure music text and flag', () => {
  assert.deepStrictEqual(run(lrc('[00:00.00-1]纯音乐，请欣赏')), { ok: { instrumental: true } });
  assert.deepStrictEqual(run({ code: 200, pureMusic: true }), { ok: { instrumental: true } });
});
t('uncollected without lrc is no lyrics', () => {
  assert.deepStrictEqual(run({ code: 200, uncollected: true }), { ok: null });
});
t('missing lrc without flag is an error', () => {
  assert.strictEqual(run({ code: 200 }).kind, 'invalidResponse');
});

t('only Japanese readings, normalized and paired by time or position', () => {
  const read = (text, lyric) => run(lrc(text, { romalrc: { lyric } })).ok.romanized;
  assert.deepStrictEqual(read('[00:02]ねこ\n[00:03]はこ', '[00:03-1]hako'),
    { language: 'ja-Latn', data: '[00:03]hako' });
  assert.strictEqual(read('ねこ\nはこ', 'neko'), undefined);
  assert.strictEqual(read('ねこ', {}), undefined);
  for (const text of ['紙箱', '고양이']) assert.strictEqual(read(text, 'test'), undefined);
  assert.strictEqual(read('ねこ', 'neko').data, 'neko');
  assert.strictEqual(read('ねこ', 'ā'.repeat(256 * 1024)), undefined);
});

// Word times. `expected` of each fixture is the output of the version before
// word times: without the tags the new output must equal it, byte for byte.
const fixtures = JSON.parse(fs.readFileSync(
  path.join(__dirname, '..', '..', 'fixtures', 'netease', 'words.json'), 'utf8'));
const TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
for (const f of fixtures) {
  t(f.name, () => {
    const calls = [];
    const answer = (a) => a === 'throw' ? () => { throw new Error('net'); } : a;
    const got = serve({ old: answer(f.old), v1: answer(f.v1) }, calls);
    assert.deepStrictEqual(calls, f.calls);
    const bare = JSON.parse(JSON.stringify(got));
    // A tag the source text already had is in `expected` too.
    if (bare.ok && bare.ok.data && !f.sourceTags) bare.ok.data = bare.ok.data.replace(TAG, '');
    assert.deepStrictEqual(bare, f.expected);
    if (f.tagged !== undefined) assert.strictEqual(got.ok.data, f.tagged);
  });
}
t('a tagged text over 1 MiB falls back to the line text', () => {
  const lines = 1500;
  const word = 'b'.repeat(340);
  let lrcText = '', yrc = '';
  for (let i = 0; i < lines; i++) {
    const ms = i * 1000;
    const stamp = `[${String(Math.floor(i / 60)).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.00]`;
    lrcText += `${stamp}${word} ${word}\n`;
    yrc += `[${ms},900](${ms},400,0)${word} (${ms + 400},500,0)${word}\n`;
  }
  const json = { code: 200, lrc: { lyric: lrcText }, yrc: { lyric: yrc } };
  assert.ok(run(json).ok.data === lrcText.trimEnd(), "tagged text over the cap was returned");
});

t('more than 2000 lines get no word times', () => {
  const count = (lines) => {
    let lrcText = '', yrc = '';
    for (let i = 0; i < lines; i++) {
      lrcText += `[${Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}.00]a\n`;
      yrc += `[${i * 1000},900](${i * 1000},400,0)a\n`;
    }
    return run({ code: 200, lrc: { lyric: lrcText.trimEnd() }, yrc: { lyric: yrc.trimEnd() } }).ok.data.includes('<');
  };
  assert.strictEqual(count(2000), true);
  assert.strictEqual(count(2001), false);
});
t('a source tag cut between two words stays as it was', () => {
  const data = '[00:10.00]a<00:05.00>b';
  const yrc = '[10000,500](10000,100,0)a<00:(10100,100,0)05.00>b';
  assert.deepStrictEqual(run({ code: 200, lrc: { lyric: data }, yrc: { lyric: yrc } }), { ok: { type: 'lrc', data } });
});
t('neteaseGet passes a timeout to fetch only when given one', () => {
  const seen = [];
  const fetch = (url, options) => { seen.push(options); return { status: 500 }; };
  const common = fs.readFileSync(path.join(path.dirname(src), 'common.js'), 'utf8');
  const get = new Function('fetch', 'Response', common + '\nreturn neteaseGet;')(fetch, { error: () => ({}) });
  get('/a', {});
  get('/b', {}, 5000);
  assert.deepStrictEqual(seen, [{ queries: {} }, { queries: {}, timeout: 5000 }]);
});

t('cloud search distinguishes no matches, throttling and broken responses', () => {
  const search = json => runScript('lyrics/netease', 'search.js', { text: 'T' }, url => {
    assert.strictEqual(url, 'https://music.163.com/api/cloudsearch/pc');
    return { json };
  }).result;
  assert.deepStrictEqual(search({ code: 200, result: { songCount: 0 } }).data, []);
  assert.strictEqual(search({ code: 429 }).kind, 'rateLimited');
  assert.strictEqual(search({ code: 200, result: { songCount: 1, songs: [] } }).kind, 'invalidResponse');
  assert.strictEqual(search({ code: 200, result: { songs: [{ id: 1, name: 'T', ar: {} }] } }).kind, 'invalidResponse');
});

t('search.js and lyrics.js run through common.js, down to fetch', () => {
  const picUrl = 'http://p1.music.126.net/N-bKreSjAKtuY7bHm5hwzw==/109951165370121751.jpg';
  const song = { id: 123, name: 'T', ar: [{ name: 'A' }], al: { name: 'Album', picUrl }, dt: 201000 };
  const other = 'https://p12.music.126.net/a.b/123.png?v=1';
  const songs = [song, { ...song, id: 124, al: {} },
    { ...song, id: 125, al: { picUrl: picUrl.replace('p1.music.126.net', 'bad.example') } },
    { ...song, id: 126, al: { picUrl: 'https://p2.music.126.net/UeTuwE7pvjBpypWLudqukA==/3132508627578625.jpg' } },
    { ...song, id: 127, al: { picUrl: other } }];
  const reply = (url) => ({ json: url.includes('/cloudsearch/')
    ? { code: 200, result: { songs } }
    : lrc('[00:01.00]a') });
  const found = runScript('lyrics/netease', 'search.js', { title: 'T', artist: 'A' }, reply);
  assert.strictEqual(found.calls.length, 1);
  assert.strictEqual(found.calls[0].url, 'https://music.163.com/api/cloudsearch/pc');
  assert.strictEqual(found.calls[0].options.queries.s, 'T A');
  assert.deepStrictEqual(found.result.data, [
    { id: '123', title: 'T', artist: 'A', album: 'Album', durationMs: 201000,
      artworkUrl: picUrl.replace('http:', 'https:') + '?param=200y200' },
    { id: '124', title: 'T', artist: 'A', durationMs: 201000 },
    { id: '125', title: 'T', artist: 'A', durationMs: 201000 },
    { id: '126', title: 'T', artist: 'A', durationMs: 201000 },
    { id: '127', title: 'T', artist: 'A', durationMs: 201000, artworkUrl: other + '&param=200y200' },
  ]);
  const text = runScript('lyrics/netease', 'lyrics.js', { id: found.result.data[0].id }, reply);
  assert.strictEqual(text.calls[0].options.queries.id, '123');
  assert.deepStrictEqual(text.result.data, { type: 'lrc', data: '[00:01.00]a' });
  const down = runScript('lyrics/netease', 'search.js', { title: 'T' }, () => ({ status: 500, text: '' }));
  assert.strictEqual(down.result.kind, 'server');
});

console.log(`ok: ${n} cases`);
