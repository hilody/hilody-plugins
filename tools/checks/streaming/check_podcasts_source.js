// Smoke test and unit test for Podcasts source plugin: `node tools/checks/streaming/check_podcasts_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs, checkGenres } = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'podcasts');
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
  assert.strictEqual(manifest.metadata.name, 'Podcasts');
  assert.ok(manifest.metadata.hosts.includes('itunes.apple.com'));
  assert.ok(manifest.metadata.hosts.includes('*.mzstatic.com'));
});

test('a failed search is an error unless the other half found something', () => {
  const down = runScript('search.js', { query: 'ted' }, {
    pluginSlug: 'podcasts',
    mockFetch: () => ({ status: 500 }),
  });
  assert.strictEqual(down.result.status, 'scriptError');
  assert.strictEqual(down.result.opts.kind, 'server');

  const half = runScript('search.js', { query: 'ted' }, {
    pluginSlug: 'podcasts',
    mockFetch: (url) => (url.includes('entity=podcastEpisode')
      ? { status: 500 }
      : { status: 200, text: () => JSON.stringify({ results: [{ collectionId: 1, collectionName: 'TED' }] }) }),
  });
  assert.strictEqual(half.result.status, 'ok');
  assert.strictEqual(half.result.data.sections.length, 1);
});

test('Live integration: home, tabs, genres, album -> stream, search', () => {
  const home = validateHome('podcasts');
  assert.deepStrictEqual(home.problems, []);

  const tabs = validateTabs('podcasts', home.tabs.slice(0, 2), { pages: 1 });
  if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

  const genreRun = runScript('genre.js', {}, { pluginSlug: 'podcasts' });
  assert.strictEqual(genreRun.result.status, 'ok');
  const gProblems = [];
  checkGenres(genreRun.result.data, 'genre', gProblems);
  assert.deepStrictEqual(gProblems, []);

  // Open top VN podcast -> album -> stream first episode
  const tabRun = runScript('tab.js', { input: 'top' }, { pluginSlug: 'podcasts' });
  assert.strictEqual(tabRun.result.status, 'ok');
  const firstShow = tabRun.result.data.items[0];
  assert.ok(firstShow && firstShow.id);

  const albumRun = runScript('album.js', { id: firstShow.id }, { pluginSlug: 'podcasts' });
  assert.strictEqual(albumRun.result.status, 'ok');
  assert.ok(Array.isArray(albumRun.result.data.tracks) && albumRun.result.data.tracks.length > 0);

  const ep = albumRun.result.data.tracks[0];
  const streamRun = runScript('stream.js', { id: ep.id }, {
    pluginSlug: 'podcasts',
    initialStorage: albumRun.storage,
  });
  assert.strictEqual(streamRun.result.status, 'ok');
  assert.ok(streamRun.result.data.url.startsWith('http'));

  // Search
  const searchRun = runScript('search.js', { query: 'ted', filter: 'all' }, { pluginSlug: 'podcasts' });
  assert.strictEqual(searchRun.result.status, 'ok');
  assert.ok(searchRun.result.data.sections.length > 0);
});

console.log(`\nAll ${passed} Podcasts tests passed successfully.`);
