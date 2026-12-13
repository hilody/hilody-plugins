// Smoke test and unit test for Frostedsakura Stash source plugin: `node tools/checks/streaming/check_frostedsakura_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs } = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'frostedsakura');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));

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

test('plugin.json structure', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.type, 'streaming');
  assert.strictEqual(manifest.metadata.name, 'Frostedsakura Stash');
});

test('Live integration: home, tabs, album -> stream, search', () => {
  const home = validateHome('frostedsakura');
  assert.deepStrictEqual(home.problems, []);

  const tabs = validateTabs('frostedsakura', home.tabs.slice(0, 2), { pages: 1 });
  if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

  const tabRun = runScript('tab.js', { input: '/Archive' }, { pluginSlug: 'frostedsakura' });
  assert.strictEqual(tabRun.result.status, 'ok');
  const folder = tabRun.result.data.items[0];
  assert.ok(folder && folder.id);

  const albumRun = runScript('album.js', { id: folder.id }, { pluginSlug: 'frostedsakura' });
  assert.strictEqual(albumRun.result.status, 'ok');
  assert.ok(Array.isArray(albumRun.result.data.tracks) && albumRun.result.data.tracks.length > 0);

  const tr = albumRun.result.data.tracks[0];
  const streamRun = runScript('stream.js', { id: tr.id }, { pluginSlug: 'frostedsakura' });
  assert.strictEqual(streamRun.result.status, 'ok');
  assert.ok(streamRun.result.data.url.startsWith('http'));

  const searchRun = runScript('search.js', { query: 'ASMR' }, { pluginSlug: 'frostedsakura' });
  assert.strictEqual(searchRun.result.status, 'ok');
  assert.ok(searchRun.result.data.sections.length > 0);
});

console.log(`\nAll ${passed} Frostedsakura Stash tests passed successfully.`);
