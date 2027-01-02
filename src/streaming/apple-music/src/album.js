load('common.js');
function execute(input) {
  var albumId = id(input && input.id); if (!albumId) return failure('unsupported').error;
  var scopedAlbumId = String(input.id), country = countryOf(scopedAlbumId);
  var result = detailLookup(scopedAlbumId, 'song'); if (result.error) return result.error;
  var rows = Array.isArray(result.data.results) ? result.data.results : [];
  var header = rows.filter(function (r) { return r && r.wrapperType === 'collection' && id(r.collectionId) === albumId; })[0];
  if (!header) return failure('unavailable', 'Apple Music album is unavailable').error;
  var info = albumCard(header, country); if (!info) return failure('invalidResponse').error;
  var tracks = rows.filter(function (r) { return r && r.wrapperType === 'track' && id(r.trackId); }).map(function (r) { return songCard(r, { id: albumId, title: info.title }, country); }).filter(Boolean);
  return Response.success({ info: { title: info.title, artist: info.artist, artists: info.artists, artworkUrl: info.artworkUrl, webUrl: info.webUrl }, tracks: tracks });
}
