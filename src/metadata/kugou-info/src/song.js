// KuGou's mobile search API: no key or cookie, and no promise either.
// Its web search (songsearch.kugou.com) answers with an empty list.
// A line has no release date and no track number. `group` holds the same song
// in other albums.
var SEARCH_URL = 'https://mobiles.kugou.com/api/v3/search/song';

function execute(input) {
  var keyword = (input.artist ? input.title + ' ' + input.artist : input.title).normalize('NFC');
  // A thrown fetch is left to the app: it must not turn into "no such song".
  var res = fetch(SEARCH_URL, { queries: { keyword: keyword, format: 'json', page: 1, pagesize: 30 } });
  if (res.status !== 200) return failed(res);
  var body = read(res);
  if (!body) return invalid('unreadable body');
  if (body.status !== 1 || body.errcode) return Response.error('KuGou error ' + body.errcode, { kind: 'server' });
  var data = body.data;
  if (!data || !Array.isArray(data.info)) return invalid('no list');
  if (!data.info.length) return data.total ? invalid('no songs') : Response.success([]);
  var rows = data.info.reduce(function (all, r) {
    return all.concat(r, r && Array.isArray(r.group) ? r.group : []);
  }, []);
  var found = rows.map(song).filter(Boolean);
  if (!found.length) return invalid('no usable result');
  return Response.success(ranked(merge(found), input));
}

function busy(res) {
  var after = res.header('retry-after');
  return Response.error('KuGou is busy', {
    kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
  });
}

function failed(res) {
  if (res.status === 429 || res.status === 503) return busy(res);
  return res.status >= 500
    ? Response.error('KuGou HTTP ' + res.status, { kind: 'server' })
    : invalid('HTTP ' + res.status);
}

function invalid(what) {
  return Response.error('KuGou: ' + what, { kind: 'invalidResponse' });
}

function read(res) {
  try {
    var body = res.json();
    return body && typeof body === 'object' ? body : null;
  } catch (e) {
    return null;
  }
}

// Search highlighting and HTML entities are not part of a name.
function clean(value) {
  return string(value).replace(/<\/?em>/gi, '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, function (all, name) {
    var named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[name.toLowerCase()];
    if (named) return named;
    var code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  }).trim();
}

function song(r) {
  if (!r) return null;
  var id = positive(r.album_audio_id) ? String(r.album_audio_id) : string(r.hash);
  var title = clean(r.songname);
  // A DJ or other take may carry the plain name here and its own name only in
  // the file name, "singer - title".
  var file = clean(r.filename);
  var dash = file.indexOf(' - ');
  var named = dash < 0 ? '' : file.slice(dash + 3).trim();
  if (title && named.length > title.length && named.indexOf(title) === 0) title = named;
  var artists = clean(r.singername).split('、').map(function (a) { return a.trim(); }).filter(Boolean);
  if (!id || !title || !artists.length) return null;
  var album = clean(r.album_name);
  var out = { id: id, title: title, artists: artists, version: versionOf(title, album), releases: [] };
  if (positive(r.duration)) out.durationMs = Math.round(r.duration * 1000);
  if (!album) return out;
  var release = { album: album };
  var art = string(r.trans_param && r.trans_param.union_cover)
    .replace('{size}', '240').replace(/^http:/, 'https:');
  if (/^https:/.test(art)) release.artworkUrl = art;
  out.releases.push(release);
  return out;
}

// The same title, artists and note within 2 seconds is one recording.
function merge(songs) {
  var groups = {};
  var out = [];
  songs.forEach(function (s) {
    var key = JSON.stringify([fold(s.title), s.artists.map(fold), s.version]);
    var group = (groups[key] = groups[key] || []);
    // The nearest one within 2 seconds.
    var gap = function (g) {
      if (g.durationMs && s.durationMs) return Math.abs(g.durationMs - s.durationMs);
      return g.durationMs === s.durationMs ? 0 : Infinity;
    };
    var same = group.filter(function (g) { return gap(g) <= 2000; })
      .sort(function (a, b) { return gap(a) - gap(b); })[0];
    if (!same) {
      group.push(s);
      out.push(s);
    } else if (s.releases.length && same.releases.length < 50 &&
        !same.releases.some(function (r) { return r.album === s.releases[0].album; })) {
      same.releases.push(s.releases[0]);
    }
  });
  return out;
}

// ==== Shared by the metadata plugins: identical from here to the end of the file ====
// Candidates are ranked: same title and artist first, noted takes after plain
// ones, then those with a release that is not a compilation, then source order.
// A take the searched title asks for itself is no note.
function ranked(found, query) {
  var asked = versionOf(string(query.title), '');
  found.forEach(function (c, i) {
    var wanted = fold(query.artist);
    var names = c.artists.reduce(function (all, a) { return all.concat(a, a.split(/\s*[,&]\s*/)); }, [c.artists.join(', ')]);
    c.order = i;
    if (c.version === asked) c.version = '';
    c.matches = fold(withoutGuests(c.title)) === fold(withoutGuests(query.title)) &&
      (!wanted || names.some(function (n) { return fold(n) === wanted; })) ? 1 : 0;
    c.official = c.releases.some(function (r) { return !r.compilation; }) ? 1 : 0;
  });
  found.sort(function (a, b) {
    return (b.matches - a.matches) || (!!a.version - !!b.version) || (b.official - a.official) || (a.order - b.order);
  });
  var out = found.slice(0, 10).map(function (c) {
    var data = { id: c.id, title: c.title, artists: c.artists, version: c.version, releases: c.releases };
    if (c.durationMs) data.durationMs = c.durationMs;
    if (c.artworkUrl) data.artworkUrl = c.artworkUrl;
    return data;
  });
  shrink(out);
  return out;
}

function withoutGuests(title) {
  return title.replace(/[(（\[]\s*(feat|ft|with)\b[^)）\]]*[)）\]]/ig, '');
}

// The note for another take of a song, read from its title, album and other
// names (`more`). "live" and "cover" are ordinary title words, so in a title
// they count only inside brackets or after a dash.
function versionOf(title, album, more) {
  var all = [title, album, more || ''].join('\n').normalize('NFC');
  var marked = [title, album].map(function (t) {
    return (t.match(/[(（\[【][^)）\]】]*|\s[-–~〜～].*$|-[^-]+-\s*$/g) || []).join(' ');
  }).join(' ');
  if (/karaoke|カラオケ|伴奏|off[ -]?vocal/i.test(all)) return 'karaoke';
  if (/instrumental|インストゥルメンタル|\binst\.|h(òa|oà) tấu|không lời/i.test(all)) return 'instrumental';
  // ドライブ (drive), アライブ (alive) and ライブラリ (library) are other words.
  if (/\blive\b/i.test(marked + '\n' + (more || '')) ||
      /liveshow|现场|現場|演唱会|演唱會|(^|[^ドア])ライ[ブヴ](?!ラ)/i.test(all) ||
      /\blive (at|in|from)\b|['’]\s*live$|\btour\b.*\blive\b|\blive\b.*\btour\b/i.test(album)) return 'live';
  if (/原唱|翻自|翻唱/.test(all) || /\bcover\b/i.test(marked)) return 'cover';
  if (/\bremix(es)?\b/i.test(all)) return 'remix';
  if (/\bacoustic\b/i.test(all)) return 'acoustic';
  if (/\bdemos?\b/i.test(all)) return 'demo';
  return '';
}

// Case, punctuation and spaces are ignored; accents are kept. A name made of
// punctuation only ("!!!") is compared as written.
function fold(text) {
  var plain = string(text).normalize('NFC').toLowerCase();
  return plain.replace(/[\s!-\/:-@\[-`{-~‘’‚“”„‐-―…、。・「」『』（）！？]/g, '') || plain;
}

function string(value) {
  return typeof value === 'string' ? value : '';
}

function positive(value) {
  return typeof value === 'number' && value > 0;
}

// The app refuses an answer above 256 KiB: drop releases from the longest list.
function shrink(candidates) {
  var bytes = jsonBytes(candidates);
  while (bytes > 250 * 1024) {
    var longest = candidates.reduce(function (a, b) { return b.releases.length > a.releases.length ? b : a; });
    if (!longest.releases.length) return;
    bytes -= jsonBytes(longest.releases.pop()) + (longest.releases.length ? 1 : 0);
  }
}

function jsonBytes(value) {
  var text = JSON.stringify(value);
  var bytes = 0;
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    // A surrogate pair is two units of two bytes each.
    bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xd800 && code <= 0xdfff) ? 2 : 3;
  }
  return bytes;
}
