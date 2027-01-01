// lyrics.js: the lyrics of one Kugou Music song.
//
// input.id is the identifier (lyricId_accessKey) of a search result. Returns null (no lyrics),
// {instrumental: true}, or {data, type: 'lrc'|'txt'}.
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();
  var separator = idStr.indexOf('_');
  if (separator < 1) {
    return invalidResponse('the id is not a valid Kugou lyric id');
  }

  var lyricId = idStr.slice(0, separator);
  var accessKey = idStr.slice(separator + 1);

  if (!validIdentifiers(lyricId, accessKey)) {
    return invalidResponse('the id contains invalid Kugou lyric identifiers');
  }

  function download(fmt, timeout) {
    return kugouGet(KUGOU_DOWNLOAD_URL, {
      ver: 1,
      client: 'pc',
      id: lyricId,
      accesskey: accessKey,
      fmt: fmt,
      charset: 'utf8'
    }, timeout);
  }

  var got = download('lrc');

  if (got.failure) return got.failure;

  var data = got.data;
  if (data.status === 404) {
    return Response.success(null);
  }

  if (data.status !== 200 || typeof data.content !== 'string') return invalidResponse('missing Kugou content');
  var encoded = data.content.trim();
  if (!encoded) return Response.success(null);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 === 1) {
    return invalidResponse('invalid Kugou base64');
  }
  var raw = base64ToString(encoded);
  if (raw.trim() === '') {
    return invalidResponse('empty decoded lyrics');
  }

  var text = htmlDecode(raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n')).trim();
  var lines = realLines(text);
  if (lines.length === 0) return invalidResponse('no readable lines');
  if (lines.length === 1 && PURE_MUSIC.test(lines[0])) {
    return Response.success({ instrumental: true });
  }

  // Read before stripCredits, which can drop the header lines.
  var offset = lrcOffset(text);
  text = stripCredits(text);
  var synced = /\[\d{1,3}:\d{1,2}/.test(text);
  if (synced) {
    // Word times are an extra: any failure leaves the line lyrics as they are.
    try {
      // A short timeout: running out of the whole run would lose the lyrics in hand.
      var krc = download('krc', 5000);
      // Real files are under 10 KB; a huge one would hit the time or memory limit.
      if (!krc.failure && krc.data && krc.data.status === 200 && krc.data.content &&
          krc.data.content.length <= 256 * 1024) {
        text = addWordTimes(text, decodeKrc(krc.data.content), offset);
      }
    } catch (e) {}
  }
  return Response.success({ data: text, type: synced ? 'lrc' : 'txt' });
}
