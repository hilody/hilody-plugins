var RADIO_SERVERS = [
    "https://de1.api.radio-browser.info",
    "https://at1.api.radio-browser.info",
    "https://nl1.api.radio-browser.info"
];
var RADIO_API_BASE = RADIO_SERVERS[0];
var CACHE_PREFIX = "rb:";

var ERROR_KIND = {
    AUTH: "auth",               // Station requires a password or token
    UNAVAILABLE: "unavailable", // Station does not exist or is offline
    UNSUPPORTED: "unsupported", // Unsupported audio format
    NETWORK: "network",         // Failed to connect to Radio Browser server
    INVALID_RESPONSE: "invalidResponse" // Invalid JSON response structure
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
// ids), so the URL travels base64url-encoded behind "stream:". stream.js
// decodes it back; no state is kept.
var B64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function base64UrlEncode(text) {
    var bytes = [];
    var str = String(text || "");
    for (var i = 0; i < str.length; i++) {
        var code = str.charCodeAt(i);
        // UTF-8 encode each code point (surrogates kept as bytes of their pair).
        if (code < 0x80) {
            bytes.push(code);
        } else if (code < 0x800) {
            bytes.push(0xC0 | (code >> 6), 0x80 | (code & 0x3F));
        } else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < str.length) {
            var next = str.charCodeAt(++i);
            var cp = 0x10000 + ((code - 0xD800) << 10) + (next - 0xDC00);
            bytes.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F), 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
        } else {
            bytes.push(0xE0 | (code >> 12), 0x80 | ((code >> 6) & 0x3F), 0x80 | (code & 0x3F));
        }
    }
    var out = "";
    for (var j = 0; j < bytes.length; j += 3) {
        var b0 = bytes[j];
        var b1 = j + 1 < bytes.length ? bytes[j + 1] : -1;
        var b2 = j + 2 < bytes.length ? bytes[j + 2] : -1;
        out += B64_ALPHABET.charAt(b0 >> 2);
        out += B64_ALPHABET.charAt(((b0 & 3) << 4) | (b1 < 0 ? 0 : b1 >> 4));
        if (b1 >= 0) out += B64_ALPHABET.charAt(((b1 & 15) << 2) | (b2 < 0 ? 0 : b2 >> 6));
        if (b2 >= 0) out += B64_ALPHABET.charAt(b2 & 63);
    }
    return out;
}

function base64UrlDecode(text) {
    var str = String(text || "");
    var bytes = [];
    var buffer = 0, bits = 0;
    for (var i = 0; i < str.length; i++) {
        var v = B64_ALPHABET.indexOf(str.charAt(i));
        if (v < 0) continue;
        buffer = (buffer << 6) | v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes.push((buffer >> bits) & 0xFF);
        }
    }
    var out = "";
    for (var j = 0; j < bytes.length;) {
        var b0 = bytes[j++];
        if (b0 < 0x80) {
            out += String.fromCharCode(b0);
        } else if (b0 >= 0xF0 && j + 2 < bytes.length + 1 && j + 2 <= bytes.length) {
            var cp = ((b0 & 7) << 18) | ((bytes[j] & 63) << 12) | ((bytes[j + 1] & 63) << 6) | (bytes[j + 2] & 63);
            j += 3;
            cp -= 0x10000;
            out += String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF));
        } else if (b0 >= 0xE0) {
            out += String.fromCharCode(((b0 & 15) << 12) | ((bytes[j] & 63) << 6) | (bytes[j + 1] & 63));
            j += 2;
        } else if (b0 >= 0xC0) {
            out += String.fromCharCode(((b0 & 31) << 6) | (bytes[j] & 63));
            j += 1;
        }
    }
    return out;
}

var DIRECT_STREAM_PREFIX = "stream:";

function directStreamId(url) {
    return DIRECT_STREAM_PREFIX + base64UrlEncode(url);
}

function directStreamUrl(id) {
    var text = String(id || "");
    if (text.indexOf(DIRECT_STREAM_PREFIX) !== 0) return "";
    var url = base64UrlDecode(text.substring(DIRECT_STREAM_PREFIX.length));
    return /^https?:\/\//i.test(url) ? url : "";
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
                    "User-Agent": "Hilody/1.0 (+https://github.com/hilody/hilody)"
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

    var title = cutTitle(trimText(station.name)) || "Radio Station";

    var country = trimText(station.country || "");
    var artist = country && country.toLowerCase() !== "radio" && country.toLowerCase() !== "radio browser" ? country : "";

    var extraParts = [];
    var bitrate = parseInt(station.bitrate, 10) || 0;
    if (bitrate > 0) {
        extraParts.push(bitrate + " kbps");
    } else if (station.codec) {
        extraParts.push(trimText(station.codec).toUpperCase());
    }
    if (station.tags) {
        var tagList = station.tags.split(",");
        for (var ti = 0; ti < tagList.length; ti++) {
            var t = trimText(tagList[ti]);
            if (!t) continue;
            if (/^\d+\s*kbps$/i.test(t)) continue;
            if ((artist && t.toLowerCase() === artist.toLowerCase()) || t.toLowerCase() === "radio browser") continue;
            extraParts.push(t);
            break;
        }
    }
    var extra = extraParts.join(" · ");

    // The app drops a non-https cover. Many stations list an http favicon
    // whose site also serves https, so try https first; else no cover.
    var artworkUrl = httpsOrEmpty(trimText(station.favicon || ""));
    var webUrl = station.homepage || ("https://www.radio-browser.info/history/" + id);

    // A live station has no duration, so the field is left out entirely.
    var card = {
        kind: "track",
        id: id,
        title: title,
        artists: artist ? [{ id: station.countrycode || "", title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (artist) card.artist = artist;
    if (extra) card.subtitle = extra;
    return card;
}

function parseTagCard(tagObj) {
    if (!tagObj) return null;
    var name = cutTitle(trimText(tagObj.name || tagObj.value || ""));
    if (!name) return null;

    var tag = trimText(tagObj.tag || name);
    if (!tag || tag === "." || tag === ".." || Array.from(tag).length > 200 || /^[a-z][a-z0-9+.-]*:\/\//i.test(tag) || tag.indexOf("//") === 0) return null;
    return {
        kind: "playlist",
        id: tag,
        title: name
    };
}

function parseCountryCard(countryObj) {
    if (!countryObj) return null;
    var name = cutTitle(trimText(countryObj.name || ""));
    if (!name || name === "." || name === ".." || Array.from(name).length > 192) return null;

    return {
        kind: "playlist",
        id: "country:" + name,
        title: name
    };
}

// Cut a title to 300 code points (the app drops longer card titles).
function cutTitle(text) {
    var chars = Array.from(String(text || ""));
    return chars.length > 300 ? chars.slice(0, 300).join("").trim() : String(text || "");
}
