// Helpers shared by search.js and lyrics.js. A script reaches this file with
// load('common.js'): every file of src/ runs in one global scope.
//
// Musixmatch mobile API client. Communicates with apic-appmobile.musixmatch.com.
var MXM_BASE = 'https://apic-appmobile.musixmatch.com/ws/1.1';
var APP_ID = 'mac-ios-v2.0';
var DEFAULT_TOKEN = '2611011a1e0567dc2176bd02f29b8478f355635abae4e511899e24';

var MXM_HEADERS = {
  'Host': 'apic-appmobile.musixmatch.com',
  'X-Cookie': 'x-mxm-token-guid=',
  'x-mxm-app-version': '10.1.1',
  'X-User-Agent': 'Musixmatch/2025120901 CFNetwork/3860.300.31 Darwin/25.2.0',
  'Accept-Language': 'en-US,en;q=0.9',
  'Accept': 'application/json'
};

var TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/g;
var META_LINE = /^\[[a-z]+:.*\]$/i;
var DISCLAIMER = /^\s*(\*{7,}|<!--|\[?\d{10,}\]?|\(?\d{10,}\)?)/;
var CREDIT = /^(lyrics\s*by|written\s*by|paroles\s*par|letras\s*de|lời(?:\s+bài\s+hát)?|ca\s*sĩ|nhạc\s*sĩ|sáng\s*tác|tác\s*giả|beat|karaoke|sync(?:ed)?\s*by)\s*[:：]/i;

function invalidResponse(why) {
  return Response.error(why, { kind: 'invalidResponse' });
}

function cfg(key) {
  var v = localConfig.getItem(key);
  if (typeof v !== 'string' || v.trim() === '') return null;
  return v.trim();
}

// Set when token.get failed: the rest of this run uses the shared token.
var sharedOnly = false;

function getToken(forceRefresh) {
  var userCfg = cfg('userToken');
  if (userCfg) return userCfg;

  if (!forceRefresh) {
    var cached = localStorage.getItem('mxm_token');
    if (cached && typeof cached === 'string' && cached.trim() !== '') {
      return cached.trim();
    }
    if (sharedOnly) return DEFAULT_TOKEN;
  }

  var res;
  try {
    res = fetch(MXM_BASE + '/token.get', {
      headers: MXM_HEADERS,
      queries: { app_id: APP_ID }
    });
  } catch (e) {
    res = null;
  }

  if (res && res.status === 200) {
    try {
      var json = res.json();
      var code = json && json.message && json.message.header && json.message.header.status_code;
      var token = json && json.message && json.message.body && json.message.body.user_token;
      if (code === 200 && typeof token === 'string' && token !== '' && !/^0+$/.test(token)) {
        localStorage.setItem('mxm_token', token);
        return token;
      }
    } catch (e) {}
  }

  // Not saved: the next run asks for its own token again.
  sharedOnly = true;
  return DEFAULT_TOKEN;
}

function userTokenRefused() {
  return Response.error('Musixmatch refused your user token', { kind: 'auth' });
}

function mxmGet(endpoint, params, isRetry, timeout) {
  var token = getToken(false);
  var queries = {
    app_id: APP_ID,
    usertoken: token
  };
  if (params) {
    for (var k in params) {
      if (Object.prototype.hasOwnProperty.call(params, k) && params[k] !== null && params[k] !== undefined) {
        queries[k] = params[k];
      }
    }
  }

  var options = { headers: MXM_HEADERS, queries: queries };
  if (timeout) options.timeout = timeout;
  var res = fetch(MXM_BASE + endpoint, options);

  if (res.status === 429) {
    var retryAfter = 60;
    var h = res.header('retry-after');
    if (h) {
      var parsed = parseInt(h, 10);
      if (!isNaN(parsed) && parsed > 0) retryAfter = parsed;
    }
    return { failure: Response.error('rate limited by Musixmatch', { kind: 'rateLimited', retryAfterSec: retryAfter }) };
  }

  if ((res.status === 401 || res.status === 402) && cfg('userToken')) {
    return { failure: userTokenRefused() };
  }

  if (res.status !== 200) {
    return { failure: Response.error('HTTP ' + res.status + ' from Musixmatch', { kind: 'server' }) };
  }

  var body;
  try {
    body = res.json();
  } catch (e) {
    return { malformed: true, failure: invalidResponse('bad JSON response from Musixmatch') };
  }

  var header = body && body.message && body.message.header;
  if (!header || typeof header.status_code !== 'number') {
    return { malformed: true, failure: invalidResponse('missing message header') };
  }

  var statusCode = header.status_code;
  if ((statusCode === 401 || statusCode === 402) && !isRetry) {
    if (!cfg('userToken')) {
      localStorage.removeItem('mxm_token');
      getToken(true);
      return mxmGet(endpoint, params, true);
    }
  }

  if ((statusCode === 401 || statusCode === 402) && cfg('userToken')) {
    return { failure: userTokenRefused() };
  }

  if (statusCode === 429) {
    return { failure: Response.error('rate limited by Musixmatch', { kind: 'rateLimited', retryAfterSec: 60 }) };
  }

  if (statusCode === 404) {
    return { notFound: true, header: header };
  }

  if (statusCode !== 200) {
    var hint = header.hint || 'status ' + statusCode;
    return { failure: Response.error('Musixmatch API error: ' + hint, { kind: 'server' }) };
  }

  return {
    header: header,
    body: (body.message && body.message.body) || {}
  };
}

function content(line) {
  return line.replace(TIME_TAG, '').trim().normalize('NFC');
}

function stripCredits(text) {
  var all = text.split('\n');
  var start = 0;
  for (var i = 0; i < all.length; i++) {
    var c = content(all[i]);
    if (CREDIT.test(c) || DISCLAIMER.test(c)) start = i + 1;
    else if (c !== '' && !META_LINE.test(c)) break;
  }
  var end = all.length;
  while (end > start) {
    var rawLine = all[end - 1].trim();
    var d = content(rawLine);
    if (rawLine === '' || CREDIT.test(d) || DISCLAIMER.test(d)) end--;
    else break;
  }
  if (start === 0 && end === all.length) return text;
  return all.slice(start, end).join('\n');
}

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


// Ids whose search result said has_richsync (the subtitle answer does not say).
var RICHSYNC_IDS_KEY = 'mxm_richsync';

function richsyncIds() {
  try {
    var list = JSON.parse(localStorage.getItem(RICHSYNC_IDS_KEY));
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

function rememberRichsync(ids) {
  if (!ids.length) return;
  try {
    var list = richsyncIds().filter(function (id) { return ids.indexOf(id) < 0; });
    localStorage.setItem(RICHSYNC_IDS_KEY, JSON.stringify(list.concat(ids).slice(-500)));
  } catch (e) {}
}

// The word tag form Hilody reads; removing every match must give back `text`.
var WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function wordTag(ms) {
  var cs = Math.round(ms / 10);
  return '<' + pad2(Math.floor(cs / 6000)) + ':' + pad2(Math.floor(cs / 100) % 60) + '.' + pad2(cs % 100) + '>';
}

// One richsync line {ts, te, l: [{c, o}]} (seconds) as words; a token ends where
// the next one (usually a space) starts. null when a time is missing.
function richWords(lineMs, line) {
  var words = [];
  for (var i = 0; i < line.l.length; i++) {
    var token = line.l[i];
    var text = token.c.trim();
    if (!text) continue;
    var next = line.l[i + 1];
    // Unary plus: a number sent as a string must add, not concatenate.
    var begin = Math.round((+line.ts + +token.o) * 1000);
    var end = Math.round((next ? +line.ts + +next.o : +line.te) * 1000);
    if (!isFinite(begin)) return null;
    words.push({
      text: text,
      beginMs: Math.max(lineMs, begin),
      // An end before the word's start is bad data: no closing time.
      endMs: end >= begin ? Math.max(lineMs, end) : null
    });
  }
  return words;
}

// `text` with word times inserted, or `text` unchanged when the words do not
// cover it or their times go backwards. Whitespace stays with the word before.
function writeWords(text, words) {
  // A ready-made tag may be cut between two words: leave the line alone.
  if (text.search(WORD_TAG) >= 0) return text;
  var out = '';
  var pos = 0;
  var last = 0;
  var prevEnd = null;
  var backwards = false;
  function mark(ms) {
    if (ms < last) backwards = true;
    last = ms;
    return wordTag(ms);
  }
  for (var i = 0; i < words.length; i++) {
    var at = text.indexOf(words[i].text, pos);
    if (at < 0 || text.slice(pos, at).trim()) return text;
    var head = prevEnd != null && words[i].beginMs - prevEnd >= 100 ? mark(prevEnd) : '';
    out += head + text.slice(pos, at) + mark(words[i].beginMs) + words[i].text;
    prevEnd = words[i].endMs;
    pos = at + words[i].text.length;
  }
  if (!out || text.slice(pos).trim()) return text;
  if (prevEnd != null) out += mark(prevEnd);
  out += text.slice(pos);
  return !backwards && out.replace(WORD_TAG, '') === text ? out : text;
}

function utf8Length(text) {
  var bytes = 0;
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    // A surrogate pair is 4 bytes: 2 for each half.
    bytes += c < 128 ? 1 : c < 2048 || (c >= 0xd800 && c <= 0xdfff) ? 2 : 3;
  }
  return bytes;
}

// `lrc` with word times on the lines that richsync has with the same text at the
// same time (within 100 ms); `lrc` itself on any failure.
function addWordTimes(id, lrc) {
  try {
    // isRetry = true: a refusal here must not reset the token.
    // A short timeout: running out of the whole run would lose the lyrics in hand.
    var got = mxmGet('/track.richsync.get', { commontrack_id: id }, true, 5000);
    if (!got.body || !got.body.richsync) return lrc;
    var rich = JSON.parse(got.body.richsync.richsync_body);
    var out = lrc.split('\n').map(function (row) {
      var m = /^(\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\] ?)(.*)$/.exec(row);
      if (!m || !m[5].trim()) return row;
      var lineMs = Number(m[2]) * 60000 + Number(m[3]) * 1000 + Number(((m[4] || '') + '00').slice(0, 3));
      for (var i = 0; i < rich.length; i++) {
        var line = rich[i];
        if (line.x.trim() !== m[5].trim() || !(Math.abs(Math.round(line.ts * 1000) - lineMs) <= 100)) continue;
        var words = richWords(lineMs, line);
        return words ? m[1] + writeWords(m[5], words) : row;
      }
      return row;
    }).join('\n');
    return utf8Length(out) <= 1024 * 1024 ? out : lrc;
  } catch (e) {
    return lrc;
  }
}
