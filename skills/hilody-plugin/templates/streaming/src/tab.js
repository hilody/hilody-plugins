load('common.js');

// input: { input, next? }
function execute(input) {
  var page = trackPage('/feeds/' + encodeURIComponent(input.input), {}, input.next);
  if (page.error) return page.error;
  return Response.success({ items: page.items, next: page.next });
}
