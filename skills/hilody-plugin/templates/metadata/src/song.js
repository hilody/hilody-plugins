var API = 'https://api.example.com/v1/songs';

function apiError(res) {
  var status = res.status;
  var message = 'api.example.com answered HTTP ' + status;
  if (status === 401 || status === 403) return Response.error(message, { kind: 'auth' });
  if (status === 402) return Response.error(message, { kind: 'quota' });
  if (status === 429) {
    var wait = parseInt(res.header('retry-after'), 10);
    return Response.error(message, { kind: 'rateLimited', retryAfterSec: wait >= 0 ? wait : undefined });
  }
  if (status >= 500) return Response.error(message, { kind: 'server' });
  return Response.error(message, { kind: 'invalidResponse' });
}

// input: { title, artist } (artist may be ""). [] means "no such song", so a
// failure must be an error, never [].
function execute(input) {
  var res;
  try {
    res = fetch(API, { queries: { title: input.title, artist: input.artist }, timeout: 20000 });
  } catch (e) {
    return Response.error('Could not reach api.example.com', { kind: 'network' });
  }
  if (res.status === 404) return Response.success([]);
  if (!res.ok) return apiError(res);
  var songs;
  try {
    songs = res.json().songs;
  } catch (e) {}
  if (!Array.isArray(songs)) return Response.error('Reply has no song list', { kind: 'invalidResponse' });

  var known = songs.filter(function (song) { return song && song.id && song.title; });
  return Response.success(known.slice(0, 10).map(function (song) {
    return {
      id: String(song.id),
      title: song.title,
      artists: song.artists,
      durationMs: song.durationMs > 0 ? Math.round(song.durationMs) : undefined,
      // Pictures are shown only from a host in metadata.hosts.
      releases: song.album ? [{ album: song.album, date: song.date, artworkUrl: song.cover }] : []
    };
  }));
}
