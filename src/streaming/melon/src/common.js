load('catalog.js');

function link(kind, id) {
  return SITE + PATHS[kind] + id;
}

function byId(list, card) {
  if (!list.some(function (v) { return v.id === card.id; })) list.push(card);
}

function song(row) {
  var artist = row.artists[0].title;
  for (var i = 1; i < row.artists.length; i++) {
    var next = artist + ', ' + row.artists[i].title;
    if (next.length > 100) break;
    artist = next;
  }
  var item = { kind: 'track', title: row.title, id: row.id, artist: artist,
    artists: row.artists, artworkUrl: row.artworkUrl, durationMs: row.durationMs, webUrl: link('track', row.id) };
  if (row.album && row.albumId) {
    item.album = row.album;
    item.albums = [{ id: row.albumId, title: row.album }];
  }
  return item;
}

function detail(kind, id) {
  if (!numericId(id)) return failure('unsupported').error;
  var result = request(link(kind, id), {}, true);
  if (result.error) return result.error;
  var html = result.data;
  var tracks = parseRows(html);
  var title = detailTitle(html, kind);
  if (!title || !tracks.length) return failure('invalidResponse').error;
  var art = cover(decode(match(html, /property="og:image" content="([^"]+)"/)));
  var info = { title: title, artworkUrl: art, webUrl: link(kind, id) };
  if (kind === 'album') {
    tracks.forEach(function (track) {
      track.album = title;
      track.albumId = id;
      track.artworkUrl = track.artworkUrl || art;
    });
    albumInfo(info, tracks, id, html);
  }
  return Response.success({ info: info, tracks: tracks.map(song) });
}

var PATHS = { track: '/song/detail.htm?songId=', album: '/album/detail.htm?albumId=', artist: '/artist/song.htm?artistId=' };

function detailTitle(html, kind) {
  if (kind === 'artist') return plain(match(html, /property="og:title" content="([^"]+)"/));
  return plain(match(html, /<div class="song_name">([\s\S]*?)<\/div>/).replace(/<strong[^>]*>[^<]*<\/strong>/, ''));
}

function albumInfo(info, tracks, id) {
  sleep(150);
  var listing = request(MOBILE + '/album/song/list.json', { albumId: id });
  var data = listing.data && listing.data.response;
  if (!data || String(data.RESULTCODE) !== '0' || !Array.isArray(data.CDLIST)) return;
  var lengths = new Map();
  data.CDLIST.forEach(function (disc) {
    if (disc && Array.isArray(disc.SONGLIST)) disc.SONGLIST.forEach(function (row) {
      if (row && String(row.ALBUMID) === id) lengths.set(String(row.SONGID), millis(row.PLAYTIME));
    });
  });
  tracks.forEach(function (track) { track.durationMs = lengths.get(track.id); });
}
