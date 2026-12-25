load('common.js');

// input: { title, artist, artists, album, durationMs } or { text }.
function execute(input) {
  var query = input.text || [input.title, input.artist].filter(Boolean).join(' ');
  if (!query) return Response.success([]);

  var reply = apiGet('/search', { q: query, limit: localConfig.getItem('resultLimit') });
  if (reply.error) return reply.error;
  if (reply.data === null) return Response.success([]);
  if (!Array.isArray(reply.data.results)) {
    return Response.error('Search reply has no result list', { kind: 'invalidResponse' });
  }

  var items = [];
  reply.data.results.forEach(function (song) {
    if (!song || !song.id || !song.title || !song.artist) return;
    items.push({
      id: String(song.id),
      title: String(song.title),
      artist: String(song.artist),
      album: song.album ? String(song.album) : undefined,
      durationMs: song.durationMs > 0 ? Math.round(song.durationMs) : undefined
    });
  });
  return Response.success(items);
}
