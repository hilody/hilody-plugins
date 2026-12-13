// Smoke test and unit test for 5sing Kugou source plugin: `node tools/checks/streaming/check_fivesing_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');
const crypto = require('crypto');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs, checkGenres } = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'fivesing');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}:`, err);
    throw err;
  }
}

test('plugin.json structure and pure-JS MD5 matches Node crypto', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'streaming');
  assert.strictEqual(manifest.metadata.name, '5sing Kugou');

  const ctx = vm.createContext({});
  vm.runInContext(commonCode, ctx);

  for (const s of ['', 'abc', 'hello world', 'UqgPMZpjgRZQ7s8JAuUIP5DQdo5O5NBsongid=12345']) {
    const expected = crypto.createHash('md5').update(s, 'utf8').digest('hex');
    assert.strictEqual(ctx.md5(s), expected, `MD5 mismatch for ${s}`);
  }
});

test('Live integration: home, tabs, genres, search -> stream', () => {
  const home = validateHome('fivesing');
  assert.deepStrictEqual(home.problems, []);

  const tabs = validateTabs('fivesing', home.tabs.slice(0, 2), { pages: 1 });
  if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

  const genreRun = runScript('genre.js', {}, { pluginSlug: 'fivesing' });
  assert.strictEqual(genreRun.result.status, 'ok');
  const gProblems = [];
  checkGenres(genreRun.result.data, 'genre', gProblems);
  assert.deepStrictEqual(gProblems, []);

  const searchRun = runScript('search.js', { query: 'jay' }, { pluginSlug: 'fivesing' });
  assert.strictEqual(searchRun.result.status, 'ok');
  const firstTrack = searchRun.result.data.sections[0].items[0];
  assert.ok(firstTrack && firstTrack.id);

  const streamRun = runScript('stream.js', { id: firstTrack.id }, { pluginSlug: 'fivesing' });
  assert.strictEqual(streamRun.result.status, 'ok');
  assert.ok(streamRun.result.data.url.startsWith('http'));
});

console.log(`\nAll ${passed} 5sing Kugou tests passed successfully.`);
