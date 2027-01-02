// Smoke test and unit test for Frostedsakura Stash source plugin: `node tools/checks/streaming/check_frostedsakura_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs } = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'frostedsakura');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));

const { createTests, runLive, validated } = require('./streaming_tests');
const { test, liveTest, summary } = createTests();

test('plugin.json structure', () => {
  assert.strictEqual(manifest.metadata.apiVersion, 1);
  assert.strictEqual(manifest.metadata.name, 'Frostedsakura Stash');
});

// Lists `tree[path]`; a path that is not in the tree answers 500.
function answer(script, input, tree) {
  return runScript(script, input, {
    pluginSlug: 'frostedsakura',
    mockFetch: (url, options) => {
      const content = tree[JSON.parse(options.body || '{}').path];
      return content
        ? { status: 200, text: () => JSON.stringify({ code: 200, data: { content, total: content.length } }) }
        : { status: 500 };
    },
  }).result;
}

test('a folder with many subfolders opens with the tracks read so far', () => {
  const tree = { '/A': [] };
  for (let i = 0; i < 12; i++) {
    tree['/A'].push({ name: `d${i}`, is_dir: true });
    tree[`/A/d${i}`] = [{ name: `${i}.mp3`, type: 3 }];
  }
  const res = answer('album.js', { id: '/A' }, tree);
  assert.strictEqual(res.status, 'ok');
  assert.strictEqual(res.data.tracks.length, 9);
});

test('a folder that cannot be listed is an error, not an empty album', () => {
  assert.strictEqual(answer('album.js', { id: '/A' }, {}).status, 'scriptError');
  assert.strictEqual(answer('album.js', { id: '/A' }, { '/A': [{ name: 'd', is_dir: true }] }).status, 'scriptError');
  assert.strictEqual(answer('album.js', { id: '/A' }, { '/A': [] }).status, 'ok');
});

test('a search without a match is an empty page, not an error', () => {
  for (const query of ['', 'nothing']) {
    const res = runScript('search.js', { query }, {
      pluginSlug: 'frostedsakura',
      mockFetch: () => ({ status: 200, text: () => '{"code":200,"data":{"content":[],"total":0}}' }),
    });
    // The app needs a section or an items array.
    assert.strictEqual(res.result.data.items && res.result.data.items.length, 0);
    assert.strictEqual(Array.isArray(res.result.data.sections), true);
    assert.strictEqual(res.result.data.sections.length, 0);
  }
});

test('a non-empty search keeps the section page shape', () => {
  const res = runScript('search.js', { query: 'rain' }, {
    pluginSlug: 'frostedsakura',
    mockFetch: () => ({ status: 200, text: () => JSON.stringify({ code: 200, data: { total: 1, content: [{ name: 'rain.mp3', type: 3, parent: '/Archive' }] } }) }),
  });
  assert.strictEqual(res.result.status, 'ok');
  assert.strictEqual(res.result.data.sections[0].items[0].title, 'rain.mp3');
});

test('home.js passes the app reader rules', () => {
  const home = validateHome('frostedsakura');
  if (process.env.LIVE === '1') assert.ok(!home.skipped, home.skipped);
  assert.deepStrictEqual(home.problems, []);

  liveTest('Live integration: tabs, album -> stream, search', () => {
    validated(validateTabs('frostedsakura', home.tabs.slice(0, 2), { pages: 1 }), 'Tabs');

    const tabRun = runLive(runScript, 'tab.js', { input: '/Archive' }, { pluginSlug: 'frostedsakura' });
    assert.strictEqual(tabRun.result.status, 'ok');
    const folder = tabRun.result.data.items[0];
    assert.ok(folder && folder.id);

    const albumRun = runLive(runScript, 'album.js', { id: folder.id }, { pluginSlug: 'frostedsakura' });
    assert.strictEqual(albumRun.result.status, 'ok');
    assert.ok(Array.isArray(albumRun.result.data.tracks) && albumRun.result.data.tracks.length > 0);

    const tr = albumRun.result.data.tracks[0];
    const streamRun = runLive(runScript, 'stream.js', { id: tr.id }, { pluginSlug: 'frostedsakura' });
    assert.strictEqual(streamRun.result.status, 'ok');
    assert.ok(streamRun.result.data.url.startsWith('http'));

    const searchRun = runLive(runScript, 'search.js', { query: 'ASMR' }, { pluginSlug: 'frostedsakura' });
    assert.strictEqual(searchRun.result.status, 'ok');
    assert.ok(searchRun.result.data.sections.length > 0);
  });
});

test('OpenList POST bodies identify the selected folder, song and search', () => {
  const { runScript } = require('../../harness/script_runner');
  for (const c of require('../../fixtures/frostedsakura/contract.json').cases) {
    if (c.error || !c.fake) continue;
    const file = manifest.script[c.script];
    const { calls } = runScript('streaming/frostedsakura', file, c.input, () => ({ json: c.fake[0].body }));
    assert.strictEqual(calls[0].options.method, 'POST');
    const body = JSON.parse(calls[0].options.body);
    if (file === 'search.js') assert.strictEqual(body.keywords, c.input.query);
    else assert.strictEqual(body.path, c.input.id || c.input.input);
  }
});

summary(passed => `\nAll ${passed} Frostedsakura Stash tests passed successfully.`);
