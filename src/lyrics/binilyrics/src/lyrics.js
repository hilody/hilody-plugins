// lyrics.js: fetch lyrics for one BiniLyrics track ID (encoded query parameters).
//
// execute({id}) -> Response.success({ data, type }) | Response.success(null)
load('common.js');

function validQuery(query) {
  var identified = false;
  try {
    return query.split('&').every(function (param) {
      var match = /^(title|artist|album|duration|isrc)=([^=]+)$/.exec(param);
      if (!match || !decodeURIComponent(match[2].replace(/\+/g, ' ')).trim()) return false;
      if (match[1] === 'title' || match[1] === 'isrc') identified = true;
      return true;
    }) && identified;
  } catch (e) {
    return false;
  }
}

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();

  // Only allow safe query string characters (key=value&...) produced by search.js.
  if (!/^[A-Za-z0-9._~%&=+!'()*-]+$/.test(idStr) || !validQuery(idStr)) {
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
