// Offline tests for src/metadata/zingmp3-info: `node tools/checks/metadata/check_zingmp3-info.js`.
// Fixtures are real answers cut down to a few lines.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..', '..');
const DIR = path.join(ROOT, 'src', 'metadata', 'zingmp3-info');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const code = fs.readFileSync(path.join(DIR, 'src', 'song.js'), 'utf8');
const fixture = (name) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'zingmp3-info', `${name}.json`), 'utf8'));

const Response = {
  success: (data) => ({ data }),
  error: (message, options) => ({ error: String(message), ...options }),
};
const ok = (body, status = 200, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  header: (name) => headers[name.toLowerCase()] ?? null,
  json: () => (typeof body === 'string' ? JSON.parse(body) : structuredClone(body)),
});

let passed = 0;
function test(name, fn) {
  try {
    // A promise here would be a test whose failure nobody sees.
    assert.ok(typeof fn()?.then !== 'function', 'tests must be synchronous');
    passed++;
  } catch (e) {
    console.error('FAIL', name);
    throw e;
  }
}

test('manifest', () => {
  assert.strictEqual(manifest.metadata.type, 'metadata');
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.version, 1);
  assert.deepStrictEqual(manifest.metadata.hosts,
    ['zingmp3.vn', 'photo-resize-zmp3.zmdcdn.me']);
  assert.deepStrictEqual(manifest.script, { song: 'song.js' });
  assert.strictEqual(manifest.config, undefined);
});

const crypto = require('crypto');
const hex = (value) => ({ toString: () => value });
const CryptoJS = {
  SHA256: (s) => hex(crypto.createHash('sha256').update(s).digest('hex')),
  HmacSHA512: (s, key) => hex(crypto.createHmac('sha512', key).update(s).digest('hex')),
};
const home = ok('', 200, { 'set-cookie': 'a=1; Expires=Wed, 1 Jan, zmp3_rqid=abc123; Path=/' });

function run(input, answers) {
  const calls = [];
  const fetch = (url, options) => {
    calls.push({ url, ...options });
    const answer = answers[calls.length - 1];
    assert.ok(answer, 'one request too many');
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const execute = new Function('Response', 'fetch', 'CryptoJS', 'load', 'Date', `${code}\nreturn execute;`)(
    Response, fetch, CryptoJS, () => {}, { now: () => 1700000000000 });
  return { result: execute(input), calls };
}
const results = (...items) => ok({ err: 0, data: { items, total: items.length } });
const item = (id, extra) => ({ encodeId: id, title: 'Song', artists: [{ name: 'Band' }], ...extra });
const asked = { title: 'Song', artist: 'Band' };
const songs = (...rows) => run(asked, [home, results(...rows)]).result.data;

test('the home page, then one signed search', () => {
  const { calls } = run(asked, [home, results()]);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(calls[1].url, 'https://zingmp3.vn/api/v2/search');
  assert.deepStrictEqual(calls[1].headers, { cookie: 'zmp3_rqid=abc123' });
  // The same signature as the lyrics plugin makes for these parameters.
  const signed = 'count=20ctime=1700000000page=1type=songversion=1.22.4';
  assert.strictEqual(calls[1].queries.sig, crypto.createHmac('sha512', 'acOrvUS15XRW2o9JksiK1KgQ6Vbds8ZW')
    .update('/api/v2/search' + crypto.createHash('sha256').update(signed).digest('hex')).digest('hex'));
  assert.strictEqual(calls[1].queries.q, 'Song Band');
});

test('real answer: album date, album artists, karaoke album noted', () => {
  const list = run({ title: 'You Belong With Me', artist: 'Taylor Swift' }, [home, ok(fixture('taylor'))]).result.data;
  const karaoke = list.find((c) => c.id === 'M1Hs1fY0xjFE');
  assert.strictEqual(karaoke.title, 'You Belong With Me');
  assert.strictEqual(karaoke.version, 'karaoke');
  assert.strictEqual(karaoke.durationMs, 231000);
  assert.deepStrictEqual(karaoke.releases,
    [{ album: 'Fearless (Karaoke Version)', albumArtists: ['Taylor Swift'], date: '2009' }]);
});

test('missing fields stay missing', () => {
  assert.deepStrictEqual(songs(item('a', { releaseDate: 1319475600 })),
    [{ id: 'a', title: 'Song', artists: ['Band'], version: '', releases: [] }]);
  const date = (releaseDate) => songs(item('a', { album: { title: 'A', releaseDate } }))[0].releases[0].date;
  assert.strictEqual(date('2011'), '2011');
  assert.strictEqual(date('25/10/2011'), '2011-10-25');
  // 1 January is a placeholder.
  assert.strictEqual(date('01/01/2011'), '2011');
  assert.strictEqual(date('02/01/2011'), '2011-01-02');
  for (const bad of ['1899', '01/01/1899', '10/2011', '', 2011]) assert.strictEqual(date(bad), undefined, String(bad));
  assert.deepStrictEqual(songs(item('a', { artists: null, artistsNames: 'X, Y' }))[0].artists, ['X, Y']);
});

test('notes, compilation, order and size', () => {
  const list = songs(item('a', { title: 'Song (Beat)', album: { title: 'Instrumental' } }),
    item('b', { album: { title: 'A', artists: [{ name: 'Various Artists' }] } }), item('c', { album: { title: 'B' } }));
  assert.deepStrictEqual(list.map((c) => c.id), ['c', 'b', 'a']);
  assert.strictEqual(list[1].releases[0].compilation, true);
  assert.strictEqual(list[2].version, 'instrumental');
  const big = songs(...Array.from({ length: 20 }, (_, i) => item(`x${i}`, { album: { title: 'é'.repeat(20000) } })));
  assert.strictEqual(big.length, 10);
  assert.ok(Buffer.byteLength(JSON.stringify(big)) <= 250 * 1024);
});

test('broken data loses only itself; all broken is an error', () => {
  assert.strictEqual(songs(null, item('a', { artists: [null] }), item('b')).length, 1);
  assert.strictEqual(run(asked, [home, results(null, {})]).result.kind, 'invalidResponse');
});

test('nothing found, and errors', () => {
  assert.deepStrictEqual(run(asked, [home, ok({ err: 0, data: { total: 0 } })]).result, { data: [] });
  const kind = (...answers) => run(asked, answers).result.kind;
  assert.strictEqual(kind(ok('', 429)), 'rateLimited');
  assert.strictEqual(run(asked, [ok('', 429, { 'retry-after': '30' })]).result.retryAfterSec, 30);
  assert.deepStrictEqual(run(asked, [home, ok({ err: 0, data: { items: null, total: 0 } })]).result, { data: [] });
  assert.strictEqual(kind(home, ok({ err: 0, data: { items: [], total: 5 } })), 'invalidResponse');
  assert.strictEqual(kind(ok('', 500)), 'server');
  assert.strictEqual(kind(ok('')), 'server');
  assert.strictEqual(kind(home, ok('', 503)), 'rateLimited');
  assert.strictEqual(kind(home, ok('<html>')), 'invalidResponse');
  assert.strictEqual(kind(home, ok({ err: -104 })), 'invalidResponse');
  assert.strictEqual(kind(home, ok({ err: -201 })), 'server');
  assert.strictEqual(kind(home, ok({ err: 0 })), 'invalidResponse');
  assert.strictEqual(kind(home, ok({ err: 0, data: { total: 5 } })), 'invalidResponse');
  assert.throws(() => run(asked, [new Error('NetworkError')]), /NetworkError/);
});

test('the query is sent composed', () => {
  const { calls } = run({ title: 'Ho\u0300a', artist: '' }, [home, results()]);
  assert.strictEqual(calls[1].queries.q, 'H\u00f2a');
});

console.log(`check_zingmp3: ${passed} tests passed`);
