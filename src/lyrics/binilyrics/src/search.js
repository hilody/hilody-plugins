// search.js: search tracks on BiniLyrics (LyricsPlus).
//
// input is {title, artist, artists?, album?, durationMs?} or {text}.
load('common.js');

function execute(input) {
  if (!input) return Response.success([]);

  var candidates = [];
  var failure;

  if (typeof input.text === 'string' && input.text.trim() !== '') {
    var gotText = searchSonglist(input.text.trim());
    if (gotText.failure) return gotText.failure;
    candidates = gotText.results;
    return Response.success(mapCandidates(candidates));
  }

  var title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) return Response.success([]);
  var artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  var album = typeof input.album === 'string' ? input.album.trim() : '';
  var durationMs = typeof input.durationMs === 'number' && input.durationMs > 0 && input.durationMs < 86400000
    ? Math.round(input.durationMs)
    : null;

  var queries = [];
  if (artist) {
    queries.push(title + ' ' + artist);
  }
  queries.push(title);

  for (var i = 0; i < queries.length && candidates.length === 0; i++) {
    var res = searchSonglist(queries[i]);
    if (res.failure) {
      failure = failure || res.failure;
      continue;
    }
    if (res.results.length > 0) {
      candidates = res.results;
    }
  }

  var mapped = mapCandidates(candidates);
  if (mapped.length > 0) {
    return Response.success(mapped);
  }

  // Fallback: query /v2/lyrics/get directly if the songlist catalog returned no hits.
  if (artist) {
    var directId = buildTrackId({
      title: title,
      artist: artist,
      album: album,
      durationMs: durationMs,
    });
    if (directId) {
      var directRes = lyricsPlusGet('/v2/lyrics/get?' + directId);
      if (directRes.failure) return directRes.failure;
      if (!directRes.notFound) {
        var lines = lyricList(directRes.data);
        if (!lines) return Response.error('Missing search results', { kind: 'invalidResponse' });
        var formatted = formatLyricsPlus(directRes.data);
        if (formatted && formatted.data) {
          // selectedSongMetadata.duration echoes the queried duration, so only
          // totalDuration ("m:ss.mmm", from the lyrics file) is a real length.
          var meta = directRes.data.metadata || {};
          var picked = (directRes.data.processingTime || {}).selectedSongMetadata || {};
          var directEntry = {
            id: directId,
            title: String(meta.title || picked.title || title),
            artist: String(meta.artist || picked.artist || artist),
            lyrics: formatted.data,
          };
          if (formatted.romanized) directEntry.romanized = formatted.romanized;
          if (album) directEntry.album = album;
          var totalMs = Math.round(String(meta.totalDuration || '').split(':').reduce(function (sum, part) {
            return sum * 60 + Number(part);
          }, 0) * 1000);
          if (totalMs > 0 && totalMs < 86400000) directEntry.durationMs = totalMs;
          return Response.success([directEntry]);
        }
        if (lines.length) return Response.error('Missing search results', { kind: 'invalidResponse' });
      }
    }
  }

  return failure || Response.success([]);
}

function searchSonglist(query) {
  var res = lyricsPlusGet('/v1/songlist/search?q=' + encodeURIComponent(query));
  if (res.failure) return { failure: res.failure, results: [] };
  if (res.notFound) return { results: [] };

  var list = res.data && Array.isArray(res.data.results)
    ? res.data.results
    : (Array.isArray(res.data) ? res.data : null);
  if (!list) return { failure: Response.error('Missing search results', { kind: 'invalidResponse' }) };
  return { results: list };
}

function mapCandidates(list) {
  var out = [];
  var seen = {};

  for (var i = 0; i < list.length && out.length < 20; i++) {
    var item = list[i];
    if (!item || typeof item !== 'object') continue;

    var title = typeof item.title === 'string' ? item.title.trim() : '';
    var artist = typeof item.artist === 'string' ? item.artist.trim() : '';
    if (!title || !artist) continue;

    var album = typeof item.album === 'string' ? item.album.trim() : '';
    var isrc = typeof item.isrc === 'string' ? item.isrc.trim() : '';
    var durationMs = typeof item.durationMs === 'number' && item.durationMs > 0 && item.durationMs < 86400000
      ? Math.round(item.durationMs)
      : null;

    var id = buildTrackId({
      title: title,
      artist: artist,
      album: album,
      durationMs: durationMs,
      isrc: isrc,
    });
    if (!id || seen[id]) continue;

    var entry = {
      id: id,
      title: title,
      artist: artist,
    };
    if (album) entry.album = album;
    if (durationMs != null) entry.durationMs = durationMs;

    var art = item.albumArtUrl;
    if (typeof art === 'string') {
      if (/^https:\/\/is\d+-ssl\.mzstatic\.com\/\S+$/i.test(art)) {
        entry.artworkUrl = art;
      } else if (/^https:\/\/cdn-images\.dzcdn\.net\/\S+$/i.test(art) && !/\/0{32}\//.test(art)) {
        entry.artworkUrl = art.replace('1000x1000', '250x250');
      }
    }

    seen[id] = true;
    out.push(entry);
  }

  return out;
}
