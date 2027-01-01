// Smoke test, unit test, and live integration check for LibriVox source plugin:
//   node tools/checks/streaming/check_librivox_source.js
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const cp = require('child_process');
const vm = require('vm');
const { runScript } = require('../../harness/source_harness');

// The app offers the plugin on the links `metadata.regexp` matches.
{
  const meta = require('../../../src/streaming/librivox/plugin.json').metadata;
  const link = new RegExp(meta.regexp);
  for (const url of [
    'https://librivox.org/some-book-by-some-author/',
    'https://librivox.org/some-book-by-some-author?x=1',
    'https://librivox.org/rss/52',
    'https://librivox.org/author/18',
    'http://www.librivox.org/a-book',
  ]) require('assert').ok(link.test(url), `regexp should match ${url}`);
  for (const url of [
    meta.webPage,
    'https://librivox.org/search',
    'https://librivox.org/search/author',
    'https://librivox.org/advanced-search',
    'https://librivox.org/pages/about-librivox/',
    'https://librivox.org/category/blog',
    'https://librivox.org/feed/',
    'https://librivox.org/reader/1',
    'https://librivox.org/2025/08/',
    'https://librivox.org/rss',
  ]) require('assert').ok(!link.test(url), `regexp should not match ${url}`);
  console.log('✓ regexp takes only the links resolve.js can open');
}
const {
  validateHome,
  validateTabs,
  validateGenreHome,
  validateGenreAnswer,
  validateSearch,
  validateSearchFilters,
  validateDetail,
  checkGenres,
  checkCard,
} = require('../../harness/validate_source_output');

const pluginDir = path.join(__dirname, '..', '..', '..', 'src', 'streaming', 'librivox');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));

let passed = 0;
// Each search filter declares the card its run returns.
{
  const { runScript } = require('../../harness/script_runner');
  // The web search fails, so both filters read the API.
  const answer = (url) => (url.includes('advanced_search') ? { status: 500 }
    : { json: { books: [{ id: '1', title: 'Emma', authors: [{ id: '2', first_name: 'Jane', last_name: 'Austen' }] }] } });
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { titles: 'album', authors: 'artist' },
    (filter) => runScript('streaming/librivox', 'search.js', { query: 'Austen', filter }, answer).result.data);
  console.log('✓ each search filter declares the card it returns');
}

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}:`, err && err.stack ? err.stack : err);
    throw err;
  }
}

function rangeCheckAudio(url) {
  const res = cp.spawnSync(
    'curl',
    ['-sS', '-L', '-D', '-', '-o', '/dev/null', '-r', '0-1023', '--max-time', '20', url],
    { encoding: 'utf8' },
  );
  if (res.error) throw res.error;
  const blocks = res.stdout.trim().split(/\r?\n\r?\n/);
  const lastBlock = blocks[blocks.length - 1] || '';
  const statusMatch = lastBlock.match(/^HTTP\/[\d.]+\s+(\d+)/m);
  const ctMatch = lastBlock.match(/^content-type:\s*([^\r\n;]+)/im);
  return {
    status: statusMatch ? parseInt(statusMatch[1], 10) : 0,
    contentType: ctMatch ? ctMatch[1].trim().toLowerCase() : '',
    rawHeaders: lastBlock,
  };
}

test('manifest, scripts, config, and icon.png', () => {
  const meta = manifest.metadata || {};
  assert.strictEqual(meta.apiVersion, 1);
  assert.strictEqual(meta.type, 'streaming');
  assert.strictEqual(meta.name, 'LibriVox');
  assert.strictEqual(meta.version, 4);
  assert.deepStrictEqual(meta.languages, ['en', '*']);
  assert.ok(Array.isArray(meta.hosts));
  for (const h of ['librivox.org', 'archive.org', 'www.archive.org', '*.archive.org']) {
    assert.ok(meta.hosts.includes(h), `missing required host: ${h}`);
  }
  assert.ok(typeof meta.regexp === 'string' && meta.regexp.length > 0);
  const re = new RegExp(meta.regexp);
  assert.ok(re.test('https://librivox.org/the-count-of-monte-cristo-by-alexandre-dumas/'));
  assert.ok(re.test('https://librivox.org/rss/47'));
  assert.ok(re.test('https://librivox.org/author/155'));

  const expectedScripts = ['home', 'tab', 'genre', 'search', 'album', 'artist', 'stream', 'resolve'];
  for (const key of expectedScripts) {
    const file = manifest.script && manifest.script[key];
    assert.strictEqual(file, `${key}.js`);
    assert.ok(fs.existsSync(path.join(pluginDir, 'src', file)), `missing src/${file}`);
  }
  assert.ok(fs.existsSync(path.join(pluginDir, 'src', 'common.js')), 'missing src/common.js');

  const qCfg = manifest.config && manifest.config.quality;
  assert.ok(qCfg, 'missing config.quality');
  assert.strictEqual(qCfg.mode, 'select');
  assert.strictEqual(qCfg.format, 'single');
  const vals = (qCfg.options || []).map((o) => o.value);
  assert.ok(vals.includes('128') && vals.includes('64'), `unexpected quality options: ${JSON.stringify(vals)}`);

  const iconPath = path.join(pluginDir, 'icon.png');
  assert.ok(fs.existsSync(iconPath), 'missing icon.png');
  const iconBuf = fs.readFileSync(iconPath);
  assert.ok(iconBuf.length > 0 && iconBuf.length <= 64 * 1024, `icon.png too large: ${iconBuf.length} bytes`);
  // PNG signature + IHDR width/height
  assert.strictEqual(iconBuf.slice(0, 8).toString('hex'), '89504e470d0a1a0a');
  const width = iconBuf.readUInt32BE(16);
  const height = iconBuf.readUInt32BE(20);
  assert.ok(width > 0 && width <= 256 && height > 0 && height <= 256, `bad icon dimensions: ${width}x${height}`);
});

test('common.js helpers: HTML stripping, URL normalization, author sanitization', () => {
  const commonCode = fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8');
  const ctx = vm.createContext({
    fetch: () => {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    localConfig: { getItem: () => '128' },
  });
  vm.runInContext(commonCode, ctx);

  const plain = ctx.stripHtmlPlain('<p><i>The Count</i> &amp; &ldquo;Friends&rdquo;<br/>Line 2&#8212;end.</p>');
  assert.ok(!plain.includes('<') && !plain.includes('&amp;'), `HTML not stripped cleanly: ${plain}`);
  assert.ok(plain.includes('The Count & \u201cFriends\u201d'), `unexpected plain text: ${plain}`);

  const norm1 = ctx.normalizeArchiveUrl('http://www.archive.org/download/book_1/ch01_64kb.mp3');
  assert.strictEqual(norm1, 'https://archive.org/download/book_1/ch01_64kb.mp3');

  const norm2 = ctx.normalizeArchiveUrl('https://ia601409.us.archive.org/13/items/snf112_2612_librivox/snf112_2612.jpg');
  assert.strictEqual(norm2, 'https://archive.org/download/snf112_2612_librivox/snf112_2612.jpg');

  assert.strictEqual(ctx.formatDurationLabel(178995), '49h 43m');
  assert.strictEqual(ctx.sanitizeSingleAuthor('Jane Austen (1775 - 1817)'), 'Jane Austen');
  assert.strictEqual(ctx.sanitizeSingleAuthor('LibriVox'), '');

  const people = (...names) => names.map((title, i) => ({ id: `author:${i + 1}`, title }));
  const line = (list) => JSON.parse(JSON.stringify(ctx.authorLine(list)));
  assert.deepStrictEqual(line([]), { artist: 'Unknown Author', artists: [] });
  assert.strictEqual(line(people('Jane Austen', 'Mark Twain')).artist, 'Jane Austen & Mark Twain');
  const three = people('Charles F. Horne', 'Rossiter Johnson', 'John Rudd');
  assert.deepStrictEqual(line(three), { artist: 'Charles F. Horne, Rossiter Johnson, John Rudd', artists: three });
  const long = people('A'.repeat(50), 'B'.repeat(50), 'C');
  assert.deepStrictEqual(line(long), { artist: long[0].title, artists: [long[0]] });
});

test('search results with three authors: a card names what fits, the author filter sees all of them', () => {
  const ctx = vm.createContext({ load: () => {}, localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} } });
  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'common.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(pluginDir, 'src', 'artist.js'), 'utf8'), ctx);
  const names = ['A'.repeat(50), 'B'.repeat(40), 'C'.repeat(40)];
  const book = (slug, ids) => `<li class="catalog-result"><h3><a href="https://librivox.org/${slug}/">${slug}</a></h3><p class="book-author">`
    + ids.map((id) => `<a href="https://librivox.org/author/${id}">${names[id - 1]} <span class="dod-dob">(1800 - 1900)</span></a>`).join('')
    + '</p></li>';
  const html = book('three-authors', [1, 2, 3]) + book('two-authors', [1, 2]);
  const card = ctx.parseCatalogResultsHtml(html).books[0];
  assert.strictEqual(card.artist, `${names[0]} & ${names[1]}`);
  assert.deepStrictEqual(Array.from(card.artists, (a) => a.id), ['author:1', 'author:2']);
  ctx.lvFetchJson = () => ({ ok: true, json: { results: html } });
  assert.deepStrictEqual(Array.from(ctx.fallbackSearchAuthorBooks('C', '3'), (b) => b.id), ['slug:three-authors']);
});

test('validateHome (0 network sends, 0 problems)', () => {
  const home = validateHome('librivox');
  assert.deepStrictEqual(home.problems, []);
  assert.ok(home.tabs.length >= 4, `expected >= 4 tabs, got ${home.tabs.length}`);
});

if (process.env.LIVE === '1') test('Live: validateTabs across home tabs (2 pages each, 0 problems)', () => {
  const home = validateHome('librivox');
  const tabs = validateTabs('librivox', home.tabs, { pages: 2, requireFirstPage: true });
  assert.ok(!tabs.skipped, `tabs skipped: ${tabs.skipped}`);
  assert.deepStrictEqual(tabs.problems, []);
  for (const line of tabs.summary) console.log(`    ${line}`);
});

test('genre.js returns a valid genre list', () => {
  const gh = validateGenreHome('librivox');
  assert.ok(!gh.skipped, `genre home skipped: ${gh.skipped}`);
  assert.deepStrictEqual(gh.problems, []);
  assert.ok(gh.genres.length >= 10, `expected >= 10 genres, got ${gh.genres.length}`);

  const rawGenreRun = runScript('genre.js', {}, { pluginSlug: 'librivox' });
  assert.strictEqual(rawGenreRun.result.status, 'ok');
  const gp = [];
  checkGenres(rawGenreRun.result.data, gp);
  assert.deepStrictEqual(gp, []);

  if (process.env.LIVE === '1') test('Live: genre pages pass the app reader rules', () => {
    const ans = validateGenreAnswer('librivox', gh.genres, { sample: 3, pages: 2 });
    assert.ok(!ans.skipped, `genre pages skipped: ${ans.skipped}`);
    assert.deepStrictEqual(ans.problems, []);
    for (const line of ans.summary) console.log(`    ${line}`);
  });
});

let sampleSlugBookId = null;

if (process.env.LIVE === '1') test('Live: search.js (Titles & Authors filters + substring search, 0 problems)', () => {
  const sf = validateSearchFilters('librivox', 'austen', { pages: 2 });
  assert.ok(!sf.skipped, `search skipped: ${sf.skipped}`);
  assert.deepStrictEqual(sf.problems, []);
  assert.strictEqual(sf.filters.length, 2);
  assert.deepStrictEqual(sf.filters.map((f) => f.input), ['titles', 'authors']);

  const authorsChip = sf.results.find((r) => r.input === 'authors');
  assert.ok(authorsChip && authorsChip.pages[0] && authorsChip.pages[0].count > 0, 'expected author cards for "austen"');
  const titlesChip = sf.results.find((r) => r.input === 'titles');
  assert.ok(titlesChip && titlesChip.pages[0] && titlesChip.pages[0].count > 0, 'expected title cards for "austen"');

  const sherlock = validateSearch('librivox', 'sherlock', { filter: 'titles' });
  assert.deepStrictEqual(sherlock.problems, []);
  assert.ok(sherlock.count > 0, 'expected Sherlock Holmes search results');
  sampleSlugBookId = sherlock.ids[0];
  console.log(`    "austen" filters OK (${titlesChip.pages[0].count} titles, ${authorsChip.pages[0].count} authors); "sherlock" found ${sherlock.count} books (first: ${sampleSlugBookId})`);
});

let sampleChapterId = null;

if (process.env.LIVE === '1') test('Live: album.js (chapters, plain-text description, numeric & slug IDs, 0 problems)', () => {
  const detail = validateDetail('librivox', 'book:47', { script: 'album.js' });
  assert.deepStrictEqual(detail.problems, []);
  assert.ok(detail.data && detail.data.info);
  assert.ok(Array.isArray(detail.data.tracks) && detail.data.tracks.length > 0);
  const desc = detail.data.info.description || '';
  assert.ok(desc.length > 20, 'expected non-empty book description');
  assert.ok(!/<\/?[a-z][^>]*>/i.test(desc), `description still contains HTML tags: ${desc.slice(0, 120)}`);

  sampleChapterId = detail.data.tracks[0].id;
  assert.ok(sampleChapterId.startsWith('ch:47:'), `unexpected chapter ID format: ${sampleChapterId}`);
  console.log(`    book:47 -> "${detail.data.info.title}" (${detail.data.tracks.length} chapters, first: ${sampleChapterId})`);

  if (sampleSlugBookId) {
    const slugDetail = validateDetail('librivox', sampleSlugBookId, { script: 'album.js' });
    assert.deepStrictEqual(slugDetail.problems, []);
    assert.ok(slugDetail.data && Array.isArray(slugDetail.data.tracks) && slugDetail.data.tracks.length > 0);
    console.log(`    ${sampleSlugBookId} -> "${slugDetail.data.info.title}" (${slugDetail.data.tracks.length} chapters)`);
  }
});

if (process.env.LIVE === '1') test('Live: artist.js (Jane Austen author page, 0 problems)', () => {
  const detail = validateDetail('librivox', 'author:155', { script: 'artist.js' });
  assert.deepStrictEqual(detail.problems, []);
  assert.ok(detail.data && detail.data.info);
  assert.strictEqual(detail.data.info.title, 'Jane Austen');
  assert.ok(detail.data.sections && detail.data.sections[0].items.length > 0);
  console.log(`    author:155 -> "${detail.data.info.title}" (${detail.data.sections[0].items.length} audiobooks)`);
});

if (process.env.LIVE === '1') test('Live: resolve.js (book page URL, RSS URL, and author URL, 0 problems)', () => {
  const cases = [
    { url: 'https://librivox.org/the-count-of-monte-cristo-by-alexandre-dumas/', expectedKind: 'album', expectedId: 'book:47' },
    { url: 'https://librivox.org/rss/47', expectedKind: 'album', expectedId: 'book:47' },
    { url: 'https://librivox.org/author/155', expectedKind: 'artist', expectedId: 'author:155' },
  ];

  // Prime activeSource/activeHosts in validator
  validateHome('librivox');

  for (const c of cases) {
    const run = runScript('resolve.js', { url: c.url }, { pluginSlug: 'librivox', disableCacheStorage: true });
    assert.strictEqual(run.result.status, 'ok', `resolve failed for ${c.url}: ${run.result.message}`);
    const card = run.result.data;
    const problems = [];
    checkCard(card, `resolve(${c.url})`, problems);
    assert.deepStrictEqual(problems, []);
    assert.strictEqual(card.kind, c.expectedKind);
    assert.strictEqual(card.id, c.expectedId);
    console.log(`    resolve ${c.url} -> ${card.kind} ${card.id} ("${card.title}")`);
  }
});

if (process.env.LIVE === '1') test('Live: stream.js (128 kbps & 64 kbps + real HTTP Range 200/206 audio/mpeg check)', () => {
  assert.ok(sampleChapterId, 'sampleChapterId must be set by album test');

  for (const quality of ['128', '64']) {
    const run = runScript('stream.js', { id: sampleChapterId }, {
      pluginSlug: 'librivox',
      config: { quality },
      disableCacheStorage: true,
    });
    assert.strictEqual(run.result.status, 'ok', `stream.js failed (${quality}): ${run.result.message}`);
    const data = run.result.data;
    assert.ok(/^https:\/\//.test(data.url), `stream URL is not https: ${data.url}`);
    assert.strictEqual(data.mimeType, 'audio/mpeg');
    assert.ok(Number.isInteger(data.bitrate) && data.bitrate > 0, `invalid bitrate: ${data.bitrate}`);
    if (quality === '64') {
      assert.ok(data.url.includes('_64kb.mp3'), `64 kbps should use _64kb.mp3: ${data.url}`);
    } else {
      assert.ok(!data.url.includes('_64kb.mp3'), `128 kbps on book:47 should upgrade from _64kb.mp3: ${data.url}`);
    }

    const probe = rangeCheckAudio(data.url);
    assert.ok(probe.status === 200 || probe.status === 206, `Range check HTTP ${probe.status} for ${data.url}`);
    assert.strictEqual(probe.contentType, 'audio/mpeg', `Range check Content-Type "${probe.contentType}" for ${data.url}`);
    console.log(`    quality=${quality} -> ${data.url} (HTTP ${probe.status}, ${probe.contentType}, bitrate=${data.bitrate})`);
  }
});

console.log(`\nAll ${passed} LibriVox checks passed with 0 problems.`);
