load('common.js');

// input: { id, fresh? }
function execute(input) {
  var reply = apiGet('/tracks/' + encodeURIComponent(input.id) + '/stream', { bitrate: localConfig.getItem('quality') }, true);
  if (reply.error) return reply.error;
  var stream = reply.data;
  if (!stream.url || !stream.mimeType) {
    return Response.error('Reply has no stream', { kind: 'invalidResponse' });
  }
  return Response.success({
    url: stream.url,
    mimeType: stream.mimeType,
    bitrate: stream.bitrate || undefined,
    expiresAtMs: stream.expiresAtMs || undefined
  });
}
