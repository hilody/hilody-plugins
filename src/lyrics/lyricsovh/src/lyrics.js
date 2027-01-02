// lyrics.js: fetch plain text lyrics from Lyrics.ovh /v1/<artist>/<title>.
//
// execute({id}) -> Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var parsed = decodeTrackId(id);
  if (!parsed) {
    return Response.error('Lyrics.ovh: invalid track ID', { kind: 'invalidResponse' });
  }

  var path = '/v1/' + encodeURIComponent(parsed.artist) + '/' + encodeURIComponent(parsed.title);
  var res = lyricsOvhGet(path);
  if (res.notFound) {
    return Response.success(null);
  }
  if (res.failure) {
    return res.failure;
  }

  var body = res.data;
  if (body && body.error === 'No lyrics found') return Response.success(null);
  if (body && body.error) return Response.error('Lyrics.ovh service error', { kind: 'server' });
  if (!body || typeof body !== 'object' || typeof body.lyrics !== 'string') {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var cleaned = cleanLyrics(body.lyrics);
  if (!cleaned) {
    return Response.success(null);
  }

  return Response.success({
    data: cleaned,
    type: 'txt',
  });
}
