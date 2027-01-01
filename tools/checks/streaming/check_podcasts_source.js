// Smoke test and unit test for Podcasts source plugin: `node tools/checks/streaming/check_podcasts_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs, checkGenres } = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'podcasts');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));

// Search result kinds: the app maps its chips to filters by a section's `more.filter` alone.
{
  const assert = require('assert');
  const { runScript } = require('../../harness/script_runner');
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
  const shape = (data) => (data.sections || []).map((s) => [s.layout,
    [...new Set(s.items.map((c) => c.kind))].join('+'), s.items.length, s.more ? s.more.filter : null]);
  const chips = (data) => data.sections.filter((s) => s.more).map((s) => s.more.filter);
  const show = (i) => ({ collectionId: i, collectionName: `S${i}`, artistName: 'A' });
  const episode = (i) => ({ collectionId: 1, trackId: i, trackName: `E${i}`, episodeUrl: `https://anchor.fm/${i}.mp3` });
  const run = (input, bad = {}) => runScript('streaming/podcasts', 'search.js', input, (url) => {
    const which = url.includes('entity=podcastEpisode') ? 'episodes' : 'shows';
    return bad[which] || { json: { results: many(2, which === 'shows' ? show : episode) } };
  });

  const all = run({ query: 'a' }).result.data;
  assert.deepStrictEqual(shape(all), [['shelf', 'album', 2, 'shows'], ['list', 'track', 2, 'episodes']]);
  assert.deepStrictEqual(chips(all), all.filters.map((f) => f.input));
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { shows: 'album', episodes: 'track' },
    (filter) => run({ query: 'a', filter }).result.data);

  for (const bad of [{ status: 500 }, { status: 429 }, { text: '{' }]) {
    assert.deepStrictEqual(chips(run({ query: 'a' }, { shows: bad }).result.data), ['episodes']);
    assert.deepStrictEqual(chips(run({ query: 'a' }, { episodes: bad }).result.data), ['shows']);
  }

  // A chip: one request, no `more`.
  for (const [filter, expected] of [['shows', ['shelf', 'album', 2, null]], ['episodes', ['list', 'track', 2, null]]]) {
    const got = run({ query: 'a', filter });
    assert.deepStrictEqual(shape(got.result.data), [expected]);
    assert.strictEqual(got.calls.length, 1);
  }
  console.log('✓ search: one section per chip, chips unchanged');
}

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

test('home.js passes the app reader rules and genre.js returns a valid list', () => {
  const home = validateHome('podcasts');
  assert.deepStrictEqual(home.problems, []);

  const genreRun = runScript('genre.js', {}, { pluginSlug: 'podcasts' });
  assert.strictEqual(genreRun.result.status, 'ok');
  const gProblems = [];
  checkGenres(genreRun.result.data, gProblems);
  assert.deepStrictEqual(gProblems, []);

  if (process.env.LIVE === '1') test('Live integration: tabs, album -> stream, search', () => {
    const tabs = validateTabs('podcasts', home.tabs.slice(0, 2), { pages: 1 });
    if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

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
});

console.log(`\nAll ${passed} Podcasts tests passed successfully.`);
