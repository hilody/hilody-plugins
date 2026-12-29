load('common.js');

function execute(input) {
  if (['track', 'album', 'artist'].indexOf(input.input) < 0) return failure('unsupported').error;
  var result = page('/chart/0/' + input.input + 's', input.input, input.next);
  if (result.error) return result.error;
  result.data.rank = true;
  return Response.success(result.data);
}
