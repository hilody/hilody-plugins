load('common.js');

// input: { query, next? }
function execute(input) {
  var page = trackPage('/search', { q: input.query }, input.next);
  if (page.error) return page.error;
  // A page sends "sections" or "items", never both.
  if (!page.items.length) return Response.success({ items: [], next: page.next });
  return Response.success({ sections: [{ title: 'Tracks', layout: 'list', items: page.items }], next: page.next });
}
