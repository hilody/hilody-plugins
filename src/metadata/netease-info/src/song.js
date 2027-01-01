// NetEase Cloud Music's own web API: no key or cookie, and no promise either.
var SEARCH_URL = 'https://music.163.com/api/cloudsearch/pc';

function execute(input) {
  var q = (input.artist ? input.title + ' ' + input.artist : input.title).normalize('NFC');
  // A thrown fetch is left to the app: it must not turn into "no such song".
  var res = fetch(SEARCH_URL, { queries: { s: q, type: 1, limit: 30 } });
  if (res.status === 429 || res.status === 503) return busy(res);
  if (res.status !== 200) {
    return res.status >= 500
      ? Response.error('NetEase HTTP ' + res.status, { kind: 'server' })
      : invalid('HTTP ' + res.status);
  }
  var json;
  try {
    json = res.json();
  } catch (e) {
    json = null;
  }
  if (!json || typeof json !== 'object') return invalid('unreadable body');
  // NetEase reports throttling in the body.
  if (json.code !== 200) {
    var text = string(json.msg) || string(json.message);
    if (json.code === -460 || json.code === -462 || json.code === 406 || /频繁|拥挤/.test(text)) return busy(res);
    return Response.error('NetEase code ' + json.code, { kind: 'server' });
  }
  var result = json.result;
  if (result === undefined || result === null) return Response.success([]);
  if (Array.isArray(result) || typeof result !== 'object') return invalid('no result');
  if (!result.songs && !result.songCount) return Response.success([]);
  if (!Array.isArray(result.songs) || (!result.songs.length && result.songCount)) return invalid('no songs');
  var found = result.songs.map(song).filter(Boolean);
  if (result.songs.length && !found.length) return invalid('no usable result');
  return Response.success(ranked(found, input));
}

function busy(res) {
  var after = res.header('retry-after');
  return Response.error('NetEase asked to slow down', {
    kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
  });
}

function invalid(what) {
  return Response.error('NetEase: ' + what, { kind: 'invalidResponse' });
}

function song(s) {
  if (!s || !positive(s.id) || !string(s.name)) return null;
  var artists = (Array.isArray(s.ar) ? s.ar : [])
    .map(function (a) { return string(a && a.name); })
    .filter(Boolean);
  if (!artists.length) return null;
  var album = string(s.al && s.al.name);
  var alias = (Array.isArray(s.alia) ? s.alia : []).map(string).join('\n');
  var out = { id: String(s.id), title: s.name, artists: artists, version: versionOf(s.name, album, alias), releases: [] };
  if (positive(s.dt)) out.durationMs = Math.round(s.dt);
  if (!album) return out;
  var release = { album: album };
  // Milliseconds; 0 means unknown. The day is the one in China (UTC+8).
  var time = new Date(positive(s.publishTime) ? s.publishTime + 8 * 3600000 : NaN);
  if (time.getUTCFullYear() <= 2100) {
    var date = time.toISOString().slice(0, 10);
    // January 1 usually stands for "only the year is known".
    release.date = date.slice(4) === '-01-01' ? date.slice(0, 4) : date;
  }
  var art = string(s.al.picUrl).replace(/^http:/, 'https:');
  if (/^https:/.test(art)) release.artworkUrl = art + '?param=200y200';
  if (positive(s.no)) release.trackNo = s.no;
  // "01", "2" or "1/2".
  var disc = /^(\d+)(?:\/(\d+))?$/.exec(string(s.cd));
  if (disc && Number(disc[1])) {
    release.discNo = Number(disc[1]);
    if (disc[2]) release.discTotal = Number(disc[2]);
  }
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
