// Check of the YouTube Music source plugin: `node tools/checks/streaming/check_youtube_music_source.js`
// Offline with small replies in YouTube Music's shape; the last part asks the real service.
const assert = require('assert');
const { createTests, runLive } = require('./streaming_tests');
const { pass, liveTest, summary } = createTests();
const { runScript } = require('../../harness/source_harness.js');
const meta = require('../../../src/streaming/youtube-music/plugin.json').metadata;


const ARTIST = 'UC3muIvzjhubNpJ4Pn_0kCQw';
const page = (browseId, pageType) => ({ browseEndpoint: {
  browseId, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: `MUSIC_PAGE_TYPE_${pageType}` } },
} });
const artistRun = { text: 'Sơn Tùng M-TP', navigationEndpoint: page(ARTIST, 'ARTIST') };
const dot = { text: ' • ' };
const cover = (url) => ({ musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url, width: 120, height: 120 }] } } });
const row = (columns, more) => ({ musicResponsiveListItemRenderer: {
  flexColumns: columns.map((runs) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs } } })),
  thumbnail: cover('https://yt3.ggpht.com/abc=w120-h120-l90-rj'),
  ...more,
} });
const video = (videoId) => ({ playlistItemData: { videoId } });
const plain = (x) => JSON.parse(JSON.stringify(x));

// Runs a script on fake replies; `calls` gets every request body.
function run(script, input, reply, calls = []) {
  const mockFetch = (url, options) => {
    const body = JSON.parse(options.body);
    calls.push({ url, body });
    const got = reply(url, body) || {};
    const status = got.status || 200;
    return { status, ok: status < 300, url, headers: {}, header: () => null, text: () => JSON.stringify(got.status ? {} : got) };
  };
  return plain(runScript(script, input, { pluginSlug: 'youtube-music', mockFetch }).result);
}

// Links
const link = new RegExp(meta.regexp);
for (const path of [
  'watch?v=dQw4w9WgXcQ', 'watch?list=RD1&v=dQw4w9WgXcQ', 'playlist?list=PL123', 'playlist?si=x&list=OLAK5uy_1',
  `channel/${ARTIST}`, 'browse/MPREb_123', 'browse/VLPL123',
]) assert.ok(link.test(`https://music.youtube.com/${path}`), `regexp should match ${path}`);
for (const url of [
  meta.webPage, 'https://music.youtube.com/explore', 'https://music.youtube.com/search?q=a', 'https://music.youtube.com/watch',
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/dQw4w9WgXcQ', 'https://music.youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
]) assert.ok(!link.test(url), `regexp should not match ${url}`);
pass('regexp takes only YouTube Music links');

// Search without a filter
{
  const calls = [];
  const reply = (url) => url.includes('get_queue')
    ? { queue: [{ playlistPanelVideoRenderer: { videoId: 'bbbbbbbbbbb', lengthText: { runs: [{ text: '3:27' }] } } }] }
    : { contents: [
      { musicCardShelfRenderer: {
        title: { runs: [artistRun] }, onTap: page(ARTIST, 'ARTIST'), thumbnail: cover('https://yt3.googleusercontent.com/a=w120-h120'),
        subtitle: { runs: [{ text: 'Artist' }, dot, { text: '12.6M monthly audience' }] },
        contents: [row([[{ text: 'SUPERCAR' }], [{ text: 'Song' }, dot, { text: '2:35' }], [{ text: '12M plays' }]], video('aaaaaaaaaaa'))],
      } },
      row([[{ text: 'Lạc Trôi' }], [{ text: 'Video' }, dot, artistRun, dot, { text: '289M views' }]], video('bbbbbbbbbbb')),
      row([[{ text: 'Sky Tour' }], [{ text: 'Album' }, dot, artistRun, dot, { text: '2020' }]], { navigationEndpoint: page('MPREb_sky', 'ALBUM') }),
      row([[{ text: 'Chill' }], [{ text: 'Playlist' }, dot, { text: 'YouTube Music' }]], { navigationEndpoint: page('VLRDCLAK5uy_x', 'PLAYLIST') }),
      row([[{ text: 'Talk' }], [{ text: 'Episode' }, dot, { text: 'Nov 16' }]], video('ccccccccccc')),
      row([[{ text: 'A show' }], [{ text: 'Podcast' }, dot, { text: 'Host' }]], { navigationEndpoint: page('MPSPPL1', 'PODCAST_SHOW_DETAIL_PAGE') }),
      row([[{ text: 'Fan' }], [{ text: 'Profile' }, dot, { text: '@fan' }]], { navigationEndpoint: page('UCpbKi99Qpe-Lzbi9-mxiFaA', 'USER_CHANNEL') }),
    ] };
  const { data } = run('search.js', { query: 'son tung' }, reply, calls);
  assert.deepStrictEqual(data.sections.map((s) => s.title), ['Top Result', 'Songs', 'Videos', 'Albums', 'Playlists'], 'no podcasts, episodes or profiles');
  const [top, song, clip, album, list] = data.sections.map((s) => s.items[0]);
  assert.strictEqual(top.kind, 'artist');
  assert.strictEqual(data.filters.find(f => f.kind === top.kind).input, 'artists');
  assert.strictEqual(song.artist, 'Sơn Tùng M-TP', 'a song under the artist result gets the name');
  assert.strictEqual(song.durationMs, 155000);
  assert.strictEqual(song.plays, 12000000);
  assert.strictEqual(song.artworkUrl, 'https://yt3.googleusercontent.com/abc=w544-h544-l90-rj', 'large cover');
  assert.strictEqual(clip.durationMs, 207000, 'missing length comes from the queue');
  assert.deepStrictEqual([album.kind, album.id, album.artist, album.subtitle], ['album', 'MPREb_sky', 'Sơn Tùng M-TP', '2020']);
  assert.deepStrictEqual([list.kind, list.id, list.artist], ['playlist', 'RDCLAK5uy_x', undefined], 'the service is not an artist');
  assert.strictEqual(calls.length, 2);
  assert.deepStrictEqual(calls[1].body.videoIds, ['bbbbbbbbbbb']);
  const empty = run('search.js', { query: 'missing' }, () => ({ contents: [] })).data;
  assert.deepStrictEqual(empty.items, []);
  assert.strictEqual(empty.sections, undefined);

  const shelf = reply('').contents[0];
  const other = row([[{ text: 'Other' }], [{ text: 'Artist' }]], { navigationEndpoint: page('UCother', 'ARTIST') });
  const two = run('search.js', { query: 'two' }, () => ({ contents: [shelf, other] })).data;
  assert.deepStrictEqual(two.sections.filter((s) => s.layout !== 'top' && s.items[0].kind === 'artist').map((s) => s.title), ['Artists'], 'one dedicated artist section');
  const onlySong = { musicCardShelfRenderer: {
    title: { runs: [{ text: 'Song', navigationEndpoint: { watchEndpoint: { videoId: 'fffffffffff' } } }] },
    onTap: { watchEndpoint: { videoId: 'fffffffffff' } }, thumbnail: cover('https://yt3.googleusercontent.com/a=w120-h120'),
    subtitle: { runs: [{ text: 'Song' }, dot, artistRun, dot, { text: '3:00' }] },
  } };
  const one = run('search.js', { query: 'one' }, () => ({ contents: [onlySong] })).data;
  assert.deepStrictEqual(one.sections.map((s) => [s.title, s.more]), [['Top Result', undefined]]);
  pass('search groups songs, videos, albums and playlists');
}

{
  const rows = {
    songs: row([[{ text: 'S' }], [artistRun]], video('ddddddddddd')),
    videos: row([[{ text: 'V' }], [{ text: 'Video' }, dot, artistRun]], video('eeeeeeeeeee')),
    albums: row([[{ text: 'A' }], [{ text: 'Album' }, dot, artistRun]], { navigationEndpoint: page('MPREb_sky', 'ALBUM') }),
    artists: row([[{ text: 'N' }], [{ text: 'Artist' }]], { navigationEndpoint: page(ARTIST, 'ARTIST') }),
    playlists: row([[{ text: 'P' }], [{ text: 'Playlist' }]], { navigationEndpoint: page('VLPL123', 'PLAYLIST') }),
  };
  require('../../harness/assert_filter_kinds').assertFilterKinds(
    { songs: 'track', videos: 'track', albums: 'album', artists: 'artist', playlists: 'playlist' },
    (filter) => run('search.js', { query: 'x', filter }, () => ({ shelf: [rows[filter]] })).data);
  pass('each search filter declares the card it returns');
}

// Filter, paging, errors
{
  const calls = [];
  const reply = () => ({
    shelf: [row([[{ text: 'Chạy Ngay Đi' }], [artistRun, dot, { text: 'Chạy Ngay Đi', navigationEndpoint: page('MPREb_run', 'ALBUM') }, dot, { text: '4:08' }]], video('ddddddddddd'))],
    continuations: [{ nextContinuationData: { continuation: 'TOKEN2' } }],
  });
  const first = run('search.js', { query: 'x', filter: 'songs' }, reply, calls).data;
  assert.ok(calls[0].body.params && calls[0].body.query === 'x');
  assert.strictEqual(first.next, 'TOKEN2');
  assert.deepStrictEqual(first.items[0].album, { id: 'MPREb_run', title: 'Chạy Ngay Đi' });
  const second = run('search.js', { query: 'x', filter: 'songs', next: 'TOKEN2' }, reply, calls).data;
  assert.strictEqual(calls[1].body.continuation, 'TOKEN2');
  assert.strictEqual(second.next, null, 'the same token again ends the paging');
  assert.strictEqual(run('search.js', { query: 'x' }, () => ({ status: 503 })).status, 'scriptError');
  pass('search pages, and a failed request is an error');
}

// Playlist: only the token inside the shelf is the next page
{
  const reply = () => ({
    header: { musicResponsiveHeaderRenderer: { title: { runs: [{ text: 'Mine' }] }, facepile: { avatarStackViewModel: { text: { content: 'Owner' } } } } },
    list: { musicPlaylistShelfRenderer: { contents: [
      row([[{ text: 'Song' }], [artistRun], []], video('eeeeeeeeeee')),
      { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'MORE' } } } },
    ] } },
    continuations: [{ nextContinuationData: { continuation: 'SUGGESTIONS' } }],
  });
  const { data } = run('playlist.js', { id: 'PL1' }, reply);
  assert.deepStrictEqual([data.info.title, data.info.subtitle, data.tracks.length, data.next], ['Mine', 'Owner', 1, 'MORE']);
  assert.strictEqual(run('playlist.js', { id: 'PL1' }, () => ({})).status, 'scriptError', 'an empty answer is not an empty playlist');
  pass('playlist reads its own next page');
}

// Genres and their shelves
{
  const tile = { musicNavigationButtonRenderer: { buttonText: { runs: [{ text: 'Chill' }] }, clickCommand: { browseEndpoint: { browseId: 'FEmusic_moods_and_genres_category', params: 'P1' } } } };
  const list = run('genre.js', {}, () => ({ gridRenderer: { header: { gridHeaderRenderer: { title: { runs: [{ text: 'Moods' }] } } }, items: [tile] } }));
  assert.deepStrictEqual(list.data, [{ title: 'Chill', group: 'Moods', input: 'P1' }]);
  const shelf = (title, more) => ({ musicCarouselShelfRenderer: {
    header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: title }] }, moreContentButton: { buttonRenderer: { navigationEndpoint: { browseEndpoint: { browseId: more } } } } } },
    contents: Array.from({ length: 30 }, (_, i) => ({ musicTwoRowItemRenderer: { title: { runs: [{ text: `L${i}` }] }, navigationEndpoint: page(`VLPL${i}`, 'PLAYLIST') } })),
  } });
  const { data } = run('genre.js', { input: 'P1' }, () => ({ a: [shelf('One', 'FEmusic_x'), shelf('Two', 'FEmusic_new_releases_albums')] }));
  assert.deepStrictEqual(data.sections.map((s) => [s.title, s.items.length, !!s.more]), [['One', 12, true], ['Two', 12, false]]);
  pass('genres list and open');
}

// An album shared as a list opens as the album
{
  const reply = () => ({ musicPlaylistShelfRenderer: { contents: [
    row([[{ text: 'Intro' }], [artistRun], [{ text: 'Sky Tour', navigationEndpoint: page('MPREb_sky', 'ALBUM') }]], video('fffffffffff')),
  ] } });
  const calls = [];
  const { data } = run('resolve.js', { url: 'https://music.youtube.com/playlist?list=OLAK5uy_1' }, reply, calls);
  assert.strictEqual(calls[0].body.browseId, 'VLOLAK5uy_1');
  assert.deepStrictEqual([data.kind, data.id, data.title], ['album', 'MPREb_sky', 'Sky Tour']);
  pass('album links resolve to the album');
}

// Live
liveTest('live: search, tabs, genres, album and stream', () => {
  const live = (script, input) => {
    const { result } = runLive(runScript, script, input, { pluginSlug: 'youtube-music', deadlineSec: 40 });
    assert.strictEqual(result.status, 'ok', script);
    return result;
  };
  const first = live('search.js', { query: 'son tung mtp' });
  assert.ok(first.data.sections.length >= 3);
  for (const input of ['discover', 'chart', 'new']) assert.strictEqual(live('tab.js', { input }).status, 'ok', `tab ${input}`);
  assert.ok(live('genre.js', {}).data.length > 10);
  assert.ok(live('album.js', { id: 'MPREb_02D9VvpRQPT' }).data.tracks.length >= 8);
  assert.ok(/^https:\/\/[^/]+\.googlevideo\.com\//.test(live('stream.js', { id: 'qHpE45b4INk' }).data.url));
});

const fs = require('fs');
const player = (slug, file = "stream.js") => fs.readFileSync(require.resolve('../../../src/streaming/' + slug + '/src/' + file), 'utf8');
assert.strictEqual(player('youtube-music'), player('youtube'), 'YouTube Music plays the same way');
assert.ok(player('youtube-music', 'ytm.js') === player('youtube', 'ytm.js'), 'ytm.js copies differ');
const { checkSessions, checkRequests } = require('./youtube_sessions');
checkSessions('youtube-music', 'ytm:');
pass('quality, expiry, storage quota and signed-in visitor isolation');

checkRequests('youtube-music', (script, input) => {
  if (script === 'music.lyrics') return [{ videoId: input.id, isAudioOnly: true }, { browseId: 'MPLYtest' }];
  if (script === 'music.related') return [{
    videoId: input.id, playlistId: 'RDAMVM' + input.id, isAudioOnly: true, enablePersistentPlaylistPanel: true,
  }];
  if (input.next) return [{ continuation: input.next }];
  if (script === 'music.playlist') return [{ browseId: 'VL' + input.id }];
  if (input.id) return [{ browseId: input.id }];
  if (script === 'music.link') return [{ browseId: input.url.split('/').pop() }];
  if (script === 'music.suggest') return [{ input: input.query }];
  if (script === 'music.search') {
    const params = {
      songs: 'EgWKAQIIAWoSEAUQEBAEEAMQCRAKEBUQDhAR',
      videos: 'EgWKAQIQAWoSEAUQEBAEEAMQCRAKEBUQDhAR',
      albums: 'EgWKAQIYAWoSEAUQEBAEEAMQCRAKEBUQDhAR',
      artists: 'EgWKAQIgAWoSEAUQEBAEEAMQCRAKEBUQDhAR',
      playlists: 'EgeKAQQoAEABahIQBRAQEAQQAxAJEAoQFRAOEBE%3D',
    };
    return [{ query: input.query, ...(input.filter && { params: params[input.filter] }) }];
  }
  if (script === 'music.genre') return [input.input
    ? { browseId: 'FEmusic_moods_and_genres_category', params: input.input }
    : { browseId: 'FEmusic_moods_and_genres' }];
  if (input.input === 'discover') return [{ browseId: 'FEmusic_home' }];
  if (input.input === 'new') return [{ browseId: 'FEmusic_explore' }];
  if (input.input === 'chart') return [{ browseId: 'VLPL4fGSI1pDJn5kI81J1fYWK5eZRl1zJ5kM' }];
  const { b, p } = JSON.parse(input.input);
  return [{ browseId: b, ...(p && { params: p }) }];
});
pass('POST bodies match requested IDs, filters and continuation');

summary();
