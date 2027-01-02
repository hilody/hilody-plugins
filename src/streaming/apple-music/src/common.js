var SEARCH_URL = 'https://itunes.apple.com/search';
var LOOKUP_URL = 'https://itunes.apple.com/lookup';
var RSS_URL = 'https://rss.marketingtools.apple.com/api/v2/{country}/music/most-played/{limit}/{kind}.json';
// `first`: how many of each kind a search without a filter shows.
var FILTERS = [
  { title: 'Songs', input: 'songs', kind: 'track', entity: 'song', limit: 50, first: 25 },
  { title: 'Albums', input: 'albums', kind: 'album', entity: 'album', limit: 50, first: 10 },
  { title: 'Artists', input: 'artists', kind: 'artist', entity: 'musicArtist', limit: 50, first: 10 }
];

function failure(kind, message, delay) {
  var options = { kind: kind };
  if (delay != null) options.retryAfterSec = delay;
  return { kind: kind, error: Response.error(message || 'Apple Music request failed', options) };
}
function retryAfter(res) {
  var value = res.header('retry-after');
  return /^\d+$/.test(value || '') ? Number(value) : 60;
}
function request(url, queries, timeout) {
  var res;
  try { res = fetch(url, { queries: queries || {}, timeout: timeout || 6500 }); }
  catch (e) { return failure('network'); }
  if (res.status === 403 || res.status === 429 || res.status === 503) return failure('rateLimited', 'Apple Music is busy', retryAfter(res));
  if (res.status === 404) return failure('unavailable', 'Apple Music item is unavailable');
  if (res.status !== 200) return failure('server', 'Apple Music HTTP ' + res.status);
  try {
    var data = res.json();
    if (!data || typeof data !== 'object' || Array.isArray(data)) return failure('invalidResponse');
    return { data: data };
  } catch (e) { return failure('invalidResponse'); }
}
function text(value, max) {
  if (typeof value !== 'string') return '';
  var out = value.replace(/\s+/g, ' ').trim();
  return Array.from(out).length <= max ? out : '';
}
function id(value) {
  var valueText = String(value == null ? '' : value);
  var match = /^(?:[a-z]{2}:)?([1-9]\d{0,15})$/.exec(valueText);
  return match ? match[1] : '';
}
function countryOf(value) {
  var match = /^(?:([a-z]{2}):)?[1-9]\d{0,15}$/.exec(String(value == null ? '' : value));
  return match && match[1] ? match[1] : 'vn';
}
function scopedId(value, country) {
  var raw = id(value), code = String(country || 'vn').toLowerCase();
  return raw ? (code === 'vn' ? raw : code + ':' + raw) : '';
}
function countryFor(value) {
  var s = String(value || '');
  if (/\p{Script=Hiragana}|\p{Script=Katakana}/u.test(s)) return 'jp';
  if (/\p{Script=Hangul}/u.test(s)) return 'us';
  if (/\p{Script=Han}/u.test(s)) return 'tw';
  return 'vn';
}
function image(value) {
  if (typeof value !== 'string') return undefined;
  var url = value.replace(/\/(?:30|60|100|200|300)x(?:30|60|100|200|300)bb\./, '/600x600bb.');
  return /^https:\/\/is[1-5]-ssl\.mzstatic\.com\/[\x21-\x7e]+$/.test(url) ? url : undefined;
}
function web(value, fallback) {
  return /^https:\/\/music\.apple\.com\/[\x21-\x7e]+$/.test(String(value || '')) ? value : fallback;
}
function artistParts(row, country) {
  var name = text(row.artistName, 200);
  var artistId = id(row.artistId);
  if (!name) return [];
  var artist = { title: name };
  if (artistId) artist.id = scopedId(artistId, country);
  return [artist];
}
function songCard(row, fallbackAlbum, country) {
  if (!row || row.wrapperType === 'collection' || !id(row.trackId)) return null;
  country = country || countryFromUrl(row.trackViewUrl || row.url) || 'vn';
  var title = text(row.trackName || row.name, 300), artistName = text(row.artistName, 200);
  if (!title || !artistName) return null;
  var out = { kind: 'track', id: scopedId(row.trackId || row.id, country), title: title, artist: artistName,
    artists: artistParts(row, country), artworkUrl: image(row.artworkUrl100 || row.artworkUrl60),
    webUrl: web(row.trackViewUrl || row.url, 'https://music.apple.com/' + country + '/song/' + id(row.trackId || row.id)) };
  if (typeof row.trackTimeMillis === 'number' && Number.isFinite(row.trackTimeMillis) && row.trackTimeMillis > 0 && row.trackTimeMillis < 86400000) out.durationMs = Math.round(row.trackTimeMillis);
  var albumId = id(row.collectionId || (fallbackAlbum && fallbackAlbum.id));
  var albumTitle = text(row.collectionName || (fallbackAlbum && fallbackAlbum.title), 300);
  if (albumTitle) out.album = albumId ? { id: scopedId(albumId, country), title: albumTitle } : { title: albumTitle };
  return out;
}
function countryFromUrl(value) {
  var match = /^https:\/\/music\.apple\.com\/([a-z]{2})(?:\/|$)/.exec(String(value || ''));
  return match ? match[1] : '';
}
function albumCard(row, country) {
  if (!row || !id(row.collectionId || row.id)) return null;
  country = country || countryFromUrl(row.collectionViewUrl || row.url) || 'vn';
  var title = text(row.collectionName || row.name, 300); if (!title) return null;
  var aid = id(row.collectionId || row.id), name = text(row.artistName, 200);
  var out = { kind: 'album', id: scopedId(aid, country), title: title, artworkUrl: image(row.artworkUrl100 || row.artworkUrl60),
    webUrl: web(row.collectionViewUrl || row.url, 'https://music.apple.com/' + country + '/album/' + aid) };
  if (name) { out.artist = name; out.artists = artistParts(row, country); }
  return out;
}
function artistCard(row, country) {
  var artistId = row && id(row.artistId);
  var title = row && text(row.artistName, 300);
  if (!artistId || !title) return null;
  country = country || countryFromUrl(row.artistLinkUrl) || 'vn';
  return { kind: 'artist', id: scopedId(artistId, country), title: title,
    webUrl: web(row.artistLinkUrl, 'https://music.apple.com/' + country + '/artist/' + artistId) };
}
function cards(rows, kind, country) {
  var seen = {}, out = [];
  (Array.isArray(rows) ? rows : []).forEach(function (row) {
    var card = kind === 'track' ? songCard(row, null, country) : kind === 'album' ? albumCard(row, country) : artistCard(row, country);
    if (card && !seen[card.id]) { seen[card.id] = true; out.push(card); }
  });
  return out;
}
function lookup(ids, entity) {
  if (!ids.length) return { data: { results: [] } };
  var country = countryOf(ids[0]);
  return request(LOOKUP_URL, { id: ids.map(id).join(','), country: country.toUpperCase(), entity: entity }, 9000);
}
function detailLookup(itemId, entity) { return lookup([itemId], entity); }
