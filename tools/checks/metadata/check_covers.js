// The pictures of every metadata plugin: `node tools/checks/metadata/check_covers.js`.
// Fixtures are real answers cut down to one line.
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { ok, fixture, test, done, Response } = require('./harness');

const DIR = path.join(__dirname, '..', '..', '..', 'src', 'metadata');

// The one candidate of `slug` for the fixture changed by `change`.
function candidate(slug, change = () => {}) {
  const body = fixture(slug, 'covers');
  change(body);
  const code = fs.readFileSync(path.join(DIR, slug, 'src', 'song.js'), 'utf8');
  // Stand-ins for what ZingMP3 signs its request with.
  const hash = () => '';
  const fetch = (url) => (url.endsWith('/lookup') ? ok({ results: [] })
    : { ...ok(body, 200, { 'set-cookie': 'zmp3_rqid=x' }), ok: true });
  const execute = new Function('Response', 'fetch', 'load', 'CryptoJS', `${code}\nreturn execute;`)(
    Response, fetch, () => {}, { HmacSHA512: hash, SHA256: hash });
  return execute({ title: 'x', artist: 'y' }).data[0];
}

const VOCALOID_PICTURES = ['nicovideo.cdn.nimg.jp', 'i.ytimg.com', 'i1.ytimg.com', 'i0.hdslb.com',
  'i1.hdslb.com', 'i2.hdslb.com', 'i1.sndcdn.com', 'f4.bcbits.com'];
// Hosts of a plugin whose manifest no longer declares them: its site first.
const HOSTS = {
  itunes: ['itunes.apple.com', 'is1-ssl.mzstatic.com', 'is2-ssl.mzstatic.com', 'is3-ssl.mzstatic.com',
    'is4-ssl.mzstatic.com', 'is5-ssl.mzstatic.com', 'music.apple.com'],
  'netease-info': ['music.163.com', 'p1.music.126.net', 'p2.music.126.net', 'p3.music.126.net', 'p4.music.126.net'],
  'kugou-info': ['mobiles.kugou.com', 'imge.kugou.com', 'www.kugou.com'],
  bugs: ['m.bugs.co.kr', 'image.bugsm.co.kr'],
  theaudiodb: ['www.theaudiodb.com', 'r2.theaudiodb.com'],
  'zingmp3-info': ['zingmp3.vn', 'photo-resize-zmp3.zmdcdn.me'],
  musicbrainz: ['musicbrainz.org', 'coverartarchive.org'],
  vocadb: ['vocadb.net', ...VOCALOID_PICTURES],
  utaitedb: ['utaitedb.net', ...VOCALOID_PICTURES],
  touhoudb: ['touhoudb.com', ...VOCALOID_PICTURES],
};
const hosts = (slug) =>
  JSON.parse(fs.readFileSync(path.join(DIR, slug, 'plugin.json'), 'utf8')).metadata.hosts ?? HOSTS[slug];
const links = (c) => [c.artworkUrl, c.releases[0].artworkUrl];
// A picture comes from a host the plugin is meant to use.
const declared = (slug, url) => assert.ok(hosts(slug).includes(new URL(url).host), `${slug}: ${url}`);

// [slug, the fixture's picture owners, the recording's link, the album's link]
const SITES = [
  ['itunes', (b) => [[b.results[0], 'artworkUrl100']], undefined, /^https:\/\/is\d-ssl\.mzstatic\.com\/.*\/200x200bb\.jpg$/],
  ['netease-info', (b) => [[b.result.songs[0].al, 'picUrl']], undefined, /^https:\/\/p\d\.music\.126\.net\/.*\?param=200y200$/],
  ['kugou-info', (b) => [[b.data.info[0].trans_param, 'union_cover']], undefined, /^https:\/\/imge\.kugou\.com\/stdmusic\/240\//],
  ['bugs', (b) => [[b.list[0].album, 'image']], undefined, /^https:\/\/image\.bugsm\.co\.kr\/album\/images\/200\/\d/],
  ['theaudiodb', (b) => [[b.track[0], 'strTrackThumb']], /^https:\/\/r2\.theaudiodb\.com\//, undefined],
  ['zingmp3-info', (b) => [[b.data.items[0], 'thumbnail'], [b.data.items[0], 'thumbnailM'], [b.data.items[0].album, 'thumbnail']],
    /\/w240_r1x1_jpeg\//, /\/w165_r1x1_jpeg\//],
  ['musicbrainz', (b) => [[b.recordings[0].releases[0], 'release-group']], undefined,
    /^https:\/\/coverartarchive\.org\/release-group\/[0-9a-f-]{36}\/front-250$/],
  ...['vocadb', 'utaitedb', 'touhoudb'].map((slug) => [slug,
    (b) => [[b.items[0], 'thumbUrl'], [b.items[0].albums[0], 'coverPictureMime']],
    /^https:\/\/(i\.ytimg\.com|nicovideo\.cdn\.nimg\.jp)\//, /^https:\/\/[a-z]+\.(net|com)\/Album\/CoverPictureThumb\/\d+$/]),
];

for (const [slug, owners, recording, album] of SITES) {
  test(`${slug}: pictures`, () => {
    links(candidate(slug)).forEach((url, i) => {
      const expected = [recording, album][i];
      if (!expected) return assert.strictEqual(url, undefined);
      assert.match(url, expected);
      declared(slug, url);
    });
  });
  test(`${slug}: no picture, no field`, () => {
    for (const none of [undefined, '']) {
      const c = candidate(slug, (b) => owners(b).forEach(([o, key]) => { o[key] = none; }));
      assert.ok(!('artworkUrl' in c) && !('artworkUrl' in c.releases[0]), JSON.stringify(c));
    }
  });
}

const all = (b, slug, value) => SITES.find((s) => s[0] === slug)[1](b).forEach(([o, key]) => { o[key] = value; });

test('http links are upgraded where the server has https, else dropped', () => {
  const one = (slug, url) => links(candidate(slug, (b) => all(b, slug, url)));
  assert.strictEqual(one('netease-info', 'http://p1.music.126.net/a.jpg')[1], 'https://p1.music.126.net/a.jpg?param=200y200');
  assert.strictEqual(one('kugou-info', 'http://imge.kugou.com/{size}/a.jpg')[1], 'https://imge.kugou.com/240/a.jpg');
  for (const slug of ['itunes', 'theaudiodb', 'zingmp3-info']) {
    assert.deepStrictEqual(one(slug, 'http://example.com/a.jpg'), [undefined, undefined], slug);
  }
});

test('VocaDB pictures: http on a known site is upgraded, other sites are dropped', () => {
  const thumb = (url) => candidate('vocadb', (b) => { b.items[0].thumbUrl = url; }).artworkUrl;
  for (const host of hosts('vocadb').slice(1)) {
    assert.strictEqual(thumb(`http://${host}/a.jpg`), `https://${host}/a.jpg`);
  }
  for (const url of ['http://tn.smilevideo.jp/a', 'https://example.com/a', 'https://i.ytimg.com.example.com/a']) {
    assert.strictEqual(thumb(url), undefined, url);
  }
});

done('check_covers');
