// Jellyfin Items API. Only use the configured server for authenticated GETs.
var TYPES = { track: 'Audio', album: 'MusicAlbum', artist: 'MusicArtist' };
var PAGE_SIZE = 20;

function fail(kind, message, delay) {
  var options = { kind: kind };
  if (delay != null) options.retryAfterSec = delay;
  return { kind: kind, failure: Response.error(message, options) };
}

function invalid() {
  return fail('invalidResponse', 'Invalid Jellyfin reply');
}

function server() {
  return (localConfig.getItem('server') || '').trim().replace(/\/+$/, '');
}

function get(path, queries, timeout) {
  var base = server();
  var token = (localConfig.getItem('accessToken') || '').trim();
  if (!/^https?:\/\/[^/?#@\\\s]+(?:\/[^?#\\\s]*)?$/i.test(base) || !/^[a-zA-Z0-9._~-]+$/.test(token)) {
    return fail('auth', 'Check the Jellyfin server and user access token');
  }
  var res;
  try {
    res = fetch(base + path, {
      timeout: timeout,
      headers: { Authorization: 'MediaBrowser Token="' + token + '"' },
      queries: queries || {}
    });
  } catch (e) {
    return fail('network', 'Cannot reach Jellyfin');
  }
  if (res.status === 401) return fail('auth', 'Jellyfin refused the access token');
  if (res.status === 403 || res.status === 404) return fail('unavailable', 'Jellyfin item unavailable');
  if (res.status === 429 || res.status === 503) {
    var after = res.header('retry-after');
    return fail('rateLimited', 'Jellyfin is busy', /^\d+$/.test(after || '') ? Number(after) : 60);
  }
  if (res.status !== 200) return fail('server', 'Jellyfin HTTP ' + res.status);
  try {
    var data = res.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? { data: data } : invalid();
  } catch (e) {
    return invalid();
  }
}

function idOK(value) {
  return typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
}

function text(value, max) {
  return typeof value === 'string' ? Array.from(value.trim()).slice(0, max).join('') : '';
}

function credit(row) {
  var name = text(row && row.Name, 200);
  if (!name) return null;
  var value = { title: name };
  if (idOK(row.Id)) value.id = row.Id;
  return value;
}

function card(row, kind) {
  if (!row || row.Type !== TYPES[kind] || !idOK(row.Id)) return null;
  var title = text(row.Name, 300);
  if (!title) return null;
  var item = { id: row.Id, title: title, kind: kind };
  if (kind !== 'artist') {
    var credits = Array.isArray(row.ArtistItems) ? row.ArtistItems.map(credit).filter(Boolean).slice(0, 10) : [];
    var names = Array.isArray(row.Artists) ? row.Artists.map(function (n) { return text(n, 200); }).filter(Boolean) : [];
    if (credits.length) item.artists = credits;
    if (!names.length) names = credits.map(function (c) { return c.title; });
    var artist = text(names.join(', ') || row.AlbumArtist, 200);
    if (artist) item.artist = artist;
  }
  if (kind === 'track') {
    var ms = Number.isFinite(row.RunTimeTicks) ? Math.round(row.RunTimeTicks / 10000) : 0;
    if (ms > 0 && ms <= 86400000) item.durationMs = ms;
    var album = text(row.Album, 300);
    if (album) {
      item.album = { title: album };
      if (idOK(row.AlbumId)) item.album.id = row.AlbumId;
    }
  }
  // Images are fetched separately by the app, without credentials.
  var cover = row.ImageTags && row.ImageTags.Primary ? row.Id :
    (row.AlbumPrimaryImageTag && idOK(row.AlbumId) ? row.AlbumId : null);
  if (cover) {
    var url = server() + '/Items/' + cover + '/Images/Primary?maxWidth=600';
    if (url.length <= 2000 && /^[\x21-\x7e]+$/.test(url)) item.artworkUrl = url;
  }
  return item;
}

function page(kind, next, params, timeout) {
  if (!Object.prototype.hasOwnProperty.call(TYPES, kind) ||
      (next != null && (typeof next !== 'string' || !/^\d{1,9}$/.test(next)))) {
    return fail('unsupported', 'Unknown Jellyfin page');
  }
  var start = Number(next || 0);
  params.IncludeItemTypes = TYPES[kind];
  params.Recursive = true;
  params.Limit = PAGE_SIZE;
  params.StartIndex = start;
  var result = get('/Items', params, timeout);
  if (result.failure) return result;
  var rows = result.data.Items;
  var total = result.data.TotalRecordCount;
  if (!Array.isArray(rows) || !Number.isInteger(total) || total < 0) return invalid();
  var items = [];
  var seen = new Set();
  rows.forEach(function (row) {
    var value = card(row, kind);
    if (!value || seen.has(value.id)) return;
    items.push(value);
    seen.add(value.id);
  });
  if (rows.length && !items.length) return invalid();
  var end = start + rows.length;
  return { data: { items: items, next: rows.length && end < total ? String(end) : null } };
}

function detail(kind, input) {
  if (!idOK(input.id)) return Response.error('Invalid Jellyfin id', { kind: 'unsupported' });
  var data = {};
  if (!input.next) {
    var header = get('/Items/' + input.id);
    if (header.failure) return header.failure;
    var item = card(header.data, kind);
    if (!item || item.id !== input.id) return invalid().failure;
    data.info = { title: item.title, artist: item.artist, artists: item.artists, artworkUrl: item.artworkUrl };
    var year = header.data.ProductionYear;
    if (Number.isInteger(year) && year >= 1000 && year <= 9999) data.info.year = year;
  }
  var params = { SortBy: 'Album,ParentIndexNumber,IndexNumber,SortName', SortOrder: 'Ascending' };
  params[kind === 'album' ? 'ParentId' : 'ArtistIds'] = input.id;
  var tracks = page('track', input.next, params);
  if (tracks.failure) return tracks.failure;
  data.tracks = tracks.data.items;
  data.next = tracks.data.next;
  return Response.success(data);
}
