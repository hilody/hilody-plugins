load("crypto.js");

var DEFAULT_SERVER = "https://demo.navidrome.org";
var CACHE_PREFIX = "subsonic:";
var SUBSONIC_API_VERSION = "1.16.1";
var CLIENT_NAME = "Hilody";

var ERROR_KIND = {
    AUTH: "auth",               // Invalid username/password, expired token, or insufficient permissions
    UNAVAILABLE: "unavailable", // Track does not exist on server
    UNSUPPORTED: "unsupported", // Unsupported format or parameter
    NETWORK: "network",         // Failed to connect to Subsonic / Navidrome server
    INVALID_RESPONSE: "invalidResponse" // Invalid response data format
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
    } catch (e) {}
}

function cacheRemove(key) {
    var store = getStorage();
    if (!store) return;
    try {
        store.removeItem(CACHE_PREFIX + key);
    } catch (e) {}
}

function cfg(key, fallback) {
    try {
        if (typeof localConfig !== "undefined" && localConfig.getItem) {
            var v = localConfig.getItem(key);
            if (typeof v === "string" && v.trim() !== "") return v.trim();
        }
    } catch (e) {}
    return fallback;
}

function getServerUrl() {
    var raw = cfg("serverUrl", DEFAULT_SERVER);
    raw = trimText(raw).replace(/\/+$/, "");
    if (!raw) return DEFAULT_SERVER;
    if (!/^https?:\/\//i.test(raw)) {
        raw = "http://" + raw;
    }
    return raw;
}

function generateSalt() {
    var chars = "0123456789abcdef";
    var s = "";
    for (var i = 0; i < 12; i++) {
        s += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return s;
}

function getAuthParams() {
    var user = cfg("username", "demo");
    var pass = cfg("password", "demo");
    var salt = generateSalt();
    var token = CryptoJS.MD5(pass + salt).toString();
    return {
        u: user,
        t: token,
        s: salt,
        v: SUBSONIC_API_VERSION,
        c: CLIENT_NAME,
        f: "json"
    };
}

function toQueryString(params) {
    var pairs = [];
    for (var k in params) {
        if (params.hasOwnProperty(k)) {
            var val = params[k];
            if (val !== null && val !== undefined && val !== "") {
                pairs.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(val)));
            }
        }
    }
    return pairs.join("&");
}

function subsonicGet(endpoint, params) {
    var baseUrl = getServerUrl();
    var cleanEndpoint = endpoint.replace(/^\/+/, "");
    if (!cleanEndpoint.startsWith("rest/")) {
        cleanEndpoint = "rest/" + cleanEndpoint;
    }

    var auth = getAuthParams();
    var allParams = {};
    for (var ak in auth) allParams[ak] = auth[ak];
    if (params) {
        for (var pk in params) allParams[pk] = params[pk];
    }

    var url = baseUrl + "/" + cleanEndpoint + "?" + toQueryString(allParams);

    var res;
    try {
        res = fetch(url, {
            headers: {
                "Accept": "application/json",
                "User-Agent": "Hilody/1.0 (+https://github.com/hilody/hilody)"
            }
        });
    } catch (e) {
        return { failure: Response.error("Failed to connect to Subsonic server: " + (e.message || String(e)), { kind: ERROR_KIND.NETWORK }) };
    }

    if (res.status === 401 || res.status === 403) {
        return { failure: Response.error("Subsonic server rejected authentication (HTTP " + res.status + ")", { kind: ERROR_KIND.AUTH }) };
    }

    if (res.status === 404) {
        return { failure: Response.error("Subsonic API endpoint not found on server (HTTP 404)", { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    if (res.status !== 200) {
        return { failure: Response.error("Subsonic server returned HTTP " + res.status, { kind: ERROR_KIND.NETWORK }) };
    }

    var json = safeJsonParse(res.text());
    if (!json || typeof json !== "object") {
        return { failure: Response.error("Subsonic server returned invalid JSON", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    var subRes = json["subsonic-response"];
    if (!subRes) {
        return { failure: Response.error("Response is missing the subsonic-response field", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    if (subRes.status === "failed") {
        var err = subRes.error || {};
        var code = Number(err.code || 0);
        var msg = err.message || "Unknown error from Subsonic server";

        if (code === 40 || code === 50 || code === 60) {
            return { failure: Response.error(msg + " (code " + code + ")", { kind: ERROR_KIND.AUTH }) };
        }
        if (code === 70) {
            return { failure: Response.error(msg + " (code 70)", { kind: ERROR_KIND.UNAVAILABLE }) };
        }
        if (code === 10 || code === 20) {
            return { failure: Response.error(msg + " (code " + code + ")", { kind: ERROR_KIND.UNSUPPORTED }) };
        }
        return { failure: Response.error(msg + " (code " + code + ")", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    return { data: subRes, auth: auth, baseUrl: baseUrl };
}

function extractSongId(input) {
    var text = trimText(input);
    if (!text) return "";

    // subsonic://song/{id}
    var uriMatch = text.match(/^subsonic:\/\/song\/([A-Za-z0-9_\-]+)/i);
    if (uriMatch && uriMatch[1]) {
        return uriMatch[1];
    }

    // Query param id=... in URL
    var idParamMatch = text.match(/[?&]id=([A-Za-z0-9_\-]+)/i);
    if (idParamMatch && idParamMatch[1]) {
        return idParamMatch[1];
    }

    // Raw alphanumeric ID (Subsonic/Navidrome IDs are usually 10-32 chars alphanumeric or hex)
    if (/^[A-Za-z0-9_\-]{3,64}$/.test(text) && !text.includes(" ")) {
        return text;
    }

    return "";
}

function parseTrackCard(song, baseUrl, auth) {
    if (!song) return null;
    var id = String(song.id || "");
    if (!id) return null;

    var title = trimText(song.title || "Unknown");
    var artist = trimText(song.artist || song.albumArtist || song.displayArtist || "");
    if (artist.toLowerCase() === "subsonic") artist = "";
    var artistId = String(song.artistId || "");
    var durationSec = Number(song.duration || 0);
    var durationMs = durationSec > 0 ? Math.round(durationSec * 1000) : 0;

    var artworkUrl = "";
    if (song.coverArt) {
        var authParams = auth || getAuthParams();
        var covParams = {
            id: song.coverArt,
            size: 1000
        };
        for (var k in authParams) covParams[k] = authParams[k];
        var root = baseUrl || getServerUrl();
        artworkUrl = root + "/rest/getCoverArt.view?" + toQueryString(covParams);
    }

    var albumName = trimText(song.album || "");
    var card = {
        kind: "track",
        id: id,
        title: title,
        artists: artist ? [{ id: artistId, title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: (baseUrl || getServerUrl()) + "/#"
    };
    if (artist) card.artist = artist;
    if (albumName) {
        card.album = albumName;
        if (song.albumId) card.albums = [{ id: String(song.albumId), title: albumName }];
    }
    if (durationMs > 0) card.durationMs = durationMs;
    return card;
}

function parseAlbumCard(album, baseUrl, auth) {
    if (!album) return null;
    var id = String(album.id || "");
    if (!id) return null;

    var title = trimText(album.name || album.title || "Album");
    var artist = trimText(album.artist || "");
    var year = album.year ? String(album.year).match(/\b(19|20)\d{2}\b/) : null;

    var artworkUrl = "";
    if (album.coverArt) {
        var authParams = auth || getAuthParams();
        var covParams = {
            id: album.coverArt,
            size: 1000
        };
        for (var k in authParams) covParams[k] = authParams[k];
        var root = baseUrl || getServerUrl();
        artworkUrl = root + "/rest/getCoverArt.view?" + toQueryString(covParams);
    }

    var card = {
        kind: "album",
        id: id,
        title: title,
        artworkUrl: artworkUrl,
        webUrl: (baseUrl || getServerUrl()) + "/#"
    };
    if (artist) card.artist = artist;
    if (year) card.subtitle = year[0];
    return card;
}

function parsePlaylistCard(pl, baseUrl, auth) {
    if (!pl) return null;
    var id = String(pl.id || "");
    if (!id) return null;

    var title = trimText(pl.name || pl.title || "Playlist");
    var artist = trimText(pl.owner || "");
    if (artist.toLowerCase() === "subsonic") artist = "";

    var artworkUrl = "";
    if (pl.coverArt) {
        var authParams = auth || getAuthParams();
        var covParams = {
            id: pl.coverArt,
            size: 1000
        };
        for (var k in authParams) covParams[k] = authParams[k];
        var root = baseUrl || getServerUrl();
        artworkUrl = root + "/rest/getCoverArt.view?" + toQueryString(covParams);
    }

    var card = {
        kind: "playlist",
        id: id,
        title: title,
        artworkUrl: artworkUrl,
        webUrl: (baseUrl || getServerUrl()) + "/#"
    };
    if (artist) card.artist = artist;
    return card;
}

function parseArtistCard(art, baseUrl, auth) {
    if (!art) return null;
    var id = String(art.id || "");
    if (!id) return null;

    var name = trimText(art.name || "Artist");
    var count = art.albumCount ? (art.albumCount + (Number(art.albumCount) === 1 ? " album" : " albums")) : "";

    var artworkUrl = "";
    if (art.coverArt || art.artistImageUrl) {
        var authParams = auth || getAuthParams();
        var covParams = {
            id: art.coverArt || art.artistImageUrl,
            size: 1000
        };
        for (var k in authParams) covParams[k] = authParams[k];
        var root = baseUrl || getServerUrl();
        artworkUrl = root + "/rest/getCoverArt.view?" + toQueryString(covParams);
    }

    var card = {
        kind: "artist",
        id: id,
        title: name,
        artworkUrl: artworkUrl,
        webUrl: (baseUrl || getServerUrl()) + "/#"
    };
    if (count) card.subtitle = count;
    return card;
}
