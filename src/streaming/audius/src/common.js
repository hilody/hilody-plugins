var AUDIUS_API_BASE = "https://api.audius.co";
var AUDIUS_WEB_BASE = "https://audius.co";
var DEFAULT_APP_NAME = "Hilody";
var CACHE_PREFIX = "ad:";

var ERROR_KIND = {
    AUTH: "auth",               // Track is gated/NFT or requires USDC purchase
    UNAVAILABLE: "unavailable", // Track does not exist, was removed, or invalid ID
    UNSUPPORTED: "unsupported", // Track does not support streaming (is_streamable: false)
    NETWORK: "network",         // Network error, 5xx server error, or timeout
    INVALID_RESPONSE: "invalidResponse" // Unexpected response format from Audius API
};

function trimText(text) {
    return String(text || "").replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function getAppName() {
    try {
        if (typeof localConfig !== "undefined" && localConfig.getItem) {
            var configured = trimText(localConfig.getItem("appName") || "");
            if (configured) return configured;
        }
    } catch (e) {}
    return DEFAULT_APP_NAME;
}

function getStorage() {
    if (typeof cacheStorage !== "undefined" && cacheStorage) {
        return cacheStorage;
    }
    if (typeof localStorage !== "undefined" && localStorage) {
        return localStorage;
    }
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
            try {
                store.removeItem(CACHE_PREFIX + key);
            } catch (ignored) {}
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
        var entry = {
            e: Date.now() + (ttlMs || 60000),
            v: value
        };
        store.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (e) {
        // Ignored on QuotaExceededError or storage restrictions
    }
}

function cacheRemove(key) {
    var store = getStorage();
    if (!store) return;
    try {
        store.removeItem(CACHE_PREFIX + key);
    } catch (e) {}
}

// Artwork lives on rotating content-node hosts, which the app refuses (only
// manifest hosts are fetched). Content is addressed by id, so serve it from
// the stable declared host `creatornode.audius.co`, which answers with the
// image bytes directly (no redirect to another host).
var ARTWORK_HOST = "https://creatornode.audius.co";

function stableArtworkUrl(url) {
    var m = /\/content\/([^\/?#]+)\/(\d+x\d+)\.(?:jpg|jpeg|png|webp)(?:[?#].*)?$/i.exec(url);
    if (m) return ARTWORK_HOST + "/content/" + m[1] + "/" + m[2] + ".jpg";
    // Anything else is kept only when it is already on a declared host.
    return /^https:\/\/(?:[a-z0-9-]+\.)*audius\.co\//i.test(url) ? url : "";
}

function chooseArtworkUrl(artwork) {
    if (!artwork) return "";
    var url = typeof artwork === "string"
        ? artwork
        : (artwork["1000x1000"] || artwork["480x480"] || artwork["150x150"] || "");
    return url ? stableArtworkUrl(url) : "";
}

function isAudiusUrl(str) {
    return /^https?:\/\/(?:www\.)?audius\.co(?:\/|$)/i.test(trimText(str));
}

function extractTrackId(input) {
    var text = trimText(input);
    if (!text) return "";

    // Direct URL with /tracks/:id
    var trackMatch = text.match(/audius\.co\/tracks\/([A-Za-z0-9_-]+)/i);
    if (trackMatch && trackMatch[1]) {
        return trackMatch[1];
    }

    // Direct base58 or alphanumeric track ID (e.g. G0wyE, AK3w5q0, 98562)
    if (/^[A-Za-z0-9_-]{3,16}$/.test(text) && !/^(?:https?|tracks|playlist|album)$/i.test(text)) {
        return text;
    }

    return "";
}

function parseDurationMs(durationSec) {
    var n = Number(durationSec);
    if (isNaN(n) || n <= 0) return 0;
    return Math.round(n * 1000);
}

function parseTrackCard(track) {
    if (!track) return null;
    var id = track.id ? String(track.id) : (track.track_id ? String(track.track_id) : "");
    if (!id) return null;

    var title = trimText(track.title) || "Untitled";

    var artist = "";
    var userId = "";
    if (track.user) {
        artist = trimText(track.user.name || track.user.handle || "");
        if (track.user.id) userId = String(track.user.id);
    }
    if (!artist && track.artists && track.artists.length) {
        artist = trimText(track.artists[0].name || "");
    }
    if (artist.toLowerCase() === "audius") artist = "";

    var durationMs = parseDurationMs(track.duration);
    var artworkUrl = chooseArtworkUrl(track.artwork);
    var webUrl = track.permalink
        ? (AUDIUS_WEB_BASE + track.permalink)
        : (AUDIUS_WEB_BASE + "/tracks/" + id);

    var genre = trimText(track.genre || "");
    var plays = Number(track.play_count);

    var card = {
        kind: "track",
        id: id,
        title: title,
        artists: artist ? [{ id: userId, title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (artist) card.artist = artist;
    if (genre && genre.toLowerCase() !== artist.toLowerCase() && genre.toLowerCase() !== "audius") {
        card.subtitle = genre;
    }
    if (isFinite(plays) && plays > 0) card.plays = Math.floor(plays);
    if (durationMs > 0) card.durationMs = durationMs;
    return card;
}

function parsePlaylistCard(playlist) {
    if (!playlist) return null;
    var id = playlist.id ? String(playlist.id) : "";
    if (!id) return null;

    var title = trimText(playlist.playlist_name || playlist.title) || "Playlist";
    var artist = "";
    if (playlist.user) {
        artist = trimText(playlist.user.name || playlist.user.handle || "");
    }
    var knownArtist = artist && artist.toLowerCase() !== "audius" ? artist : "";

    var artworkUrl = chooseArtworkUrl(playlist.artwork);
    var webUrl = playlist.permalink
        ? (AUDIUS_WEB_BASE + playlist.permalink)
        : (AUDIUS_WEB_BASE + "/playlists/" + id);

    var card = {
        kind: "playlist",
        id: id,
        title: title,
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (knownArtist) card.artist = knownArtist;
    return card;
}

function parseUserCard(user) {
    if (!user) return null;
    var id = user.id ? String(user.id) : (user.handle ? String(user.handle) : "");
    if (!id) return null;

    var name = trimText(user.name || user.handle || "");
    var subs = followersText(user.follower_count);
    var artworkUrl = chooseArtworkUrl(user.profile_picture);
    var webUrl = user.handle ? (AUDIUS_WEB_BASE + "/" + user.handle) : (AUDIUS_WEB_BASE + "/users/" + id);

    var card = {
        kind: "artist",
        id: id,
        title: name || "Artist",
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (subs) card.subtitle = subs;
    return card;
}

// English compact count: 850, 12.4K, 12.4M, 1.2B. "" when unknown.
function compactCount(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return "";
    var units = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
    for (var i = 0; i < units.length; i++) {
        if (n < units[i][0]) continue;
        var v = Math.round(n / units[i][0] * 10) / 10;
        // Unit is chosen after rounding: 999,950 is "1M", not "1000K".
        if (v >= 1000 && i > 0) { v = 1; i--; }
        return String(v) + units[i][1];
    }
    return String(Math.floor(n));
}

// "12.4M followers", or "" when the count is unknown.
function followersText(n) {
    var c = compactCount(n);
    return c ? (c + " followers") : "";
}

// The list of a good answer, or { failure }: a failed load is not an empty list.
function audiusList(rsp) {
    if (!rsp.ok) {
        return { failure: Response.error("Audius HTTP " + rsp.status, { kind: ERROR_KIND.NETWORK }) };
    }
    var json = safeJsonParse(rsp.text());
    if (!json || !Array.isArray(json.data)) {
        return { failure: Response.error("Invalid Audius response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }
    return { list: json.data };
}
