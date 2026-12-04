var RADIO_SERVERS = [
    "https://de1.api.radio-browser.info",
    "https://at1.api.radio-browser.info",
    "https://nl1.api.radio-browser.info"
];
var RADIO_API_BASE = RADIO_SERVERS[0];
var CACHE_PREFIX = "rb:";

var ERROR_KIND = {
    AUTH: "auth",               // Đài phát yêu cầu mật khẩu hoặc token riêng
    UNAVAILABLE: "unavailable", // Đài phát không tồn tại hoặc offline
    UNSUPPORTED: "unsupported", // Định dạng audio không hỗ trợ
    NETWORK: "network",         // Không kết nối được tới server Radio Browser
    INVALID_RESPONSE: "invalidResponse" // Cấu trúc JSON không đúng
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

// An https cover, or "" (the app drops an http one, so sending it is noise).
function httpsOrEmpty(url) {
    if (!url) return "";
    if (url.indexOf("https://") === 0) return url;
    if (url.indexOf("//") === 0) return "https:" + url;
    if (url.indexOf("http://") === 0) return "https://" + url.substring("http://".length);
    return "";
}

// A pasted stream URL is not a usable card id (the app refuses URL-shaped
// ids). A plain hash of the URL keys the card; stream.js maps it back with
// the same function.
function directStreamId(url) {
    var text = String(url || "");
    var hash = 5381;
    for (var i = 0; i < text.length; i++) {
        hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
    }
    return "stream:" + (hash >>> 0).toString(36) + ":" + text.length;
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

function fetchApi(path) {
    var cleanPath = path.startsWith("/") ? path : ("/" + path);
    for (var i = 0; i < RADIO_SERVERS.length; i++) {
        var url = RADIO_SERVERS[i] + cleanPath;
        try {
            var res = fetch(url, {
                headers: {
                    "Accept": "application/json",
                    "User-Agent": "Kanaru/1.0 (+https://github.com/hieu313/kanaru)"
                }
            });
            if (res && res.ok) {
                var json = safeJsonParse(res.text());
                if (json !== null) {
                    return { ok: true, data: json };
                }
            }
        } catch (e) {
            // try next server
        }
    }
    return { ok: false, data: null };
}

function parseRadioCard(station) {
    if (!station) return null;
    var id = station.stationuuid || station.changeuuid || "";
    if (!id && station.url) {
        id = station.url;
    }
    if (!id) return null;

    var title = trimText(station.name) || "Đài phát thanh";

    var artistParts = [];
    if (station.country) artistParts.push(trimText(station.country));
    if (station.tags) {
        var firstTag = trimText(station.tags.split(",")[0]);
        if (firstTag) artistParts.push(firstTag);
    }
    if (station.codec) artistParts.push(station.codec.toUpperCase());
    var artist = artistParts.join(" • ") || "Radio";

    // The app drops a non-https cover. Many stations list an http favicon
    // whose site also serves https, so try https first; else no cover.
    var artworkUrl = httpsOrEmpty(trimText(station.favicon || ""));
    var webUrl = station.homepage || ("https://www.radio-browser.info/history/" + id);

    // A live station has no duration, so the field is left out entirely.
    return {
        kind: "track",
        id: id,
        title: title,
        subtitle: artist,
        artist: artist,
        artists: [{ id: station.countrycode || "", title: artist }],
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
}

function parseTagCard(tagObj) {
    if (!tagObj) return null;
    var name = trimText(tagObj.name || tagObj.value || "");
    if (!name) return null;

    var tag = trimText(tagObj.tag || name);
    return {
        kind: "genre",
        id: tag,
        title: name,
        subtitle: tagObj.stationcount ? (tagObj.stationcount + " đài phát") : "Thể loại",
        genre: tag
    };
}

function parseCountryCard(countryObj) {
    if (!countryObj) return null;
    var name = trimText(countryObj.name || "");
    var code = trimText(countryObj.iso_3166_1 || countryObj.code || name);
    if (!name) return null;

    var count = countryObj.stationcount ? (countryObj.stationcount + " đài phát") : "Quốc gia";
    return {
        kind: "artist",
        id: name,
        title: name,
        subtitle: count,
        artist: name
    };
}
