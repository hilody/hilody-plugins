'use strict';

const assert = require('assert');
const { createTests, runLive, validated, checkRange } = require('./streaming_tests');

const logs = [];
const errors = [];
const { test, liveTest, summary } = createTests(true, {
  log: line => logs.push(line.trim()),
  error: (line, err) => errors.push([line, err]),
});
const network = { status: 'scriptError', opts: { kind: 'network' }, message: 'DNS failed' };
const problem = 'discover page 0: error DNS failed (kind network)';
let dependency;
test('home', () => {
  dependency = liveTest('tabs', () => validated({ problems: [problem] }, 'tabs'));
});
liveTest('album', () => assert.fail('no tab data'), dependency);
liveTest('mix', () => runLive(() => ({ result: network }), 'playlist.js', { id: 'RD' }));
liveTest('range', () => checkRange({ status: 28, stderr: 'timeout' }));
liveTest('dns', () => runLive(() => {
  throw Object.assign(new Error('lookup failed'), { code: 'ENOTFOUND' });
}, 'tab.js', {}));
liveTest('search', () => runLive(() => ({ result: { status: 'ok', data: [] } }), 'search.js', {}));
const bug = new TypeError('broken parser');
assert.throws(() => liveTest('bug', () => runLive(() => { throw bug; }, 'search.js', {})), err => err === bug);
assert.throws(() => liveTest('empty', () => runLive(() => ({}), 'album.js', {})), /missing/);
for (const problems of [[], ['tab: threw bug'], ['tab: threw page 0: error bug (kind network)'], [problem, 'bad card'], ['search.js failed: invalid']]) {
  assert.throws(() => liveTest('validator', () => validated({ skipped: '1 network error', problems }, 'tab')), assert.AssertionError);
}
assert.throws(() => validated({ problems: [], pagesRead: 0 }, 'Tabs'), /no page/);
assert.throws(() => validated({ problems: [] }, 'Detail'), /missing detail/);
assert.throws(() => validated({ problems: [], result: null }, 'Lyrics'), /missing lyrics/);
assert.throws(() => runLive(() => ({ result: { status: 'ok' } }), 'search.js', {}), /missing data/);
assert.strictEqual(validated({ problems: [], pagesRead: 2 }, 'Tabs').pagesRead, 2);
summary();
assert.strictEqual(errors.length, 7);
assert.deepStrictEqual(logs.filter(line => line.startsWith('✓')), ['✓ home', '✓ search']);
assert.strictEqual(logs.filter(line => line.startsWith('SKIPPED')).length, 5);
assert.match(logs[0], /SKIPPED tabs: .*DNS failed/);
assert.match(logs[2], /SKIPPED album: tabs/);
assert.match(logs[3], /SKIPPED mix: playlist.js .*RD.*DNS failed/);
assert.strictEqual(logs.at(-1), '2 passed, 5 skipped');
console.log('✓ live checks distinguish confirmed outages from broken results');
