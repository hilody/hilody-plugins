var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

var ERROR_KIND = {
    AUTH: "auth",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
    NETWORK: "network",
    INVALID_RESPONSE: "invalidResponse"
};

function trimText(str) {
    return String(str || "").replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function decodeHtml(html) {
    if (!html || typeof html !== "string") return "";
    return html
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, function(m, dec) { return String.fromCharCode(dec); })
        .replace(/&#x([0-9a-f]+);/gi, function(m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
        .trim();
}

function extractNicoId(str) {
    var text = trimText(str);
    if (!text) return "";

    // URL format: nicovideo.jp/watch/(sm|so|nm)?123
    var urlMatch = text.match(/nicovideo\.jp\/watch\/([a-zA-Z0-9_-]+)/i);
    if (urlMatch) return urlMatch[1];

    // Standard video code (sm123, so123, nm123)
    var codeMatch = text.match(/^((?:sm|so|nm)?\d+)$/i);
    if (codeMatch) {
        var id = codeMatch[1];
        if (/^\d+$/.test(id)) id = "sm" + id;
        return id;
    }

    return "";
}

function nicoGet(url, headers) {
    var reqHeaders = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json, text/plain, */*",
        "X-Frontend-Id": "6",
        "X-Frontend-Version": "0"
    };
    if (headers) {
        for (var k in headers) {
            if (Object.prototype.hasOwnProperty.call(headers, k)) reqHeaders[k] = headers[k];
        }
    }

    var res = fetch(url, {
        method: "GET",
        headers: reqHeaders,
        timeout: 15000
    });

    if (!res.ok) {
        var msg = "NicoNico HTTP " + res.status;
        if (res.status === 429) {
            return { failure: Response.error(msg, { kind: ERROR_KIND.NETWORK, retryAfterSec: 5 }) };
        }
        return { failure: Response.error(msg, { kind: ERROR_KIND.NETWORK }) };
    }

    return { res: res };
}

// Value of cookie [name] from the response's Set-Cookie header(s). The runtime
// joins repeated Set-Cookie headers with ", ", and Expires dates hold ", " too,
// so the name is matched only at the start or right after a ", " separator.
function readSetCookie(res, name) {
    if (!res) return "";
    var raw = "";
    try {
        if (typeof res.header === "function") raw = res.header("set-cookie") || "";
        if (!raw && res.headers) raw = res.headers["set-cookie"] || "";
    } catch (e) {
        return "";
    }
    var re = new RegExp("(?:^|,\\s*)" + name + "=([^;,\\s]*)");
    var m = String(raw).match(re);
    return (m && m[1]) ? m[1] : "";
}

// Storage helpers (Quota-safe < 64 KiB)
var CACHE_PREFIX = "nico:";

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
        var entry = {
            v: value,
            e: Date.now() + (ttlMs || 300000)
        };
        store.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (quotaError) {}
}

function compactCount(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return "";
    var units = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
    for (var i = 0; i < units.length; i++) {
        if (n < units[i][0]) continue;
        var v = Math.round(n / units[i][0] * 10) / 10;
        if (v >= 1000 && i > 0) { v = 1; i--; }
        return String(v) + units[i][1];
    }
    return String(Math.floor(n));
}

function chooseNicoThumbnail(thumb) {
    if (!thumb || typeof thumb !== "object") return "";
    var keys = ["ogp", "player", "nHdUrl", "largeUrl", "middleUrl", "listingUrl", "url"];
    for (var i = 0; i < keys.length; i++) {
        var u = thumb[keys[i]];
        if (typeof u === "string" && /^https:\/\/(?:img|nicovideo)\.cdn\.nimg\.jp\//i.test(u)) {
            return u;
        }
    }
    return typeof thumb.url === "string" ? thumb.url : "";
}

function parseNicoSnapshotItem(item) {
    if (!item || !item.contentId) return null;
    var contentId = String(item.contentId).trim();
    var title = decodeHtml(item.title || contentId);
    var durationSec = parseInt(item.lengthSeconds || "0", 10) || 0;
    var artworkUrl = item.thumbnailUrl || "";

    var artist = "NicoNico Producer";
    if (item.categoryTags) {
        artist = item.categoryTags;
    } else if (item.tags && typeof item.tags === "string") {
        var tagArr = item.tags.split(" ");
        if (tagArr.length > 0 && tagArr[0]) artist = tagArr[0];
    }

    var views = compactCount(item.viewCounter);
    var card = {
        kind: "track",
        id: contentId,
        title: cutTitle(trimText(title)) || contentId,
        artist: artist,
        artists: [{ id: "", title: artist }],
        artworkUrl: artworkUrl,
        webUrl: "https://www.nicovideo.jp/watch/" + contentId
    };
    if (views) card.subtitle = views + " views";
    if (durationSec > 0) card.durationMs = durationSec * 1000;
    return card;
}

// Cut a title to 300 code points (the app drops longer card titles).
function cutTitle(text) {
    var chars = Array.from(String(text || ""));
    return chars.length > 300 ? chars.slice(0, 300).join("").trim() : String(text || "");
}
