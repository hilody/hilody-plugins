// The tabs of the home screen; each runs tab.js with its own input.
function execute() {
  return Response.success([
    { title: 'Trending', script: 'tab', input: 'trending' },
    { title: 'New', script: 'tab', input: 'new' }
  ]);
}
