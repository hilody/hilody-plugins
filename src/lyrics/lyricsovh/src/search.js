// search.js: search tracks via Lyrics.ovh /suggest/ endpoint.
//
// input is { title, artist, artists?, album?, durationMs? } or { text }.
load('common.js');

var MAX_RESULTS = 20;

function execute(input) {
  if (!input || typeof input !== 'object') {
    return Response.success([]);
  }

  // Manual search typed by the user.
  if (typeof input.text === 'string' && input.text.trim() !== '') {
    var query = sanitizeText(input.text);
    if (!query) return Response.success([]);

    var got = lyricsOvhGet('/suggest/' + encodeURIComponent(query));
    if (got.failure) return got.failure;
    if (got.notFound) return Response.success([]);

    var items = extractSuggestItems(got.data);
    return Response.success(mergeCandidates([], items));
  }

  // Automatic lookup from currently playing track metadata.
  var title = typeof input.title === 'string' ? sanitizeText(input.title) : '';
  if (!title) return Response.success([]);

  var artist = typeof input.artist === 'string' ? sanitizeText(input.artist) : '';
  var firstListedArtist = extractPrimaryArtist(input.artists);
  if (!artist && firstListedArtist) {
    artist = firstListedArtist;
  }

  var inputAlbum = typeof input.album === 'string' ? sanitizeText(input.album) : '';

  // Build prioritized direct candidate(s) when both artist and title are known.
  var directCandidates = [];
  if (artist) {
    var primary = buildCandidate(artist, title, inputAlbum, null);
    if (primary) directCandidates.push(primary);

    if (firstListedArtist && firstListedArtist.toLowerCase() !== artist.toLowerCase()) {
      var secondary = buildCandidate(firstListedArtist, title, inputAlbum, null);
      if (secondary) directCandidates.push(secondary);
    }
  }

  var queries = [];
  if (artist) {
    queries.push(artist + ' ' + title);
    if (firstListedArtist && firstListedArtist.toLowerCase() !== artist.toLowerCase()) {
      queries.push(firstListedArtist + ' ' + title);
    }
  }
  queries.push(title);

  var suggestItems = [];
  for (var i = 0; i < queries.length && suggestItems.length === 0; i++) {
    var res = lyricsOvhGet('/suggest/' + encodeURIComponent(queries[i]));
    if (res.failure) return res.failure;
    if (res.notFound) continue;

    var found = extractSuggestItems(res.data);
    if (found.length > 0) {
      suggestItems = found;
    }
  }

  return Response.success(mergeCandidates(directCandidates, suggestItems));
}

function extractPrimaryArtist(artists) {
  if (!Array.isArray(artists)) return '';
  for (var i = 0; i < artists.length; i++) {
    if (typeof artists[i] === 'string') {
      var cleaned = sanitizeText(artists[i]);
      if (cleaned) return cleaned;
    }
  }
  return '';
}

function extractSuggestItems(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.data)) {
    return [];
  }
  return data.data;
}

function buildCandidate(artist, title, album, durationMs) {
  var id = encodeTrackId(artist, title);
  if (!id) return null;

  var entry = {
    id: id,
    title: sanitizeText(title),
    artist: sanitizeText(artist),
  };

  if (album) {
    entry.album = album;
  }
  if (durationMs !== null) {
    entry.durationMs = durationMs;
  }

  return entry;
}

function candidateKey(artist, title) {
  return artist.toLowerCase() + '\0' + title.toLowerCase();
}

function mergeCandidates(directCandidates, suggestItems) {
  var out = [];
  var byKey = {};

  // Index direct candidates first so exact lookup metadata stays prioritized.
  for (var d = 0; d < directCandidates.length && out.length < MAX_RESULTS; d++) {
    var direct = directCandidates[d];
    var dKey = candidateKey(direct.artist, direct.title);
    if (byKey[dKey]) continue;

    byKey[dKey] = direct;
    out.push(direct);
  }

  for (var i = 0; i < suggestItems.length && out.length < MAX_RESULTS; i++) {
    var item = suggestItems[i];
    if (!item || typeof item !== 'object') continue;

    var itemTitle = typeof item.title === 'string' ? sanitizeText(item.title) : '';
    var itemArtist = item.artist && typeof item.artist.name === 'string'
      ? sanitizeText(item.artist.name)
      : '';
    if (!itemTitle || !itemArtist) continue;

    var itemAlbum = item.album && typeof item.album.title === 'string'
      ? sanitizeText(item.album.title)
      : '';
    var itemDurationMs = typeof item.duration === 'number'
      ? normalizeDurationMs(item.duration * 1000)
      : null;

    var key = candidateKey(itemArtist, itemTitle);
    if (byKey[key]) {
      // The lyrics are looked up by name only, so a namesake's length says
      // nothing about a direct candidate: only the album is filled in.
      var existing = byKey[key];
      if (!existing.album && itemAlbum) existing.album = itemAlbum;
      continue;
    }

    var entry = buildCandidate(itemArtist, itemTitle, itemAlbum, itemDurationMs);
    if (!entry) continue;

    var cover = item.album && item.album.cover_medium;
    if (typeof cover === 'string' &&
        /^https?:\/\/cdn-images\.dzcdn\.net\/images\/cover\/(?!0{32})[a-f0-9]{32}\/250x250-000000-80-0-0\.jpg$/.test(cover)) {
      entry.artworkUrl = cover.replace(/^http:/, 'https:');
    }

    byKey[key] = entry;
    out.push(entry);
  }

  return out;
}
