function failure(kind, delay) {
  var options = { kind: kind };
  if (delay != null) options.retryAfterSec = delay;
  return { error: Response.error('Genie lookup failed', options) };
}

function request(url, queries, html) {
  var res;
  try {
    res = fetch(url, { queries: queries, timeout: 6500 });
  } catch (e) {
    return failure('network');
  }
  if (res.status === 429 || res.status === 503) {
    var after = res.header('retry-after');
    return failure('rateLimited', /^\d+$/.test(after || '') ? Number(after) : 60);
  }
  if (res.status === 403 || res.status === 404) return failure('unavailable');
  if (res.status !== 200) return failure('server');
  try {
    var data = html ? res.text() : res.json();
    if (html) return { data: data };
    if (!data || typeof data !== 'object' || Array.isArray(data)) return failure('invalidResponse');
    if (data.error) return Number(data.error.code) === 4 ? failure('rateLimited', 60) : failure('server');
    return { data: data };
  } catch (e) {
    return failure('invalidResponse');
  }
}

function label(value, max) {
  var s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return Array.from(s).length <= max ? s : '';
}

function millis(seconds) {
  var n = Math.round(Number(seconds) * 1000);
  return n > 0 && n < 86400000 ? n : undefined;
}

function numericId(value) {
  return /^[1-9]\d{0,15}$/.test(String(value)) && Number.isSafeInteger(Number(value));
}

function cover(value) {
  if (typeof value !== 'string') return undefined;
  var url = value.replace(/^\/\//, 'https://').replace(/^http:\/\//, 'https://');
  return url.length <= 2000 && /^https:\/\/(?:image\.genie\.co\.kr)\/[\x21-\x7e]+$/i.test(url) ? url : undefined;
}

// Decode only once. Keep punctuation in names, including commas and ampersands.
function decode(value) {
  var entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  return String(value || '').replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-f]+);/gi, function (raw, key) {
    if (key[0] !== '#') return entities[key.toLowerCase()];
    var code = Number(key.slice(1).replace(/^x/i, '0x'));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

function match(text, pattern) {
  var m = pattern.exec(text);
  return m ? m[1] : '';
}

function plain(html) {
  return label(decode(html.replace(/<span\b[^>]*class="icon\b[^"]*"[^>]*>[^<]*<\/span>/gi, '')
    .replace(/<[^>]+>/g, '')), 300);
}

function dateOf(value) {
  var date = String(value || '').replace(/\./g, '-');
  if (/^(19|20)\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date) return date;
}

function parseRows(html) {
  var tracks = [];
  var seen = new Set();
  var rows = html.split(/<tr\b/i);
  for (var i = 1; i < rows.length && tracks.length < 100; i++) {
    var end = rows[i].indexOf('</tr>');
    if (end < 0) continue;
    var row = rows[i].slice(0, end);
    var track = { artists: [] };
    var links = row.match(/<a\b[^>]*>[\s\S]*?<\/a>/gi) || [];
    links.forEach(function (link) {
      var tag = link.slice(0, link.indexOf('>'));
      var name = plain(link);
      if (!name) return;
      var ids = identify(tag);
      if (numericId(ids.song)) {
        track.id = ids.song;
        track.title = name;
      }
      if (numericId(ids.album)) {
        track.album = name;
        track.albumId = ids.album;
      }
      if (numericId(ids.artist) && Array.from(name).length <= 200 && track.artists.length < 10 &&
          !track.artists.some(function (a) { return a.id === ids.artist; })) {
        track.artists.push({ id: ids.artist, title: name });
      }
    });
    if (!track.id || !track.title || !track.artists.length || seen.has(track.id)) continue;
    track.artworkUrl = cover(decode(match(row, /<img\b[^>]*\ssrc="([^"]+)"/i)));
    tracks.push(track);
    seen.add(track.id);
  }
  return tracks;
}

function search(query) {
  var result = searchPage(query);
  if (result.error) return result;
  // Only search pages mix results with unrelated song recommendations.
  var html = result.data.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  if (/<title\b[^>]*>\s*(?:access denied|just a moment|blocked)|verify (?:that )?you are human|cf-chl-/i.test(html)) {
    return failure('invalidResponse');
  }
  var table = songTable(html);
  var tracks = table ? parseRows(table) : [];
  if (!tracks.length) {
    var message = table || html.replace(/<table\b[^>]*>[\s\S]*?<\/table>/gi, '');
    if (!/검색\s*결과가\s*없습니다/.test(message.replace(/<[^>]+>/g, ' '))) return failure('invalidResponse');
  }
  return { data: tracks };
}

function songTable(html) {
  var tags = /<table\b[^>]*>|<\/table\s*>/gi;
  var start = -1;
  var tag;
  while ((tag = tags.exec(html))) {
    if (tag[0][1] === '/') {
      if (start >= 0) return html.slice(start, tags.lastIndex);
    } else {
      // A new table also ends an unterminated one. Never consume its rows.
      var classes = match(tag[0], /\sclass\s*=\s*["']([^"']*)["']/i);
      start = /(?:^|\s)list-wrap(?:\s|$)/i.test(classes) ? tag.index : -1;
    }
  }
  return '';
}

var SITE = 'https://www.genie.co.kr';

function identify(tag) {
  return {
    song: /\bclass="title\b/i.test(tag) && match(tag, /fnPlaySong\('(\d+)/i),
    artist: match(tag, /fnViewArtist\(\s*'?(\d+)/i),
    album: /\bclass="albumtitle\b/i.test(tag) && match(tag, /fnViewAlbumLayer\(\s*'?(\d+)/i)
  };
}

function searchPage(query) {
  return request(SITE + '/search/searchMain', { query: query }, true);
}

function enrich(track) {
  sleep(150);
  var result = request(SITE + '/detail/songInfo', { xgnm: track.id }, true);
  if (result.error) return;
  var time = /alt="재생시간"[^>]*>\s*<\/span>\s*<span class="value">\s*(\d+):([0-5]\d)/.exec(result.data);
  if (time) track.durationMs = millis(Number(time[1]) * 60 + Number(time[2]));
  track.artworkUrl = cover(match(result.data, /property="og:image" content="([^"]+)"/)) || track.artworkUrl;
}

function albumDate(html) {
  return dateOf(match(html, /alt="발매일"[^>]*>\s*<\/span>\s*<span class="value">\s*([\d.]+)/));
}
