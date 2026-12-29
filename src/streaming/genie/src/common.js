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

var PATHS = { track: '/detail/songInfo?xgnm=', album: '/detail/albumInfo?axnm=', artist: '/detail/artistInfo?xxnm=' };

function detailTitle(html) {
  return plain(match(html, /<h2 class="name">([\s\S]*?)<\/h2>/));
}

function albumInfo(info, tracks, id, html) {
  var date = albumDate(html);
  if (date) info.year = Number(date.slice(0, 4));
}
