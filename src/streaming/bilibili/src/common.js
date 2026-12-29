var BILI_API_BASE = "https://api.bilibili.com";
var BILI_WEB_BASE = "https://www.bilibili.com";
var CACHE_PREFIX = "bili:";

var ERROR_KIND = {
    AUTH: "auth",               // Video requires VIP or login permissions
    UNAVAILABLE: "unavailable", // Video does not exist, is hidden, invalid ID, or geo-blocked
    UNSUPPORTED: "unsupported", // Video has no audio stream
    NETWORK: "network",         // Network error, WAF/risk block, rate limit, or HTTP 5xx
    INVALID_RESPONSE: "invalidResponse" // Bilibili API response structure changed
};

// Map a failed Bilibili JSON response to { kind, message } in English.
// Unknown codes stay INVALID_RESPONSE so callers never misclassify them as gone.
function biliApiError(json, fallbackMessage) {
    var fallback = fallbackMessage || "Invalid Bilibili response";
    if (!json || typeof json.code !== "number") {
        return { kind: ERROR_KIND.INVALID_RESPONSE, message: fallback };
    }
    var code = json.code;
    if (code === -404 || code === 62002 || code === 62004 || code === 62012 || code === -10403) {
        return {
            kind: ERROR_KIND.UNAVAILABLE,
            message: "Bilibili video is unavailable (code " + code + ")"
        };
    }
    if (code === -352 || code === -412 || code === -799) {
        return {
            kind: ERROR_KIND.NETWORK,
            message: "Bilibili request blocked or rate limited (code " + code + ")"
        };
    }
    return {
        kind: ERROR_KIND.INVALID_RESPONSE,
        message: code !== 0 ? (fallback + " (code " + code + ")") : fallback
    };
}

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

function extractBvid(input) {
    var text = trimText(input);
    if (!text) return "";

    var bvMatch = text.match(/\b(BV[a-zA-Z0-9]{10})\b/i);
    if (bvMatch && bvMatch[1]) {
        return bvMatch[1];
    }

    var avMatch = text.match(/\b(av\d+)\b/i);
    if (avMatch && avMatch[1]) {
        return avMatch[1];
    }

    return "";
}

// The API takes an old "av123" number as aid, never as bvid.
function videoParam(id) {
    var av = String(id).match(/^av(\d+)$/i);
    return av ? "aid=" + av[1] : "bvid=" + encodeURIComponent(id);
}

function parseDurationMs(duration) {
    if (!duration) return 0;
    if (typeof duration === "number") {
        return Math.round(duration * 1000);
    }
    var str = trimText(duration);
    if (/^\d+$/.test(str)) {
        return parseInt(str, 10) * 1000;
    }
    var parts = str.split(":");
    var sec = 0;
    for (var i = 0; i < parts.length; i++) {
        sec = sec * 60 + (parseInt(parts[i], 10) || 0);
    }
    return sec * 1000;
}

function chooseArtworkUrl(pic) {
    if (!pic) return "";
    var s = trimText(pic);
    if (s.indexOf("//") === 0) {
        s = "https:" + s;
    } else if (s.indexOf("http://") === 0) {
        // i0/i1/i2.hdslb.com serve https; the app drops an http cover.
        s = "https://" + s.substring("http://".length);
    }
    return s;
}

function stripHtml(html) {
    return String(html || "").replace(/<[^>]+>/g, "");
}

// The `timeout` left until `until`; none without a limit. The host ignores one under 1 ms.
function timeLeft(until) {
    return until ? Math.max(1, until - Date.now()) : undefined;
}

function getBilibiliCookie(until) {
    var store = getStorage();
    if (store) {
        var cached = store.getItem("bili_cookie");
        if (cached) return cached;
    }

    try {
        var res = fetch(BILI_WEB_BASE + "/", {
            timeout: timeLeft(until),
            headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            }
        });
        var setCookie = (res.header ? res.header("set-cookie") : (res.headers && res.headers["set-cookie"])) || "";
        var m = setCookie.match(/buvid3=([^;]+)/);
        var cookieVal = m ? ("buvid3=" + m[1]) : "buvid3=infoc";
        if (store) {
            try { store.setItem("bili_cookie", cookieVal); } catch (e) {}
        }
        return cookieVal;
    } catch (e) {
        return "buvid3=infoc";
    }
}

function fetchBili(url, options) {
    options = options || {};
    var headers = options.headers || {};
    headers["User-Agent"] = headers["User-Agent"] || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    headers["Referer"] = headers["Referer"] || (BILI_WEB_BASE + "/");
    // A caller's `timeout` covers the cookie request too.
    var until = options.timeout ? Date.now() + options.timeout : 0;
    if (!headers["Cookie"]) {
        headers["Cookie"] = getBilibiliCookie(until);
        if (until) options.timeout = timeLeft(until);
    }
    options.headers = headers;
    return fetch(url, options);
}

function parseTrackCard(item) {
    if (!item) return null;
    var bvid = item.bvid || (item.id ? String(item.id) : "");
    if (!bvid) return null;

    var title = stripHtml(item.title) || "Untitled";
    var artist = trimText(item.author || (item.owner && item.owner.name) || "");
    if (artist.toLowerCase() === "bilibili") artist = "";
    var mid = String(item.mid || (item.owner && item.owner.mid) || "");
    var durationMs = parseDurationMs(item.duration);
    var artworkUrl = chooseArtworkUrl(item.pic);
    var webUrl = item.arcurl || (BILI_WEB_BASE + "/video/" + bvid);

    var views = compactCount(item.play != null ? item.play : (item.stat && item.stat.view));
    var card = {
        kind: "track",
        id: bvid,
        title: title,
        artists: artist ? [{ id: mid, title: artist }] : [],
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (artist) card.artist = artist;
    if (views) card.subtitle = views + " views";
    // An unknown duration is left out, not sent as 0 (the app reads 0 as null).
    if (durationMs > 0) card.durationMs = durationMs;
    return card;
}

function parseUserCard(u) {
    if (!u) return null;
    var mid = u.mid ? String(u.mid) : "";
    if (!mid) return null;

    var name = trimText(u.uname || u.name || "");
    var artworkUrl = chooseArtworkUrl(u.upic || u.face);
    var webUrl = BILI_WEB_BASE + "/space/" + mid;

    var card = {
        kind: "artist",
        id: mid,
        title: name || "Creator",
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    var fans = followersText(u.fans);
    if (fans) card.subtitle = fans;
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
