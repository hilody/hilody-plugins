// lyrics.js: the lyrics of one NetEase song.
//
// input.id is the identifier string of a search result. Returns
//   null                        the song has no lyrics
//   {instrumental: true}        the song has no words
//   {data, type: 'lrc'|'txt'}   synced or plain text
// Word times come from the `yrc` of the v1 endpoint, asked only after synced
// lyrics are in hand; line times, text and the reading stay those of `lrc`.
// tlyric (translation) is ignored on purpose.
load('common.js');

// What NetEase puts in `lrc.lyric` when it has nothing: "no lyrics yet".
var PLACEHOLDER = '暂无歌词';
// Credit lines NetEase puts at the start or end ("作曲 : name", "录音师 : name"):
// not lyrics. A credit is a role root plus up to 6 more CJK chars (so 录音师,
// 混音工程师, 混音录音室 match) and a colon; the colon is required, so a lyric
// such as 曲终人散 stays. The single-char roles 词 and 曲 take no suffix, or
// 词不达意: would match. No Latin roles (OP, SP, ...): they collide with
// English lyrics. The block rule in stripCredits keeps a mid-song match.
var CREDIT_ROOTS = [
  '作词', '作詞', '作曲', '编曲', '編曲', '制作', '监制', '混音', '母带',
  '录音', '錄音', '和声', '和聲', '和音', '吉他', '贝斯', '貝斯', '鼓手',
  '弦乐', '弦樂', '键盘', '鍵盤', '钢琴', '鋼琴', '配唱', '出品', '发行',
  '發行', '企划', '企劃', '统筹', '統籌', '策划', '策劃', '演唱', '原唱', '翻唱'
];
var CREDIT = new RegExp(
  '^\\s*(?:(?:' + CREDIT_ROOTS.join('|') + ')[\u3400-\u9fff]{0,6}|词|曲)\\s*[:：]');
// "Pure music, please enjoy": the text of an instrumental without the flag.
var PURE_MUSIC = /^(此歌曲为没有填词的)?纯音乐[，,]\s*请(您)?欣赏[。.!！]?$/;
// Time tags [mm:ss], [mm:ss.xx], [mm:ss:xx] and metadata lines [ti:..], [ar:..].
// NetEase also writes a "-1" style suffix after the time ("[00:00.00-1]");
// group 1 is the plain time the app's LRC parser reads.
var TIME_TAG = /\[(\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?)(?:-\d+)?\]/g;
var META_LINE = /^\[[a-z]+:.*\]$/i;

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  // An id that is not digits cannot come from search.js: a bug, so an error.
  if (!/^\d{1,20}$/.test(id)) {
    return invalidResponse('the id is not a NetEase song id');
  }
  var got = neteaseGet('/api/song/lyric', { id: id, rv: -1, lv: -1, tv: -1, kv: -1 });
  if (got.failure) return got.failure;

  var json = got.json;
  if (json.pureMusic === true || json.nolyric === true) {
    return Response.success({ instrumental: true });
  }
  // A known "no lyrics" flag explains a missing lrc; without one, a missing
  // lrc means the format changed.
  var noLyricsFlag = json.uncollected === true || json.needDesc === true;

  var lrc = json.lrc;
  if (lrc != null && (typeof lrc !== 'object' || Array.isArray(lrc))) {
    return invalidResponse('lrc is not an object');
  }
  var text = lrc == null ? null : lrc.lyric;
  if (text != null && typeof text !== 'string') {
    return invalidResponse('lrc.lyric is not a string');
  }
  if (text == null) {
    return noLyricsFlag ? Response.success(null) : invalidResponse('the answer has no lrc.lyric');
  }

  // Real lyrics win even when `uncollected` is set; only what is left after
  // removing stamps and credits decides.
  var lines = realLines(text);
  if (lines.length === 0) {
    // The service also sends credits alone for uncollected lyrics.
    if (noLyricsFlag || !text.trim() || text.split(/\r?\n/).some(function (line) {
      return CREDIT.test(line.replace(TIME_TAG, '').trim());
    })) return Response.success(null);
    return invalidResponse('no readable lines in lrc.lyric');
  }
  if (lines.length === 1 && lines[0] === PLACEHOLDER) return Response.success(null);
  if (lines.length === 1 && PURE_MUSIC.test(lines[0])) {
    return Response.success({ instrumental: true });
  }
  // The text is returned without the credit lines at its start and end. Synced
  // when a [mm:ss stamp is present, plain text otherwise.
  // NetEase's odd stamps are rewritten to the plain form the app reads.
  text = stripCredits(text);
  var synced = /\[\d{1,3}:\d{1,2}/.test(text);
  if (synced) text = text.replace(TIME_TAG, '[$1]');
  var result = { data: text, type: synced ? 'lrc' : 'txt' };
  var roma = json.romalrc && json.romalrc.lyric;
  // NetEase also supplies non-standard Korean and Cantonese readings.
  if (typeof roma === 'string' && /[ぁ-ゖァ-ヺｦ-ﾝ]/.test(lines.join(''))) {
    roma = stripCredits(roma).replace(TIME_TAG, '[$1]').trim();
    var timed = synced && /\[\d{1,3}:\d{1,2}/.test(roma);
    if (realLines(roma).length && (timed || realLines(roma).length === lines.length)) {
      result.romanized = { language: 'ja-Latn', data: roma };
    }
  }
  if (result.romanized && !fits(result.romanized, 512 * 1024)) delete result.romanized;
  if (synced) {
    // Word times are an extra, and only the v1 endpoint has them: any failure
    // there, or a hang (short timeout), leaves the answer above as it is.
    try {
      var v1 = neteaseGet('/api/song/lyric/v1',
        { id: id, cp: false, lv: 0, tv: 0, rv: 0, kv: 0, yv: 0, ytv: 0, yrv: 0 }, 5000);
      var yrc = v1.json && v1.json.yrc && v1.json.yrc.lyric;
      if (typeof yrc === 'string') {
        var tagged = addWordTimes(text, parseYrc(yrc));
        if (fits(tagged, 1024 * 1024)) result.data = tagged;
      }
    } catch (e) {}
  }
  return Response.success(result);
}

// yrc lines "[start,dur](start,dur,0)word(...)...", all in absolute ms. Other
// lines (the JSON credit lines) are skipped.
function parseYrc(yrc) {
  var out = [];
  var all = yrc.split(/\r?\n/);
  for (var i = 0; i < all.length; i++) {
    var head = /^\[(\d+),\d+\](?=\(\d+,\d+,\d+\))/.exec(all[i]);
    if (!head) continue;
    // split() with two capture groups gives: '', start, dur, word, start, ...
    var parts = all[i].slice(head[0].length).split(/\((\d+),(\d+),\d+\)/);
    var words = [];
    var text = '';
    for (var j = 1; j + 2 < parts.length; j += 3) {
      words.push({ beginMs: +parts[j], endMs: +parts[j] + +parts[j + 1], text: parts[j + 2] });
      text += parts[j + 2];
    }
    out.push({ ms: +head[1], text: text.trim(), words: words });
  }
  return out;
}

// Each LRC line takes the nearest unused yrc line, in order, with the same text
// and within 600 ms. A yrc line nearer to the next line of that text is left to
// it, so a repeated line never gets the times of its neighbour.
function addWordTimes(data, yrc) {
  var all = data.split('\n');
  // Matching is quadratic; real songs have far fewer lines.
  if (all.length > 2000 || yrc.length > 2000) return data;
  var lines = all.map(function (line) {
    var m = /^\[(\d+):(\d+)(?:[.:](\d+))?\](.*?)(\r?)$/.exec(line);
    if (!m) return null;
    var ms = (+m[1] * 60 + +m[2]) * 1000 + Math.round(+('0.' + (m[3] || '0')) * 1000);
    return { ms: ms, rest: m[4], text: m[4].trim(), cr: m[5] };
  });
  var next = 0;
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (!line || !line.text) continue;
    var best = -1;
    var dist = 601;
    for (var k = next; k < yrc.length; k++) {
      var d = Math.abs(yrc[k].ms - line.ms);
      if (yrc[k].text === line.text && d < dist) {
        best = k;
        dist = d;
      }
    }
    if (best < 0) continue;
    var later = null;
    for (var n = i + 1; n < lines.length && !later; n++) {
      if (lines[n] && lines[n].text === line.text) later = lines[n];
    }
    if (later && Math.abs(yrc[best].ms - later.ms) < dist) continue;
    next = best + 1;
    var head = all[i].slice(0, all[i].length - line.rest.length - line.cr.length);
    all[i] = head + writeWords(line.ms, line.rest, yrc[best].words) + line.cr;
  }
  return all.join('\n');
}

// The word tag form Hilody reads; removing every match must give back `text`.
var WORD_TAG = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;

function wordTag(ms) {
  var cs = Math.round(ms / 10);
  var min = Math.floor(cs / 6000);
  var sec = Math.floor(cs / 100) % 60;
  function two(n) { return n < 10 ? '0' + n : String(n); }
  return '<' + two(min) + ':' + two(sec) + '.' + two(cs % 100) + '>';
}

// `text` with word times inserted, or `text` unchanged when the words do not
// cover it or their times go backwards. Whitespace stays with the word before.
// No time is written below the line time.
function writeWords(lineMs, text, words) {
  // A tag already in the text could be cut in two by ours and show on screen.
  if (text.search(WORD_TAG) >= 0) return text;
  var floor = Math.ceil(lineMs / 10) * 10;
  var out = '';
  var pos = 0;
  var last = 0;
  var prevEnd = null;
  var backwards = false;
  function mark(ms) {
    if (ms < last) backwards = true;
    last = ms;
    return wordTag(Math.max(ms, floor));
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

// The lines of the text without time tags, metadata lines, credit lines and
// blank lines. Other brackets such as [Chorus] are lyrics and stay.
function realLines(text) {
  var out = [];
  var all = text.split(/\r?\n/);
  for (var i = 0; i < all.length; i++) {
    var line = all[i].replace(TIME_TAG, '').trim();
    if (line !== '' && !META_LINE.test(line) && !CREDIT.test(line)) out.push(line);
  }
  return out;
}

// The text without its leading and trailing credit blocks; a credit-looking
// line between lyric lines stays. Rule: the leading block is every credit,
// metadata or blank line before the first real line, cut after its last credit
// line, so metadata or blanks before or between credits go with it and
// metadata after the last credit stays. The trailing block is credit and blank
// lines at the end. Nothing to cut: the text is returned as it is.
function stripCredits(text) {
  var all = text.split(/\r?\n/);
  function content(i) { return all[i].replace(TIME_TAG, '').trim(); }
  var start = 0;
  for (var i = 0; i < all.length; i++) {
    var c = content(i);
    if (CREDIT.test(c)) start = i + 1;
    else if (c !== '' && !META_LINE.test(c)) break;
  }
  var end = all.length;
  while (end > start) {
    var d = content(end - 1);
    if (d === '' || CREDIT.test(d)) end--;
    else break;
  }
  if (start === 0 && end === all.length) return text;
  return all.slice(start, end).join('\n');
}

// Whether value is at most `limit` bytes, including JSON escaping and keys.
function fits(value, limit) {
  var json = JSON.stringify(value);
  var bytes = 0;
  for (var i = 0; i < json.length; i++) {
    var cp = json.codePointAt(i);
    bytes += cp < 128 ? 1 : cp < 2048 ? 2 : cp < 65536 ? 3 : 4;
    if (bytes > limit) return false;
    if (cp > 65535) i++;
  }
  return true;
}
