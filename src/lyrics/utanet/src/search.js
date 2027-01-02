// Search tracks on Uta-Net (www.uta-net.com).
load('common.js');

function fetchUtaNetPage(url) {
  var res = fetch(url, {
    headers: utanetHeaders()
  });

  if (res.status === 404) {
    return { notFound: true, html: '' };
  }

  if (res.status === 429) {
    return {
      failure: Response.error('Uta-Net rate limit', {
        kind: 'rateLimited',
        retryAfterSec: parseRetryAfter(res)
      })
    };
  }

  if (res.status !== 200) {
    return {
      failure: Response.error('Uta-Net HTTP ' + res.status, { kind: 'server' })
    };
  }

  var html = res.text();
  if (/verify (?:that )?you are human|just a moment\.\.\.|cf-chl-|<title>\s*access denied/i.test(html)) return { failure: Response.error('Blocked by the lyrics service', { kind: 'server' }) };
  if (!/<[a-z][^>]*>/i.test(html) ||
      (!html.replace(/<[^>]+>/g, '').trim() && !/songlist-table-body/i.test(html))) {
    return { failure: Response.error('Missing search results', { kind: 'invalidResponse' }) };
  }
  return { html: html };
}

function searchByTitle(keyword) {
  var q = cleanText(keyword);
  if (!q) return { items: [] };

  var url = UTANET_HOST + '/search/?Aselect=2&Bselect=3&Keyword=' + encodeURIComponent(q) + '&sort=4';
  var page = fetchUtaNetPage(url);
  if (page.failure) return { failure: page.failure };
  if (page.notFound) return { items: [] };

  return { items: parseSongSearchHtml(page.html) };
}

function searchArtistSongs(artistQuery) {
  var q = cleanText(artistQuery);
  if (!q) return { items: [] };

  var searchUrl = UTANET_HOST + '/search/?Aselect=1&Bselect=3&Keyword=' + encodeURIComponent(q);
  var searchPage = fetchUtaNetPage(searchUrl);
  if (searchPage.failure) return { failure: searchPage.failure };
  if (searchPage.notFound) return { items: [] };

  var artists = parseArtistSearchHtml(searchPage.html);
  if (artists.length === 0) return { items: [] };

  var targetNorm = normalizeMatchText(q);
  var targetCompact = compactMatchText(q);
  var best = artists[0];
  var bestScore = -1;

  for (var i = 0; i < artists.length; i++) {
    var nameNorm = normalizeMatchText(artists[i].name);
    var nameCompact = compactMatchText(artists[i].name);
    var score = 0;
    if (nameNorm === targetNorm) {
      score = 100;
    } else if (targetCompact && nameCompact === targetCompact) {
      score = 90;
    } else if (nameNorm.indexOf(targetNorm) === 0) {
      score = 60;
    } else if (nameNorm.indexOf(targetNorm) !== -1 || targetNorm.indexOf(nameNorm) !== -1) {
      score = 40;
    }
    if (score > bestScore) {
      bestScore = score;
      best = artists[i];
    }
  }

  var artistUrl = UTANET_HOST + '/artist/' + best.id + '/?sort=4';
  var artistPage = fetchUtaNetPage(artistUrl);
  if (artistPage.failure) return { failure: artistPage.failure };
  if (artistPage.notFound) return { items: [] };

  return { items: parseArtistSongsHtml(artistPage.html, best.name) };
}

function scoreTitle(candidateTitle, targetTitle) {
  var qt = normalizeMatchText(targetTitle);
  if (!qt) return 0;

  var nt = normalizeMatchText(candidateTitle);
  if (!nt) return 0;
  if (nt === qt) return 100;

  var qtCompact = compactMatchText(targetTitle);
  var ntCompact = compactMatchText(candidateTitle);
  if (qtCompact && ntCompact && ntCompact === qtCompact) return 85;

  if (nt.indexOf(qt) === 0) return 55;
  if (nt.indexOf(qt) !== -1) return 30;
  if (qt.indexOf(nt) !== -1) return 20;

  if (qtCompact && ntCompact) {
    if (ntCompact.indexOf(qtCompact) === 0) return 50;
    if (ntCompact.indexOf(qtCompact) !== -1) return 25;
    if (qtCompact.indexOf(ntCompact) !== -1) return 15;
  }
  return 0;
}

function scoreArtists(candidateArtist, targetArtists) {
  if (!targetArtists || targetArtists.length === 0) return 0;
  var na = normalizeMatchText(candidateArtist);
  if (!na) return 0;
  var naCompact = compactMatchText(candidateArtist);

  var best = 0;
  for (var i = 0; i < targetArtists.length; i++) {
    var qa = normalizeMatchText(targetArtists[i]);
    if (!qa) continue;
    var qaCompact = compactMatchText(targetArtists[i]);

    var s = 0;
    if (na === qa) {
      s = 120;
    } else if (qaCompact && naCompact && naCompact === qaCompact) {
      s = 105;
    } else if (na.indexOf(qa) !== -1 || qa.indexOf(na) !== -1) {
      s = 70;
    } else if (qaCompact && naCompact && (naCompact.indexOf(qaCompact) !== -1 || qaCompact.indexOf(naCompact) !== -1)) {
      s = 60;
    }
    if (s > best) best = s;
  }
  return best;
}

function rankCandidates(items, targetTitle, targetArtists) {
  var scored = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var ts = scoreTitle(item.title, targetTitle);
    var as = scoreArtists(item.artist, targetArtists);
    var total = ts + as + (ts > 0 && as > 0 ? 50 : 0);
    scored.push({
      item: item,
      score: total,
      artistScore: as,
      titleScore: ts,
      index: i
    });
  }

  scored.sort(function(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored;
}

function mergeUniqueItems(primary, secondary) {
  var out = [];
  var seen = {};
  var i;
  for (i = 0; i < primary.length; i++) {
    if (!seen[primary[i].id]) {
      seen[primary[i].id] = true;
      out.push(primary[i]);
    }
  }
  for (i = 0; i < secondary.length; i++) {
    if (!seen[secondary[i].id]) {
      seen[secondary[i].id] = true;
      out.push(secondary[i]);
    }
  }
  return out;
}

function collectArtists(input) {
  var list = [];
  var seen = {};
  function add(name) {
    var c = cleanText(name);
    if (!c) return;
    var key = normalizeMatchText(c);
    if (key && !seen[key]) {
      seen[key] = true;
      list.push(c);
    }
  }

  if (input && typeof input.artist === 'string') {
    add(input.artist);
  }
  if (input && Array.isArray(input.artists)) {
    for (var i = 0; i < input.artists.length; i++) {
      if (typeof input.artists[i] === 'string') {
        add(input.artists[i]);
      }
    }
  }
  return list;
}

function toTopResults(scored) {
  var out = [];
  for (var i = 0; i < scored.length && out.length < MAX_RESULTS; i++) {
    out.push(scored[i].item);
  }
  return out;
}

function buildManualSplitPairs(parts) {
  var pairs = [];
  var seen = {};
  function addPair(t, a) {
    var ct = cleanText(t);
    var ca = cleanText(a);
    if (!ct || !ca) return;
    var key = ct + '\u0000' + ca;
    if (!seen[key]) {
      seen[key] = true;
      pairs.push({ title: ct, artist: ca });
    }
  }

  // e.g. "YOASOBI アイドル" or "宇多田ヒカル First Love"
  addPair(parts.slice(1).join(' '), parts[0]);
  // e.g. "アイドル YOASOBI" or "First Love 宇多田ヒカル"
  addPair(parts.slice(0, parts.length - 1).join(' '), parts[parts.length - 1]);
  // e.g. "back number クリスマスソング"
  if (parts.length >= 3) {
    addPair(parts[parts.length - 1], parts.slice(0, parts.length - 1).join(' '));
  }
  return pairs;
}

function handleManualSearch(rawText) {
  var text = cleanText(rawText);
  if (!text) return Response.success([]);

  // 1. Direct title search
  var r1 = searchByTitle(text);
  var failure = r1.failure;
  if (!failure && r1.items.length > 0) {
    return Response.success(toTopResults(rankCandidates(r1.items, text, [])));
  }

  // 2. If query has multiple words (e.g. "YOASOBI アイドル"), try artist + title splits
  var parts = text.split(/\s+/);
  if (parts.length >= 2) {
    var pairs = buildManualSplitPairs(parts);
    var fallbackScored = null;

    for (var i = 0; i < pairs.length; i++) {
      var rSplit = searchByTitle(pairs[i].title);
      if (rSplit.failure) {
        failure = failure || rSplit.failure;
        continue;
      }
      if (rSplit.items.length > 0) {
        var ranked = rankCandidates(rSplit.items, pairs[i].title, [pairs[i].artist]);
        if (ranked.length > 0 && ranked[0].artistScore > 0) {
          return Response.success(toTopResults(ranked));
        }
        if (!fallbackScored) {
          fallbackScored = ranked;
        }
      }
    }

    if (fallbackScored) {
      return Response.success(toTopResults(fallbackScored));
    }
  }

  // 3. Fallback: search as artist name (e.g. "YOASOBI", "米津玄師")
  var rArtist = searchArtistSongs(text);
  if (rArtist.failure) return rArtist.failure;
  if (rArtist.items.length > 0) {
    return Response.success(rArtist.items.slice(0, MAX_RESULTS));
  }

  return failure || Response.success([]);
}

function execute(input) {
  if (!input || typeof input !== 'object') {
    return Response.success([]);
  }

  if (typeof input.text === 'string' && cleanText(input.text).length > 0) {
    return handleManualSearch(input.text);
  }

  var title = typeof input.title === 'string' ? cleanText(input.title) : '';
  var artists = collectArtists(input);

  if (!title) {
    if (artists.length > 0) {
      var artistOnly = searchArtistSongs(artists[0]);
      if (artistOnly.failure) return artistOnly.failure;
      return Response.success(artistOnly.items.slice(0, MAX_RESULTS));
    }
    return Response.success([]);
  }

  // 1. Title search (popularity-ordered on Uta-Net)
  var res = searchByTitle(title);
  var failure = res.failure;
  var items = res.items || [];

  // 2. Fallback: strip parenthetical / version suffix if title search returned nothing
  var effectiveTitle = title;
  if (items.length === 0) {
    var stripped = stripTitleDecorations(title);
    if (stripped && stripped !== title) {
      effectiveTitle = stripped;
      var resStripped = searchByTitle(stripped);
      failure = failure || resStripped.failure;
      items = resStripped.items || [];
    }
  }

  var ranked = rankCandidates(items, effectiveTitle, artists);
  var hasArtistMatch = ranked.length > 0 && ranked[0].artistScore > 0;

  // 3. Fallback: if artist was provided but did not appear in title search results,
  //    check the artist's Uta-Net catalog directly.
  if (artists.length > 0 && !hasArtistMatch) {
    var artistRes = searchArtistSongs(artists[0]);
    if (artistRes.failure && items.length === 0) {
      return artistRes.failure;
    }
    if (!artistRes.failure && artistRes.items.length > 0) {
      var artistMatched = [];
      for (var i = 0; i < artistRes.items.length; i++) {
        if (scoreTitle(artistRes.items[i].title, effectiveTitle) > 0) {
          artistMatched.push(artistRes.items[i]);
        }
      }
      if (artistMatched.length > 0) {
        items = mergeUniqueItems(artistMatched, items);
        ranked = rankCandidates(items, effectiveTitle, artists);
      }
    }
  }

  if (!ranked.length && failure) return failure;
  return Response.success(toTopResults(ranked));
}
