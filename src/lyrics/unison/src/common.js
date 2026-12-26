// Common helpers and TTML/LRC parsing for Unison plugin.
var UNISON_API_BASE = 'https://unison.betterlyrics.org';
var USER_AGENT = 'Hilody (https://github.com/hilody/hilody)';

function unisonGet(path) {
  var url = UNISON_API_BASE + path;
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
    return { failure: Response.error('Unison sent invalid JSON', { kind: 'invalidResponse' }) };
  }

  if (body && body.success === false) {
    return { failure: Response.error('Unison reported an error', { kind: 'server' }) };
  }
  if (!body || !body.data) {
    return { failure: Response.error('Missing Unison data', { kind: 'invalidResponse' }) };
  }

  return { data: body.data };
}

function failure(res) {
  var message = 'Unison HTTP ' + res.status;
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

// Decode standard XML entities and numeric character references in a single pass.
function decodeXmlEntities(str) {
  if (!str || str.indexOf('&') === -1) return str || '';
  return str.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, function (match, ent) {
    if (ent === 'amp') return '&';
    if (ent === 'lt') return '<';
    if (ent === 'gt') return '>';
    if (ent === 'quot') return '"';
    if (ent === 'apos') return "'";
    if (ent === 'nbsp') return '\u00A0';
    if (ent.charAt(0) === '#') {
      var code = ent.charAt(1) === 'x' || ent.charAt(1) === 'X'
        ? parseInt(ent.slice(2), 16)
        : parseInt(ent.slice(1), 10);
      if (isNaN(code) || code < 0 || code > 0x10FFFF) return match;
      if (code <= 0xFFFF) return String.fromCharCode(code);
      code -= 0x10000;
      return String.fromCharCode(0xD800 + (code >> 10), 0xDC00 + (code & 0x3FF));
    }
    return match;
  });
}

// Parse TTML clock / offset timestamps:
// "00:01:02.345", "1:02.345", "62.345", "62.345s", "62345ms" -> integer ms or null.
function parseTtmlTime(raw) {
  if (typeof raw !== 'string') return null;
  var s = raw.trim();
  if (!s) return null;

  var msMatch = /^(\d+(?:\.\d+)?)ms$/i.exec(s);
  if (msMatch) {
    return Math.round(parseFloat(msMatch[1]));
  }
  var secMatch = /^(\d+(?:\.\d+)?)s$/i.exec(s);
  if (secMatch) {
    return Math.round(parseFloat(secMatch[1]) * 1000);
  }

  var parts = s.split(':');
  if (parts.length === 1) {
    var secOnly = parseFloat(parts[0]);
    return isNaN(secOnly) ? null : Math.round(secOnly * 1000);
  }
  if (parts.length === 2) {
    var m2 = parseInt(parts[0], 10);
    var s2 = parseFloat(parts[1]);
    if (isNaN(m2) || isNaN(s2)) return null;
    return Math.round((m2 * 60 + s2) * 1000);
  }
  if (parts.length === 3) {
    var h3 = parseInt(parts[0], 10);
    var m3 = parseInt(parts[1], 10);
    var s3 = parseFloat(parts[2]);
    if (isNaN(h3) || isNaN(m3) || isNaN(s3)) return null;
    return Math.round((h3 * 3600 + m3 * 60 + s3) * 1000);
  }
  return null;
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

function parseAttributes(attrText) {
  var attrs = {};
  if (!attrText) return attrs;
  var re = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  var m;
  while ((m = re.exec(attrText)) !== null) {
    var val = m[2] !== undefined ? m[2] : m[3];
    attrs[m[1]] = decodeXmlEntities(val);
  }
  return attrs;
}

// Extract body dur="..." in ms when present, the only real length Unison gives.
function extractTtmlDurationMs(ttml) {
  if (typeof ttml !== 'string') return null;
  var m = /<body\b([^>]*)>/i.exec(ttml);
  if (!m) return null;
  var attrs = parseAttributes(m[1]);
  var ms = parseTtmlTime(attrs.dur);
  if (ms != null && ms > 0 && ms < 86400000) return ms;
  return null;
}

// Parse TTML into structured lines with word-level timing:
// [{ beginMs, endMs, agent, words: [{ text, beginMs, endMs, trailingSpace }], bgWords: [...] }]
function parseTtmlLines(ttml) {
  if (typeof ttml !== 'string' || ttml.trim() === '') return [];

  // Strip XML comments before scanning.
  var cleaned = ttml.replace(/<!--[\s\S]*?-->/g, '');

  // Apple stores readings separately, indexed by the body's itunes:key.
  var byKey = Object.create(null);
  var head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(cleaned);
  var block = head && /<(?:itunes:)?transliterations\b[^>]*>([\s\S]*?)<\/(?:itunes:)?transliterations>/i.exec(head[1]);
  if (block) {
    var textRe = /<(?:itunes:)?text\b([^>]*)>([\s\S]*?)<\/(?:itunes:)?text>/gi;
    var item;
    while ((item = textRe.exec(block[1]))) {
      var key = parseAttributes(item[1])['for'];
      if (key && !byKey[key]) byKey[key] = buildLineText(parseParagraphTokens(item[2]).words);
    }
  }

  // Scope to <body>...</body> when present so <head> metadata is ignored.
  var bodyMatch = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(cleaned);
  var scope = bodyMatch ? bodyMatch[1] : cleaned;

  var lines = [];
  var pRe = /<p\b([^>]*?)(?:\/>|>([\s\S]*?)<\/p>)/gi;
  var pm;

  while ((pm = pRe.exec(scope)) !== null) {
    var pAttrs = parseAttributes(pm[1]);
    var inner = pm[2];
    if (inner == null) continue; // self-closing <p .../> (instrumental gap)

    var pBeginMs = parseTtmlTime(pAttrs.begin);
    var pEndMs = parseTtmlTime(pAttrs.end);
    var agent = pAttrs['ttm:agent'] || pAttrs.agent || null;

    var parsed = parseParagraphTokens(inner);
    var firstWordBegin = null;
    for (var i = 0; i < parsed.words.length; i++) {
      if (parsed.words[i].beginMs != null) {
        firstWordBegin = parsed.words[i].beginMs;
        break;
      }
    }

    var beginMs = firstWordBegin != null ? firstWordBegin : pBeginMs;
    var text = buildLineText(parsed.words);
    if (!text) continue;

    lines.push({
      beginMs: beginMs,
      endMs: pEndMs,
      agent: agent,
      reading: parsed.reading || byKey[pAttrs['itunes:key'] || pAttrs['xml:id']] || '',
      words: parsed.words,
      bgWords: parsed.bgWords,
      text: text,
    });
  }

  return lines;
}

function parseParagraphTokens(inner) {
  var words = [];
  var bgWords = [];
  var spanStack = [];
  var bgDepth = 0;
  var skipDepth = 0;
  var romanDepth = 0;
  var reading = '';

  // Tokenize XML tags and text nodes inside <p>.
  var tokenRe = /(<\/?[A-Za-z_][A-Za-z0-9_.:-]*(?:\s[^<>]*?)?\/?>)|([^<]+)/g;
  var tm;

  while ((tm = tokenRe.exec(inner)) !== null) {
    var tag = tm[1];
    var textNode = tm[2];

    if (tag) {
      var isClose = tag.charAt(1) === '/';
      var isSelfClose = tag.charAt(tag.length - 2) === '/';
      var nameMatch = /^<\/?([A-Za-z_][A-Za-z0-9_.:-]*)/.exec(tag);
      var tagName = nameMatch ? nameMatch[1].toLowerCase() : '';
      // Strip namespace prefix for local name checks.
      var localName = tagName.indexOf(':') !== -1 ? tagName.slice(tagName.indexOf(':') + 1) : tagName;

      if (localName === 'br') {
        if (bgDepth === 0 && skipDepth === 0 && words.length > 0) {
          words[words.length - 1].trailingSpace = true;
        }
        continue;
      }

      if (localName !== 'span') {
        continue;
      }

      if (!isClose) {
        var attrPart = tag.slice(nameMatch[0].length, isSelfClose ? tag.length - 2 : tag.length - 1);
        var attrs = parseAttributes(attrPart);
        var role = (attrs['ttm:role'] || attrs.role || '').toLowerCase();
        var isBg = role === 'x-bg';
        var isSkip = role === 'x-translation' || role === 'x-roman';

        if (!isSelfClose) {
          var beginMs = parseTtmlTime(attrs.begin);
          var endMs = parseTtmlTime(attrs.end);
          if (beginMs != null && spanStack.length > 0) {
            spanStack[spanStack.length - 1].hasChildTimed = true;
          }
          var frame = {
            isBg: isBg,
            isSkip: isSkip,
            roman: role === 'x-roman',
            timed: beginMs != null,
            hasChildTimed: false,
            beginMs: beginMs,
            endMs: endMs,
            text: '',
          };
          spanStack.push(frame);
          if (isBg) bgDepth++;
          if (isSkip) skipDepth++;
          if (frame.roman) romanDepth++;
        }
      } else {
        if (spanStack.length > 0) {
          var closed = spanStack.pop();
          if (closed.roman) romanDepth--;
          if (closed.isBg && bgDepth > 0) bgDepth--;
          if (closed.isSkip && skipDepth > 0) skipDepth--;

          if (closed.timed && !closed.hasChildTimed && !closed.isBg && !closed.isSkip) {
            var wordObj = {
              text: closed.text,
              beginMs: closed.beginMs,
              endMs: closed.endMs,
              trailingSpace: false,
            };
            if (bgDepth > 0) {
              bgWords.push(wordObj);
            } else if (skipDepth === 0) {
              words.push(wordObj);
            }
          }
        }
      }
    } else if (textNode != null) {
      if (romanDepth && !bgDepth && skipDepth === romanDepth) reading += decodeXmlEntities(textNode);
      if (skipDepth > 0) continue;

      var decoded = decodeXmlEntities(textNode).replace(/[\r\n\t]+/g, ' ');
      var activeTimed = null;
      for (var s = spanStack.length - 1; s >= 0; s--) {
        if (spanStack[s].timed) {
          if (!spanStack[s].hasChildTimed) {
            activeTimed = spanStack[s];
          }
          break;
        }
      }

      if (activeTimed) {
        activeTimed.text += decoded;
      } else if (bgDepth === 0) {
        if (/^\s+$/.test(decoded)) {
          if (words.length > 0) {
            words[words.length - 1].trailingSpace = true;
          }
        } else {
          var leadingSpace = /^\s/.test(decoded);
          var trailingSpace = /\s$/.test(decoded);
          var trimmed = decoded.trim();
          if (leadingSpace && words.length > 0) {
            words[words.length - 1].trailingSpace = true;
          }
          if (trimmed) {
            words.push({
              text: trimmed,
              beginMs: null,
              endMs: null,
              trailingSpace: trailingSpace,
            });
          }
        }
      }
    }
  }

  return { words: words, bgWords: bgWords, reading: reading.replace(/\s+/g, ' ').trim() };
}

function buildLineText(words) {
  if (!words || words.length === 0) return '';
  var out = '';
  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    if (!w || !w.text) continue;
    out += w.text;
    if (w.trailingSpace) {
      out += ' ';
    }
  }
  return out.replace(/[ ]+/g, ' ').trim();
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
    var core = words[i].text.replace(/ +/g, ' ').trim();
    if (!core) continue;
    var at = text.indexOf(core, pos);
    if (at < 0 || text.slice(pos, at).trim()) return text;
    // An untimed word joins the one before; first in the line, it takes the line time.
    var head = '';
    var gap = text.slice(pos, at);
    if (words[i].beginMs != null) {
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

function ttmlToLyrics(ttml) {
  var lines = parseTtmlLines(ttml);
  if (lines.length === 0) return null;

  var hasTimed = false;
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].beginMs != null) {
      hasTimed = true;
      break;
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

// Put the word tags of `rest` back into `text`, which is `rest` without them,
// whitespace runs collapsed and ends trimmed.
function keepWordTags(rest, text) {
  // split() with one capture group alternates text and tags.
  var parts = rest.split(/(<\d{1,3}:\d{2}(?:\.\d{1,3})?>)/);
  if (parts.length === 1) return text;
  var joined = '';
  var marks = [];
  for (var i = 0; i < parts.length; i++) {
    if (i % 2) {
      marks.push({ at: joined.length, tag: parts[i] });
      continue;
    }
    var chunk = parts[i].replace(/[ \t]+/g, ' ');
    if (!joined || joined.charAt(joined.length - 1) === ' ') chunk = chunk.replace(/^ /, '');
    joined += chunk;
  }
  // A tag before the line time leaves brackets in `rest`: no place is sure.
  if (joined.trim() !== text) return text;
  var lead = joined.length - joined.replace(/^\s+/, '').length;
  var out = '';
  var pos = 0;
  for (var j = 0; j < marks.length; j++) {
    var at = Math.max(pos, Math.min(marks[j].at - lead, text.length));
    out += text.slice(pos, at) + marks[j].tag;
    pos = at;
  }
  out += text.slice(pos);
  return out.replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, '') === text ? out : text;
}

// Clean LRC whitespace; word-level tags like <00:12.34> are kept.
function cleanLrc(raw) {
  if (typeof raw !== 'string') return '';
  var lines = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  var out = [];
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, '');
    // Collapse extra spaces left behind after stripping word tags.
    var m = /^((?:\[\d{1,3}:\d{2}(?:\.\d{1,3})?\])+)\s*(.*)$/.exec(line);
    if (m) {
      var text = m[2].replace(/[ \t]+/g, ' ').trim();
      if (text) {
        var rest = lines[i].replace(/^(?:\[\d{1,3}:\d{2}(?:\.\d{1,3})?\])+\s*/, '');
        out.push(m[1] + ' ' + keepWordTags(rest, text));
      }
    } else {
      var trimmed = line.trim();
      if (trimmed) {
        out.push(trimmed);
      }
    }
  }
  return out.join('\n').trim();
}

function formatUnisonLyrics(item) {
  if (!item || typeof item.lyrics !== 'string' || item.lyrics.trim() === '') {
    return null;
  }

  var raw = item.lyrics;
  var fmt = typeof item.format === 'string' ? item.format.toLowerCase().trim() : '';

  if (fmt === 'ttml' || (!fmt && /^\s*<tt\b/i.test(raw))) {
    return ttmlToLyrics(raw);
  }

  if (fmt === 'lrc') {
    var lrc = cleanLrc(raw);
    if (!lrc) return null;
    return { data: lrc, type: 'lrc' };
  }

  var plain = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!plain) return null;
  return { data: plain, type: 'txt' };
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
