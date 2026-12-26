var JIOSAAVN_API = "https://www.jiosaavn.com/api.php";
var JIOSAAVN_WEB = "https://www.jiosaavn.com";
var AAC_CDN_ORIGIN = "https://aac.saavncdn.com";
var JIO_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

var ERROR_KIND = {
    RATE_LIMITED: "rateLimited",
    INVALID_RESPONSE: "invalidResponse",
    SERVER: "server",
    AUTH: "auth",
    QUOTA: "quota",
    UNAVAILABLE: "unavailable",
    NETWORK: "network",
    UNSUPPORTED: "unsupported"
};

var CACHE_PREFIX = "jsv:";

function trimText(str) {
    return String(str == null ? "" : str).replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

var HTML_NAMED_ENTITIES = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: "\"",
    apos: "'",
    nbsp: " ",
    ndash: "-",
    mdash: "-",
    lsquo: "'",
    rsquo: "'",
    ldquo: "\"",
    rdquo: "\"",
    hellip: "..."
};

function decodeHtmlEntities(str) {
    var text = String(str == null ? "" : str);
    if (text.indexOf("&") === -1) return text;
    return text.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|([a-zA-Z]+));/g, function (match, dec, hex, named) {
        if (dec) {
            var code = parseInt(dec, 10);
            if (!isNaN(code) && code > 0 && code <= 0x10FFFF) {
                return String.fromCodePoint ? String.fromCodePoint(code) : String.fromCharCode(code);
            }
            return match;
        }
        if (hex) {
            var hcode = parseInt(hex, 16);
            if (!isNaN(hcode) && hcode > 0 && hcode <= 0x10FFFF) {
                return String.fromCodePoint ? String.fromCodePoint(hcode) : String.fromCharCode(hcode);
            }
            return match;
        }
        var lower = named.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(HTML_NAMED_ENTITIES, lower)) {
            return HTML_NAMED_ENTITIES[lower];
        }
        return match;
    });
}

function cleanText(str) {
    var decoded = decodeHtmlEntities(str);
    return trimText(
        decoded
            .replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
            .replace(/\s+/g, " ")
    );
}

function cleanMultilineText(str) {
    var text = String(str == null ? "" : str);
    text = text.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");
    text = decodeHtmlEntities(text);
    text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    text = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e]/g, "");
    text = text.replace(/\n{3,}/g, "\n\n");
    return trimText(text);
}

function getConfiguredLanguage() {
    var raw = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig && localConfig.getItem) {
            var val = localConfig.getItem("language");
            if (Array.isArray(val)) raw = val.join(",");
            else if (val != null) raw = String(val);
        }
    } catch (e) {}
    var cleaned = raw.toLowerCase().replace(/[^a-z,]/g, "").replace(/^,+|,+$/g, "").replace(/,{2,}/g, ",");
    return cleaned || "english,hindi";
}

function getPrimaryLanguage() {
    var langs = getConfiguredLanguage().split(",");
    return langs[0] || "english";
}

function getPreferredBitrate() {
    var raw = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig && localConfig.getItem) {
            raw = String(localConfig.getItem("quality") || "");
        }
    } catch (e) {}
    if (/96/.test(raw)) return 96;
    if (/160/.test(raw)) return 160;
    return 320;
}

function buildHeaders(languageOverride) {
    var lang = languageOverride || getConfiguredLanguage();
    return {
        "User-Agent": JIO_UA,
        "Accept": "application/json, text/plain, */*",
        "Referer": JIOSAAVN_WEB + "/",
        "Cookie": "L=" + encodeURIComponent(lang)
    };
}

function jioGet(callName, extraQueries, opts) {
    opts = opts || {};
    var queries = {
        __call: callName,
        api_version: "4",
        ctx: "web6dot0",
        _format: "json",
        _marker: "0"
    };
    if (extraQueries) {
        for (var k in extraQueries) {
            if (Object.prototype.hasOwnProperty.call(extraQueries, k) && extraQueries[k] !== undefined && extraQueries[k] !== null) {
                queries[k] = String(extraQueries[k]);
            }
        }
    }

    var res;
    try {
        res = fetch(JIOSAAVN_API, {
            method: "GET",
            headers: buildHeaders(opts.language),
            queries: queries
        });
    } catch (e) {
        var errName = e && e.name ? String(e.name) : "";
        var errMsg = e && e.message ? String(e.message) : String(e);
        if (errName === "RateLimitedError") {
            return {
                failure: Response.error("JioSaavn rate limited", {
                    kind: ERROR_KIND.RATE_LIMITED,
                    retryAfterSec: e.retryAfterSec || 5
                })
            };
        }
        return {
            failure: Response.error("JioSaavn network error: " + errMsg, { kind: ERROR_KIND.NETWORK })
        };
    }

    if (res.status === 429 || res.status === 503) {
        var retryHeader = trimText(res.header("retry-after") || "");
        return {
            failure: Response.error("JioSaavn rate limit (HTTP " + res.status + ")", {
                kind: ERROR_KIND.RATE_LIMITED,
                retryAfterSec: /^\d+$/.test(retryHeader) ? parseInt(retryHeader, 10) : 5
            })
        };
    }

    if (res.status === 0) {
        return { failure: Response.error("JioSaavn network error (HTTP 0)", { kind: ERROR_KIND.NETWORK }) };
    }

    if (res.status !== 200) {
        return { failure: Response.error("JioSaavn HTTP " + res.status, { kind: ERROR_KIND.SERVER }) };
    }

    var json = null;
    try {
        json = res.json();
    } catch (e) {
        return { failure: Response.error("Invalid JSON response from JioSaavn", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    if (json === null || typeof json !== "object") {
        return { failure: Response.error("Unexpected response type from JioSaavn", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    return { data: json };
}

// Storage / Cache helpers (quota-safe < 64 KiB)
function getStorage() {
    if (typeof cacheStorage !== "undefined" && cacheStorage) return cacheStorage;
    if (typeof localStorage !== "undefined" && localStorage) return localStorage;
    return null;
}

function cacheGet(key) {
    var store = getStorage();
    if (!store) return null;
    try {
        var raw = store.getItem(CACHE_PREFIX + key);
        if (!raw) return null;
        var entry = safeJsonParse(raw);
        if (!entry || !entry.e || entry.e < Date.now()) {
            try { store.removeItem(CACHE_PREFIX + key); } catch (ignored) {}
            return null;
        }
        return entry.v;
    } catch (e) {
        return null;
    }
}

function cacheSet(key, value, ttlMs) {
    var store = getStorage();
    if (!store) return;
    try {
        var entry = { v: value, e: Date.now() + (ttlMs || 300000) };
        store.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (ignored) {}
}

function cacheRemove(key) {
    var store = getStorage();
    if (!store) return;
    try { store.removeItem(CACHE_PREFIX + key); } catch (ignored) {}
}

// Prefixed ID helpers (never URL-shaped)
function makeId(kind, rawId) {
    var clean = trimText(rawId);
    if (!clean || /[:/\\]/.test(clean) || clean === "." || clean === "..") return "";
    return kind + ":" + clean;
}

function stripIdPrefix(id, expectedKind) {
    var s = trimText(id);
    if (!s) return "";
    if (expectedKind && s.indexOf(expectedKind + ":") === 0) {
        s = s.substring(expectedKind.length + 1);
    } else {
        s = s.replace(/^(?:song|album|playlist|artist):/, "");
    }
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(s)) return "";
    return s;
}

// URL & Artwork helpers
function safeHttpsUrl(url) {
    var s = trimText(url);
    if (!s) return "";
    if (s.indexOf("//") === 0) s = "https:" + s;
    else if (s.indexOf("http://") === 0) s = "https://" + s.substring(7);
    if (s.indexOf("https://") !== 0) return "";
    // Remove explicit :443 port if present
    s = s.replace(/^(https:\/\/[^\/:?#]+):443(?=[\/?#]|$)/i, "$1");
    // Reject userinfo or explicit port
    var hostMatch = s.match(/^https:\/\/([^\/?#]+)/i);
    if (!hostMatch) return "";
    var authority = hostMatch[1];
    if (authority.indexOf("@") !== -1 || authority.indexOf(":") !== -1) return "";
    // Percent-encode spaces and non-ASCII characters safely
    if (/[^\x21-\x7e]/.test(s)) {
        try {
            s = encodeURI(s);
        } catch (e) {
            return "";
        }
    }
    if (s.length > 2000 || /[^\x21-\x7e]/.test(s)) return "";
    return s;
}

function isAllowedArtworkHost(url) {
    var m = url.match(/^https:\/\/([^\/?#]+)/i);
    if (!m) return false;
    var host = m[1].toLowerCase();
    if (
        host === "c.saavncdn.com" ||
        host === "c.sop.saavncdn.com" ||
        host === "static.saavncdn.com" ||
        host === "www.jiosaavn.com" ||
        host === "jiosaavn.com" ||
        host === "www.saavn.com" ||
        host === "saavn.com"
    ) {
        return true;
    }
    if (host.length > 13 && host.slice(-13) === ".saavncdn.com") {
        var sub = host.slice(0, host.length - 13);
        if (sub.length > 0 && sub.indexOf(".") === -1) return true;
    }
    return false;
}

function upgradeArtworkUrl(url) {
    var safe = safeHttpsUrl(url);
    if (!safe) return "";
    // Upgrade 50x50 or 150x150 thumbnails to 500x500
    safe = safe.replace(/([-_])(?:50x50|150x150)\.(jpg|jpeg|png|webp)(?=$|[?#])/i, "$1500x500.$2");
    if (!isAllowedArtworkHost(safe)) return "";
    return safe;
}

// Validation helpers mirroring Hilody's card rules
var BAD_ARTIST_DURATION = /^\d{1,2}:\d{2}(?::\d{2})?$/;
var BAD_ARTIST_COMPACT = /^\d[\d.,]*\s*(?:K|M|B|T|N|Tr|Tỉ)$/i;
var BAD_ARTIST_METRIC = /^\d[\d.,\s]*(?:K|M|B|T|N|Tr|Tỉ)?\s*(?:views?|plays?|subscribers?|subs?|watching|videos?|tracks?|songs?|stations?|fans?|followers?)$/i;
var BAD_ARTIST_METRIC_WORD = /^(?:no\s+views?|views?|plays?|fans?|followers?)$/i;
var BAD_ARTIST_DATE = /^(?:(?:streamed|premiered|updated)\s+)?\d+\s*(?:s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|mos|month|months|y|yr|yrs|year|years)\s*ago$|^(?:today|yesterday|just\s+now)$/i;
var BAD_KIND_WORD = /^(?:track|song|video|videos|album|single|ep|playlist|artist|genre|music|radio|podcast|show)$/i;
var BAD_SOURCE_NAMES = /^(?:jiosaavn|saavn|jiosaavn\s+editor|saavn\s+editor|unknown|various\s+artists?)$/i;
var COUNT_ONLY_RE = /^\d[\d.,\s]*\s*(?:bài hát|bài|đài phát sóng|đài phát|đài|tracks?|songs?|stations?)$/i;
var SUBTITLE_KIND_ONLY_RE = /^(?:nghệ sĩ|album|playlist|danh sách phát|đĩa nhạc|đĩa đơn|single|ep|bài hát|track|song|video|artist|thể loại|genre)(?:\s*\(\d+\s*(?:bài hát|bài|tracks?|songs?)\))?$/i;

function isValidArtistName(name) {
    var s = cleanText(name).replace(/[,&\s]+$/, "").replace(/^[,&\s]+/, "");
    if (!s || s.length > 55) return false;
    if (BAD_SOURCE_NAMES.test(s)) return false;
    if (BAD_ARTIST_DURATION.test(s)) return false;
    if (BAD_ARTIST_COMPACT.test(s) || BAD_ARTIST_METRIC.test(s) || BAD_ARTIST_METRIC_WORD.test(s) || COUNT_ONLY_RE.test(s)) return false;
    if (BAD_ARTIST_DATE.test(s)) return false;
    if (BAD_KIND_WORD.test(s)) return false;
    if (/https?:\/\/|\bwww\./i.test(s)) return false;
    if (/,\s{2,}|,\s*&/.test(s)) return false;
    var clean = s.replace(/\b(?:ft|feat|mr|mrs|ms|dr|jr|sr|st|vs|vol|no|inc|ltd|co|prod)\./gi, "");
    if (clean.length > 25 && (/[a-z\u00C0-\u024F]{3,}\.\s+\S/i.test(clean) || /\s\S+.*\s\S+\.$/.test(clean))) {
        return false;
    }
    return true;
}

function normalizeArtistName(name) {
    return cleanText(name)
        .replace(/,\s*&/g, " &")
        .replace(/,\s{2,}/g, ", ")
        .replace(/[,&\s]+$/, "")
        .replace(/^[,&\s]+/, "");
}

function extractArtistsFromItem(item) {
    var info = (item && item.more_info && typeof item.more_info === "object") ? item.more_info : {};
    var map = (info.artistMap && typeof info.artistMap === "object") ? info.artistMap : {};

    var candidates = [];
    if (Array.isArray(map.primary_artists) && map.primary_artists.length) {
        candidates = candidates.concat(map.primary_artists);
    }
    if (Array.isArray(map.featured_artists) && map.featured_artists.length) {
        candidates = candidates.concat(map.featured_artists);
    }
    if (!candidates.length && Array.isArray(map.artists) && map.artists.length) {
        var singers = [];
        for (var a = 0; a < map.artists.length; a++) {
            var ar = map.artists[a];
            if (ar && (ar.role === "singer" || ar.role === "singers" || ar.role === "primary_artists")) {
                singers.push(ar);
            }
        }
        candidates = singers.length ? singers : map.artists;
    }

    var artists = [];
    var seen = {};
    for (var i = 0; i < candidates.length && artists.length < 10; i++) {
        var c = candidates[i];
        if (!c || typeof c !== "object") continue;
        var title = normalizeArtistName(c.name || c.title || "");
        if (!isValidArtistName(title)) continue;
        var key = title.toLowerCase();
        if (seen[key]) continue;
        seen[key] = true;
        var entry = { title: title };
        var aid = makeId("artist", c.id);
        if (aid) entry.id = aid;
        artists.push(entry);
    }

    // Fallback to more_info.music or subtitle prefix if artistMap was empty
    if (!artists.length) {
        var fallbackStr = "";
        if (typeof info.music === "string" && trimText(info.music)) {
            fallbackStr = info.music;
        } else if (typeof info.singers === "string" && trimText(info.singers)) {
            fallbackStr = info.singers;
        } else if (item && typeof item.subtitle === "string" && trimText(item.subtitle)) {
            var sub = cleanText(item.subtitle);
            var dashIdx = sub.indexOf(" - ");
            fallbackStr = dashIdx > 0 ? sub.substring(0, dashIdx) : sub;
        }
        if (fallbackStr) {
            var parts = fallbackStr.split(/\s*(?:,|&|\bft\.?\b|\bfeat\.?\b)\s*/i);
            for (var p = 0; p < parts.length && artists.length < 5; p++) {
                var pName = normalizeArtistName(parts[p]);
                if (!isValidArtistName(pName)) continue;
                var pKey = pName.toLowerCase();
                if (seen[pKey]) continue;
                seen[pKey] = true;
                artists.push({ title: pName });
            }
        }
    }

    // Build joined display string capped <= 95 chars so validate_source_output never flags it
    var displayNames = [];
    var totalLen = 0;
    for (var j = 0; j < artists.length; j++) {
        var n = artists[j].title;
        var addLen = displayNames.length ? (n.length + 2) : n.length;
        if (displayNames.length > 0 && totalLen + addLen > 95) break;
        displayNames.push(n);
        totalLen += addLen;
    }

    return {
        artist: displayNames.join(", "),
        // The app links names it finds in `artist`: send only those that fit.
        artists: artists.slice(0, displayNames.length)
    };
}

function isSafeSubtitle(sub, artist, album) {
    var s = cleanText(sub);
    if (!s || s.length > 100) return false;
    if (/^(?:và\s+|,\s*)/i.test(s)) return false;

    var lowerArtist = cleanText(artist || "").toLowerCase();
    var lowerAlbum = cleanText(album || "").toLowerCase();
    var artistParts = lowerArtist
        ? [lowerArtist].concat(lowerArtist.split(/\s*(?:,|&|\band\b|\bvà\b|\bx\b|\u00d7)\s*/i))
        : [];

    var segments = s.split(" · ");
    for (var i = 0; i < segments.length; i++) {
        var seg = trimText(segments[i]);
        if (!seg) return false;
        var low = seg.toLowerCase();
        if (low === "jiosaavn" || low === "saavn") return false;
        if (SUBTITLE_KIND_ONLY_RE.test(seg) || COUNT_ONLY_RE.test(seg)) return false;
        if (lowerAlbum && low === lowerAlbum) return false;
        for (var j = 0; j < artistParts.length; j++) {
            if (artistParts[j] && artistParts[j].length >= 2 && low === artistParts[j]) {
                return false;
            }
        }
    }
    return true;
}

function formatLanguageLabel(lang) {
    var s = cleanText(lang).toLowerCase();
    if (!s || s === "unknown" || s === "none") return "";
    return s.charAt(0).toUpperCase() + s.slice(1);
}

function parseIntSafe(val) {
    if (typeof val === "number" && isFinite(val)) return Math.floor(val);
    if (typeof val === "string" && /^\d+$/.test(trimText(val))) return parseInt(trimText(val), 10);
    return 0;
}

function parseYear(item) {
    var y = parseIntSafe(item && item.year);
    if (y >= 1000 && y <= 9999) return y;
    var rd = item && item.more_info && item.more_info.release_date;
    if (typeof rd === "string") {
        var m = rd.match(/^(\d{4})/);
        if (m) {
            var py = parseInt(m[1], 10);
            if (py >= 1000 && py <= 9999) return py;
        }
    }
    return 0;
}

function parseTrackCard(item) {
    if (!item || typeof item !== "object") return null;
    var rawId = trimText(item.id || "");
    var id = makeId("song", rawId);
    if (!id) return null;

    var title = cleanText(item.title || item.song || "");
    if (!title) return null;

    var info = (item.more_info && typeof item.more_info === "object") ? item.more_info : {};
    var extracted = extractArtistsFromItem(item);
    var artist = extracted.artist || "Unknown Artist";
    var artists = extracted.artists;

    var albumTitle = cleanText(info.album || "");
    var albumId = makeId("album", info.album_id);

    var durationSec = parseIntSafe(info.duration || item.duration);
    var plays = parseIntSafe(item.play_count);
    var artworkUrl = upgradeArtworkUrl(item.image || "");
    var webUrl = safeHttpsUrl(item.perma_url || "");
    var year = parseYear(item);

    var card = {
        kind: "track",
        id: id,
        title: title,
        artist: artist
    };
    if (artists.length) card.artists = artists;
    if (albumTitle) {
        card.album = albumTitle;
        if (albumId) card.albums = [{ id: albumId, title: albumTitle }];
    }
    if (durationSec > 0 && durationSec <= 86400) {
        card.durationMs = durationSec * 1000;
    }
    if (plays > 0) {
        card.plays = plays;
    }
    if (info.has_lyrics === "true" || info.has_lyrics === true) {
        card.hasLyrics = true;
    }
    if (artworkUrl) card.artworkUrl = artworkUrl;
    if (webUrl) card.webUrl = webUrl;
    if (year && isSafeSubtitle(String(year), artist, albumTitle)) {
        card.subtitle = String(year);
    }
    return card;
}

function parseAlbumCard(item) {
    if (!item || typeof item !== "object") return null;
    var rawId = trimText(item.id || item.albumid || "");
    var id = makeId("album", rawId);
    if (!id) return null;

    var title = cleanText(item.title || item.name || "");
    if (!title) return null;

    var extracted = extractArtistsFromItem(item);
    var artworkUrl = upgradeArtworkUrl(item.image || "");
    var webUrl = safeHttpsUrl(item.perma_url || "");
    var year = parseYear(item);
    var lang = formatLanguageLabel(item.language);

    var card = {
        kind: "album",
        id: id,
        title: title
    };
    if (extracted.artist) card.artist = extracted.artist;
    if (extracted.artists.length) card.artists = extracted.artists;
    if (artworkUrl) card.artworkUrl = artworkUrl;
    if (webUrl) card.webUrl = webUrl;

    var subParts = [];
    if (year) subParts.push(String(year));
    if (lang) subParts.push(lang);
    var sub = subParts.join(" · ");
    if (sub && isSafeSubtitle(sub, card.artist, title)) {
        card.subtitle = sub;
    }
    return card;
}

function parsePlaylistCard(item) {
    if (!item || typeof item !== "object") return null;
    var rawId = trimText(item.id || item.listid || "");
    var id = makeId("playlist", rawId);
    if (!id) return null;

    var title = cleanText(item.title || item.listname || item.name || "");
    if (!title) return null;

    var info = (item.more_info && typeof item.more_info === "object") ? item.more_info : {};
    var artworkUrl = upgradeArtworkUrl(item.image || "");
    var webUrl = safeHttpsUrl(item.perma_url || "");
    var lang = formatLanguageLabel(item.language || info.language);

    var card = {
        kind: "playlist",
        id: id,
        title: title
    };
    // Only set artist when it is a real non-JioSaavn creator name
    var creator = normalizeArtistName(info.firstname || "");
    if (creator && isValidArtistName(creator)) {
        card.artist = creator;
    }
    if (artworkUrl) card.artworkUrl = artworkUrl;
    if (webUrl) card.webUrl = webUrl;
    if (lang && isSafeSubtitle(lang, card.artist, title)) {
        card.subtitle = lang;
    }
    return card;
}

function parseArtistCard(item) {
    if (!item || typeof item !== "object") return null;
    var rawId = trimText(item.id || item.artistId || "");
    var id = makeId("artist", rawId);
    if (!id) return null;

    var title = cleanText(item.name || item.title || "");
    if (!title) return null;

    var artworkUrl = upgradeArtworkUrl(item.image || "");
    var rawWebUrl = item.perma_url || (item.urls && item.urls.overview) || "";
    var webUrl = safeHttpsUrl(rawWebUrl);

    var card = {
        kind: "artist",
        id: id,
        title: title
    };
    if (artworkUrl) card.artworkUrl = artworkUrl;
    if (webUrl) card.webUrl = webUrl;
    return card;
}

function parseEntityCard(item) {
    if (!item || typeof item !== "object") return null;
    var type = String(item.type || "").toLowerCase();
    if (type === "song") return parseTrackCard(item);
    if (type === "album") return parseAlbumCard(item);
    if (type === "playlist") return parsePlaylistCard(item);
    if (type === "artist") return parseArtistCard(item);
    return null;
}

function dedupeCards(list, maxCount) {
    var out = [];
    var seen = {};
    var limit = maxCount || 200;
    for (var i = 0; i < list.length && out.length < limit; i++) {
        var c = list[i];
        if (!c || !c.id || seen[c.id]) continue;
        seen[c.id] = true;
        out.push(c);
    }
    return out;
}
