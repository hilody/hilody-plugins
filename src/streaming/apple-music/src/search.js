load('common.js');
function execute(input) {
  var query = text(input && input.query, 200);
  if (!query) return Response.success({ items: [], filters: FILTERS });
  var filter = input && input.filter;
  if (filter && !FILTERS.some(function (f) { return f.input === filter; })) return failure('unsupported').error;
  var selected = filter ? FILTERS.filter(function (f) { return f.input === filter; }) : FILTERS;
  var sections = [], firstError;
  for (var i = 0; i < selected.length; i++) {
    var f = selected[i];
    var result = request(SEARCH_URL, { term: query, country: countryFor(query), media: 'music', entity: f.entity, limit: filter ? f.limit : f.first }, 6500);
    if (result.error) { if (!firstError) firstError = result.error; continue; }
    if (result.data.results !== undefined && !Array.isArray(result.data.results)) {
      if (!firstError) firstError = failure('invalidResponse').error;
      continue;
    }
    var rows = Array.isArray(result.data.results) ? result.data.results : [];
    var items = cards(rows, f.kind, countryFor(query));
    if (rows.length && !items.length && !firstError) firstError = failure('invalidResponse').error;
    if (filter) return Response.success({ items: items });
    if (items.length) sections.push({ title: f.title, layout: f.kind === 'track' ? 'list' : 'shelf', items: items });
  }
  if (!sections.length && firstError) return firstError;
  return Response.success(sections.length ? { filters: FILTERS, sections: sections } : { filters: FILTERS, items: [] });
}
