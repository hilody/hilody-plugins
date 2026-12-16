// Fetch and parse plain text lyrics from Uta-Net (www.uta-net.com) song page.
load('common.js');

function normalizeSongId(id) {
  if (typeof id !== 'string') return '';
  var trimmed = id.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) return trimmed;
  return extractSongIdFromHref(trimmed);
}

function execute(id) {
  var songId = normalizeSongId(id);
  if (!songId) {
    return Response.success(null);
  }

  var url = UTANET_HOST + '/song/' + songId + '/';
  var res = fetch(url, {
    headers: utanetHeaders()
  });

  if (res.status === 404) {
    return Response.success(null);
  }

  if (res.status === 429) {
    return Response.error('Uta-Net rate limit', {
      kind: 'rateLimited',
      retryAfterSec: parseRetryAfter(res)
    });
  }

  if (res.status !== 200) {
    return Response.error('Uta-Net HTTP ' + res.status, { kind: 'server' });
  }

  var html = res.text();
  if (!html) {
    return Response.success(null);
  }

  var doc = Html.parse(html);
  var area = doc.selectFirst('#kashi_area');
  if (!area) {
    return Response.success(null);
  }

  var rawText;
  if (area.selectFirst('rt') !== null) {
    var strippedHtml = area.html()
      .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, '')
      .replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, '');
    rawText = Html.parse('<div>' + strippedHtml + '</div>').text();
  } else {
    rawText = area.text();
  }

  var lyrics = cleanLyricsText(rawText);
  if (!lyrics) {
    return Response.success(null);
  }

  return Response.success({
    data: lyrics,
    type: 'txt'
  });
}
