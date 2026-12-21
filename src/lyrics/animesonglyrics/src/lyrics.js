// lyrics.js: fetch lyrics from Anime Song Lyrics for one song slug.
//
// execute(id) → Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(id) {
  var slug = String(id == null ? '' : id).trim().replace(/^\/+|\/+$/g, '');
  if (!slug) {
    return Response.error('Anime Song Lyrics: missing song slug', { kind: 'invalidResponse' });
  }

  var got = animeGet('/' + slug);
  if (got.notFound) return Response.success(null);
  if (got.failure) return got.failure;

  var html = got.text || '';
  var romMatch = /<div\s+class=["']?romajilyrics-sbs["']?[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  var kanjiMatch = /<div\s+class=["']?kanjilyrics-sbs["']?[^>]*>([\s\S]*?)<\/div>/i.exec(html);
  var rom = romMatch ? cleanHtml(romMatch[1]) : '';
  var kanji = kanjiMatch ? cleanHtml(kanjiMatch[1]) : '';
  if (!kanji && !rom) return Response.success(null);
  var result = { data: kanji || rom, type: 'txt' };
  function count(text) {
    return text.split('\n').filter(function (s) { return s.trim(); }).length;
  }
  if (kanji && rom && count(kanji) === count(rom)) {
    result.romanized = { language: 'ja-Latn', data: rom };
  }
  if (result.romanized && !fitsReading(result.romanized)) delete result.romanized;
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
