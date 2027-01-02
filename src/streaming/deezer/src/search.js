load('common.js');

function execute(input) {
  if (input.filter && !FILTERS.some(function (f) { return f.kind === input.filter; })) {
    return failure('unsupported').error;
  }
  var sections = [];
  var firstError;
  for (var i = 0; i < FILTERS.length; i++) {
    var f = FILTERS[i];
    if (input.filter && f.kind !== input.filter) continue;
    var path = f.kind === 'track' ? '/search' : '/search/' + f.kind;
    // Four sequential requests share the search deadline.
    var result = page(path, f.kind, input.next, input.query, null, input.filter ? 6500 : 4500);
    if (result.error) {
      if (result.kind === 'auth' || result.kind === 'rateLimited') {
        firstError = result.error;
        break;
      }
      if (!firstError) firstError = result.error;
      continue;
    }
    if (input.filter) return Response.success(result.data);
    if (result.data.items.length) sections.push({ title: f.title, layout: f.kind === 'track' ? 'list' : 'shelf',
      items: result.data.items });
  }
  if (!sections.length && firstError) return firstError;
  return Response.success(sections.length ? { filters: FILTERS, sections: sections } : { filters: FILTERS, items: [] });
}
