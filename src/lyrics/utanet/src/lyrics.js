// Fetch and parse plain text lyrics from Uta-Net (www.uta-net.com) song page.
load('common.js');

function normalizeSongId(id) {
  if (typeof id !== 'string') return '';
  var trimmed = id.trim();
  if (!trimmed) return '';
  if (/^\d+$/.test(trimmed)) return trimmed;
  return extractSongIdFromHref(trimmed);
}

function execute(input) {
  var id = input && input.id;
  if (typeof id !== 'string' || !id.trim()) {
    return Response.error('Expected a non-empty song ID', { kind: 'invalidResponse' });
  }
  var songId = normalizeSongId(id);
  if (!songId) {
    return Response.error('Uta-Net: invalid song ID', { kind: 'invalidResponse' });
  }

  var url = UTANET_HOST + '/song/' + songId + '/';
  var res = fetch(url, {
    headers: utanetHeaders()
  });

  if (res.status === 404) {
    return Response.success(null);
  }

  if (res.status === 429) {
    return Response.error('Uta-Net rate limit', {
      kind: 'rateLimited',
      retryAfterSec: parseRetryAfter(res)
    });
  }

  if (res.status !== 200) {
    return Response.error('Uta-Net HTTP ' + res.status, { kind: 'server' });
  }

  var html = res.text();
  if (/verify (?:that )?you are human|just a moment\.\.\.|cf-chl-|<title>\s*access denied/i.test(html)) return Response.error('Blocked by the lyrics service', { kind: 'server' });
  if (!html) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var doc = Html.parse(html);
  var area = doc.selectFirst('#kashi_area');
  if (!area) {
    return Response.error('Invalid lyrics response', { kind: 'invalidResponse' });
  }

  var result = readRuby(area, function (el) { return cleanLyricsText(el.text()); });
  return Response.success(result.data ? result : null);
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
        labels.push(tag.text().trim());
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
