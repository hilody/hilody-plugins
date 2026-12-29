load('common.js');

function execute(input) {
  if (input.filter && !FILTERS.some(function (f) { return f.kind === input.filter; })) {
    return failure('unsupported').error;
  }
  var sections = [];
  for (var i = 0; i < FILTERS.length; i++) {
    var f = FILTERS[i];
    if (input.filter && f.kind !== input.filter) continue;
    var path = f.kind === 'track' ? '/search' : '/search/' + f.kind;
    var result = page(path, f.kind, input.next, input.query);
    if (result.error) return result.error;
    if (input.filter) return Response.success(result.data);
    if (result.data.items.length) sections.push({ title: f.title, layout: f.kind === 'track' ? 'list' : 'shelf',
      items: result.data.items, more: { filter: f.input } });
  }
  return Response.success(sections.length ? { filters: FILTERS, sections: sections } : { filters: FILTERS, items: [] });
}
