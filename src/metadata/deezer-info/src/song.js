function failure(kind, delay) {
  var options = { kind: kind };
  if (delay != null) options.retryAfterSec = delay;
  return { error: Response.error('Deezer lookup failed', options) };
}

function request(url, queries, html) {
  var res;
  try {
    res = fetch(url, { queries: queries, timeout: 6500 });
  } catch (e) {
    return failure('network');
  }
  if (res.status === 429 || res.status === 503) {
    var after = res.header('retry-after');
    return failure('rateLimited', /^\d+$/.test(after || '') ? Number(after) : 60);
  }
  if (res.status === 403 || res.status === 404) return failure('unavailable');
  if (res.status !== 200) return failure('server');
  try {
    var data = html ? res.text() : res.json();
    if (html) return { data: data };
    if (!data || typeof data !== 'object' || Array.isArray(data)) return failure('invalidResponse');
    if (data.error) return Number(data.error.code) === 4 ? failure('rateLimited', 60) : failure('server');
    return { data: data };
  } catch (e) {
    return failure('invalidResponse');
  }
}

function label(value, max) {
  var s = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return Array.from(s).length <= max ? s : '';
}

function millis(seconds) {
  var n = Math.round(Number(seconds) * 1000);
  return n > 0 && n < 86400000 ? n : undefined;
}

function numericId(value) {
  return /^[1-9]\d{0,15}$/.test(String(value)) && Number.isSafeInteger(Number(value));
}

function cover(value) {
  if (typeof value !== 'string') return undefined;
  var url = value.replace(/^\/\//, 'https://').replace(/^http:\/\//, 'https://');
  return url.length <= 2000 && /^https:\/\/(?:cdn-images\.dzcdn\.net)\/[\x21-\x7e]+$/i.test(url) ? url : undefined;
}

var API = 'https://api.deezer.com';

function candidate(row) {
  if (!row || row.type !== 'track' || !numericId(row.id)) return null;
  var title = label(row.title, 300);
  var primary = label(row.artist && row.artist.name, 300);
  if (!title || !primary) return null;
  var names = [primary];
  if (Array.isArray(row.contributors)) row.contributors.forEach(function (person) {
    if (!person || !/^(Main|Featured)$/.test(person.role)) return;
    var name = label(person.name, 300);
    if (name && names.indexOf(name) < 0 && names.length < 20 && jsonBytes(title + names.join(', ') + ', ' + name) <= 2048) names.push(name);
  });
  var album = row.album || {};
  var name = label(album.title, 300);
  var song = { id: String(row.id), title: title, artists: names, version: versionOf(title, name),
    durationMs: millis(row.duration), releases: [] };
  if (name) {
    var release = { album: name, artworkUrl: cover(album.cover_xl) || cover(album.cover_big) };
    var date = album.release_date;
    if (/^(19|20)\d\d-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date) release.date = date;
    if (Number.isInteger(row.track_position) && row.track_position > 0 && row.track_position <= 999) release.trackNo = row.track_position;
    if (Number.isInteger(row.disk_number) && row.disk_number > 0 && row.disk_number <= 999) release.discNo = row.disk_number;
    song.releases.push(release);
  }
  return song;
}

function execute(input) {
  var result = request(API + '/search', { q: [input.title, input.artist].filter(Boolean).join(' '), limit: 10 });
  if (result.error) return result.error;
  var rows = result.data.data;
  if (!Array.isArray(rows)) return failure('invalidResponse').error;
  if (!rows.length) return Response.success([]);
  var found = new Map();
  rows.forEach(function (row) {
    var song = candidate(row);
    if (song && !found.has(song.id)) found.set(song.id, song);
  });
  if (!found.size) return failure('invalidResponse').error;
  var best = ranked(Array.from(found.values()), input)[0];
  // One optional lookup for the best candidate. Preserve search results on a failed detail.
  sleep(150);
  var detail = request(API + '/track/' + best.id, {});
  var extra = candidate(detail.data);
  if (extra && extra.id === best.id && extra.releases.length) found.set(best.id, extra);
  return Response.success(ranked(Array.from(found.values()), input));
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
