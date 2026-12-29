function execute() {
  return Response.success([
    { title: 'Recently added', script: 'tab', input: 'track' },
    { title: 'Albums', script: 'tab', input: 'album' },
    { title: 'Artists', script: 'tab', input: 'artist' }
  ]);
}
