// Common helpers for Lyrics.ovh plugin.
var LYRICSOVH_API_BASE = 'https://api.lyrics.ovh';
var USER_AGENT = 'Hilody (https://github.com/hilody/hilody)';
var MAX_ID_LENGTH = 256;
var MAX_DURATION_MS = 86400000;
var ID_PREFIX = 'v1|';

function lyricsOvhGet(path) {
  var url = LYRICSOVH_API_BASE + path;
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

  try {
    return { data: res.json() };
  } catch (e) {
    return { failure: Response.error('Lyrics.ovh sent invalid JSON', { kind: 'invalidResponse' }) };
  }
}

function failure(res) {
  var message = 'Lyrics.ovh HTTP ' + res.status;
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

function stripUnpairedSurrogates(str) {
  var out = '';
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (code >= 0xD800 && code <= 0xDBFF) {
      if (i + 1 < str.length) {
        var next = str.charCodeAt(i + 1);
        if (next >= 0xDC00 && next <= 0xDFFF) {
          out += str.charAt(i) + str.charAt(i + 1);
          i++;
        }
      }
    } else if (code >= 0xDC00 && code <= 0xDFFF) {
      // Skip unpaired low surrogate.
    } else {
      out += str.charAt(i);
    }
  }
  return out;
}

function sanitizeText(value) {
  if (typeof value !== 'string') return '';
  var cleaned = stripUnpairedSurrogates(value)
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

function encodeIdPart(str) {
  return str.replace(/[%|:\/\u0000-\u001F\u007F]/g, function (ch) {
    var hex = ch.charCodeAt(0).toString(16).toUpperCase();
    return '%' + (hex.length < 2 ? '0' + hex : hex);
  });
}

function decodeIdPart(str) {
  return str.replace(/%([0-9A-Fa-f]{2})/g, function (_, hex) {
    return String.fromCharCode(parseInt(hex, 16));
  });
}

// Encodes (artist, title) into a compact, non-URL-shaped ID <= 256 chars.
// Format: "v1|<escapedArtist>|<escapedTitle>"
function encodeTrackId(artist, title) {
  var a = sanitizeText(artist);
  var t = sanitizeText(title);
  if (!a || !t) return null;

  var id = ID_PREFIX + encodeIdPart(a) + '|' + encodeIdPart(t);
  if (id.length > MAX_ID_LENGTH) return null;
  return id;
}

function decodeTrackId(id) {
  if (typeof id !== 'string') return null;
  if (id.indexOf(ID_PREFIX) !== 0) return null;

  var parts = id.split('|');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;

  var artist = sanitizeText(decodeIdPart(parts[1]));
  var title = sanitizeText(decodeIdPart(parts[2]));
  if (!artist || !title) return null;

  return { artist: artist, title: title };
}

function normalizeDurationMs(ms) {
  if (typeof ms !== 'number' || !isFinite(ms)) return null;
  var rounded = Math.round(ms);
  if (rounded > 0 && rounded < MAX_DURATION_MS) {
    return rounded;
  }
  return null;
}

function cleanLyrics(raw) {
  if (typeof raw !== 'string') return '';

  // Strip BOM and normalize CRLF / CR line endings to LF.
  var text = raw.replace(/^\uFEFF+/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // Trim leading whitespace/blank lines before checking for boilerplate header.
  text = text.replace(/^[\t \n]+/, '');

  // Lyrics.ovh sometimes prepends a French paroles.net header on the first line:
  // "Paroles de la chanson <title> par <artist>"
  text = text.replace(/^Paroles de la chanson\s+[^\n]+\s+par\s+[^\n]+(?:\n+|$)/i, '');

  // Trim trailing horizontal spaces per line and collapse excessive blank lines.
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  return text;
}
