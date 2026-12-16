// lyrics.js: fetch and extract lyrics from Lyrical Nonsense (UtaTime).
//
// execute(id) -> Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(id) {
  if (typeof id !== 'string' || id.trim() === '') {
    return Response.success(null);
  }

  var url = idToUrl(id);
  if (!url) {
    return Response.error('Lyrical Nonsense: invalid song id', { kind: 'invalidResponse' });
  }

  var got = lnFetch(url, 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
  if (got.notFound) return Response.success(null);
  if (got.failure) return got.failure;

  var extracted = extractSectionsFromHtml(got.text || '');

  var preferred = 'all';
  if (typeof localConfig !== 'undefined' && localConfig && typeof localConfig.getItem === 'function') {
    var cfg = localConfig.getItem('preferredSection');
    if (typeof cfg === 'string' && cfg.trim() !== '') {
      preferred = cfg.trim();
    }
  }

  var data = formatLyrics(extracted, preferred);
  if (!data) {
    return Response.success(null);
  }

  return Response.success({
    data: data,
    type: 'txt'
  });
}
