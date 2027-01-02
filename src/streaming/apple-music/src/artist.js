load('common.js');
function execute(input) {
  var artistId = id(input && input.id); if (!artistId) return failure('unsupported').error;
  var country = countryOf(input && input.id);
  var albums = detailLookup(input.id, 'album'), songs = detailLookup(input.id, 'song');
  if (albums.error) return albums.error;
  if (songs.error) return songs.error;
  var all = Array.isArray(albums.data.results) ? albums.data.results : [];
  var songRows = Array.isArray(songs.data.results) ? songs.data.results : [];
  var header = all.concat(songRows).filter(function (r) { return r && r.wrapperType === 'artist' && id(r.artistId) === artistId; })[0];
  if (!header) return failure('unavailable', 'Apple Music artist is unavailable').error;
  var info = artistCard(header, country); if (!info) return failure('invalidResponse').error;
  var tracks = cards(songRows.filter(function (r) { return r && r.wrapperType === 'track'; }), 'track', country).slice(0, 50);
  var albumCards = cards(all.filter(function (r) { return r && r.wrapperType === 'collection'; }), 'album', country).slice(0, 50);
  return Response.success({ info: { title: info.title, webUrl: info.webUrl }, tracks: tracks, sections: albumCards.length ? [{ title: 'Albums', layout: 'shelf', items: albumCards }] : [] });
}
