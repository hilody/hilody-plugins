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

  var raw = res.data.lyrics;
  if (typeof raw !== 'string') return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  if (!raw.trim()) return Response.success(null);
  if (/^ttml$/i.test(res.data.format) || /^\s*<tt\b/i.test(raw)) {
    if (!/<tt\b[^>]*>[\s\S]*<\/tt\s*>/i.test(raw)) return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
    if (/<body\b[^>]*>\s*<\/body>/i.test(raw)) return Response.success(null);
  }
  var formatted = formatUnisonLyrics(res.data);
  if (!formatted) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  return Response.success(formatted);
}
