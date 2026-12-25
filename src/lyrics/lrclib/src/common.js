// Common helpers for LRCLIB plugin.
var LRCLIB_API_BASE = 'https://lrclib.net/api';
var USER_AGENT = 'Hilody (https://github.com/hilody/hilody)';

function lrclibGet(path) {
  var url = LRCLIB_API_BASE + path;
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
    return { failure: Response.error('LRCLIB sent invalid JSON', { kind: 'invalidResponse' }) };
  }
}

function failure(res) {
  var message = 'LRCLIB HTTP ' + res.status;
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

// The word tag form Hilody reads; removing every match must give back the line.
var WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
var MAX_DATA_BYTES = 1024 * 1024;

// `syncedLyrics` (trimmed) with word times from `lyricsfile` on the lines both
// agree on; every other character stays as it was.
function withWordTimes(synced, lyricsfile) {
  // Most records have no word times: skip the parse, search runs this 20 times.
  if (typeof lyricsfile !== 'string' || lyricsfile.indexOf('words:') < 0) return synced;
  var timed = parseLyricsfile(lyricsfile);
  // Anyone can upload a record, and matching is quadratic.
  if (timed.length > 1000) return synced;
  var lines = synced.split('\n');
  var next = 0;
  for (var i = 0; i < lines.length; i++) {
    var m = /^(\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\][ \t]*)([^\r]*)(\r?)$/.exec(lines[i]);
    if (!m) continue;
    var text = m[5];
    // A second line time: leave the line alone (writeWords refuses a ready-made tag).
    if (!text || text.charAt(0) === '[') continue;
    var lineMs = Math.round((m[2] * 60 + Number(m[3]) + Number('0.' + (m[4] || 0))) * 1000);
    for (var k = next; k < timed.length; k++) {
      if (timed[k].text !== text || !(Math.abs(timed[k].startMs - lineMs) <= 100)) continue;
      lines[i] = m[1] + writeWords(lineMs, text, lineWords(timed[k], lineMs)) + m[6];
      next = k + 1;
      break;
    }
  }
  var out = lines.join('\n');
  return utf8Length(out) <= MAX_DATA_BYTES ? out : synced;
}

// Only the line has an end time, so it closes the last word.
function lineWords(line, lineMs) {
  return line.words.map(function (word, i) {
    return {
      text: word.text,
      beginMs: word.startMs == null ? null : Math.max(word.startMs, lineMs),
      endMs: i === line.words.length - 1 ? line.endMs : null,
    };
  });
}

// Reads only the `lines:` list of a Lyricsfile. Anything it does not understand
// is skipped or yields a text that cannot match, so that line keeps no times.
function parseLyricsfile(yaml) {
  // Not split(/\r?\n/): a regex split over 20 results is very slow in QuickJS.
  var rows = yaml.split('\n');
  var lines = [];
  var line = null;
  var word = null;
  var inLines = false;
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (row.charCodeAt(row.length - 1) === 13) row = row.slice(0, -1);
    if (!inLines) {
      inLines = row === 'lines:';
      continue;
    }
    if (row && row.charAt(0) !== ' ' && row.charAt(0) !== '-') break;
    var m = /^(- |  - |  |    )(text|start_ms|end_ms):(?: (.*))?$/.exec(row);
    if (!m) continue;
    var value = m[3] || '';
    if (m[1] === '- ' && m[2] === 'text') {
      line = { text: yamlString(value), startMs: null, endMs: null, words: [] };
      word = null;
      lines.push(line);
    } else if (m[1] === '- ') {
      // The line starts with another key: its values are not the previous line's.
      line = word = null;
    } else if (!line) {
      continue;
    } else if (m[1] === '  - ' && m[2] === 'text') {
      word = { text: yamlString(value) || '', startMs: null };
      line.words.push(word);
    } else if (/^\d+$/.test(value)) {
      if (m[1] === '    ' && word && m[2] === 'start_ms') word.startMs = Number(value);
      else if (m[1] === '  ' && m[2] === 'start_ms') line.startMs = Number(value);
      else if (m[1] === '  ' && m[2] === 'end_ms') line.endMs = Number(value);
    }
  }
  return lines.filter(function (l) { return l.startMs != null && l.words.length > 0; });
}

// A plain, 'single' or "double" quoted scalar; null when it cannot be read.
function yamlString(raw) {
  var s = raw.trim();
  var quote = s.charAt(0);
  if (quote !== "'" && quote !== '"') return s;
  if (s.length < 2 || s.charAt(s.length - 1) !== quote) return null;
  if (quote === "'") return s.slice(1, -1).replace(/''/g, "'");
  try {
    return JSON.parse(s);
  } catch (e) {
    return null;
  }
}

function wordTag(ms) {
  var cs = Math.round(ms / 10);
  var pad = function (n) { return n < 10 ? '0' + n : String(n); };
  return '<' + pad(Math.floor(cs / 6000)) + ':' + pad(Math.floor(cs / 100) % 60) + '.' + pad(cs % 100) + '>';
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
    var core = words[i].text.replace(/ +/g, ' ').trim();
    if (!core) continue;
    var at = text.indexOf(core, pos);
    if (at < 0 || text.slice(pos, at).trim()) return text;
    // An untimed word joins the one before; first in the line, it takes the line time.
    var gap = text.slice(pos, at);
    if (words[i].beginMs != null) {
      gap += mark(words[i].beginMs);
      prevEnd = words[i].endMs;
      timed = true;
    } else if (!out) {
      gap += mark(lineMs);
    }
    out += gap + core;
    pos = at + core.length;
  }
  if (!timed || text.slice(pos).trim()) return text;
  if (prevEnd != null) out += mark(prevEnd);
  out += text.slice(pos);
  return !backwards && out.replace(WORD_TAG, '') === text ? out : text;
}

function utf8Length(str) {
  // Plain ASCII: a byte each, and far faster than counting in QuickJS.
  if (!/[^\x00-\x7f]/.test(str)) return str.length;
  var bytes = 0;
  for (var i = 0; i < str.length; i++) {
    var c = str.charCodeAt(i);
    // A surrogate pair is 4 bytes: 2 per half.
    bytes += c < 128 ? 1 : c < 2048 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return bytes;
}
