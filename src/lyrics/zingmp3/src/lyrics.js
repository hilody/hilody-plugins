// lyrics.js: the lyrics of one ZingMP3 song.
//
// input.id is the identifier (encodeId) of a search result. Returns null (no lyrics) or
// {data, type: 'lrc'|'txt'}. Sources, best first: the .lrc file, the
// per-sentence timings, a plain text field. Synced lines that match a sentence
// get its word times.
load('common.js');

// Credit lines at the start or end of the file ("Bài hát: ...", "Ca sĩ: ..."):
// not lyrics. The colon is required and only a block at the start or end is
// cut, so a lyric line that begins with such a word in mid-song stays.
var CREDIT = /^(bài hát|ca sĩ|sáng tác|nhạc sĩ|tác giả|trình bày|thể hiện|lời|nhạc|beat|hòa âm|phối khí)\s*:/i;
var TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g;
var META_LINE = /^\[[a-z]+:.*\]$/i;

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  if (!/^[A-Za-z0-9]{1,32}$/.test(id)) {
    return invalidResponse('the id is not a ZingMP3 song id');
  }
  var got = zingGet('/lyric/get/lyric', { id: id });
  if (got.failure) return got.failure;
  var data = got.data;

  var failure = null;
  var file = data.file;
  if (typeof file === 'string' && file.indexOf(ZING_LRC_PREFIX) === 0) {
    var res = fetch(file);
    if (res.status === 200) {
      var raw = res.text('utf-8');
      var blocked = /(?:text\/html|application\/xhtml\+xml)/i.test(res.header && res.header('content-type')) ||
          /<(?:!doctype\s+html|html|head|title|body|script|iframe|form|div)\b/i.test(raw);
      if (blocked) failure = Response.error('Blocked by the lyrics service', { kind: 'server' });
      var text = blocked ? null : cleanLrc(raw);
      if (text !== null) {
        if (!/\[\d{1,3}:\d{1,2}/.test(text)) return Response.success({ data: text, type: 'txt' });
        return Response.success({ data: addWords(text, data.sentences), type: 'lrc' });
      }
    } else {
      // Even a 404: the record promised a file, so this is not "no lyrics".
      failure = Response.error('HTTP ' + res.status + ' for the lyric file', { kind: res.status === 429 ? 'rateLimited' : 'server' });
    }
  }

  var synced = sentencesToLrc(data.sentences);
  if (synced !== null) return Response.success({ data: addWords(synced, data.sentences), type: 'lrc' });
  if (typeof data.lyric === 'string' && data.lyric.trim() !== '') {
    return Response.success({ data: data.lyric, type: 'txt' });
  }
  // A failed file download is never "no lyrics": that would be cached.
  if (failure) return failure;
  if ((file != null && file !== '') ||
      (data.sentences != null && (!Array.isArray(data.sentences) || data.sentences.length)) ||
      (data.lyric != null && typeof data.lyric !== 'string') ||
      (!Array.isArray(data.sentences) && typeof data.lyric !== 'string')) {
    return invalidResponse('no usable lyric source');
  }
  return Response.success(null);
}

// The file text without BOM, CRLF and credit blocks; null when nothing real is
// left.
function cleanLrc(raw) {
  var text = stripCredits(raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n'));
  var real = false;
  var all = text.split('\n');
  for (var i = 0; i < all.length; i++) {
    var c = content(all[i]);
    if (c !== '' && !META_LINE.test(c)) { real = true; break; }
  }
  return real ? text : null;
}

function content(line) {
  return line.replace(TIME_TAG, '').trim().normalize('NFC');
}

// Drops the credit lines at the start (with metadata and blank lines among
// them) and at the end. Nothing to cut: the text is returned as it is.
function stripCredits(text) {
  var all = text.split('\n');
  var start = 0;
  for (var i = 0; i < all.length; i++) {
    var c = content(all[i]);
    if (CREDIT.test(c)) start = i + 1;
    else if (c !== '' && !META_LINE.test(c)) break;
  }
  var end = all.length;
  while (end > start) {
    var d = content(all[end - 1]);
    if (d === '' || CREDIT.test(d)) end--;
    else break;
  }
  if (start === 0 && end === all.length) return text;
  return all.slice(start, end).join('\n');
}

// `lrc` with word times in the lines that have a sentence of the same text
// starting within 100 ms of them. The file and the sentences are often timed
// apart, so anything else stays as it is. Sentences are taken in order, once
// each, so a repeated line cannot get the times of another repeat.
function addWords(lrc, sentences) {
  if (!Array.isArray(sentences)) return lrc;
  var lines = lrc.split('\n');
  var next = 0;
  for (var i = 0; i < lines.length; i++) {
    var m = /^(\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]\s*)(.*)$/.exec(lines[i]);
    if (!m || m[5].trim() === '') continue;
    var lineMs = Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(((m[4] || '') + '00').slice(0, 3));
    for (var j = next; j < sentences.length; j++) {
      var words = sentences[j] && sentences[j].words;
      if (!Array.isArray(words) || !words[0] || !(Math.abs(words[0].startTime - lineMs) <= 100)) continue;
      if (joinWords(words) !== m[5].trim()) continue;
      lines[i] = m[1] + writeWords(lineMs, m[5], words);
      next = j + 1;
      break;
    }
  }
  var out = lines.join('\n');
  return utf8Length(out) <= 1024 * 1024 ? out : lrc;
}

// `text` with word times inserted, or `text` unchanged when the words do not
// cover it or their times go backwards. Whitespace stays with the word before.
function writeWords(lineMs, text, words) {
  var out = '';
  var pos = 0;
  var last = 0;
  var prevEnd = null;
  var timed = false;
  var backwards = false;
  function mark(ms) {
    if (ms < last) backwards = true;
    last = ms;
    return '<' + stamp(ms).slice(1, -1) + '>';
  }
  for (var i = 0; i < words.length; i++) {
    var w = words[i];
    var core = w && typeof w.data === 'string' ? w.data.trim() : '';
    if (!core) continue;
    var at = text.indexOf(core, pos);
    if (at < 0 || text.slice(pos, at).trim()) return text;
    // An untimed word joins the one before; first in the line, it takes the line time.
    var head = '';
    var gap = text.slice(pos, at);
    if (w.startTime >= 0 && w.startTime % 1 === 0) {
      var start = Math.max(w.startTime, lineMs);
      if (prevEnd !== null && start - prevEnd >= 100) head = mark(prevEnd);
      gap += mark(start);
      // Many words end where they start: that is no known end.
      prevEnd = w.endTime > w.startTime && w.endTime % 1 === 0 ? Math.max(w.endTime, lineMs) : null;
      timed = true;
    } else if (!out) {
      gap += mark(lineMs);
    }
    out += head + gap + core;
    pos = at + core.length;
  }
  if (!timed || text.slice(pos).trim()) return text;
  if (prevEnd !== null) out += mark(prevEnd);
  out += text.slice(pos);
  return !backwards && out.replace(/<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g, '') === text ? out : text;
}

function utf8Length(s) {
  var bytes = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    // A surrogate pair is 4 bytes: 2 for each half.
    bytes += c < 128 ? 1 : c < 2048 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return bytes;
}

function joinWords(words) {
  var parts = [];
  for (var j = 0; j < words.length; j++) {
    if (words[j] && typeof words[j].data === 'string') parts.push(words[j].data);
  }
  return parts.join(' ').trim();
}

// One LRC line per sentence: the start of its first word, the words joined.
function sentencesToLrc(sentences) {
  if (!Array.isArray(sentences)) return null;
  var lines = [];
  for (var i = 0; i < sentences.length; i++) {
    var words = sentences[i] && sentences[i].words;
    if (!Array.isArray(words) || words.length === 0) continue;
    var start = words[0] && words[0].startTime;
    if (typeof start !== 'number' || start < 0 || start % 1 !== 0) continue;
    var line = joinWords(words);
    if (line === '') continue;
    lines.push(stamp(start) + line);
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

function stamp(ms) {
  var cs = Math.floor(ms / 10) % 100;
  var s = Math.floor(ms / 1000) % 60;
  var m = Math.floor(ms / 60000);
  function two(n) { return (n < 10 ? '0' : '') + n; }
  return '[' + two(m) + ':' + two(s) + '.' + two(cs) + ']';
}
