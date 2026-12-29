load('common.js');

function execute(input) {
  if (['now', 'day', 'week'].indexOf(input.input) < 0) return failure('unsupported').error;
  var path = { now: '', day: 'day/', week: 'week/' };
  var result = request(SITE + '/chart/' + path[input.input] + 'index.htm', {}, true);
  if (result.error) return result.error;
  var tracks = parseRows(result.data);
  if (!tracks.length) return failure('invalidResponse').error;
  return Response.success({ items: tracks.map(song), rank: true, next: null });
}
