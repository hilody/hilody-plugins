// Shared helpers for Uta-Net lyrics plugin.
// Loaded via load('common.js') into the shared QuickJS global scope.

var UTANET_HOST = 'https://www.uta-net.com';
var USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36';
var MAX_RESULTS = 20;

function utanetHeaders() {
  return {
    'User-Agent': USER_AGENT,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'ja,en-US;q=0.8,en;q=0.6'
  };
}

function parseRetryAfter(res) {
  if (!res || typeof res.header !== 'function') return undefined;
  var retryHeader = res.header('retry-after');
  if (retryHeader && /^\d+$/.test(retryHeader.trim())) {
    return parseInt(retryHeader.trim(), 10);
  }
  return undefined;
}

function cleanText(str) {
  if (typeof str !== 'string' || !str) return '';
  return str
    .replace(/\uFEFF/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
}

function toHalfWidthAscii(str) {
  var out = '';
  for (var i = 0; i < str.length; i++) {
    var code = str.charCodeAt(i);
    if (code >= 0xFF01 && code <= 0xFF5E) {
      out += String.fromCharCode(code - 0xFEE0);
    } else if (code === 0x3000 || code === 0x00A0) {
      out += ' ';
    } else {
      out += str.charAt(i);
    }
  }
  return out;
}

function normalizeMatchText(str) {
  if (typeof str !== 'string' || !str) return '';
  return toHalfWidthAscii(str)
    .replace(/\uFEFF/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function compactMatchText(str) {
  var norm = normalizeMatchText(str);
  if (!norm) return '';
  return norm.replace(/[\s\-‐‑–—―_~!@#$%^&*()+=[\]{}|\\;:'",.<>/?・･、。！？「」『』（）【】［］〜～…×]/g, '');
}

function stripTitleDecorations(title) {
  var cleaned = cleanText(title);
  if (!cleaned) return '';
  var stripped = cleaned
    .replace(/\s*(?:\([^)]*\)|（[^）]*）|\[[^\]]*\]|【[^】]*】)\s*$/g, '')
    .replace(/\s+[-–—]\s+(?:feat\.?|ft\.?|tv\s*size|short\s*ver\.?|full\s*ver\.?|off\s*vocal|instrumental|remix|live|acoustic).*$/i, '')
    .trim();
  return stripped.length > 0 ? stripped : cleaned;
}

function extractSongIdFromHref(href) {
  if (typeof href !== 'string' || !href) return '';
  var m = href.trim().match(/^(?:https?:\/\/www\.uta-net\.com)?\/song\/(\d+)\/?$/i);
  return m ? m[1] : '';
}

function extractArtistIdFromHref(href) {
  if (typeof href !== 'string' || !href) return '';
  var m = href.trim().match(/^(?:https?:\/\/www\.uta-net\.com)?\/artist\/(\d+)\/?$/i);
  return m ? m[1] : '';
}

function parseSongSearchHtml(html) {
  if (typeof html !== 'string' || !html) return [];
  var doc = Html.parse(html);
  var rows = doc.select('tbody.songlist-table-body tr');
  var items = [];
  var seen = {};

  rows.forEach(function(tr) {
    var songLink = tr.selectFirst('a[href^="/song/"]');
    if (!songLink) return;

    var id = extractSongIdFromHref(songLink.attr('href'));
    if (!id || seen[id]) return;

    var titleEl = tr.selectFirst('.songlist-title');
    var title = cleanText(titleEl ? titleEl.text() : songLink.text());
    if (!title) return;

    var artist = '';
    var artistLink = tr.selectFirst('a[href^="/artist/"]');
    if (artistLink) {
      artist = cleanText(artistLink.text());
    }
    if (!artist) {
      var cells = tr.select('td');
      var artistCell = cells.get(1);
      if (artistCell) {
        artist = cleanText(artistCell.text());
      }
    }
    if (!artist) {
      var mobileArtist = tr.selectFirst('.utaidashi');
      if (mobileArtist) {
        artist = cleanText(mobileArtist.text());
      }
    }

    seen[id] = true;
    items.push({
      id: id,
      title: title,
      artist: artist || 'Unknown'
    });
  });

  return items;
}

function parseArtistSearchHtml(html) {
  if (typeof html !== 'string' || !html) return [];
  var doc = Html.parse(html);
  var links = doc.select('tbody.songlist-table-body a[href^="/artist/"]');
  var artists = [];
  var seen = {};

  links.forEach(function(a) {
    var id = extractArtistIdFromHref(a.attr('href'));
    if (!id || seen[id]) return;

    var nameEl = a.selectFirst('span.fw-bold');
    var name = cleanText(nameEl ? nameEl.text() : a.text());
    if (!name) return;

    seen[id] = true;
    artists.push({
      id: id,
      name: name
    });
  });

  return artists;
}

function parseArtistSongsHtml(html, fallbackArtist) {
  if (typeof html !== 'string' || !html) return [];
  var doc = Html.parse(html);
  var artistName = cleanText(fallbackArtist || '');
  if (!artistName) {
    var titleTag = doc.selectFirst('title');
    if (titleTag) {
      artistName = cleanText(titleTag.text().replace(/の歌詞一覧リスト.*$/, ''));
    }
  }
  if (!artistName) artistName = 'Unknown';

  var rows = doc.select('tbody.songlist-table-body tr');
  var items = [];
  var seen = {};

  rows.forEach(function(tr) {
    var songLink = tr.selectFirst('a[href^="/song/"]');
    if (!songLink) return;

    var id = extractSongIdFromHref(songLink.attr('href'));
    if (!id || seen[id]) return;

    var titleEl = tr.selectFirst('.songlist-title');
    var title = cleanText(titleEl ? titleEl.text() : songLink.text());
    if (!title) return;

    seen[id] = true;
    items.push({
      id: id,
      title: title,
      artist: artistName
    });
  });

  return items;
}

function cleanLyricsText(raw) {
  if (typeof raw !== 'string' || !raw) return '';
  var s = raw
    .replace(/\uFEFF/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\u00A0/g, ' ');

  var lines = s.split('\n');
  var out = [];
  var lastEmpty = false;

  for (var i = 0; i < lines.length; i++) {
    var rawLine = lines[i];
    if (rawLine.replace(/[\s\u3000]+/g, '') === '') {
      if (!lastEmpty && out.length > 0) {
        out.push('');
        lastEmpty = true;
      }
    } else {
      out.push(rawLine.replace(/^[ \t]+|[ \t]+$/g, ''));
      lastEmpty = false;
    }
  }

  while (out.length > 0 && out[out.length - 1] === '') {
    out.pop();
  }

  return out.join('\n');
}
