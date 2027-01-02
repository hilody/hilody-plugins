// lyrics.js: fetch lyrics from Anime Song Lyrics for one song slug.
//
// execute({id}) → Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var slug = id.trim().replace(/^\/+|\/+$/g, '');
  if (!/^(?!\.{1,2}(?:\/|$))[^/?#\\\s]+(?:\/(?!\.{1,2}(?:\/|$))[^/?#\\\s]+)+$/.test(slug)) {
    return Response.error('Anime Song Lyrics: missing song slug', { kind: 'invalidResponse' });
  }

  var got = animeGet('/' + slug);
  if (got.notFound) return Response.success(null);
  if (got.failure) return got.failure;

  var html = got.text || '';
  if (/verify (?:that )?you are human|just a moment\.\.\.|cf-chl-|<title>\s*access denied/i.test(html)) return Response.error('Blocked by the lyrics service', { kind: 'server' });
  var roman = column(html, 'romajilyrics-sbs');
  var rom = roman.data;
  var original = column(html, 'kanjilyrics-sbs');
  var kanji = original.data;
  var english = !kanji && !rom && column(html, 'englishlyrics-sbs');
  var result = kanji ? original : { data: rom || english.data, type: 'txt' };
  if (original.missing && roman.missing && english.missing) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }
  if (!result.data) return Response.success(null);
  function count(text) {
    return text.split('\n').filter(function (s) { return s.trim(); }).length;
  }
  if (kanji && rom && count(kanji) === count(rom)) {
    result.romanized = { language: 'ja-Latn', data: rom };
  }
  if (result.romanized && !fitsReading(result.romanized)) delete result.romanized;
  if (result.ruby && !fitsReading(result.ruby)) delete result.ruby;
  return Response.success(result);
}

// One side-by-side column; "N/A" marks a column the page has no text for.
function column(html, name) {
  var match = new RegExp('<div\\s+class=["\']?' + name + '["\']?[^>]*>([\\s\\S]*?)<\\/div>', 'i').exec(html);
  if (!match) return { missing: true, data: '' };
  var area = Html.parse('<div>' + match[1].replace(/<hr\s*\/?>/gi, '<br>---<br>') + '</div>').selectFirst('div');
  var result = readRuby(area, function (el) {
    return el.text().split('\n').map(function (line) { return line.trim(); }).join('\n')
      .replace(/\n{3,}/g, '\n\n').trim();
  });
  return /^N\/A$/i.test(result.data) ? { data: '' } : result;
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
