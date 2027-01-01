// Helpers shared by search.js and lyrics.js. A script reaches this file with
// load('common.js'): every file of src/ runs in one global scope.
//
// Kugou Music (酷狗音乐) desktop lyrics API client. Communicates with lyrics.kugou.com.
var KUGOU_SEARCH_URL = 'https://lyrics.kugou.com/search';
var KUGOU_DOWNLOAD_URL = 'https://lyrics.kugou.com/download';

var KUGOU_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
};

var PURE_MUSIC = /^(此歌曲为(?:没有填词的)?)?纯音乐[，,\s]*请(您)?欣赏[。.!！]?$/;
var TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g;
var META_LINE = /^\[[a-z0-9_#$]+:.*\]$/i;

var CREDIT_ROOTS = [
  '作词', '作詞', '作曲', '编曲', '編曲', '制作', '监制', '混音', '母带',
  '录音', '錄音', '和声', '和聲', '和音', '吉他', '贝斯', '貝斯', '鼓手',
  '弦乐', '弦樂', '键盘', '鍵盤', '钢琴', '鋼琴', '配唱', '出品', '发行',
  '發行', '企划', '企劃', '统筹', '統籌', '策划', '策劃', '演唱', '原唱', '翻唱'
];

var CREDIT = new RegExp(
  '^\\s*(?:(?:written|composed|arranged|arranger|produced|producer|lyrics?|mixed|mastered|recorded|vocals?|guitars?|bass|drums?)\\s*(?:by)?|(?:' +
  CREDIT_ROOTS.join('|') + ')[\u3400-\u9fff]{0,6}|词|曲)\\s*[:：]', 'i');

function validIdentifiers(id, key) {
  return /^\d{1,32}$/.test(id) && /^[A-Za-z0-9_-]+$/.test(key) && id.length + key.length < 256;
}

function invalidResponse(why) {
  return Response.error(why, { kind: 'invalidResponse' });
}

function htmlDecode(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#58;/g, ':')
    .replace(/&#32;/g, ' ')
    .replace(/&#40;/g, '(')
    .replace(/&#41;/g, ')')
    .replace(/&#(\d+);/g, function(match, dec) {
      return String.fromCharCode(dec);
    })
    .replace(/&amp;/g, '&');
}

function kugouGet(url, queries, timeout) {
  var options = { headers: KUGOU_HEADERS, queries: queries };
  if (timeout) options.timeout = timeout;
  var res = fetch(url, options);

  if (res.status === 429) {
    var retryAfter = 60;
    var h = res.header('retry-after');
    if (h) {
      var parsed = parseInt(h, 10);
      if (!isNaN(parsed) && parsed > 0) retryAfter = parsed;
    }
    return { failure: Response.error('rate limited by Kugou Music', { kind: 'rateLimited', retryAfterSec: retryAfter }) };
  }

  if (res.status !== 200) {
    return { failure: Response.error('HTTP ' + res.status + ' from Kugou Music', { kind: 'server' }) };
  }

  var data;
  try {
    data = res.json();
  } catch (e) {
    return { failure: invalidResponse('bad JSON response from Kugou Music') };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { failure: invalidResponse('missing response object') };
  }
  var status = data.status;
  if (status !== undefined && typeof status !== 'number') return { failure: invalidResponse('invalid status') };
  if (status !== undefined && status !== 200 && status !== 404) {
    return { failure: Response.error('Kugou status ' + status, { kind: status === 429 ? 'rateLimited' : 'server' }) };
  }
  return { data: data };
}

function base64ToBytes(b64) {
  b64 = b64.replace(/\s/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 === 1 ||
      (b64.indexOf('=') !== -1 && b64.length % 4 !== 0)) return [];
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var lookup = [];
  for (var c = 0; c < 256; c++) lookup[c] = 0;
  for (var i = 0; i < chars.length; i++) lookup[chars.charCodeAt(i)] = i;

  var len = b64.length;
  while (len > 0 && b64.charAt(len - 1) === '=') len--;

  var bytes = [];
  var u = 0, bits = 0;
  for (var j = 0; j < len; j++) {
    var code = b64.charCodeAt(j);
    if (code <= 32) continue;
    var val = lookup[code];
    u = (u << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((u >>> bits) & 0xff);
    }
  }
  return bytes;
}

// A broken byte sequence must not become plausible text or a cached miss.
function decodeUtf8(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length;) {
    var first = bytes[i++];
    if (first < 128) {
      out += String.fromCharCode(first);
      continue;
    }
    if (first < 0xc2 || first > 0xf4) return '';
    var count = first < 0xe0 ? 1 : first < 0xf0 ? 2 : 3;
    var cp = first & (0x3f >> count);
    for (var j = 0; j < count; j++) {
      var next = bytes[i++];
      if ((next & 0xc0) !== 0x80) return '';
      cp = (cp << 6) | (next & 63);
    }
    if ((count === 2 && cp < 0x800) || (count === 3 && cp < 0x10000) ||
        (cp >= 0xd800 && cp <= 0xdfff) || cp > 0x10ffff) return '';
    out += String.fromCodePoint(cp);
  }
  return out;
}

function base64ToString(b64) {
  if (!b64 || typeof b64 !== 'string') return '';
  return decodeUtf8(base64ToBytes(b64.trim()));
}

function content(line) {
  return line.replace(TIME_TAG, '').trim().normalize('NFC');
}

function realLines(text) {
  var out = [];
  var all = text.split(/\r?\n/);
  for (var i = 0; i < all.length; i++) {
    var c = content(all[i]);
    if (c !== '' && !META_LINE.test(c) && !CREDIT.test(c)) {
      out.push(c);
    }
  }
  return out;
}

function stripCredits(text) {
  var all = text.split(/\r?\n/);
  var start = 0;
  // Kugou often puts "title - artist (中文名)" above the credits: it goes with
  // them, but only when a credit follows, so a sung line with a dash stays.
  var header = false;
  for (var i = 0; i < all.length; i++) {
    var c = content(all[i]);
    if (c === '' || META_LINE.test(c)) continue;
    if (CREDIT.test(c)) start = i + 1;
    else if (!header && start === 0 && /\s-\s/.test(c)) header = true;
    else break;
  }
  var end = all.length;
  while (end > start) {
    var rawLine = all[end - 1].trim();
    var d = content(rawLine);
    if (rawLine === '' || CREDIT.test(d)) end--;
    else break;
  }
  if (start === 0 && end === all.length) return text;
  return all.slice(start, end).join('\n');
}

// Word times. Kugou's krc format: 'krc1' + (zlib stream XOR KRC_KEY).
var KRC_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];
var MAX_BYTES = 1048576;
var LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
var LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
var CLEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// Canonical Huffman table from code lengths.
function huffman(lengths) {
  var count = [], offset = [], symbol = [], i, left = 1;
  for (i = 0; i < 16; i++) count[i] = 0;
  for (i = 0; i < lengths.length; i++) count[lengths[i]]++;
  count[0] = 0;
  offset[1] = 0;
  for (i = 1; i < 16; i++) {
    left = left * 2 - count[i];
    if (left < 0) throw new Error('inflate: bad code');
    offset[i + 1] = offset[i] + count[i];
  }
  for (i = 0; i < lengths.length; i++) {
    if (lengths[i]) symbol[offset[lengths[i]]++] = i;
  }
  return { count: count, symbol: symbol };
}

// Decompresses a zlib stream (RFC 1950/1951) of at most MAX_BYTES. Throws on
// anything malformed: the bytes come from the network.
function inflate(data) {
  if (data.length < 6 || (data[0] & 0x0f) !== 8 || (data[0] * 256 + data[1]) % 31 !== 0 || (data[1] & 0x20)) {
    throw new Error('inflate: not zlib');
  }
  var pos = 2, buf = 0, have = 0, out = [];

  function bits(n) {
    while (have < n) {
      if (pos >= data.length) throw new Error('inflate: truncated');
      buf |= data[pos++] << have;
      have += 8;
    }
    var v = buf & ((1 << n) - 1);
    buf >>>= n;
    have -= n;
    return v;
  }

  function decode(table) {
    var code = 0, first = 0, index = 0;
    for (var len = 1; len < 16; len++) {
      code |= bits(1);
      var n = table.count[len];
      if (code - first < n) return table.symbol[index + code - first];
      index += n;
      first = (first + n) << 1;
      code <<= 1;
    }
    throw new Error('inflate: bad symbol');
  }

  function push(b) {
    if (out.length >= MAX_BYTES) throw new Error('inflate: too large');
    out.push(b);
  }

  var last = 0;
  var blocks = 0;
  while (!last) {
    // A real file has a handful; a crafted one of empty blocks costs seconds.
    if (++blocks > 64) throw new Error('inflate: too many blocks');
    last = bits(1);
    var type = bits(2);
    var i;
    if (type === 0) {
      buf = 0;
      have = 0;
      var size = bits(16);
      if ((size ^ bits(16)) !== 0xffff) throw new Error('inflate: bad stored block');
      for (i = 0; i < size; i++) push(bits(8));
      continue;
    }
    if (type === 3) throw new Error('inflate: bad block type');

    var lengths = [], lit, dist;
    if (type === 1) {
      for (i = 0; i < 288; i++) lengths[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
      lit = huffman(lengths);
      lengths = [];
      for (i = 0; i < 30; i++) lengths[i] = 5;
      dist = huffman(lengths);
    } else {
      var nlit = bits(5) + 257, ndist = bits(5) + 1, nclen = bits(4) + 4;
      if (nlit > 286 || ndist > 30) throw new Error('inflate: bad counts');
      for (i = 0; i < 19; i++) lengths[i] = 0;
      for (i = 0; i < nclen; i++) lengths[CLEN_ORDER[i]] = bits(3);
      var clen = huffman(lengths);
      lengths = [];
      while (lengths.length < nlit + ndist) {
        var s = decode(clen);
        if (s < 16) {
          lengths.push(s);
          continue;
        }
        if (s === 16 && !lengths.length) throw new Error('inflate: bad repeat');
        var value = s === 16 ? lengths[lengths.length - 1] : 0;
        var times = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
        if (lengths.length + times > nlit + ndist) throw new Error('inflate: bad repeat');
        while (times--) lengths.push(value);
      }
      lit = huffman(lengths.slice(0, nlit));
      dist = huffman(lengths.slice(nlit));
    }

    for (;;) {
      var sym = decode(lit);
      if (sym === 256) break;
      if (sym < 256) {
        push(sym);
        continue;
      }
      sym -= 257;
      if (sym >= 29) throw new Error('inflate: bad length');
      var length = LEN_BASE[sym] + bits(LEN_EXTRA[sym]);
      var d = decode(dist);
      var back = DIST_BASE[d] + bits(DIST_EXTRA[d]);
      if (back > out.length) throw new Error('inflate: bad distance');
      for (i = 0; i < length; i++) push(out[out.length - back]);
    }
  }

  var a = 1, b = 0;
  for (var k = 0; k < out.length; k++) {
    a = (a + out[k]) % 65521;
    b = (b + a) % 65521;
  }
  buf = 0;
  have = 0;
  if (bits(8) !== b >> 8 || bits(8) !== (b & 0xff) || bits(8) !== a >> 8 || bits(8) !== (a & 0xff)) {
    throw new Error('inflate: bad checksum');
  }
  return out;
}

function decodeKrc(b64) {
  var bytes = base64ToBytes(b64.trim());
  if (bytes.length < 4 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'krc1') {
    throw new Error('not a krc file');
  }
  var plain = [];
  for (var i = 4; i < bytes.length; i++) plain.push(bytes[i] ^ KRC_KEY[(i - 4) % 16]);
  return decodeUtf8(inflate(plain));
}

var WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function wordTag(ms) {
  var cs = Math.round(ms / 10);
  var min = Math.floor(cs / 6000);
  var sec = Math.floor(cs / 100) % 60;
  var frac = cs % 100;
  return '<' + (min < 10 ? '0' : '') + min + ':' + (sec < 10 ? '0' : '') + sec + '.' + (frac < 10 ? '0' : '') + frac + '>';
}

// `text` with word times inserted, or `text` unchanged when the words do not
// cover it or their times go backwards. Whitespace stays with the word before.
function writeWords(lineMs, text, words) {
  // A tag already in the text could be cut in two by ours and show on screen.
  if (text.search(WORD_TAG) >= 0) return text;
  var out = '';
  var pos = 0;
  var last = lineMs;
  var prevEnd = null;
  var backwards = false;
  function mark(ms) {
    if (Math.round(ms / 10) < Math.round(last / 10)) backwards = true;
    last = ms;
    return wordTag(ms);
  }
  for (var i = 0; i < words.length; i++) {
    var core = words[i].text.trim();
    if (!core) continue;
    var at = text.indexOf(core, pos);
    if (at < 0 || text.slice(pos, at).trim()) return text;
    var head = prevEnd != null && words[i].beginMs - prevEnd >= 100 ? mark(prevEnd) : '';
    out += head + text.slice(pos, at) + mark(words[i].beginMs) + core;
    prevEnd = words[i].endMs;
    pos = at + core.length;
  }
  if (prevEnd == null || text.slice(pos).trim()) return text;
  out += mark(prevEnd) + text.slice(pos);
  return !backwards && out.replace(WORD_TAG, '') === text ? out : text;
}

function lrcOffset(text) {
  var m = /^\[offset:\s*([+-]?\d+)\s*\]/m.exec(text);
  return m ? parseInt(m[1], 10) : 0;
}

function utf8Length(text) {
  var n = 0;
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    // A surrogate pair is 4 bytes, 2 per half.
    n += c < 0x80 ? 1 : c < 0x800 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return n;
}

// The lrc `text` (its [offset:] was `offset`, maybe stripped since) with the
// word times of the krc text `krc`. Only a line whose
// time (within 10 ms: lrc drops the milliseconds) and words both match is
// changed; removing the word tags always gives `text` back.
function addWordTimes(text, krc, offset) {
  krc = krc.replace(/^\ufeff/, '');
  if (offset !== lrcOffset(krc)) return text;

  var byStart = {};
  var rows = krc.split(/\r?\n/);
  for (var i = 0; i < rows.length; i++) {
    var row = /^\[(\d{1,8}),\d{1,8}\](.*)$/.exec(rows[i]);
    if (!row) continue;
    var start = parseInt(row[1], 10);
    // split() with capture groups: before, offset, duration, word, offset, ...
    var parts = row[2].split(/<(\d{1,8}),(\d{1,8}),-?\d+>/);
    if (parts[0] !== '') continue;
    var words = [], joined = '';
    for (var j = 1; j < parts.length; j += 3) {
      var begin = start + parseInt(parts[j], 10);
      var word = htmlDecode(parts[j + 2]);
      words.push({ text: word, beginMs: begin, endMs: begin + parseInt(parts[j + 1], 10) });
      joined += word;
    }
    (byStart[start] || (byStart[start] = [])).push({ text: joined.trim(), words: words });
  }

  var lines = text.split('\n');
  for (var k = 0; k < lines.length; k++) {
    var m = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\](.*)$/.exec(lines[k]);
    if (!m || !m[4].trim()) continue;
    var ms = parseInt(m[1], 10) * 60000 + parseInt(m[2], 10) * 1000 +
      (m[3] ? parseInt((m[3] + '00').slice(0, 3), 10) : 0);
    var found = null;
    for (var t = ms - 10; t <= ms + 10 && !found; t++) {
      var list = byStart[t] || [];
      for (var c = 0; c < list.length && !found; c++) {
        if (list[c].text === m[4].trim()) found = list[c];
      }
    }
    if (found) {
      lines[k] = lines[k].slice(0, lines[k].length - m[4].length) + writeWords(ms, m[4], found.words);
    }
  }

  var out = lines.join('\n');
  return utf8Length(out) <= MAX_BYTES ? out : text;
}
