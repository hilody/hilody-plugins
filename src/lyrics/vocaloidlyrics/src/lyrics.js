// lyrics.js: fetch wikitext lyrics for one page ID.
//
// execute({id}) → Response.success({ data, type: 'txt' }) | Response.success(null)
load('common.js');

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var idStr = id.trim();

  var got = wikiGet({
    action: 'parse',
    pageid: idStr,
    prop: 'wikitext',
    redirects: '1',
  });

  if (got.failure) return got.failure;

  var wikitext = got.data && got.data.parse && got.data.parse.wikitext && got.data.parse.wikitext['*'];
  if (typeof wikitext !== 'string') {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  if (!wikitext.trim()) return Response.success(null);
  var parsed = parseLyricsTable(wikitext);
  if (!parsed || parsed.length === 0) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var result = formatLyrics(parsed);
  return result ? Response.success(result) : Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
}

function parseLyricsTable(wt) {
  var lines = wt.split('\n');
  var inTable = false;
  var rows = [];
  var curRow = [];

  for (var i = 0; i < lines.length; i++) {
    var l = lines[i].trim();
    if (l.indexOf('{|') === 0) {
      inTable = true;
      continue;
    }
    if (l.indexOf('|}') === 0) {
      if (curRow.length > 0) rows.push(curRow);
      break;
    }
    if (!inTable) continue;

    if (l.indexOf('|-') === 0) {
      if (curRow.length > 0) {
        rows.push(curRow);
        curRow = [];
      }
    } else if (l.indexOf('|') === 0) {
      var parts = l.replace(/^\|\|?/, '').split('||');
      for (var p = 0; p < parts.length; p++) {
        curRow.push(parts[p]);
      }
    }
  }

  return rows;
}

function formatLyrics(rows) {
  var original = [];
  var latin = [];
  var ruby = [];
  var hasOriginal = rows.some(function (row) { return cleanWikitext(row[0]); });
  rows.forEach(function (row) {
    var text = cleanWikitext(row[0]);
    var rom = cleanWikitext(row[1]);
    if (!hasOriginal) {
      if (rom) original.push(rom);
      return;
    }
    // Never fill a missing reading from an adjacent row.
    if (!text) return;
    original.push(text);
    if (rom) latin.push(rom);

    var segments = [];
    var cursor = 0;
    var re = /\{\{ruby\|([^|{}]+)\|([^|{}]+)\}\}/gi;
    var match;
    while ((match = re.exec(row[0]))) {
      var base = cleanWikitext(match[1]);
      var reading = cleanWikitext(match[2]);
      var at = cleanWikitext(row[0].slice(0, match.index) + base).length - base.length;
      if (!base || !reading || at < cursor || text.slice(at, at + base.length) !== base) continue;
      if (at > cursor) segments.push({ text: text.slice(cursor, at) });
      segments.push({ text: base, ruby: reading });
      cursor = at + base.length;
    }
    if (segments.length) {
      if (cursor < text.length) segments.push({ text: text.slice(cursor) });
      ruby.push({ text: text, segments: segments });
    }
  });
  if (!original.length) return null;
  var result = { data: original.join('\n'), type: 'txt' };
  if (latin.length === original.length) result.romanized = { data: latin.join('\n') };
  if (ruby.length) result.ruby = ruby;
  if (result.romanized && !fitsReading(result.romanized)) delete result.romanized;
  if (result.ruby && !fitsReading(result.ruby)) delete result.ruby;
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
