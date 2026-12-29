load('common.js');

function execute(input) {
  if (['now', 'day', 'week'].indexOf(input.input) < 0) return failure('unsupported').error;
  if (input.next != null && !/^[2-4]$/.test(input.next)) return failure('unsupported').error;
  var page = Number(input.next || 1);
  var result = request(SITE + '/chart/top200', {
    ditc: input.input === 'week' ? 'W' : 'D', rtm: input.input === 'now' ? 'Y' : 'N', pg: page
  }, true);
  if (result.error) return result.error;
  var tracks = parseRows(result.data);
  if (!tracks.length) return failure('invalidResponse').error;
  return Response.success({ items: tracks.map(song), rank: true, next: page < 4 ? String(page + 1) : null });
}
