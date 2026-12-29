load('common.js');

function execute(input) {
  var filters = [
    { kind: 'track', input: 'track', title: 'Songs' },
    { kind: 'album', input: 'album', title: 'Albums' },
    { kind: 'artist', input: 'artist', title: 'Artists' }
  ];
  if (input.filter) {
    var result = page(input.filter, input.next, { SearchTerm: input.query });
    return result.failure || Response.success(result.data);
  }
  var sections = [];
  for (var i = 0; i < filters.length; i++) {
    var f = filters[i];
    var found = page(f.kind, null, { SearchTerm: input.query });
    if (found.failure) return found.failure;
    if (found.data.items.length) {
      sections.push({ title: f.title, layout: f.kind === 'track' ? 'list' : 'shelf',
        items: found.data.items, more: { filter: f.input } });
    }
  }
  return Response.success(sections.length ? { filters: filters, sections: sections } : { filters: filters, items: [] });
}
