// Offline tests for src/metadata/netease-info: `node tools/checks/metadata/check_netease-info.js`.
// Fixtures are real answers cut down to a few lines.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..', '..');
const DIR = path.join(ROOT, 'src', 'metadata', 'netease-info');
const manifest = JSON.parse(fs.readFileSync(path.join(DIR, 'plugin.json'), 'utf8'));
const code = fs.readFileSync(path.join(DIR, 'src', 'song.js'), 'utf8');
const fixture = (name) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', 'netease-info', `${name}.json`), 'utf8'));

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
    ['music.163.com', 'p1.music.126.net', 'p2.music.126.net', 'p3.music.126.net', 'p4.music.126.net']);
  assert.deepStrictEqual(manifest.script, { song: 'song.js' });
  assert.strictEqual(manifest.config, undefined);
});

function run(input, answer) {
  const calls = [];
  const fetch = (url, options) => {
    calls.push({ url, ...options.queries });
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const execute = new Function('Response', 'fetch', `${code}\nreturn execute;`)(Response, fetch);
  return { result: execute(input), calls };
}
const results = (...songs) => ok({ code: 200, result: { songs, songCount: songs.length } });
const item = (id, extra) => ({ id, name: 'Song', ar: [{ name: 'Band' }], al: { name: 'Album' }, ...extra });
const asked = { title: 'Song', artist: 'Band' };
const songs = (...rows) => run(asked, results(...rows)).result.data;

test('one request, its parameters', () => {
  assert.deepStrictEqual(run(asked, results(item(1))).calls,
    [{ url: 'https://music.163.com/api/cloudsearch/pc', s: 'Song Band', type: 1, limit: 30 }]);
});

test('real answer: fields, China date, covers and live takes', () => {
  const list = run({ title: 'Kill This Love', artist: 'BLACKPINK' }, ok(fixture('songs'))).result.data;
  const byId = (id) => list.find((c) => c.id === id);
  assert.strictEqual(list[0].id, '1357116203');
  assert.deepStrictEqual(byId('1357116203'), {
    id: '1357116203', title: 'Kill This Love', artists: ['BLACKPINK'], version: '', durationMs: 189052,
    // 1554393600000 is 2019-04-04 16:00 UTC, the 5th in China.
    releases: [{ album: 'KILL THIS LOVE', date: '2019-04-05', trackNo: 1, discNo: 1 }],
  });
  assert.strictEqual(byId('1849410076').version, 'live');
  assert.deepStrictEqual(byId('2677328051').releases, []);
  assert.strictEqual(byId('2668397359').version, 'cover');
  assert.strictEqual(byId('1945894789').version, 'cover');
  assert.strictEqual(byId('254191').version, '');
});

test('cover notes', () => {
  const version = (name, alia) => songs(item(1, { name, alia }))[0].version;
  assert.strictEqual(version('Song (Cover Band)'), 'cover');
  assert.strictEqual(version('Song', ['翻自 Band']), 'cover');
  assert.strictEqual(version('Cover Me'), '');
  assert.strictEqual(version('Song', ['电影主题曲']), '');
});

test('dates and numbers that mean nothing are left out', () => {
  for (const publishTime of [0, -1, null, '1554393600000', 5e15, -3e12]) {
    assert.ok(!('date' in songs(item(1, { publishTime }))[0].releases[0]), String(publishTime));
  }
  const release = (extra) => songs(item(1, extra))[0].releases[0];
  assert.deepStrictEqual(release({ cd: '0' }), { album: 'Album' });
  assert.deepStrictEqual(release({ no: 0, cd: '' }), { album: 'Album' });
  assert.deepStrictEqual(release({ no: 2, cd: '2/3' }), { album: 'Album', trackNo: 2, discNo: 2, discTotal: 3 });
  assert.deepStrictEqual(release({ cd: 1 }), { album: 'Album' });
});

test('1 January is only the year', () => {
  // 2018-12-31 16:00 UTC is 1 January in China.
  assert.strictEqual(songs(item(1, { publishTime: 1546272000000 }))[0].releases[0].date, '2019');
});

test('matching first, 10 at most, under the size limit', () => {
  const long = 'é'.repeat(20000);
  const list = songs(...Array.from({ length: 12 }, (_, i) => item(i + 1, { name: 'Other', al: { name: long } })), item(99));
  assert.strictEqual(list[0].id, '99');
  assert.strictEqual(list.length, 10);
  assert.ok(Buffer.byteLength(JSON.stringify(list)) <= 250 * 1024);
});

test('broken data loses only itself; all broken is an error', () => {
  assert.strictEqual(songs(null, item(1, { ar: 'x' }), item(2, { ar: [null] }), item(3)).length, 1);
  assert.strictEqual(run(asked, results(null, {})).result.kind, 'invalidResponse');
  assert.deepStrictEqual(songs(item(1, { al: null }))[0].releases, []);
});

test('nothing found, and errors', () => {
  assert.deepStrictEqual(run(asked, ok({ code: 200, result: { songCount: 0 } })).result, { data: [] });
  const kind = (answer) => run(asked, answer).result.kind;
  assert.strictEqual(kind(ok('', 429)), 'rateLimited');
  assert.strictEqual(kind(ok('', 500)), 'server');
  assert.strictEqual(kind(ok({}, 404)), 'invalidResponse');
  assert.strictEqual(kind(ok('<html>')), 'invalidResponse');
  assert.strictEqual(kind(ok({ code: -460 })), 'rateLimited');
  assert.strictEqual(kind(ok({ code: 400, message: '操作频繁' })), 'rateLimited');
  assert.strictEqual(kind(ok({ code: 500 })), 'server');
  for (const result of [undefined, null, { songs: null, songCount: 0 }]) {
    assert.deepStrictEqual(run(asked, ok({ code: 200, result })).result, { data: [] });
  }
  assert.strictEqual(kind(ok({ code: 200, result: { songs: [], songCount: 30 } })), 'invalidResponse');
  assert.strictEqual(kind(ok({ code: 200, result: 'x' })), 'invalidResponse');
  for (const code of [-462, 406]) assert.strictEqual(kind(ok({ code })), 'rateLimited', String(code));
  assert.strictEqual(kind(ok('', 503)), 'rateLimited');
  assert.strictEqual(run(asked, ok('', 429, { 'retry-after': '30' })).result.retryAfterSec, 30);
  assert.strictEqual(kind(ok({ code: 200, result: { songCount: 3 } })), 'invalidResponse');
  assert.throws(() => run(asked, new Error('NetworkError')), /NetworkError/);
});

test('the query is sent composed', () => {
  assert.strictEqual(run({ title: 'Ho\u0300a', artist: '' }, results()).calls[0].s, 'H\u00f2a');
});

console.log(`check_netease: ${passed} tests passed`);
