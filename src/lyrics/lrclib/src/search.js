// search.js: search tracks on LRCLIB.
//
// input is {title, artist, album?, durationMs?} or {text}.
load('common.js');

function execute(input) {
  var candidates = [];
  var failure;

  if (input && typeof input.text === 'string' && input.text.trim() !== '') {
    var got = lrclibGet('/search?q=' + encodeURIComponent(input.text.trim()));
    if (got.failure) return got.failure;
    if (got.notFound) return Response.success([]);
    candidates = got.data;
    if (!Array.isArray(candidates)) return Response.error('Missing search results', { kind: 'invalidResponse' });
  } else if (input) {
    var title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) return Response.success([]);
    var artist = typeof input.artist === 'string' ? input.artist.trim() : '';

    var paths = [];
    if (artist !== '') {
      paths.push('/search?track_name=' + encodeURIComponent(title) + '&artist_name=' + encodeURIComponent(artist));
      paths.push('/search?q=' + encodeURIComponent(title + ' ' + artist));
    }
    paths.push('/search?q=' + encodeURIComponent(title));

    for (var i = 0; i < paths.length && candidates.length === 0; i++) {
      var res = lrclibGet(paths[i]);
      if (res.notFound) continue;
      var list = res.data;
      if (res.failure || !Array.isArray(list)) {
        failure = failure || res.failure || Response.error('Missing search results', { kind: 'invalidResponse' });
        continue;
      }
      candidates = list;
    }
  }

  var items = mapCandidates(candidates);
  if (!items.length && failure) return failure;
  return Response.success(items);
}

function mapCandidates(list) {
  var out = [];
  var seen = {};
  var tagged = [];

  for (var i = 0; i < list.length && out.length < 20; i++) {
    var item = list[i];
    if (!item || item.id == null) continue;

    var id = String(item.id).trim();
    if (!id || seen[id]) continue;

    var title = item.trackName || item.name || '';
    if (!title) continue;
    var artist = item.artistName || 'Unknown';

    var entry = {
      id: id,
      title: title.trim(),
      artist: artist.trim(),
    };

    if (item.albumName && typeof item.albumName === 'string' && item.albumName.trim() !== '') {
      entry.album = item.albumName.trim();
    }

    if (typeof item.duration === 'number' && item.duration > 0 && item.duration < 86400) {
      entry.durationMs = Math.round(item.duration * 1000);
    }

    // The host wants `lyrics` as a plain string (it tells synced from plain
    // itself). Instrumental items carry none, so lyrics.js answers for them.
    if (item.instrumental !== true) {
      if (typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim() !== '') {
        entry.lyrics = item.syncedLyrics.trim();
        if (typeof item.lyricsfile === 'string' && item.lyricsfile.indexOf('words:') >= 0) {
          tagged.push({ entry: entry, lyricsfile: item.lyricsfile });
        }
      } else if (typeof item.plainLyrics === 'string' && item.plainLyrics.trim() !== '') {
        entry.lyrics = item.plainLyrics.trim();
      }
    }

    seen[id] = true;
    out.push(entry);
  }

  addWordTimes(out, tagged);
  return out;
}

// The host caps the whole answer at 2 MiB: an entry that would pass it keeps
// its untagged lyrics.
function addWordTimes(out, tagged) {
  if (!tagged.length) return;
  var room = 2 * 1024 * 1024 - 1024 - utf8Length(JSON.stringify(out));
  for (var i = 0; i < tagged.length; i++) {
    var entry = tagged[i].entry;
    var plain = entry.lyrics;
    var lyrics = withWordTimes(plain, tagged[i].lyricsfile);
    var extra = utf8Length(JSON.stringify(lyrics)) - utf8Length(JSON.stringify(plain));
    if (extra <= room) {
      entry.lyrics = lyrics;
      room -= extra;
    }
  }
}
