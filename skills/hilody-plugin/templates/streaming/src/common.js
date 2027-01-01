var API = 'https://api.example.com/v1';

function apiError(res) {
  var status = res.status;
  var message = 'api.example.com answered HTTP ' + status;
  if (status === 401 || status === 403) return Response.error(message, { kind: 'auth' });
  if (status === 402) return Response.error(message, { kind: 'quota' });
  if (status === 404 || status === 410) return Response.error(message, { kind: 'unavailable' });
  if (status === 429) {
    var wait = parseInt(res.header('retry-after'), 10);
    return Response.error(message, { kind: 'rateLimited', retryAfterSec: wait >= 0 ? wait : undefined });
  }
  if (status >= 500) return Response.error(message, { kind: 'server' });
  return Response.error(message, { kind: 'invalidResponse' });
}

// Returns { data } or { error }.
// `one` is set for a single track: there a 403 means that track is locked, not
// that the source is broken.
function apiGet(path, queries, one) {
  var res;
  try {
    res = fetch(API + path, { queries: queries, timeout: 15000 });
  } catch (e) {
    // An uncaught fetch error would be reported as a broken plugin.
    return { error: Response.error('Could not reach api.example.com', { kind: 'network' }) };
  }
  if (one && res.status === 403) {
    return { error: Response.error('This track is not open to you', { kind: 'restricted' }) };
  }
  if (!res.ok) return { error: apiError(res) };
  try {
    var data = res.json();
    if (data && typeof data === 'object') return { data: data };
  } catch (e) {}
  return { error: Response.error('api.example.com did not send JSON', { kind: 'invalidResponse' }) };
}

function trackCard(track) {
  if (!track || !track.id || !track.title) return null;
  return {
    kind: 'track',
    id: String(track.id),
    title: String(track.title),
    artist: track.artist ? String(track.artist) : undefined,
    album: track.album ? { title: String(track.album) } : undefined,
    durationMs: track.durationMs > 0 ? Math.round(track.durationMs) : undefined,
    // Kept by the app only for https, or http on the home network.
    artworkUrl: track.artworkUrl || undefined,
    webUrl: track.webUrl || undefined
  };
}

// One page of tracks: the reply is { items: [], hasMore }, `next` the page number.
function trackPage(path, queries, next) {
  var page = next ? parseInt(next, 10) : 1;
  queries.page = page;
  var reply = apiGet(path, queries);
  if (reply.error) return reply;
  if (!Array.isArray(reply.data.items)) {
    return { error: Response.error('Reply has no track list', { kind: 'invalidResponse' }) };
  }
  return {
    items: reply.data.items.map(trackCard).filter(Boolean),
    next: reply.data.hasMore ? String(page + 1) : null
  };
}
