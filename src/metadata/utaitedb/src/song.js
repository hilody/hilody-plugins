// UtaiteDB: the public API of utaitedb.net.
var SEARCH_URL = 'https://utaitedb.net/api/songs';
var SITE = 'UtaiteDB';

// VocaDB, UtaiteDB and TouhouDB run the same software: these three files differ
// in the lines above only.
// Song types that make another take; the others (Original, ...) do not.
var TAKES = ['cover', 'remix', 'remaster', 'instrumental', 'live', 'arrangement', 'rearrangement', 'mashup',
  'musicpv'];
var PAGE = 50;
// The artist's own songs are two more requests; neither may cost the first answer.
var EXTRA_TIMEOUT = 5000;
var EXTRA_LATEST = 18000;
// Video and shop sites a song's picture is on, all of them serving https; a
// picture elsewhere is left out. They are declared in plugin.json.
var THUMB = /^https?:(?=\/\/(nicovideo\.cdn\.nimg\.jp|i1?\.ytimg\.com|i[0-2]\.hdslb\.com|i1\.sndcdn\.com|f4\.bcbits\.com)\/)/;

function execute(input) {
  var started = Date.now();
  // The API matches names only, so the artist cannot be part of the query.
  var queries = {
    query: input.title.normalize('NFC'), maxResults: PAGE, fields: 'Albums,ThumbUrl',
    nameMatchMode: 'Auto', sort: 'RatingScore', lang: 'Default'
  };
  // A thrown fetch is left to the app: it must not turn into "no such song".
  var res = fetch(SEARCH_URL, { queries: queries });
  if (res.status !== 200) return failed(res);
  var body = read(res);
  if (!body) return invalid('unreadable body');
  if (!Array.isArray(body.items)) return invalid('no items');
  var items = body.items;
  var wanted = fold(input.artist);
  var theirs = function (s) { return !!s && has(names(s.artistString), wanted); };
  if (wanted && items.length >= PAGE && !items.some(theirs) && Date.now() - started <= EXTRA_LATEST) {
    var more = songsOf(input.artist, queries);
    var ids = more.map(function (s) { return s && s.id; });
    items = more.concat(items.filter(function (s) { return !s || ids.indexOf(s.id) < 0; }));
  }
  // An arrangement or cover by the searched artist is what they have, unless
  // the source also lists an original by them.
  var original = items.some(function (s) { return theirs(s) && s.songType === 'Original'; });
  var found = items.map(function (s) {
    var out = song(s);
    if (out && !original && plays(s, out.version, wanted)) {
      var named = versionOf(out.title, '');
      out.version = named === out.version ? '' : named;
    }
    return out;
  }).filter(Boolean);
  if (items.length && !found.length) return invalid('no usable result');
  return Response.success(ranked(found, input));
}

// The searched title among the songs of the artist of exactly that name; []
// when that cannot be had.
function songsOf(artist, queries) {
  try {
    var res = fetch(SEARCH_URL.replace(/songs$/, 'artists'), {
      queries: { query: artist.normalize('NFC'), nameMatchMode: 'Exact', lang: 'Default' }, timeout: EXTRA_TIMEOUT
    });
    if (res.status !== 200) return [];
    var match = res.json().items.filter(function (a) { return a && fold(a.name) === fold(artist); })[0];
    if (!match || !positive(match.id)) return [];
    var own = { 'artistId[]': match.id };
    Object.keys(queries).forEach(function (key) { own[key] = queries[key]; });
    res = fetch(SEARCH_URL, { queries: own, timeout: EXTRA_TIMEOUT });
    if (res.status !== 200) return [];
    var items = res.json().items;
    return Array.isArray(items) ? items : [];
  } catch (e) {
    return [];
  }
}

function has(list, wanted) {
  return !!wanted && list.some(function (name) {
    return name.split(/\s*[,&]\s*/).concat(name).some(function (n) { return fold(n) === wanted; });
  });
}

// Whether the searched artist made this arrangement, or sings this cover: the
// singers come after "feat.".
function plays(s, type, wanted) {
  if (type === 'arrangement' || type === 'rearrangement') return has(names(s.artistString), wanted);
  return type === 'cover' && has(names(string(s.artistString).split(' feat. ')[1]), wanted);
}

function busy(res) {
  var after = res.header('retry-after');
  return Response.error(SITE + ' is busy', {
    kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
  });
}

function failed(res) {
  if (res.status === 429 || res.status === 503) return busy(res);
  return res.status >= 500
    ? Response.error(SITE + ' HTTP ' + res.status, { kind: 'server' })
    : invalid('HTTP ' + res.status);
}

function invalid(what) {
  return Response.error(SITE + ': ' + what, { kind: 'invalidResponse' });
}

function read(res) {
  try {
    var body = res.json();
    return body && typeof body === 'object' ? body : null;
  } catch (e) {
    return null;
  }
}

// "producers feat. singers", names joined with ", ". "various" names nobody,
// and someone who made and sang it is named once.
function names(artistString) {
  return string(artistString).split(/ feat\. |, /)
    .map(function (a) { return a.trim(); })
    .filter(function (a, i, all) { return a && a !== 'various' && all.indexOf(a) === i; });
}

function song(s) {
  if (!s || !positive(s.id) || !string(s.name)) return null;
  var artists = names(s.artistString);
  if (!artists.length) return null;
  var type = string(s.songType).toLowerCase();
  // "Song feat.Singer": the singer is in the artists, and the app only knows
  // "feat. " with a space.
  var title = s.name.replace(/\s+feat\.[^()\[\]（）]*$/i, '');
  var out = { id: String(s.id), title: title, artists: artists,
    version: TAKES.indexOf(type) >= 0 ? type : versionOf(title, ''), releases: [] };
  if (positive(s.lengthSeconds)) out.durationMs = Math.round(s.lengthSeconds * 1000);
  var thumb = string(s.thumbUrl);
  if (THUMB.test(thumb)) out.artworkUrl = thumb.replace(THUMB, 'https:');
  // publishDate is the day a video went up, so only albums date a song.
  out.releases = (Array.isArray(s.albums) ? s.albums : []).map(release).filter(Boolean)
    .sort(function (a, b) {
      return (!!a.compilation - !!b.compilation) || (a.date || '9').localeCompare(b.date || '9');
    }).slice(0, 50);
  return out;
}

function release(a) {
  if (!a || !string(a.name)) return null;
  var out = { album: a.name };
  // The part before "feat." is who the album belongs to.
  var artists = names(string(a.artistString).split(' feat. ')[0]);
  if (artists.length) out.albumArtists = artists;
  var d = a.releaseDate || {};
  if (positive(d.year) && d.year >= 1900) {
    out.date = String(d.year);
    if (positive(d.month)) {
      out.date += '-' + pad(d.month);
      if (positive(d.day)) out.date += '-' + pad(d.day);
    }
  }
  if (a.discType === 'Compilation' || /^various artists$/i.test(a.artistString)) out.compilation = true;
  if (a.coverPictureMime && positive(a.id)) {
    out.artworkUrl = SEARCH_URL.replace('api/songs', 'Album/CoverPictureThumb/') + a.id;
  }
  return out;
}

function pad(n) {
  return (n < 10 ? '0' : '') + n;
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
