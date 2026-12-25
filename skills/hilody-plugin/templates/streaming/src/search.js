load('common.js');

// input: { query, next? }
function execute(input) {
  var page = trackPage('/search', { q: input.query }, input.next);
  if (page.error) return page.error;
  return Response.success({
    sections: page.items.length ? [{ title: 'Tracks', layout: 'list', items: page.items }] : [],
    items: [],
    next: page.next
  });
}
