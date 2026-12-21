// Common helpers for Anime Song Lyrics plugin.
var BASE_URL = 'https://www.animesonglyrics.com';
var USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

function animeGet(path) {
  var url = path.indexOf('http') === 0 ? path : BASE_URL + path;
  var res = fetch(url, {
    method: 'GET',
    headers: {
      'User-Agent': USER_AGENT,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    timeout: 15000,
  });

  if (!res.ok) {
    if (res.status === 404) return { notFound: true };
    return { failure: failure(res) };
  }

  return { text: res.text() };
}

function failure(res) {
  var message = 'Anime Song Lyrics HTTP ' + res.status;
  if (res.status === 429) {
    return Response.error(message, { kind: 'rateLimited', retryAfterSec: 5 });
  }
  return Response.error(message, { kind: 'server' });
}

// The host exposes descendant selectors but no text-node iterator.
// Mark base boundaries in serialized DOM, then render all lines in one parse.
function readRuby(area, render) {
  var labels = [];
  var marker = '\uE000';
  if (!area.selectFirst('ruby, .ruby')) return { data: render(area), type: 'txt' };
  var html = area.html();
  var visible = area.text();
  while (visible.indexOf(marker) >= 0) marker += '\uE001';
  var cursor = 0;
  var parts = [];
  area.select('ruby, .ruby').forEach(function (node) {
    var outer = node.outerHtml();
    var at = html.indexOf(outer, cursor);
    if (at < 0) return;
    parts.push(html.slice(cursor, at));
    var inner = node.html();
    var pos = 0;
    parts.push(marker + 'start' + marker);
    node.select('rt, rp, .rt').forEach(function (tag) {
      var raw = tag.outerHtml();
      var index = inner.indexOf(raw, pos);
      if (index < 0) return;
      parts.push(inner.slice(pos, index));
      if (tag.tagName() !== 'rp') {
        parts.push(marker + labels.length + marker);
        // Some labels carry their own brackets: "((はこ))".
        labels.push(tag.text().replace(/^[\s(（]+|[\s)）]+$/g, ''));
      }
      pos = index + raw.length;
    });
    parts.push(inner.slice(pos), marker + 'end' + marker);
    cursor = at + outer.length;
  });
  parts.push(html.slice(cursor));
  var rendered = render(Html.parse('<div>' + parts.join('') + '</div>'));
  var ruby = [];
  var lines = rendered.split('\n').map(function (line) {
    var chunks = line.split(marker);
    var segments = [];
    var annotated = false;
    for (var i = 0; i < chunks.length; i += 2) {
      var text = chunks[i];
      if (!text) continue;
      var segment = { text: text };
      var label = labels[chunks[i + 1]];
      if (label) {
        segment.ruby = label;
        annotated = true;
      }
      segments.push(segment);
    }
    var plain = segments.map(function (s) { return s.text; }).join('');
    if (annotated) ruby.push({ text: plain, segments: segments });
    return plain;
  });
  var result = { data: lines.join('\n'), type: 'txt' };
  if (ruby.length) result.ruby = ruby;
  return result;
}
