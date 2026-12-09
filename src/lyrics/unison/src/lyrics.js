// lyrics.js: fetch lyrics for one Unison track ID.
//
// execute(id) -> Response.success({ data, type }) | Response.success(null)
load('common.js');

function execute(id) {
  var idStr = String(id == null ? '' : id).trim();
  if (!idStr) {
    return Response.error('Unison: missing track ID', { kind: 'invalidResponse' });
  }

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
