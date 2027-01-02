'use strict';
const assert = require('assert');
const { runScript } = require('../../harness/script_runner');
const manifest = require('../../../src/metadata/melon-info/plugin.json');
assert.strictEqual(manifest.metadata.author, 'hilody');
assert.strictEqual(manifest.config, undefined);
assert.deepStrictEqual(manifest.script, { 'info.search': 'song.js' });
const input = {"title":"Dear my crazy soulmate","artist":"아이유"};
function run(reply, query = input) {
  const { result, calls } = runScript('metadata/melon-info', manifest.script['info.search'], query, (url, opts) => {
    if (!reply) throw new Error('offline');
    return typeof reply === 'function' ? reply(url, opts) : reply;
  }, { globals: { sleep: () => {} } });
  assert(calls.length >= 1 && calls.length <= 3);
  assert(calls.every(c => c.url.startsWith('https://') && ['www.melon.com', 'm2.melon.com'].includes(new URL(c.url).hostname)));
  assert(!/preview|encrypted_media|streamUrl|track_token/i.test(JSON.stringify(result)));
  return result;
}
assert.strictEqual(run(null).kind, 'network');
assert.strictEqual(run({ status: 500 }).kind, 'server');
assert.strictEqual(run({ status: 403 }).kind, 'unavailable');
const busy = run({ status: 429, headers: { 'retry-after': '23' } });
assert.strictEqual(busy.kind, 'rateLimited');
assert.strictEqual(busy.retryAfterSec, 23);
assert.strictEqual(run({ text: '<html>blocked</html>' }).kind, 'invalidResponse');
const row = "<tr><td><a href=\"javascript:melon.play.playSong('26020103',603052340);\">Dear my crazy soulmate</a>\n<a href=\"javascript:melon.link.goArtistDetail('261143');\">아이유</a>\n<a href=\"javascript:melon.link.goArtistDetail('261143');\">아이유</a>\n<a href=\"javascript:melon.link.goAlbumDetail('14535765');\">이&nbsp;별로부터</a></td></tr>";
const html = '<table class="list-wrap">' + row + row + '</table>';
const fixtureHtml = require('fs').readFileSync(require('path').resolve(__dirname, '../../../tools/fixtures/melon-info/search-results.html'), 'utf8');
const fixtureAnswer = run(() => ({ text: fixtureHtml })).data;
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
  const page = run(answer);
  const actual = page.ok ? page.data.map(item => item.id) : page.kind;
  assert.deepStrictEqual(actual, expected, name);
}

const details = { json: { response: { RESULTCODE: '0',
  SONGINFO: { SONGID: '603052340', PLAYTIME: '156' },
  ALBUMINFO: { ALBUMID: '14535765', ISSUEDATE: '2026.09.10', ALBUMIMGLARGE: 'https://cdnimg.melon.co.kr/cm2/cover.jpg' } } } };
const result = run((url, opts) => {
  if (url.includes('/search/')) {
    assert.strictEqual(opts.queries.q, input.title + ' ' + input.artist);
    return { text: html };
  }
  if (url.includes('albumInfo')) return { text: '<span><img alt="발매일" /></span><span class="value">2026.09.10</span>' + html };
  return details;
});
assert.strictEqual(result.data.length, 1);
const song = result.data[0];
assert.strictEqual(song.title, input.title);
assert.deepStrictEqual(song.artists, ['아이유']);
assert.strictEqual(song.durationMs, 156000);
assert.strictEqual(song.releases[0].album, '이 별로부터');
assert.strictEqual(song.releases[0].date, '2026-09-10');
assert(song.releases[0].artworkUrl.startsWith('https://cdnimg.melon.co.kr/'));
assert.deepStrictEqual(run({ text: '<p>검색 결과가 없습니다.</p>' }).data, []);
assert.strictEqual(run({ text: '<table><tr>broken</tr></table>' }).kind, 'invalidResponse');
assert.strictEqual(run(url => url.includes('/search/') ? { text: html } : { status: 503 }).data[0].title, input.title);

console.log('ok melon-info');
