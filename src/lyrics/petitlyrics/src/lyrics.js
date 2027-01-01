// lyrics.js: the lyrics of one PetitLyrics song.
//
// input.id is the identifier (lyricsId) of a search result. Returns null (no lyrics),
// {instrumental: true}, or {data, type: 'lrc'|'txt'}.
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();
  if (!/^\d{1,64}$/.test(idStr)) {
    return invalidResponse('the id is not a PetitLyrics lyricsId');
  }

  // Request word-sync (WSY) or line-sync (LSY) by default
  var got = petitPost({
    key_lyricsId: idStr,
    lyricsType: '3'
  });

  if (got.failure) return got.failure;

  var xml = got.xml;
  // "No lyrics" is cached by the app, so an error answer must not look like it.
  var songMatch = xml.match(/<song>[\s\S]*?<\/song>/);
  if (!songMatch) {
    return /<songs\s*(?:\/>|>\s*<\/songs>)/.test(xml)
      ? Response.success(null) : invalidResponse('invalid song record');
  }

  var typeMatch = songMatch[0].match(/<lyricsType>(\d+)<\/lyricsType>/);
  var dataMatch = songMatch[0].match(/<lyricsData>([\s\S]*?)<\/lyricsData>/);

  if (!typeMatch || !dataMatch) {
    return invalidResponse('missing lyrics type or data');
  }

  var typeStr = typeMatch[1];
  var b64Data = dataMatch[1].trim();
  if (b64Data === '') return Response.success(null);

  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64Data)) return invalidResponse('invalid lyrics encoding');
  var plainFailure = null;
  var plain = '';
  var plainProvider = function() {
    var gotTxt = petitPost({
      key_lyricsId: idStr,
      lyricsType: '1'
    });
    plainFailure = gotTxt.failure || null;
    if (gotTxt.failure || !gotTxt.xml) return null;
    var txtMatch = gotTxt.xml.match(/<lyricsData>([\s\S]*?)<\/lyricsData>/);
    if (!txtMatch || !/<lyricsType>1<\/lyricsType>/.test(gotTxt.xml) ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(txtMatch[1].trim())) return null;
    plain = decodeUtf8(base64ToBytes(txtMatch[1].trim()));
    return plain.trim() ? plain : null;
  };

  var result = decodeLyricsData(typeStr, b64Data, plainProvider);
  if (!result || !result.data) {
    if (plain.trim()) return Response.success({ data: plain.trim(), type: 'txt' });
    return plainFailure || invalidResponse('cannot decode PetitLyrics data');
  }

  return Response.success(result);
}
