// Smoke test and unit test for Zing Audio source plugin: `node tools/checks/streaming/check_zingaudio_source.js`
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { runScript } = require('../../harness/source_harness');
const { validateHome, validateTabs, checkGenres } = require('../../harness/validate_source_output');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/zingaudio/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://zingaudio.org/gia-thien.html',
    'https://zingaudio.org/chan-tien.html?act=ngheaudio&type=tkt',
    'https://www.zingaudio.org/co-dai-tien-ton.html',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://zingaudio.org/',
    'https://zingaudio.org/dang-nhap.html',
    'https://zingaudio.org/dang-ky.html',
    'https://zingaudio.org/chinh-sach-bao-mat.html',
    'https://zingaudio.org/do-thi',
    'https://zingaudio.org/tac-gia/than-dong',
    'https://zingaudio.org/?s=a',
    'https://zingaudio.org/moi-cap-nhat.html',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'zingaudio');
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
  assert.strictEqual(manifest.metadata.name, 'Zing Audio');
});

test('a VIP part is a locked track, not a missing setting', () => {
  const page = 'var zingaudioAjax = {url:"https://zingaudio.org/wp-admin/admin-ajax.php",nonce:"n",postId:1,server:"vip"};'
    + 'var audioConfig = {totalParts:9,freeParts:1,isVip:false};';
  const res = runScript('stream.js', { id: 'a-book#2' }, {
    pluginSlug: 'zingaudio',
    mockFetch: () => ({ status: 200, text: () => page }),
  });
  assert.strictEqual(res.result.opts.kind, 'unavailable');
});

test('a search with nothing found is a page with no items', () => {
  for (const query of ['', 'zzqx']) {
    const res = runScript('search.js', { query }, {
      pluginSlug: 'zingaudio',
      mockFetch: () => ({ status: 200, text: () => '<html></html>' }),
    });
    assert.strictEqual(res.result.status, 'ok');
    assert.strictEqual(JSON.stringify(res.result.data.items), '[]');
  }
});

test('Live integration: home, tabs, genres, album -> stream, search', () => {
  const home = validateHome('zingaudio');
  assert.deepStrictEqual(home.problems, []);

  const tabs = validateTabs('zingaudio', home.tabs.slice(0, 2), { pages: 1 });
  if (!tabs.skipped) assert.deepStrictEqual(tabs.problems, []);

  const genreRun = runScript('genre.js', {}, { pluginSlug: 'zingaudio' });
  assert.strictEqual(genreRun.result.status, 'ok');
  const gProblems = [];
  checkGenres(genreRun.result.data, gProblems);
  assert.deepStrictEqual(gProblems, []);

  const tabRun = runScript('tab.js', { input: '/truyen-full.html' }, { pluginSlug: 'zingaudio' });
  assert.strictEqual(tabRun.result.status, 'ok');
  const book = tabRun.result.data.items[0];
  assert.ok(book && book.id);

  const albumRun = runScript('album.js', { id: book.id }, { pluginSlug: 'zingaudio' });
  assert.strictEqual(albumRun.result.status, 'ok');
  assert.ok(Array.isArray(albumRun.result.data.tracks) && albumRun.result.data.tracks.length > 0);

  const tr = albumRun.result.data.tracks[0];
  const streamRun = runScript('stream.js', { id: tr.id }, { pluginSlug: 'zingaudio' });
  assert.strictEqual(streamRun.result.status, 'ok');
  assert.ok(streamRun.result.data.url.startsWith('http'));

  const searchRun = runScript('search.js', { query: 'tien' }, { pluginSlug: 'zingaudio' });
  assert.strictEqual(searchRun.result.status, 'ok');
  assert.ok(searchRun.result.data.sections.length > 0);
});

console.log(`\nAll ${passed} Zing Audio tests passed successfully.`);
