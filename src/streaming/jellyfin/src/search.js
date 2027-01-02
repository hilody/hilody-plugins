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
  var failure;
  for (var i = 0; i < filters.length; i++) {
    var f = filters[i];
    // Three sequential requests must fit inside the search deadline.
    var found = page(f.kind, null, { SearchTerm: input.query }, 6000);
    if (found.failure) {
      if (found.kind === 'auth' || found.kind === 'rateLimited') {
        failure = found.failure;
        break;
      }
      if (!failure) failure = found.failure;
      continue;
    }
    if (found.data.items.length) {
      sections.push({ title: f.title, layout: f.kind === 'track' ? 'list' : 'shelf',
        items: found.data.items });
    }
  }
  if (!sections.length && failure) return failure;
  return Response.success(sections.length ? { filters: filters, sections: sections } : { filters: filters, items: [] });
}
