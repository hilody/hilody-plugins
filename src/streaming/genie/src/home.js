function execute() {
  return Response.success([
    { title: 'Real time', script: 'tab', input: 'now' },
    { title: 'Daily', script: 'tab', input: 'day' },
    { title: 'Weekly', script: 'tab', input: 'week' }
  ]);
}
