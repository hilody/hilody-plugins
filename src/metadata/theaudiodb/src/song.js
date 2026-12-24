// TheAudioDB, with the free test key "123" from its API documentation
// (30 requests a minute). It searches by artist and title only, and gives no date.
var SEARCH_URL = 'https://www.theaudiodb.com/api/v1/json/123/searchtrack.php';

function execute(input) {
  if (!input.artist) return Response.success([]);
  // A thrown fetch is left to the app: it must not turn into "no such song".
  var res = fetch(SEARCH_URL, { queries: { s: input.artist.normalize('NFC'), t: input.title.normalize('NFC') } });
  if (res.status !== 200) return failed(res);
  var body = read(res);
  if (!body) return invalid('unreadable body');
  if (body.track === null) return Response.success([]);
  if (!Array.isArray(body.track)) return invalid('no track list');
  var found = body.track.map(song).filter(Boolean);
  if (body.track.length && !found.length) return invalid('no usable result');
  return Response.success(ranked(found, input));
}

function busy(res) {
  var after = res.header('retry-after');
  return Response.error('TheAudioDB is busy', {
    kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
  });
}

function failed(res) {
  if (res.status === 429 || res.status === 503) return busy(res);
  return res.status >= 500
    ? Response.error('TheAudioDB HTTP ' + res.status, { kind: 'server' })
    : invalid('HTTP ' + res.status);
}

function invalid(what) {
  return Response.error('TheAudioDB: ' + what, { kind: 'invalidResponse' });
}

function read(res) {
  try {
    var body = res.json();
    return body && typeof body === 'object' ? body : null;
  } catch (e) {
    return null;
  }
}

// Numbers come as strings; "0" and null mean unknown.
function count(value) {
  return /^\d+$/.test(value) ? Number(value) : 0;
}

function song(r) {
  if (!r || !string(r.idTrack) || !string(r.strTrack) || !string(r.strArtist)) return null;
  var album = string(r.strAlbum);
  var out = { id: r.idTrack, title: r.strTrack, artists: [r.strArtist],
    version: versionOf(r.strTrack, album), releases: [] };
  if (count(r.intDuration)) out.durationMs = count(r.intDuration);
  if (/^https:/.test(string(r.strTrackThumb))) out.artworkUrl = r.strTrackThumb;
  if (!album) return out;
  var release = { album: album };
  if (count(r.intTrackNumber)) release.trackNo = count(r.intTrackNumber);
  if (count(r.intCD)) release.discNo = count(r.intCD);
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
