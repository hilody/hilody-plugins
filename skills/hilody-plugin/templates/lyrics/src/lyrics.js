load('common.js');

var CREDIT = /^(\[[\d:.]+\]\s*)?(composed by|written by|lyrics by|作词|作曲|编曲)\s*[:：]/i;

// input: { id }, the id of the chosen search result.
function execute(input) {
  var reply = apiGet('/lyrics/' + encodeURIComponent(input.id));
  if (reply.error) return reply.error;
  var song = reply.data;
  if (song === null) return Response.success(null);
  if (song.instrumental === true) return Response.success({ instrumental: true });

  var plainFirst = localConfig.getItem('preferredFormat') === 'plain';
  var usePlain = plainFirst ? !!song.plain : !song.synced;
  var text = usePlain ? song.plain : song.synced;
  if (typeof text !== 'string') return Response.success(null);

  if (localConfig.getItem('stripCredits')) {
    text = text.split('\n').filter(function (line) { return !CREDIT.test(line.trim()); }).join('\n');
  }
  if (!text.trim()) return Response.success(null);
  return Response.success({ data: text, type: usePlain ? 'txt' : 'lrc' });
}
