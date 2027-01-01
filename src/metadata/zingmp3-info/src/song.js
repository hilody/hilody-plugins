// ZingMP3 has no public API. This talks to the one its web client uses, signed
// the same way as the ZingMP3 lyrics plugin: a key pair that is public in the
// client's JavaScript and a session cookie from the home page. A metadata
// plugin has no settings and keeps nothing between runs, so both are fixed here
// and every run asks for the cookie first.
load('crypto.js');

var HOME = 'https://zingmp3.vn/';
var SEARCH_PATH = '/search';
var API_KEY = 'X5BM3w8N7MKozC0B85o4KMlzLZKhV00y';
var SECRET_KEY = 'acOrvUS15XRW2o9JksiK1KgQ6Vbds8ZW';
var VERSION = '1.22.4';
var VARIOUS = /^(various artists|nhiều nghệ sĩ)$/i;

function execute(input) {
  var home = fetch(HOME, { headers: { accept: 'text/html' } });
  if (home.status !== 200) return failed(home);
  var cookie = /(?:^|[;,]\s*)zmp3_rqid=([^;,\s]+)/.exec(home.header('set-cookie') || '');
  if (!cookie) return Response.error('ZingMP3 gave no session cookie', { kind: 'server' });

  // In name order: these are the signed parameters, q is not one of them.
  var signed = { count: '20', ctime: String(Math.round(Date.now() / 1000)), page: '1', type: 'song', version: VERSION };
  var message = Object.keys(signed).map(function (k) { return k + '=' + encodeURIComponent(signed[k]); }).join('');
  signed.sig = CryptoJS.HmacSHA512('/api/v2' + SEARCH_PATH + CryptoJS.SHA256(message).toString(), SECRET_KEY).toString();
  signed.apiKey = API_KEY;
  signed.q = (input.artist ? input.title + ' ' + input.artist : input.title).normalize('NFC');

  var res = fetch('https://zingmp3.vn/api/v2' + SEARCH_PATH, {
    queries: signed,
    headers: { cookie: 'zmp3_rqid=' + cookie[1] }
  });
  if (res.status !== 200) return failed(res);
  var json;
  try {
    json = res.json();
  } catch (e) {
    json = null;
  }
  if (!json || typeof json !== 'object') return invalid('unreadable body');
  if (json.err === -104) return invalid('signature refused');
  if (json.err !== 0) return Response.error('ZingMP3 error ' + json.err, { kind: 'server' });
  var data = json.data;
  if (Array.isArray(data) || !data || typeof data !== 'object') return invalid('no data');
  // With no hit there is no `items`; a `total` above 0 without them is a fault.
  if (!data.items && !data.total) return Response.success([]);
  if (!Array.isArray(data.items) || (!data.items.length && data.total)) return invalid('no items');
  var found = data.items.map(song).filter(Boolean);
  if (data.items.length && !found.length) return invalid('no usable result');
  return Response.success(ranked(found, input));
}

function failed(res) {
  if (res.status === 429 || res.status === 503) {
    var after = res.header('retry-after');
    return Response.error('ZingMP3 asked to slow down', {
      kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
    });
  }
  return res.status >= 500
    ? Response.error('ZingMP3 HTTP ' + res.status, { kind: 'server' })
    : invalid('HTTP ' + res.status);
}

function invalid(what) {
  return Response.error('ZingMP3: ' + what, { kind: 'invalidResponse' });
}

function names(artists) {
  return (Array.isArray(artists) ? artists : [])
    .map(function (a) { return string(a && a.name); })
    .filter(Boolean);
}

// Albums have only `thumbnail`; `thumbnailM` is the larger one of a song.
function picture(o) {
  var url = string(o.thumbnailM) || string(o.thumbnail);
  return /^https:/.test(url) ? url : '';
}

function song(s) {
  if (!s || !string(s.encodeId) || !string(s.title)) return null;
  var artists = names(s.artists);
  if (!artists.length && string(s.artistsNames)) artists = [s.artistsNames];
  if (!artists.length) return null;
  var album = s.album && typeof s.album === 'object' ? s.album : {};
  var title = string(album.title);
  var out = { id: s.encodeId, title: s.title, artists: artists, version: versionOf(s.title, title), releases: [] };
  if (positive(s.duration)) out.durationMs = Math.round(s.duration * 1000);
  var art = picture(s);
  if (art) out.artworkUrl = art;
  if (!title) return out;
  var release = { album: title };
  var cover = picture(album);
  if (cover) release.artworkUrl = cover;
  var albumArtists = names(album.artists);
  if (albumArtists.length) release.albumArtists = albumArtists;
  // The album's date ("25/10/2011", or only "2011"). The song's own date is
  // often the upload.
  var date = /^(?:(\d\d)\/(\d\d)\/)?(\d{4})$/.exec(string(album.releaseDate));
  // 1 January usually stands for "only the year is known".
  if (date && date[3] >= '1900') {
    release.date = date[1] && date[1] + date[2] !== '0101' ? date[3] + '-' + date[2] + '-' + date[1] : date[3];
  }
  if (albumArtists.some(function (a) { return VARIOUS.test(a); })) release.compilation = true;
  out.releases.push(release);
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
