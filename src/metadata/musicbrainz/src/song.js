var SEARCH_URL = 'https://musicbrainz.org/ws/2/recording';
var VARIOUS_ARTISTS_ID = '89ad4ac3-39f7-470e-963a-56509c546377';
var RETRY_WAITS = [3, 4, 6]; // seconds after each 503
var RUN_MS = 30000; // the app stops the run after this
var REQUEST_MS = 5000; // room left for one more request after a wait
var SPACING_MS = 1100; // MusicBrainz allows one request a second
var MAX_OUTPUT_BYTES = 250 * 1024; // the app refuses more than 256 KiB

function execute(input) {
  var res = search(input.title, input.artist);
  if (res.error) return res.error;
  var found = res.found;
  var list = [];
  for (var i = 0; i < found.length; i++) {
    var c = candidate(found[i], input);
    if (c) list.push(c);
  }
  // An answer whose every recording is unusable is a fault, not "no such song".
  if (found.length && !list.length) return invalid('no usable recording');

  list.sort(function (a, b) {
    return (b.matches - a.matches) || (a.noted - b.noted) || (b.official - a.official) || (a.order - b.order);
  });
  var out = list.slice(0, 10).map(function (c) { return c.data; });
  shrink(out);
  return Response.success(out);

  function candidate(rec, query) {
    if (!rec) return null;
    var artists = names(rec['artist-credit']);
    if (!rec.id || !rec.title || !artists.length) return null;
    var releases = releasesOf(rec);
    var data = { id: rec.id, title: rec.title, artists: artists, version: rec.disambiguation || '' };
    if (rec.length) data.durationMs = rec.length;
    data.releases = releases.map(function (r) { return r.data; });
    var wanted = fold(query.artist);
    var artistMatches = !wanted || wanted === fold(joined(rec['artist-credit'])) ||
      artists.some(function (a) { return fold(a) === wanted; });
    return {
      data: data,
      order: list.length,
      matches: fold(rec.title) === fold(query.title) && artistMatches ? 1 : 0,
      noted: rec.disambiguation ? 1 : 0,
      official: releases.some(function (r) { return r.official && !r.other; }) ? 1 : 0
    };
  }
}

function search(title, artist) {
  var query = 'recording:"' + escapeQuoted(title) + '"';
  if (artist) query += ' AND artist:"' + escapeQuoted(artist) + '"';
  // A famous song's live takes can fill all 25 places and hide the studio one.
  var skipLive = !/(^|[^\p{L}\p{M}\p{N}])live($|[^\p{L}\p{M}\p{N}])/iu.test(title);
  var start = Date.now();
  var fits = function (waitMs) { return Date.now() - start + waitMs + REQUEST_MS <= RUN_MS; };
  var refused = 0; // 503s of both queries together
  for (;;) {
    // A thrown fetch is left to the app: it must not turn into "no such song".
    var res = fetch(SEARCH_URL, {
      queries: { query: query + (skipLive ? ' AND NOT comment:live' : ''), fmt: 'json', limit: 25 }
    });
    if (res.ok) {
      var body;
      try {
        body = res.json();
      } catch (e) {
        body = null;
      }
      if (!body || !Array.isArray(body.recordings)) return { error: invalid('unreadable body') };
      // A null entry stays: it is broken data, not "no such song".
      var found = body.recordings.filter(function (r) { return !r || r.video !== true; });
      if (found.length || !skipLive) return { found: found };
      // Nothing without a live note: the song may only exist live, so ask once more.
      skipLive = false;
      if (!fits(SPACING_MS)) return { error: Response.error('MusicBrainz is too slow', { kind: 'server' }) };
      sleep(SPACING_MS);
      continue;
    }
    if (res.status === 429) return { error: busy(retryAfter(res)) };
    if (res.status !== 503) {
      return {
        error: res.status >= 500
          ? Response.error('MusicBrainz HTTP ' + res.status, { kind: 'server' })
          : invalid('HTTP ' + res.status)
      };
    }
    var after = retryAfter(res);
    if (refused >= RETRY_WAITS.length) return { error: busy(after) };
    var waitMs = Math.max(RETRY_WAITS[refused++], after || 0) * 1000;
    if (!fits(waitMs)) return { error: busy(after) };
    sleep(waitMs);
  }
}

function retryAfter(res) {
  var value = res.header('retry-after');
  return /^\d+$/.test(value || '') ? Number(value) : 0;
}

function busy(after) {
  return Response.error('MusicBrainz is busy', { kind: 'rateLimited', retryAfterSec: after || 10 });
}

function invalid(what) {
  return Response.error('MusicBrainz: ' + what, { kind: 'invalidResponse' });
}

function escapeQuoted(text) {
  return String(text).replace(/[\\"]/g, '\\$&');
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

function list(value) {
  return Array.isArray(value) ? value : [];
}

function credits(credit) {
  return list(credit).filter(Boolean);
}

function creditName(c) {
  return string(c.name) || string(c.artist && c.artist.name);
}

function names(credit) {
  return credits(credit).map(creditName).filter(Boolean);
}

function joined(credit) {
  return credits(credit).map(function (c) { return creditName(c) + string(c.joinphrase); }).join('');
}

// Releases best first, one per identical line, at most 50.
function releasesOf(rec) {
  var all = list(rec.releases).filter(function (r) { return r && r.title; }).map(release);
  all.sort(function (a, b) {
    return (b.official - a.official) || (a.other - b.other) || compareDates(a.data.date, b.data.date) || (a.order - b.order);
  });
  var seen = {};
  var albums = {};
  var first = [];
  var rest = [];
  all.forEach(function (r) {
    var d = r.data;
    var line = JSON.stringify([d.album, d.albumArtists, d.date, d.discNo, d.discTotal, d.trackNo, d.trackTotal]);
    if (seen[line]) return;
    seen[line] = true;
    // Every album gets a place before any album gets a second one.
    var album = JSON.stringify([d.album, d.albumArtists]);
    (albums[album] ? rest : first).push(r);
    albums[album] = true;
  });
  return first.concat(rest).slice(0, 50);
}

function release(r, order) {
  var data = { album: r.title };
  var artists = names(r['artist-credit']);
  if (artists.length) data.albumArtists = artists;
  if (r.date) data.date = r.date;
  var medium = r.media && r.media[0];
  if (medium) {
    if (typeof medium['track-offset'] === 'number') data.trackNo = medium['track-offset'] + 1;
    if (medium['track-count']) data.trackTotal = medium['track-count'];
    if (medium.position) data.discNo = medium.position;
  }
  // The number of discs in the release (MusicBrainz medium-list count).
  if (r.count) data.discTotal = r.count;
  var types = list(r['release-group'] && r['release-group']['secondary-types']);
  var various = credits(r['artist-credit']).some(function (c) {
    return c.name === 'Various Artists' || (c.artist && c.artist.id === VARIOUS_ARTISTS_ID);
  });
  var compilation = various || types.indexOf('Compilation') >= 0;
  if (compilation) data.compilation = true;
  // Not asked here: many release groups have no picture, and the app shows an icon.
  var group = string(r['release-group'] && r['release-group'].id);
  if (group) data.artworkUrl = 'https://coverartarchive.org/release-group/' + group + '/front-250';
  return {
    data: data,
    order: order,
    official: r.status === 'Official' ? 1 : 0,
    other: compilation || types.indexOf('Live') >= 0 ? 1 : 0
  };
}

// Earliest first; a release without a date comes after those with one.
function compareDates(a, b) {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a < b ? -1 : 1;
}

function shrink(candidates) {
  var bytes = jsonBytes(candidates);
  while (bytes > MAX_OUTPUT_BYTES) {
    var longest = candidates.reduce(function (a, b) { return b.releases.length > a.releases.length ? b : a; });
    if (!longest.releases.length) return;
    // Counted per dropped release (and its comma): recounting everything can use up the run.
    bytes -= jsonBytes(longest.releases.pop()) + (longest.releases.length ? 1 : 0);
  }
}

function jsonBytes(value) {
  return utf8Length(JSON.stringify(value));
}

function utf8Length(text) {
  var bytes = 0;
  for (var i = 0; i < text.length; i++) {
    var code = text.charCodeAt(i);
    // A surrogate pair is two units of two bytes each.
    bytes += code < 0x80 ? 1 : code < 0x800 || (code >= 0xd800 && code <= 0xdfff) ? 2 : 3;
  }
  return bytes;
}
