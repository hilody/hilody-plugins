// lyrics.js: fetch chord/lyrics for a song ID from Hợp Âm Chuẩn.
//
// execute({id}) → Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();

  // Ensure leading slash isn't doubled
  if (idStr.charAt(0) === '/') {
    idStr = idStr.slice(1);
  }

  var res = hopamGet('/song/' + idStr);
  if (res.failure) return res.failure;

  var showChords = localConfig.getItem('showChords') !== false;
  var lyrics = extractLyricsFromHtml(res.data, showChords);

  if (!lyrics || !lyrics.trim()) {
    return Response.success(null);
  }

  return Response.success({
    data: lyrics.trim(),
    type: 'txt',
  });
}
