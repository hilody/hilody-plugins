// lyrics.js: fetch and extract lyrics from Lyrical Nonsense (UtaTime).
//
// execute({id}) -> Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }

  var url = idToUrl(id);
  if (!url) {
    return Response.error('Lyrical Nonsense: invalid song id', { kind: 'invalidResponse' });
  }

  var got = lnFetch(url, 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8');
  if (got.notFound) return Response.success(null);
  if (got.failure) return got.failure;

  if (/verify (?:that )?you are human|just a moment\.\.\.|cf-chl-|<title>\s*access denied/i.test(got.text)) return Response.error('Blocked by the lyrics service', { kind: 'server' });
  var doc = Html.parse((got.text || '').replace(
    /<span\b[^>]*\bclass=["'][^"']*\bline-number\b[^"']*["'][^>]*>[^<]*<\/span>/gi, ''));
  var original = doc.selectFirst('#Original .olyrictext');
  var latin = extractLyricBlock(doc.selectFirst('#Romaji .olyrictext'));
  // An English song may only have the English block.
  if (!original && !latin) original = doc.selectFirst('.olyrictext');
  if (!original && !latin) return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  var result = original && readRuby(original, extractLyricBlock);
  if (!result || !result.data) {
    return Response.success(latin ? { data: latin, type: 'txt' } : null);
  }
  if (latin && result.data.split(/\n+/).length === latin.split(/\n+/).length) {
    result.romanized = { data: latin };
  }
  if (result.romanized && !fitsReading(result.romanized)) delete result.romanized;
  if (result.ruby && !fitsReading(result.ruby)) delete result.ruby;
  return Response.success(result);
}

// Cap each optional block independently, including JSON escaping and keys.
function fitsReading(block) {
  var json = JSON.stringify(block);
  var bytes = 0;
  for (var i = 0; i < json.length; i++) {
    var cp = json.codePointAt(i);
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    if (bytes > 512 * 1024) return false;
    if (cp > 65535) i++;
  }
  return true;
}
