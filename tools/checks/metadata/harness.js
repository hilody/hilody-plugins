// What the checks of the one-request metadata plugins share.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..', '..', '..');
const Response = {
  success: (data) => ({ data }),
  error: (message, options) => ({ error: String(message), ...options }),
};
const ok = (body, status = 200, headers = {}) => ({
  status,
  header: (name) => headers[name.toLowerCase()] ?? null,
  json: () => (typeof body === 'string' ? JSON.parse(body) : structuredClone(body)),
});
const fixture = (slug, name) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, 'tools', 'fixtures', slug, `${name}.json`), 'utf8'));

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

// `run` answers the one request; a thrown Error stands for a failed fetch.
function plugin(slug, hosts) {
  const [host] = hosts;
  const dir = path.join(ROOT, 'src', 'metadata', slug);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
  const code = fs.readFileSync(path.join(dir, 'src', 'song.js'), 'utf8');
  test(`${slug}: manifest`, () => {
    const meta = manifest.metadata;
    // A manifest not yet on role.verb names still declares its type and hosts.
    const renamed = 'info.search' in manifest.script;
    assert.deepStrictEqual([meta.type, meta.apiVersion, meta.version, meta.hosts],
      renamed ? [undefined, 1, 2, undefined] : ['metadata', 1, 2, hosts]);
    assert.deepStrictEqual(manifest.script, { [renamed ? 'info.search' : 'song']: 'song.js' });
    assert.strictEqual(manifest.config, undefined);
  });
  const run = (input, answer) => {
    const calls = [];
    const fetch = (url, options) => {
      calls.push({ url, ...options.queries });
      assert.strictEqual(new URL(url).host, host);
      assert.strictEqual(calls.length, 1, 'one request only');
      if (answer instanceof Error) throw answer;
      return answer;
    };
    const execute = new Function('Response', 'fetch', `${code}\nreturn execute;`)(Response, fetch);
    return { result: execute(input), calls };
  };
  return { run, code };
}

// Errors every plugin reads the same way. `list` wraps rows as the source does.
function errors(slug, run, input, list) {
  test(`${slug}: busy, broken and empty`, () => {
    for (const status of [429, 503]) {
      const { result } = run(input, ok('', status, { 'retry-after': '30' }));
      assert.deepStrictEqual([result.kind, result.retryAfterSec], ['rateLimited', 30]);
    }
    assert.strictEqual(run(input, ok('', 429)).result.retryAfterSec, 60);
    const kind = (answer) => run(input, answer).result.kind;
    assert.strictEqual(kind(ok('', 500)), 'server');
    assert.strictEqual(kind(ok('', 404)), 'invalidResponse');
    for (const body of ['<html>', 'null', '5']) assert.strictEqual(kind(ok(body)), 'invalidResponse', body);
    assert.strictEqual(kind(ok(list([null, {}]))), 'invalidResponse');
    assert.deepStrictEqual(run(input, ok(list([]))).result, { data: [] });
    assert.throws(() => run(input, new Error('NetworkError')), /NetworkError/);
  });
}

const done = (name) => console.log(`${name}: ${passed} tests passed`);

module.exports = { Response, ok, fixture, test, plugin, errors, done };
