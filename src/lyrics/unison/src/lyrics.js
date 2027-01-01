// lyrics.js: fetch lyrics for one Unison track ID.
//
// execute({id}) -> Response.success({ data, type }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();
  if (!/^\d+$/.test(idStr)) return Response.error('Invalid song ID', { kind: 'invalidResponse' });

  var res = unisonGet('/lyrics/' + encodeURIComponent(idStr));
  if (res.notFound) {
    return Response.success(null);
  }
  if (res.failure) {
    return res.failure;
  }

  var formatted = formatUnisonLyrics(res.data);
  if (!formatted) {
    return Response.success(null);
  }

  return Response.success(formatted);
}
