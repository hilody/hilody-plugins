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

  if (/verify (?:that )?you are human|just a moment\.\.\.|cf-chl-|<title>\s*access denied/i.test(res.data)) return Response.error('Blocked by the lyrics service', { kind: 'server' });
  var showChords = localConfig.getItem('showChords') !== false;
  var lyrics = extractLyricsFromHtml(res.data, showChords);

  if (!lyrics || !lyrics.trim()) {
    if (/<div\b[^>]*id="song-lyric"[^>]*>\s*<\/div>/i.test(res.data)) return Response.success(null);
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  return Response.success({
    data: lyrics.trim(),
    type: 'txt',
  });
}
