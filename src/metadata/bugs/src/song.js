// Bugs (Korea), the search of its mobile site: no key, and no promise either.
// A line is one track of one album; disc_id is the disc number.
var SEARCH_URL = 'https://m.bugs.co.kr/api/getSearchList';

function execute(input) {
  var query = (input.artist ? input.title + ' ' + input.artist : input.title).normalize('NFC');
  // A thrown fetch is left to the app: it must not turn into "no such song".
  var res = fetch(SEARCH_URL, { queries: { type: 'track', query: query, page: 1, size: 30 } });
  if (res.status !== 200) return failed(res);
  var body = read(res);
  if (!body) return invalid('unreadable body');
  if (body.ret_code) return Response.error('Bugs error ' + body.ret_code, { kind: 'server' });
  if (!Array.isArray(body.list)) return invalid('no list');
  var found = body.list.map(function (r) { return song(r, input.artist); }).filter(Boolean);
  if (body.list.length && !found.length) return invalid('no usable result');
  return Response.success(ranked(found, input));
}

function busy(res) {
  var after = res.header('retry-after');
  return Response.error('Bugs is busy', {
    kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
  });
}

function failed(res) {
  if (res.status === 429 || res.status === 503) return busy(res);
  return res.status >= 500
    ? Response.error('Bugs HTTP ' + res.status, { kind: 'server' })
    : invalid('HTTP ' + res.status);
}

function invalid(what) {
  return Response.error('Bugs: ' + what, { kind: 'invalidResponse' });
}

function read(res) {
  try {
    var body = res.json();
    return body && typeof body === 'object' ? body : null;
  } catch (e) {
    return null;
  }
}

// "아이유(IU)" is one singer under two names: the Korean one, unless the Latin
// one was searched.
function artistName(value, wanted) {
  var name = string(value).trim();
  var both = /^(.*\p{Script=Hangul}.*?)\s*\(([^()\p{Script=Hangul}]+)\)$/u.exec(name);
  if (!both) return name;
  return fold(both[2]) === fold(wanted) ? both[2] : both[1];
}

function song(r, wanted) {
  if (!r || !positive(r.track_id) || !string(r.track_title)) return null;
  var artists = (Array.isArray(r.artists) ? r.artists : [])
    .map(function (a) { return artistName(a && a.artist_nm, wanted); })
    .filter(Boolean);
  if (!artists.length) return null;
  var album = r.album || {};
  var title = string(album.title);
  var out = { id: String(r.track_id), title: r.track_title, artists: artists,
    version: koreanVersion(r.track_title, title), releases: [] };
  var length = /^(?:(\d+):)?(\d+):(\d\d)$/.exec(string(r.len));
  var seconds = length ? Number(length[1] || 0) * 3600 + Number(length[2]) * 60 + Number(length[3]) : 0;
  if (seconds) out.durationMs = seconds * 1000;
  if (!title) return out;
  var release = { album: title };
  var date = dateOf(string(album.release_ymd));
  if (date) release.date = date;
  if (positive(r.track_no)) release.trackNo = r.track_no;
  if (positive(r.disc_id)) release.discNo = r.disc_id;
  var path = string(album.image && album.image.path);
  if (path.charAt(0) === '/') release.artworkUrl = 'https://image.bugsm.co.kr/album/images/200' + path;
  out.releases.push(release);
  return out;
}

// "MR" (music recorded, no voice) and 반주 are karaoke, 라이브 and 콘서트 are
// live, 커버 is a cover.
function koreanVersion(title, album) {
  if (/[(\[][^)\]]*\bMR\b|MR ?반주|반주 ?MR/.test(title + '\n' + album)) return 'karaoke';
  var both = title + '\n' + album;
  // 라이브러리 is "library".
  return versionOf(title, album) ||
    (/라이브(?!러리)|콘서트/.test(both) ? 'live' : /커버/.test(title) ? 'cover' : '');
}

// "YYYYMMDD"; the month and day may be missing or "00".
function dateOf(value) {
  var parts = /^(\d{4})(?:(\d\d)(\d\d)?)?$/.exec(value);
  if (!parts || parts[1] < '1900') return '';
  if (!(parts[2] >= '01' && parts[2] <= '12')) return parts[1];
  var month = parts[1] + '-' + parts[2];
  return parts[3] >= '01' && parts[3] <= '31' ? month + '-' + parts[3] : month;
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
