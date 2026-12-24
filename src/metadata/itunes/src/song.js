// iTunes Search API (documented by Apple, no key, about 20 requests a minute).
// One result line is one song in one album.
// A second request (lookup) asks for the albums' own dates: the date on a song
// line belongs to the song. An album lookup cannot give has no date.
//
// Limits: Korean songs come back with Latin names, and a Chinese title with a
// Latin artist name may come back with the artist in Chinese.
var SEARCH_URL = 'https://itunes.apple.com/search';
var LOOKUP_URL = 'https://itunes.apple.com/lookup';
// Ten candidates seldom name more albums; the rest stay undated.
var LOOKUP_MAX = 100;
// A fetch that runs out of the run's time loses the songs already found, so the
// lookup gets its own limit and is skipped after a slow search.
var LOOKUP_TIMEOUT = 8000;
var LOOKUP_LATEST = 18000;
// "Various Artists" as the storefronts used here may write it.
var VARIOUS = /^(various artists|ヴァリアス・アーティスト|여러 아티스트|群星|華語群星|华语群星|華語羣星|nhiều nghệ sĩ)$/i;

function execute(input) {
  var started = Date.now();
  var term = input.artist ? input.title + ' ' + input.artist : input.title;
  var text = input.title + ' ' + input.artist;
  var han = /\p{Script=Han}/u.test(text);
  var country = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'jp'
    : /\p{Script=Hangul}/u.test(text) ? 'us' : han ? 'tw' : 'vn';
  var got = search(term, country);
  if (!got.error && !got.rows.length && country !== 'us') {
    country = country === 'tw' ? 'jp' : 'us';
    got = search(term, country);
  }
  if (got.error) return got.error;

  var songs = got.rows.map(row).filter(Boolean);
  // Lines that are all unusable are a fault, not "no such song".
  if (got.rows.length && !songs.length) return invalid('no usable result');
  var out = ranked(merge(songs), input);
  addDates(out, country, Date.now() - started <= LOOKUP_LATEST);
  return Response.success(out);
}

// Dates the releases from one album lookup. Its failure only costs the dates.
function addDates(candidates, country, inTime) {
  var releases = candidates.reduce(function (all, c) { return all.concat(c.releases); }, []);
  var ids = releases.map(function (r) { return r.albumId; }).filter(function (id, i, all) {
    return id && all.indexOf(id) === i;
  }).slice(0, LOOKUP_MAX);
  var dates = {};
  if (ids.length && inTime) {
    try {
      var res = fetch(LOOKUP_URL, { queries: { id: ids.join(','), country: country }, timeout: LOOKUP_TIMEOUT });
      if (res.ok) {
        res.json().results.forEach(function (album) {
          if (album && album.wrapperType === 'collection') dates[album.collectionId] = albumDate(album.releaseDate);
        });
      }
    } catch (e) {
      // No dates.
    }
  }
  releases.forEach(function (r) {
    if (dates[r.albumId]) r.date = dates[r.albumId];
    delete r.albumId;
  });
  shrink(candidates);
}

function albumDate(value) {
  var date = string(value).slice(0, 10);
  // 1905-06-28 is a filler date Apple was seen to use.
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || date < '1900' || date === '1905-06-28') return '';
  // January 1 usually stands for "only the year is known".
  return date.slice(4) === '-01-01' ? date.slice(0, 4) : date;
}

function search(term, country) {
  // A thrown fetch is left to the app: it must not turn into "no such song".
  var res = fetch(SEARCH_URL, {
    queries: { term: term, country: country, media: 'music', entity: 'song', limit: 50 }
  });
  // Apple answers 403 as well as 429 when there are too many requests.
  if (res.status === 403 || res.status === 429 || res.status === 503) {
    var after = res.header('retry-after');
    return { error: Response.error('iTunes is busy', {
      kind: 'rateLimited', retryAfterSec: /^\d+$/.test(after || '') ? Number(after) : 60
    }) };
  }
  if (res.status >= 500) return { error: Response.error('iTunes HTTP ' + res.status, { kind: 'server' }) };
  if (!res.ok) return { error: invalid('HTTP ' + res.status) };
  var body;
  try {
    body = res.json();
  } catch (e) {
    body = null;
  }
  if (!body || !Array.isArray(body.results)) return { error: invalid('unreadable body') };
  // Music videos are not songs; a null entry stays, it is broken data.
  return { rows: body.results.filter(function (r) { return !r || !r.kind || r.kind === 'song'; }) };
}

function invalid(what) {
  return Response.error('iTunes: ' + what, { kind: 'invalidResponse' });
}

function row(r) {
  if (!r || !positive(r.trackId) || !string(r.trackName) || !string(r.artistName)) return null;
  var album = string(r.collectionName);
  var song = {
    id: String(r.trackId),
    title: r.trackName,
    // Kept as one name: a band may have "&" or "," in it, and the app splits.
    artists: [r.artistName],
    version: versionOf(r.trackName, album),
    releases: []
  };
  if (positive(r.trackTimeMillis)) song.durationMs = r.trackTimeMillis;
  if (!album) return song;
  var albumArtist = string(r.collectionArtistName) || r.artistName;
  var release = { album: album, albumArtists: [albumArtist] };
  // Kept for the lookup, removed from the answer.
  if (positive(r.collectionId)) release.albumId = r.collectionId;
  ['trackNumber:trackNo', 'trackCount:trackTotal', 'discNumber:discNo', 'discCount:discTotal'].forEach(function (pair) {
    var names = pair.split(':');
    if (positive(r[names[0]])) release[names[1]] = r[names[0]];
  });
  if (VARIOUS.test(albumArtist)) release.compilation = true;
  // The size is part of the file name; 100 is too small for a list row.
  var art = string(r.artworkUrl100).replace('/100x100bb.', '/200x200bb.');
  if (/^https:/.test(art)) release.artworkUrl = art;
  song.releases.push(release);
  return song;
}

// The same title, artist and note within 2 seconds is one recording.
function merge(songs) {
  var groups = {};
  var out = [];
  songs.forEach(function (s) {
    var key = JSON.stringify([fold(s.title), fold(s.artists[0]), s.version]);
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
    } else if (s.releases.length) {
      same.releases.push(s.releases[0]);
    }
  });
  out.forEach(function (s) {
    var seen = {};
    // Compilations last; otherwise Apple's order.
    s.releases = s.releases.filter(function (r) {
      var line = JSON.stringify([r.album, r.albumArtists, r.discNo, r.discTotal, r.trackNo, r.trackTotal]);
      if (seen[line]) return false;
      return (seen[line] = true);
    }).sort(function (a, b) { return !!a.compilation - !!b.compilation; }).slice(0, 50);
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
