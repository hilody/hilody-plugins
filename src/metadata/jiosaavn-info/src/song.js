function failure(kind, delay) {
  var options = { kind: kind };
  if (delay != null) options.retryAfterSec = delay;
  return { error: Response.error('JioSaavn lookup failed', options) };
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

function cover(value) {
  if (typeof value !== 'string') return undefined;
  var url = value.replace(/^\/\//, 'https://').replace(/^http:\/\//, 'https://');
  return url.length <= 2000 && /^https:\/\/(?:c\.saavncdn\.com|c\.sop\.saavncdn\.com)\/[\x21-\x7e]+$/i.test(url) ? url : undefined;
}

// Decode only once. Keep punctuation in names, including commas and ampersands.
function decode(value) {
  var entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  if (typeof value !== 'string') return '';
  return value.replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-f]+);/gi, function (raw, key) {
    if (key[0] !== '#') return entities[key.toLowerCase()];
    var code = Number(key.slice(1).replace(/^x/i, '0x'));
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '';
  });
}

function execute(input) {
  var query = [input.title, input.artist].filter(Boolean).join(' ').normalize('NFC');
  var result = request('https://www.jiosaavn.com/api.php', {
    __call: 'search.getResults', _format: 'json', _marker: 0, api_version: 4,
    ctx: 'web6dot0', q: query, p: 1, n: 10
  });
  if (result.error) return result.error;
  var rows = result.data.results;
  if (!Array.isArray(rows)) return failure('invalidResponse').error;
  var found = [];
  var seen = new Set();
  rows.forEach(function (row) {
    if (!row || row.type !== 'song' || typeof row.id !== 'string' ||
        !/^[\w-]{1,256}$/.test(row.id) || seen.has(row.id)) return;
    var info = row.more_info || {};
    var title = label(decode(row.title), 300);
    var map = info.artistMap || {};
    // Keep the credited names intact. A composer alone is not a performer.
    var artists = [];
    [map.primary_artists, map.featured_artists].forEach(function (group) {
      if (!Array.isArray(group)) return;
      group.forEach(function (person) {
        var name = person && label(decode(person.name), 300);
        if (name && artists.indexOf(name) < 0 && artists.length < 20) artists.push(name);
      });
    });
    if (!title || !artists.length || jsonBytes(title + artists.join(', ')) > 2048) return;
    var album = label(decode(info.album), 300);
    var song = { id: row.id, title: title, artists: artists, releases: [],
      version: versionOf(title, album), durationMs: millis(info.duration) };
    if (album) {
      var release = { album: album, artworkUrl: cover(string(row.image).replace(/-150x150\.jpg$/, '-500x500.jpg')) };
      if (/^(19|20)\d\d$/.test(row.year)) release.date = String(row.year);
      song.releases.push(release);
    }
    found.push(song);
    seen.add(row.id);
  });
  if (rows.length && !found.length) return failure('invalidResponse').error;
  return Response.success(ranked(found, input));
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
