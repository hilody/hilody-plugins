// search.js: search tracks on Unison.
//
// input is {title, artist, artists?, album?, durationMs?} or {text}.
load('common.js');

function execute(input) {
  if (!input) return Response.success([]);

  if (typeof input.text === 'string' && input.text.trim() !== '') {
    return searchByText(input.text.trim());
  }

  var title = typeof input.title === 'string' ? input.title.trim() : '';
  var artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  if (!title || !artist) {
    return Response.success([]);
  }

  var album = typeof input.album === 'string' ? input.album.trim() : '';
  var durationMs = typeof input.durationMs === 'number' && input.durationMs > 0 && input.durationMs < 86400000
    ? Math.round(input.durationMs)
    : null;

  var got = queryLyrics(title, artist, durationMs, album);
  if (got.failure) return got.failure;
  if (got.notFound || !got.data) return Response.success([]);

  var entry = mapCandidate(got.data, title, artist, durationMs);
  return Response.success(entry ? [entry] : []);
}

function searchByText(text) {
  // Unison requires both song and artist. For manual queries like "Song - Artist",
  // split on the first dash separator and try both orders.
  var m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(text);
  if (!m) return Response.success([]);

  var first = m[1].trim();
  var second = m[2].trim();
  if (!first || !second) return Response.success([]);

  var got = queryLyrics(first, second, null, '');
  if (got.failure) return got.failure;
  if (got.data) {
    var entry = mapCandidate(got.data, first, second, null);
    return Response.success(entry ? [entry] : []);
  }

  var gotSwapped = queryLyrics(second, first, null, '');
  if (gotSwapped.failure) return gotSwapped.failure;
  if (gotSwapped.data) {
    var swapped = mapCandidate(gotSwapped.data, second, first, null);
    return Response.success(swapped ? [swapped] : []);
  }

  return Response.success([]);
}

function queryLyrics(song, artist, durationMs, album) {
  var path = '/lyrics?song=' + encodeURIComponent(song) + '&artist=' + encodeURIComponent(artist);
  if (durationMs != null && durationMs > 0) {
    path += '&duration=' + encodeURIComponent(String(Math.round(durationMs / 1000)));
  }
  if (album) {
    path += '&album=' + encodeURIComponent(album);
  }
  return unisonGet(path);
}

function mapCandidate(item, fallbackTitle, fallbackArtist, fallbackDurationMs) {
  if (!item || item.id == null) return null;

  var id = String(item.id).trim();
  if (!id) return null;

  var title = (typeof item.song === 'string' && item.song.trim() !== '') ? item.song.trim() : fallbackTitle;
  var artist = (typeof item.artist === 'string' && item.artist.trim() !== '') ? item.artist.trim() : fallbackArtist;
  if (!title || !artist) return null;

  var entry = {
    id: id,
    title: title,
    artist: artist,
  };

  if (typeof item.album === 'string' && item.album.trim() !== '') {
    entry.album = item.album.trim();
  }

  var durMs = extractTtmlDurationMs(item.lyrics);
  if (durMs == null && fallbackDurationMs != null && fallbackDurationMs > 0 && fallbackDurationMs < 86400000) {
    durMs = fallbackDurationMs;
  }
  if (durMs != null) {
    entry.durationMs = durMs;
  }

  var formatted = formatUnisonLyrics(item);
  if (formatted && formatted.data) {
    entry.lyrics = formatted.data;
    if (formatted.romanized) entry.romanized = formatted.romanized;
  }

  return entry;
}
