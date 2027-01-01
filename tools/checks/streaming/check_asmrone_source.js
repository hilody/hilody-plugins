// Smoke test and unit test for ASMR.one source plugin: `node tools/checks/streaming/check_asmrone_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs, checkGenres } = require('../../harness/validate_source_output');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/asmrone/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://asmr.one/work/RJ123456',
    'https://www.asmr.one/work/RJ123456?x=1',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://asmr.one/works?keyword=a',
    'https://asmr.one/login',
    'https://asmr.one/popular',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'asmrone');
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
  assert.strictEqual(manifest.metadata.name, 'ASMR.one');
  assert.ok(manifest.metadata.hosts.includes('api.asmr.one'));
  assert.strictEqual(manifest.script.lyrics, 'lyrics.js');
});

test('a search with nothing found is a page with no items', () => {
  for (const query of ['', 'zzqx']) {
    const res = runScript('search.js', { query }, {
      pluginSlug: 'asmrone',
      mockFetch: () => ({ status: 200, text: () => '{"works":[]}' }),
    });
    assert.strictEqual(res.result.status, 'ok');
    assert.strictEqual(JSON.stringify(res.result.data.items), '[]');
  }
});

test('lyrics answer with the text and its type', () => {
  for (const [text, type] of [['[00:01.00]hello', 'lrc'], ['hello', 'txt']]) {
    const res = runScript('lyrics.js', { id: 'h|sub|mp3' }, {
      pluginSlug: 'asmrone',
      mockFetch: () => ({ status: 200, text: () => text }),
    });
    assert.strictEqual(JSON.stringify(res.result.data), JSON.stringify({ data: text, type }));
  }
});

test('WebVTT and SRT subtitles are turned into timed lyrics', () => {
  for (const [text, lrc] of [
    ['WEBVTT\n\n1\n00:00:06.106 --> 00:00:10.859\n<v a>one</v>\ntwo\n\n01:02:03.500 --> 01:02:04.000\nlast', '[00:06.10]one two\n[62:03.50]last'],
    ['1\r\n00:00:01,000 --> 00:00:02,000\r\nhello\r\n', '[00:01.00]hello'],
  ]) {
    const res = runScript('lyrics.js', { id: 'h|sub|mp3' }, {
      pluginSlug: 'asmrone',
      mockFetch: () => ({ status: 200, text: () => text }),
    });
    assert.strictEqual(JSON.stringify(res.result.data), JSON.stringify({ data: lrc, type: 'lrc' }));
  }
});

test('a work and its tracks list each voice actor as an artist, without IDs', () => {
  const work = { id: 1, title: 'W', name: 'Circle X', vas: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] };
  const open = (w) => runScript('album.js', { id: '1' }, {
    pluginSlug: 'asmrone',
    mockFetch: (url) => ({ status: 200, text: () => JSON.stringify(url.includes('/api/tracks/') ? [{ type: 'audio', hash: 'h', title: 't.mp3' }] : w) }),
  }).result.data;
  const many = open(work);
  for (const card of [many, many.tracks[0]]) {
    assert.strictEqual(card.artist, 'A, B, C');
    assert.strictEqual(JSON.stringify(card.artists), JSON.stringify([{ title: 'A' }, { title: 'B' }, { title: 'C' }]));
  }
  assert.strictEqual(JSON.stringify(open({ ...work, vas: [] }).artists), JSON.stringify([{ title: 'Circle X' }]));
});

test('home.js passes the app reader rules', () => {
  const home = validateHome('asmrone');
  assert.deepStrictEqual(home.problems, []);

  if (process.env.LIVE === '1') test('Live integration: tabs, genres, album -> stream, search', () => {
    const tabs = validateTabs('asmrone', home.tabs.slice(0, 2), { pages: 1 });
    if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

    const genreRun = runScript('genre.js', {}, { pluginSlug: 'asmrone' });
    assert.strictEqual(genreRun.result.status, 'ok');
    const gProblems = [];
    checkGenres(genreRun.result.data, gProblems);
    assert.deepStrictEqual(gProblems, []);

    // Open popular work -> album -> stream
    const tabRun = runScript('tab.js', { input: 'dl_count' }, { pluginSlug: 'asmrone' });
    assert.strictEqual(tabRun.result.status, 'ok');
    const work = tabRun.result.data.items[0];
    assert.ok(work && work.id);

    const albumRun = runScript('album.js', { id: work.id }, { pluginSlug: 'asmrone' });
    assert.strictEqual(albumRun.result.status, 'ok');
    assert.ok(Array.isArray(albumRun.result.data.tracks) && albumRun.result.data.tracks.length > 0);

    const track = albumRun.result.data.tracks[0];
    const streamRun = runScript('stream.js', { id: track.id }, { pluginSlug: 'asmrone' });
    assert.strictEqual(streamRun.result.status, 'ok');
    assert.ok(streamRun.result.data.url.startsWith('https://api.asmr.one/api/media/stream/'));

    const searchRun = runScript('search.js', { query: 'ASMR' }, { pluginSlug: 'asmrone' });
    assert.strictEqual(searchRun.result.status, 'ok');
    assert.ok(searchRun.result.data.sections.length > 0);
  });
});

console.log(`\nAll ${passed} ASMR.one tests passed successfully.`);
