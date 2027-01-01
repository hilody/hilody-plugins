// lyrics.js: fetch synchronized lyrics for one Megalobiz track ID.
//
// execute({id}) → Response.success({ data, type, instrumental? }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();
  if (!idStr || !/^\d+$/.test(idStr)) {
    return Response.error('Megalobiz: invalid track ID', { kind: 'invalidResponse' });
  }

  var res = megalobizGet('/lrc/' + encodeURIComponent(idStr) + '?format=lrc', 'text');
  if (res.notFound) {
    return Response.success(null);
  }
  if (res.failure) {
    return res.failure;
  }

  var raw = typeof res.text === 'string' ? res.text.trim() : '';
  if (!raw) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var cleaned = cleanLrc(raw);
  if (!cleaned || !cleaned.replace(/\[(?:\d+:\d+(?:[.:]\d+)?|[a-z]+:[^\]]*)\]/gi, '').trim()) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var hasSync = /\[\d{1,3}:\d{1,2}/.test(cleaned);
  return Response.success({
    data: cleaned,
    type: hasSync ? 'lrc' : 'txt',
  });
}
