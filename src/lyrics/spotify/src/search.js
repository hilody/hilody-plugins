// Search tracks the way the Spotify web player does. The public Web API answers
// every web player token with 429, however long one waits.
load('common.js');

var SEARCH_URL = 'https://api-partner.spotify.com/pathfinder/v2/query';
// shortcut: the id of the web player's stored `searchTracks` query, copied from its script; replace it when Spotify answers 412.
var SEARCH_HASH = 'b02683192a98dde7966b5e6655a79eeb62713eab703eda9902c932818dd52751';

function searchTracks(token, q) {
  return fetch(SEARCH_URL, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + token,
      'accept': 'application/json',
      'content-type': 'application/json;charset=UTF-8',
      'app-platform': 'WebPlayer',
      'user-agent': USER_AGENT
    },
    body: JSON.stringify({
      variables: { searchTerm: q, offset: 0, limit: 20 },
      operationName: 'searchTracks',
      extensions: { persistedQuery: { version: 1, sha256Hash: SEARCH_HASH } }
    })
  });
}

function execute(input) {
  var tokenRes = getSpotifyToken(false);
  if (tokenRes.failure) return tokenRes.failure;
  var token = tokenRes.token;

  var q = '';
  if (input && typeof input.text === 'string' && input.text.trim().length > 0) {
    q = input.text.trim();
  } else if (input) {
    var parts = [];
    if (input.title && typeof input.title === 'string' && input.title.trim().length > 0) {
      parts.push(input.title.trim());
    }
    if (input.artist && typeof input.artist === 'string' && input.artist.trim().length > 0) {
      parts.push(input.artist.trim());
    }
    q = parts.join(' ');
  }

  if (!q) {
    return Response.success([]);
  }

  var searchRes = searchTracks(token, q);

  // If token expired, force refresh once
  if (searchRes.status === 401) {
    var refreshed = getSpotifyToken(true);
    if (refreshed.failure) return refreshed.failure;
    token = refreshed.token;
    searchRes = searchTracks(token, q);
  }

  if (searchRes.status === 429) {
    var retryHeader = searchRes.header('retry-after');
    var retrySec = retryHeader && /^\d+$/.test(retryHeader) ? parseInt(retryHeader, 10) : undefined;
    return Response.error('Spotify API rate limit', { kind: 'rateLimited', retryAfterSec: retrySec });
  }

  if (searchRes.status === 412) {
    return Response.error('Spotify đã đổi cách tìm kiếm. Hãy cập nhật plugin Spotify.', { kind: 'server' });
  }

  if (searchRes.status !== 200) {
    return Response.error('Spotify Search HTTP ' + searchRes.status, { kind: 'server' });
  }

  var searchJson;
  try {
    searchJson = searchRes.json();
  } catch (e) {
    return Response.error('Spotify Search: invalid JSON response', { kind: 'invalidResponse' });
  }

  var page = searchJson && searchJson.data && searchJson.data.searchV2 && searchJson.data.searchV2.tracksV2;
  if (!page || !Array.isArray(page.items)) {
    return Response.error('Spotify Search: unexpected response', { kind: 'invalidResponse' });
  }

  var results = [];
  for (var i = 0; i < page.items.length; i++) {
    var t = page.items[i] && page.items[i].item && page.items[i].item.data;
    if (!t || !t.id || !t.name) continue;

    var artistNames = [];
    var artists = (t.artists && t.artists.items) || [];
    for (var j = 0; j < artists.length; j++) {
      if (artists[j] && artists[j].profile && artists[j].profile.name) artistNames.push(artists[j].profile.name);
    }

    results.push({
      id: t.id,
      title: t.name,
      artist: artistNames.join(', ') || 'Unknown',
      album: (t.albumOfTrack && t.albumOfTrack.name) || undefined,
      durationMs: t.duration && typeof t.duration.totalMilliseconds === 'number' ? t.duration.totalMilliseconds : undefined
    });
  }

  return Response.success(results.slice(0, 20));
}
