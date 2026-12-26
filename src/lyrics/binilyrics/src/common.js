// Common helpers and LyricsPlus JSON parser for BiniLyrics plugin.
var LYRICSPLUS_API_BASE = 'https://lyricsplus.binimum.org';
var USER_AGENT = 'Hilody (https://github.com/hilody/hilody)';
var MAX_ID_LENGTH = 256;

function lyricsPlusGet(path) {
  var url = LYRICSPLUS_API_BASE + path;
  var res = fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'application/json',
    },
    timeout: 15000,
  });

  if (!res.ok) {
    if (res.status === 404) {
      return { notFound: true };
    }
    return { failure: failure(res) };
  }

  var body;
  try {
    body = res.json();
  } catch (e) {
    return { failure: Response.error('BiniLyrics sent invalid JSON', { kind: 'invalidResponse' }) };
  }

  if (body && body.error && body.error.status === 404) {
    return { notFound: true };
  }

  if (body && body.error) {
    return { failure: Response.error('BiniLyrics reported an error', { kind: 'server' }) };
  }
  return { data: body };
}

function failure(res) {
  var message = 'BiniLyrics HTTP ' + res.status;
  var s = res.status;
  if (s === 429) {
    var retry = res.header('retry-after');
    var retrySec = retry && /^\d+$/.test(retry) ? parseInt(retry, 10) : 2;
    return Response.error(message, { kind: 'rateLimited', retryAfterSec: retrySec });
  }
  if (s === 400 || s === 422) {
    return Response.error(message, { kind: 'invalidResponse' });
  }
  return Response.error(message, { kind: 'server' });
}

function formatLrcTime(ms) {
  var clamped = ms < 0 ? 0 : ms;
  var totalCs = Math.round(clamped / 10);
  var cs = totalCs % 100;
  var totalSec = Math.floor(totalCs / 100);
  var sec = totalSec % 60;
  var min = Math.floor(totalSec / 60);
  var minStr = min < 10 ? '0' + min : String(min);
  var secStr = sec < 10 ? '0' + sec : String(sec);
  var csStr = cs < 10 ? '0' + cs : String(cs);
  return '[' + minStr + ':' + secStr + '.' + csStr + ']';
}

function toMs(val) {
  if (typeof val === 'number' && isFinite(val) && val >= 0) {
    return Math.round(val);
  }
  if (typeof val === 'string' && val.trim() !== '') {
    var n = Number(val);
    if (isFinite(n) && n >= 0) return Math.round(n);
  }
  return null;
}

function encodeQueryParam(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, function (c) {
    return '%' + c.charCodeAt(0).toString(16).toUpperCase();
  });
}

// Build a compact query string id (<= 256 chars) for /v2/lyrics/get.
function buildTrackId(info) {
  var title = typeof info.title === 'string' ? info.title.trim() : '';
  var artist = typeof info.artist === 'string' ? info.artist.trim() : '';
  var album = typeof info.album === 'string' ? info.album.trim() : '';
  var isrc = typeof info.isrc === 'string' ? info.isrc.trim() : '';
  var durationSec = (typeof info.durationMs === 'number' && info.durationMs > 0 && info.durationMs < 86400000)
    ? String(Math.round(info.durationMs / 1000))
    : '';

  if (!title && !isrc) return '';

  function encodeParams(t, a, al, dur, isrcVal) {
    var parts = [];
    if (t) parts.push('title=' + encodeQueryParam(t));
    if (a) parts.push('artist=' + encodeQueryParam(a));
    if (al) parts.push('album=' + encodeQueryParam(al));
    if (dur) parts.push('duration=' + encodeQueryParam(dur));
    if (isrcVal) parts.push('isrc=' + encodeQueryParam(isrcVal));
    return parts.join('&');
  }

  var id = encodeParams(title, artist, album, durationSec, isrc);
  if (id.length <= MAX_ID_LENGTH) return id;

  id = encodeParams(title, artist, '', durationSec, isrc);
  if (id.length <= MAX_ID_LENGTH) return id;

  id = encodeParams(title, artist, '', durationSec, '');
  if (id.length <= MAX_ID_LENGTH) return id;

  // Trim title/artist progressively so the encoded id always fits <= 256 chars.
  var t = title;
  var a = artist;
  while (id.length > MAX_ID_LENGTH && (t.length > 1 || a.length > 1)) {
    if (t.length >= a.length && t.length > 1) {
      t = t.slice(0, t.length - 4 || 1);
    } else if (a.length > 1) {
      a = a.slice(0, a.length - 4 || 1);
    }
    id = encodeParams(t, a, '', durationSec, '');
  }

  return id.length <= MAX_ID_LENGTH ? id : '';
}

// Parse LyricsPlus payload into structured lines with word-level timing:
// [{ beginMs, endMs, words: [{ text, beginMs, endMs }], bgWords: [...], text }]
function parseLyricsPlusLines(payload) {
  if (!payload || typeof payload !== 'object') return { lines: [], isStatic: false };

  var rawLyrics = null;
  if (Array.isArray(payload.lyrics)) {
    rawLyrics = payload.lyrics;
  } else if (payload.data && Array.isArray(payload.data.lyrics)) {
    rawLyrics = payload.data.lyrics;
  } else if (Array.isArray(payload.data)) {
    rawLyrics = payload.data;
  }

  if (!rawLyrics || rawLyrics.length === 0) {
    return { lines: [], isStatic: false };
  }

  var typeStr = typeof payload.type === 'string' ? payload.type.toLowerCase().trim() : '';
  var isStatic = typeStr === 'static' || typeStr === 'plain' || typeStr === 'unsynced';
  var isLineType = typeStr === 'line';

  var lines = [];
  for (var i = 0; i < rawLyrics.length; i++) {
    var entry = rawLyrics[i];
    if (!entry || typeof entry !== 'object') continue;
    if (entry.isBackground === true || (entry.element && entry.element.isBackground === true)) {
      continue;
    }

    var lineStart = toMs(entry.time);
    var lineDur = toMs(entry.duration);
    var explicitEnd = toMs(entry.endTime);
    var lineEnd = explicitEnd != null ? explicitEnd : (lineStart != null && lineDur != null ? lineStart + lineDur : null);

    var rawSyl = Array.isArray(entry.syllabus)
      ? entry.syllabus
      : (Array.isArray(entry.words) ? entry.words : []);

    var words = [];
    var bgWords = [];

    if (!isLineType && !isStatic && rawSyl.length > 0) {
      for (var j = 0; j < rawSyl.length; j++) {
        var syl = rawSyl[j];
        if (!syl || typeof syl !== 'object') continue;
        var sylText = typeof syl.text === 'string' ? syl.text : '';
        var sylStart = toMs(syl.time);
        var sylDur = toMs(syl.duration);
        var wordObj = {
          text: sylText,
          beginMs: sylStart != null ? sylStart : lineStart,
          endMs: sylStart != null && sylDur != null ? sylStart + sylDur : null,
          timed: sylStart != null,
        };
        if (syl.isBackground === true) {
          bgWords.push(wordObj);
        } else {
          words.push(wordObj);
        }
      }
    }

    var text = '';
    var beginMs = lineStart;

    if (words.length > 0) {
      var joined = '';
      var firstWordMs = null;
      for (var k = 0; k < words.length; k++) {
        joined += words[k].text;
        if (firstWordMs == null && words[k].beginMs != null && words[k].text.trim() !== '') {
          firstWordMs = words[k].beginMs;
        }
      }
      text = joined.replace(/[\r\n\t]+/g, ' ').replace(/[ ]+/g, ' ').trim();
      if (firstWordMs != null) {
        beginMs = firstWordMs;
      }
    } else if (bgWords.length === 0 && typeof entry.text === 'string') {
      text = entry.text.replace(/[\r\n\t]+/g, ' ').replace(/[ ]+/g, ' ').trim();
    }

    if (!text) continue;

    var tr = entry.transliteration;
    var reading = typeof tr === 'string' ? tr : tr && tr.text;
    lines.push({
      reading: typeof reading === 'string' ? reading.replace(/\s+/g, ' ').trim() : '',
      beginMs: beginMs,
      endMs: lineEnd,
      words: words,
      bgWords: bgWords,
      text: text,
    });
  }

  return { lines: lines, isStatic: isStatic };
}

// The word tag form Hilody reads; removing every match must give back `text`.
var WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function wordTag(ms) {
  return '<' + formatLrcTime(ms).slice(1, -1) + '>';
}

// `text` with word times inserted, or `text` unchanged when the words do not
// cover it or their times go backwards. Whitespace stays with the word before.
function writeWords(lineMs, text, words) {
  // A ready-made tag may be cut between two words: leave the line alone.
  if (text.search(WORD_TAG) >= 0) return text;
  var out = '';
  var pos = 0;
  var last = 0;
  var prevEnd = null;
  var timed = false;
  var backwards = false;
  function mark(ms) {
    if (ms < last) backwards = true;
    last = ms;
    return wordTag(ms);
  }
  for (var i = 0; i < words.length; i++) {
    var core = words[i].text.replace(/[\r\n\t]+/g, ' ').replace(/ +/g, ' ').trim();
    if (!core) continue;
    var at = text.indexOf(core, pos);
    if (at < 0 || text.slice(pos, at).trim()) return text;
    // An untimed word joins the one before; first in the line, it takes the line time.
    var head = '';
    var gap = text.slice(pos, at);
    if (words[i].timed) {
      if (prevEnd != null && words[i].beginMs - prevEnd >= 100) head = mark(prevEnd);
      gap += mark(words[i].beginMs);
      prevEnd = words[i].endMs;
      timed = true;
    } else if (!out) {
      gap += mark(lineMs);
    }
    out += head + gap + core;
    pos = at + core.length;
  }
  if (!timed || text.slice(pos).trim()) return text;
  if (prevEnd != null) out += mark(prevEnd);
  out += text.slice(pos);
  return !backwards && out.replace(WORD_TAG, '') === text ? out : text;
}

function formatLyricsPlus(payload) {
  var parsed = parseLyricsPlusLines(payload);
  var lines = parsed.lines;
  if (lines.length === 0) return null;

  var hasTimed = !parsed.isStatic;
  if (hasTimed) {
    hasTimed = false;
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].beginMs != null) {
        hasTimed = true;
        break;
      }
    }
  }

  var out = [];
  var readings = [];
  for (var j = 0; j < lines.length; j++) {
    var line = lines[j];
    if (hasTimed && line.beginMs == null) continue;
    var prefix = hasTimed ? formatLrcTime(line.beginMs) + ' ' : '';
    out.push(prefix + (hasTimed ? writeWords(line.beginMs, line.text, line.words) : line.text));
    if (line.reading) readings.push(prefix + line.reading);
  }

  if (!out.length) return null;
  var result = { data: out.join('\n'), type: hasTimed ? 'lrc' : 'txt' };
  // Sparse readings are safe only with timestamps.
  if (readings.length && (hasTimed || readings.length === out.length)) {
    result.romanized = { data: readings.join('\n') };
  }
  if (result.romanized && !fitsReading(result.romanized)) delete result.romanized;
  return result;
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
