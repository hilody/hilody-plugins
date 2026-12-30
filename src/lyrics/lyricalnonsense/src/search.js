// search.js: search song pages on Lyrical Nonsense (UtaTime).
//
// input is { title, artist, artists?, album?, durationMs? } or { text }.
load('common.js');

function cleanQueryPart(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/\s*\([^)]*(?:feat\.?|ft\.?|remaster(?:ed)?|official|audio|music video|lyric video|\bmv\b)[^)]*\)/gi, '')
    .replace(/\s*\[[^\]]*(?:feat\.?|ft\.?|remaster(?:ed)?|official|audio|music video|lyric video|\bmv\b)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripParens(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s*\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSearchHtml(html) {
  if (typeof html !== 'string' || html.trim() === '') return [];

  var doc = Html.parse(html);
  var anchors = doc.select('a.search-result-lyric');
  if (!anchors || anchors.size() === 0) return [];

  var items = [];
  var seen = {};
  var count = anchors.size();

  for (var i = 0; i < count && items.length < 20; i++) {
    var a = anchors.get(i);
    if (!a) continue;

    var id = hrefToId(a.attr('href'));
    if (!id || seen[id]) continue;

    var titleEl = a.selectFirst('.search-title');
    var artistEl = a.selectFirst('.search-secondary-artist');

    var title = titleEl ? titleEl.text().trim() : '';
    var artist = artistEl ? artistEl.text().trim() : '';

    if (!title) continue;
    if (!artist) artist = 'Unknown';

    seen[id] = true;
    var item = { id: id, title: title, artist: artist };
    var img = a.selectFirst('.search-thumbnail img');
    var art = img && img.attr('src');
    if (typeof art === 'string' && art.indexOf(LN_BASE_URL + '/') === 0 &&
        !/\/(?:default|no-image|placeholder)[._-]/i.test(art)) {
      item.artworkUrl = art.replace(/-90x90(?=\.)/, '-300x300');
    }
    items.push(item);
  }

  return items;
}

function runSearchQuery(query) {
  var q = typeof query === 'string' ? query.trim() : '';
  if (q.length < 2) {
    return { ok: true, items: [] };
  }

  var url = LN_BASE_URL + '/music-api/site/v1/search?q=' + encodeURIComponent(q) + '&site=global';
  var got = lnFetch(url, 'application/json');
  if (got.notFound) return { ok: true, items: [] };
  if (got.failure) return { failure: got.failure };

  var data;
  try {
    data = JSON.parse(got.text);
  } catch (e) {
    return {
      failure: Response.error('Invalid JSON from Lyrical Nonsense search', { kind: 'invalidResponse' })
    };
  }

  if (!data || data.error) {
    return {
      failure: Response.error('Lyrical Nonsense search error', { kind: 'server' })
    };
  }

  if (typeof data.html !== 'string') {
    return {
      failure: Response.error('Invalid search payload from Lyrical Nonsense', { kind: 'invalidResponse' })
    };
  }

  return {
    ok: true,
    items: parseSearchHtml(data.html)
  };
}

function execute(input) {
  if (!input || typeof input !== 'object') {
    return Response.success([]);
  }

  // 1. Manual user search via { text }
  if (typeof input.text === 'string' && input.text.trim() !== '') {
    var text = input.text.trim();
    var rText = runSearchQuery(text);
    if (rText.failure) return rText.failure;
    if (rText.items.length > 0) {
      return Response.success(rText.items);
    }

    var strippedText = stripParens(text);
    if (strippedText && strippedText !== text && strippedText.length >= 2) {
      var rStripped = runSearchQuery(strippedText);
      if (rStripped.failure) return rStripped.failure;
      return Response.success(rStripped.items);
    }

    return Response.success([]);
  }

  // 2. Automatic lookup via { title, artist, artists }
  var title = typeof input.title === 'string' ? input.title.trim() : '';
  var artist = typeof input.artist === 'string' ? input.artist.trim() : '';
  if (!artist && Array.isArray(input.artists) && input.artists.length > 0 && typeof input.artists[0] === 'string') {
    artist = input.artists[0].trim();
  }

  if (!title && !artist) {
    return Response.success([]);
  }

  var cTitle = cleanQueryPart(title) || title;
  var cArtist = cleanQueryPart(artist) || artist;

  var tried = {};
  var queries = [];

  function pushQuery(q) {
    var trimmed = (q || '').trim();
    if (trimmed.length >= 2 && !tried[trimmed]) {
      tried[trimmed] = true;
      queries.push(trimmed);
    }
  }

  if (cTitle && cArtist) {
    pushQuery(cTitle + ' ' + cArtist);
  }

  var bareTitle = stripParens(cTitle);
  if (bareTitle && bareTitle !== cTitle && cArtist) {
    pushQuery(bareTitle + ' ' + cArtist);
  }

  if (cTitle) {
    pushQuery(cTitle);
  }

  if (bareTitle && bareTitle !== cTitle) {
    pushQuery(bareTitle);
  }

  if (!cTitle && cArtist) {
    pushQuery(cArtist);
  }

  // Cap at 3 search attempts to keep lookup fast and well under fetch budget
  var limit = queries.length < 3 ? queries.length : 3;
  for (var i = 0; i < limit; i++) {
    var res = runSearchQuery(queries[i]);
    if (res.failure) return res.failure;
    if (res.items.length > 0) {
      return Response.success(res.items);
    }
  }

  return Response.success([]);
}
