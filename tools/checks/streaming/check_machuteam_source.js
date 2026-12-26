// Smoke test and unit test for Machu Team source plugin: `node tools/checks/streaming/check_machuteam_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs } = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'machuteam');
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
  assert.strictEqual(manifest.metadata.name, 'Machu Team');
});

const answer = (script, input, body) => runScript(script, input, {
  pluginSlug: 'machuteam',
  mockFetch: () => ({ status: 200, text: () => body }),
}).result;

test('album ids are not addresses and stream turns them back into one', () => {
  const chapters = '<h1>T</h1><div data-chapters="[{&quot;audio_path&quot;:&quot;a/1.mp3&quot;}]"></div>';
  const single = '<h1>T</h1><script>p({src: "/uploads/audio/b.mp3"})</script>';
  for (const [page, url] of [
    [chapters, 'https://machuteam.vn/uploads/audio/a/1.mp3'],
    [single, 'https://machuteam.vn/uploads/audio/b.mp3'],
  ]) {
    const [track] = answer('album.js', { id: 'truyen' }, page).data.tracks;
    assert.ok(!track.id.includes('://') && !track.id.startsWith('//'), track.id);
    assert.strictEqual(answer('stream.js', { id: track.id }, page).data.url, url);
  }
});

test('a search without a match is an empty page, not an error', () => {
  for (const query of ['', 'khong co']) {
    const { data } = answer('search.js', { query }, '<html></html>');
    // The app needs a section or an items array.
    assert.strictEqual(data.items && data.items.length, 0, JSON.stringify(data));
  }
});

test('Live integration: home, tabs, album -> stream, search', () => {
  const home = validateHome('machuteam');
  assert.deepStrictEqual(home.problems, []);

  const tabs = validateTabs('machuteam', home.tabs.slice(0, 2), { pages: 1 });
  if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

  const tabRun = runScript('tab.js', { input: '' }, { pluginSlug: 'machuteam' });
  assert.strictEqual(tabRun.result.status, 'ok');
  const item = tabRun.result.data.items[0];
  assert.ok(item && item.id);

  const albumRun = runScript('album.js', { id: item.id }, { pluginSlug: 'machuteam' });
  assert.strictEqual(albumRun.result.status, 'ok');
  assert.ok(Array.isArray(albumRun.result.data.tracks) && albumRun.result.data.tracks.length > 0);

  const tr = albumRun.result.data.tracks[0];
  const streamRun = runScript('stream.js', { id: tr.id }, { pluginSlug: 'machuteam' });
  assert.strictEqual(streamRun.result.status, 'ok');
  assert.ok(streamRun.result.data.url.startsWith('http'));

  const searchRun = runScript('search.js', { query: 'án' }, { pluginSlug: 'machuteam' });
  assert.strictEqual(searchRun.result.status, 'ok');
  assert.ok(searchRun.result.data.sections.length > 0);
});

console.log(`\nAll ${passed} Machu Team tests passed successfully.`);
