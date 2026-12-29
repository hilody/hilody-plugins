load('common.js');

function execute(input) {
  var sort = input.input === 'track'
    ? { SortBy: 'DateCreated', SortOrder: 'Descending' }
    : { SortBy: 'SortName', SortOrder: 'Ascending' };
  var result = page(input.input, input.next, sort);
  return result.failure || Response.success(result.data);
}
