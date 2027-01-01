function failure(kind, delay) {
  var options = { kind: kind };
  if (delay != null) options.retryAfterSec = delay;
  return { kind: kind, error: Response.error('Deezer lookup failed', options) };
}

function request(url, queries, html, timeout) {
  var res;
  try {
    res = fetch(url, { queries: queries, timeout: timeout || 6500 });
  } catch (e) {
    return failure('network');
  }
  if (res.status === 429 || res.status === 503) {
    var after = res.header('retry-after');
    return failure('rateLimited', /^\d+$/.test(after || '') ? Number(after) : 60);
  }
  if (res.status === 401) return failure('auth');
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
var PAGE = 20;
var FILTERS = [
  { input: 'track', kind: 'track', title: 'Songs' },
  { input: 'album', kind: 'album', title: 'Albums' },
  { input: 'artist', kind: 'artist', title: 'Artists' },
  { input: 'playlist', kind: 'playlist', title: 'Playlists' }
];

function credit(object, key) {
  if (!object || !numericId(object.id)) return undefined;
  var title = label(object[key], key === 'name' ? 200 : 300);
  return title ? { id: String(object.id), title: title } : undefined;
}

// Select display fields explicitly. Search results also contain preview URLs.
function card(row, kind, album) {
  if (!row || row.type !== kind || !numericId(row.id)) return null;
  var title = label(kind === 'artist' ? row.name : row.title, 300);
  if (!title) return null;
  var value = { id: String(row.id), kind: kind, title: title,
    webUrl: 'https://www.deezer.com/' + kind + '/' + row.id };
  if (kind === 'track' || kind === 'album') {
    var artist = credit(row.artist, 'name');
    if (artist) {
      value.artist = artist.title;
      value.artists = [artist];
    } else if (kind === 'track') return null;
  }
  if (kind === 'track') {
    value.durationMs = millis(row.duration);
    var release = credit(row.album || album, 'title');
    if (release) {
      value.album = release;
    }
  }
  var picture = kind === 'track' ? row.album || album || {} : row;
  value.artworkUrl = cover(picture.cover_big) || cover(picture.picture_big) ||
    cover(picture.cover_medium) || cover(picture.picture_medium);
  return value;
}

function page(path, kind, next, query, album, timeout) {
  if (next != null && !/^\d{1,8}$/.test(next)) return failure('unsupported');
  var start = Number(next || 0);
  var params = { limit: PAGE, index: start };
  if (query) params.q = query;
  var response = request(API + path, params, false, timeout);
  if (response.error) return response;
  var rows = response.data.data;
  if (!Array.isArray(rows)) return failure('invalidResponse');
  var seen = new Set();
  var items = [];
  rows.forEach(function (row) {
    var value = card(row, kind, album);
    if (value && !seen.has(value.id)) {
      items.push(value);
      seen.add(value.id);
    }
  });
  if (rows.length && !items.length) return failure('invalidResponse');
  var end = start + rows.length;
  // Never follow a URL supplied by a result. Only the numeric offset travels.
  var more = rows.length && end < response.data.total && response.data.next;
  return { data: { items: items, next: more ? String(end) : null } };
}

function detail(kind, input) {
  if (!numericId(input.id)) return failure('unsupported').error;
  var path = '/' + kind + '/' + input.id;
  var result = request(API + path, {});
  if (result.error) return result.error;
  var header = card(result.data, kind);
  if (!header || header.id !== input.id) return failure('invalidResponse').error;
  var tracks = page(path + (kind === 'artist' ? '/top' : '/tracks'), 'track',
    input.next, null, kind === 'album' ? result.data : null);
  if (tracks.error) return tracks.error;
  var data = { tracks: tracks.data.items, next: tracks.data.next };
  if (!input.next) {
    data.info = { title: header.title, artist: header.artist, artworkUrl: header.artworkUrl, webUrl: header.webUrl };
    var year = Number(String(result.data.release_date || '').slice(0, 4));
    if (year >= 1000 && year <= 9999 && Number.isInteger(year)) data.info.year = year;
  }
  return Response.success(data);
}
