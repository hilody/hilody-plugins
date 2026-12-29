function execute() {
  return Response.success([
    { title: 'Top songs', script: 'tab', input: 'track' },
    { title: 'Top albums', script: 'tab', input: 'album' },
    { title: 'Top artists', script: 'tab', input: 'artist' }
  ]);
}
