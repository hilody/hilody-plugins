function execute() {
  return Response.success([
    { title: 'Top songs', script: 'tab', input: 'songs' },
    { title: 'Top albums', script: 'tab', input: 'albums' }
  ]);
}
