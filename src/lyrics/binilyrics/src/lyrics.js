// lyrics.js: fetch lyrics for one BiniLyrics track ID (encoded query parameters).
//
// execute({id}) -> Response.success({ data, type }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();

  // Only allow safe query string characters (key=value&...) produced by search.js.
  if (!/^[A-Za-z0-9._~%&=+!'()*-]+$/.test(idStr) || (idStr.indexOf('title=') === -1 && idStr.indexOf('isrc=') === -1)) {
    return Response.error('BiniLyrics: invalid track ID', { kind: 'invalidResponse' });
  }

  var res = lyricsPlusGet('/v2/lyrics/get?' + idStr);
  if (res.notFound) {
    return Response.success(null);
  }
  if (res.failure) {
    return res.failure;
  }

  var formatted = formatLyricsPlus(res.data);
  if (!formatted) {
    return Response.success(null);
  }

  return Response.success(formatted);
}
