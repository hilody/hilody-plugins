load('common.js');

// input: { url }, a link that matched metadata.regexp.
function execute(input) {
  var match = /\/track\/([A-Za-z0-9_-]+)/.exec(input.url);
  if (!match) return Response.error('Not a track link', { kind: 'unsupported' });
  var reply = apiGet('/tracks/' + encodeURIComponent(match[1]), {}, true);
  if (reply.error) return reply.error;
  var card = trackCard(reply.data);
  return card ? Response.success(card) : Response.error('Reply has no track', { kind: 'invalidResponse' });
}
