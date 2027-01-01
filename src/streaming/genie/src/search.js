load('common.js');

function execute(input) {
  var filters = [
    { title: 'Songs', input: 'track', kind: 'track' },
    { title: 'Albums', input: 'album', kind: 'album' },
    { title: 'Artists', input: 'artist', kind: 'artist' }
  ];
  if (input.filter && !filters.some(function (f) { return f.input === input.filter; })) return failure('unsupported').error;
  var result = searchPage(input.query);
  if (result.error) return result.error;
  // searchPage returns the whole document when the song table is missing.
  // Only the dedicated results table can supply songs to the browser.
  var html = result.data;
  var hasResults = /^<table\b[^>]*class="list-wrap"/i.test(html);
  var rows = hasResults ? parseRows(html) : [];
  if (!rows.length) {
    if ((hasResults || !/<table\b/i.test(html)) && !/검색\s*결과가\s*없습니다/.test(plainMessage(html))) {
      return failure('invalidResponse').error;
    }
    return Response.success({ items: [], filters: filters });
  }
  if (input.filter !== 'artist') enrich(rows[0]);
  // These search pages expose songs and their linked credits, not separate
  // result counts for each kind. Keep the order of first appearance.
  var groups = { track: [], album: [], artist: [] };
  rows.forEach(function (row) {
    var track = song(row);
    groups.track.push(track);
    if (row.album && row.albumId) byId(groups.album, { kind: 'album', id: row.albumId,
      title: row.album, artist: track.artist, artworkUrl: row.artworkUrl, webUrl: link('album', row.albumId) });
    row.artists.forEach(function (a) {
      byId(groups.artist, { kind: 'artist', id: a.id, title: a.title, webUrl: link('artist', a.id) });
    });
  });
  if (input.filter) return Response.success({ items: groups[input.filter].slice(0, 200) });
  var sections = [];
  filters.forEach(function (f) {
    var items = groups[f.kind].slice(0, 50);
    if (items.length) sections.push({ title: f.title, layout: f.kind === 'track' ? 'list' : 'shelf',
      items: items });
  });
  return Response.success({ filters: filters, sections: sections });
}
