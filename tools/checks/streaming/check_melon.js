'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const { validate } = require('../../../skills/hilody-plugin/scripts/run');
const { checkPage } = require('../../harness/validate_source_output');
const { script, metadata } = require('../../../src/streaming/melon/plugin.json');
const manifest = { kind: 'streaming', scripts: script };
assert.strictEqual(metadata.author, 'hilody');
assert(!('music.stream' in script));

function run(key, input, answer) {
  if (key !== 'tab') key = 'music.' + key;
  const { result, calls } = runScript('streaming/melon', script[key], input, answer, { globals: { sleep: () => {} } });
  assert(calls.length <= 10);
  for (const { url } of calls) {
    assert(url.startsWith('https://') && require('../../../skills/hilody-plugin/scripts/check').mediaUrl(url));
  }
  if (result.ok) {
    const out = { refused: [], dropped: [], notes: [] };
    validate(manifest, key, { manifest, input, host: manifest, out }, result.data, JSON.stringify(result.data));
    assert.deepStrictEqual([...out.refused, ...out.dropped], []);
    assert(!/"(?:url|preview|stream|streamUrl|track_token|audioUrl)"\s*:/i.test(JSON.stringify(result.data)));
    if (key === 'music.search' || key === 'tab') {
      const problems = [];
      checkPage(result.data, input.next, key, problems);
      assert.deepStrictEqual(problems, []);
    }
  }
  return { ...result, calls };
}
const query = { query: 'example' };
const home = run('home', {});
assert.strictEqual(home.calls.length, 0);
assert(home.data.length >= 3);
for (const [answer, kind] of [
  [() => { throw new Error('offline'); }, 'network'],
  [() => ({ status: 403 }), 'unavailable'],
  [() => ({ status: 500 }), 'server'],
  [() => ({ status: 429 }), 'rateLimited'],
  [() => ({ text: '<html>blocked</html>' }), 'invalidResponse']
]) assert.strictEqual(run('search', query, answer).kind, kind);
assert.strictEqual(run('album', { id: '../bad' }).kind, 'unsupported');
assert.strictEqual(run('tab', { input: 'constructor' }).kind, 'unsupported');
assert.strictEqual(run('search', { ...query, filter: '__proto__' }).kind, 'unsupported');
const row = "<tr><td><a href=\"javascript:melon.play.playSong('26020103',603052340);\">Dear my crazy soulmate</a>\n<a href=\"javascript:melon.link.goArtistDetail('261143');\">아이유</a>\n<a href=\"javascript:melon.link.goArtistDetail('261143');\">아이유</a>\n<a href=\"javascript:melon.link.goAlbumDetail('14535765');\">이&nbsp;별로부터</a></td></tr>";
const html = '<table class="list-wrap">' + row + row + '</table>';
const fixtureHtml = require('fs').readFileSync(require('path').resolve(__dirname, '../../../tools/fixtures/melon/search-results.html'), 'utf8');
const fixtureAnswer = run('search', { ...query, filter: 'track' }, () => ({ text: fixtureHtml })) .data.items;
assert.deepStrictEqual(fixtureAnswer.map(item => item.id), ['603052340', '603052341']);
assert(!fixtureAnswer.some(item => item.id === '999999999'));


const related = '<table class="recommendations">' + row.replaceAll('603052340', '999') + '</table>';
const results = html.replace('"list-wrap"', "'songs list-wrap active'");
for (const [name, text, expected] of [
  ['missing table', '<div>' + row + '</div><script>검색 결과가 없습니다.</script>', 'invalidResponse'],
  ['recommendations only', related, 'invalidResponse'],
  ['empty notice with recommendations', '<p>검색 결과가 없습니다.</p>' + related, []],
  ['both tables', related + results, ['603052340']],
  ['blocked page', '<title>Access Denied</title>' + html, 'invalidResponse'],
]) {
  const answer = url => url.includes('/search/') ? { text } : { status: 503 };
  const page = run('search', { ...query, filter: 'track' }, answer);
  const actual = page.ok ? page.data.items.map(item => item.id) : page.kind;
  assert.deepStrictEqual(actual, expected, name);
}

const details = { json: { response: { RESULTCODE: '0',
  SONGINFO: { SONGID: '603052340', PLAYTIME: '156' },
  ALBUMINFO: { ALBUMID: '14535765', ISSUEDATE: '2026.09.10', ALBUMIMGLARGE: 'https://cdnimg.melon.co.kr/cm2/cover.jpg' } } } };

const empty = () => ({ text: '<p>검색 결과가 없습니다.</p>' });
function serve(url) {
  if (url.includes('song/info.json') || url.includes('songInfo')) return details;
  if (url.includes('album/song/list.json')) return { json: { response: { RESULTCODE: '0',
    CDLIST: [{ SONGLIST: [{ ALBUMID: '14535765', SONGID: '603052340', PLAYTIME: '156' }] }] } } };
  if (url.includes('albumId=') || url.includes('albumInfo')) {
    return { text: '<div class="song_name"><strong>앨범명</strong>이 별로부터</div>' + html };
  }
  if (url.includes('artistId=') || url.includes('artistInfo')) {
    return { text: '<meta property="og:title" content="아이유"/>' + html };
  }
  return { text: html };
}

const all = run('search', query, serve);
assert.deepStrictEqual(all.data.filters.map(f => f.kind), ['track', 'album', 'artist']);
for (const f of all.data.filters) {
  const section = all.data.sections.find(s => s.items[0].kind === f.kind);
  assert(section.items.length && section.items.every(c => c.kind === f.kind));
  const page = run('search', { ...query, filter: f.input }, serve);
  assert.deepStrictEqual(page.data.items, section.items);
}
assert.deepStrictEqual(run('search', query, empty).data.items, []);
for (const t of home.data) assert(run(t.script, { input: t.input }, serve).data.items.length);

const track = all.data.sections[0].items[0];
assert.strictEqual(track.durationMs, 156000);
assert.strictEqual(track.artists.length, 1);
assert.strictEqual(track.title, 'Dear my crazy soulmate');
assert.strictEqual(track.album.title, '이 별로부터');
assert.strictEqual(all.data.sections[0].items.length, 1);
const album = run('album', { id: track.album.id }, serve).data;
assert.strictEqual(album.info.title, track.album.title);
assert.strictEqual(album.tracks[0].id, track.id);
assert.strictEqual(run('artist', { id: track.artists[0].id }, serve).data.info.title, '아이유');
assert.strictEqual(album.tracks[0].durationMs, 156000);
const fs = require('fs');
const root = require('path').resolve(__dirname, '../../../src');
assert.deepStrictEqual(fs.readFileSync(root + '/streaming/melon/src/catalog.js'),
  fs.readFileSync(root + '/metadata/melon-info/src/catalog.js'));
console.log('ok melon');
