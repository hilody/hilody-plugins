load('common.js');
function cached(key) {
  try { var raw = cacheStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
}
function save(key, value) { try { cacheStorage.setItem(key, JSON.stringify({ at: Date.now(), value: value })); } catch (e) {} }
function execute(input) {
  var kind = input && input.input;
  if (kind !== 'songs' && kind !== 'albums') return failure('unsupported').error;
  var country = 'vn', key = 'apple-chart:' + kind + ':' + country, old = cached(key), now = Date.now();
  if (old && now >= old.at && now - old.at < 300000) return Response.success(old.value);
  var result = request(RSS_URL.replace('{country}', country).replace('{limit}', kind === 'songs' ? '100' : '50').replace('{kind}', kind), {}, 8000);
  if (result.error) return result.error;
  var rows = result.data.feed && result.data.feed.results;
  if (!Array.isArray(rows)) return failure('invalidResponse').error;
  var out, complete = false;
  if (kind === 'albums') {
    var albums = cards(rows, 'album', country);
    if (!albums.length && rows.length) return failure('invalidResponse').error;
    out = { items: albums };
    complete = true;
  } else {
    var songs = rows.map(function (row) {
      return songCard({ trackId: row.id, trackName: row.name, artistName: row.artistName, artistId: row.artistId,
        artworkUrl100: row.artworkUrl100, trackViewUrl: row.url });
    }).filter(Boolean).slice(0, 100);
    var ids = songs.map(function (s) { return s.id; });
    var extra = lookup(ids, 'song');
    complete = !extra.error && Array.isArray(extra.data.results);
    if (complete) {
      var byId = {}; extra.data.results.forEach(function (r) { if (r && id(r.trackId)) byId[id(r.trackId)] = r; });
      songs = songs.map(function (s) { var row = byId[id(s.id)]; return row ? songCard(row, null, country) || s : s; });
    }
    songs.forEach(function (s, i) { s.rank = i + 1; });
    out = { items: songs, rank: true };
  }
  if (complete) save(key, out);
  return Response.success(out);
}
