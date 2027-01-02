load("crypto.js");

var ZING_API = "https://zingmp3.vn/api/v2";
var ZING_HOME = "https://zingmp3.vn/";
var ZING_LRC_PREFIX = "https://static-zmp3.zmdcdn.me/";
var SIGNED_KEYS = ["count", "ctime", "id", "page", "type", "version"];
var SESSION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
var CACHE_PREFIX = "zmp3:";

var ERROR_KIND = {
    AUTH: "auth",
    RESTRICTED: "restricted",
    UNAVAILABLE: "unavailable", // Bài hát không tồn tại, bị gỡ bản quyền hoặc ID sai
    NETWORK: "network",         // Lỗi kết nối ZingMP3, timeout hoặc rate limit
    INVALID_RESPONSE: "invalidResponse" // Sai chữ ký hoặc lỗi API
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

function cacheGet(key) {
    try {
        var raw = cacheStorage.getItem(CACHE_PREFIX + key);
        if (!raw) return null;
        var entry = safeJsonParse(raw);
        if (!entry || !entry.e || entry.e < Date.now()) {
            try {
                cacheStorage.removeItem(CACHE_PREFIX + key);
            } catch (ignored) {}
            return null;
        }
        return entry.v;
    } catch (e) {
        return null;
    }
}

function cacheSet(key, value, ttlMs) {
    try {
        var entry = {
            e: Date.now() + (ttlMs || 60000),
            v: value
        };
        cacheStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
    } catch (e) {}
}

function cacheRemove(key) {
    try {
        cacheStorage.removeItem(CACHE_PREFIX + key);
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

function zingSig(path, params, secret) {
    var p = "";
    for (var i = 0; i < SIGNED_KEYS.length; i++) {
        var k = SIGNED_KEYS[i];
        var v = params[k];
        if (v === null || v === undefined || v === "") continue;
        var pair = encodeURIComponent(k) + "=" + encodeURIComponent(String(v));
        p += pair;
    }
    var message = "/api/v2" + path + CryptoJS.SHA256(p).toString();
    return CryptoJS.HmacSHA512(message, secret).toString();
}

// The `timeout` left until `until`; none without a limit. The host ignores one under 1 ms.
function timeLeft(until) {
    return until ? Math.max(1, until - Date.now()) : undefined;
}

function zingSession(force, until) {
    if (!force) {
        var cached = localStorage.getItem("zmp3_rqid");
        var at = Number(localStorage.getItem("zmp3_rqidAt") || 0);
        if (cached && at > 0 && Date.now() - at < SESSION_MAX_AGE_MS) {
            return { rqid: cached, cached: true };
        }
    }

    var res = fetch(ZING_HOME, {
        timeout: timeLeft(until),
        headers: {
            "Accept": "text/html",
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        }
    });

    if (res.status !== 200) {
        return { failure: Response.error("HTTP " + res.status + " từ ZingMP3 home", { kind: res.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK }) };
    }

    var cookieStr = (res.header ? res.header("set-cookie") : (res.headers && res.headers["set-cookie"])) || "";
    var m = /(?:^|[;,]\s*)zmp3_rqid=([^;,\s]+)/.exec(cookieStr);
    if (!m) {
        return { failure: Response.error("ZingMP3 không cấp session cookie", { kind: ERROR_KIND.NETWORK }) };
    }

    function saveSession() {
        localStorage.setItem("zmp3_rqid", m[1]);
        localStorage.setItem("zmp3_rqidAt", String(Date.now()));
    }
    try {
        saveSession();
    } catch (e) {
        if (e.name !== "QuotaExceededError") throw e;
        // Old installations may still hold pages. Retry both fields together.
        localStorage.clear();
        saveSession();
    }
    return { rqid: m[1], cached: false };
}

function zingGet(path, params, timeout) {
    var apiKey = cfg("apiKey", "X5BM3w8N7MKozC0B85o4KMlzLZKhV00y");
    var secret = cfg("secretKey", "acOrvUS15XRW2o9JksiK1KgQ6Vbds8ZW");
    var version = cfg("version", "1.22.4");

    // `timeout` covers the session requests too.
    var until = timeout ? Date.now() + timeout : 0;

    var session = zingSession(false, until);
    if (session.failure) return session;

    var retried = false;
    for (;;) {
        var queries = {};
        for (var k in params) queries[k] = params[k];
        queries.ctime = String(Math.round(Date.now() / 1000));
        queries.version = version;
        queries.sig = zingSig(path, queries, secret);
        queries.apiKey = apiKey;

        var res = fetch(ZING_API + path, {
            timeout: timeLeft(until),
            queries: queries,
            headers: {
                "Cookie": "zmp3_rqid=" + session.rqid,
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
            }
        });

        if (res.status === 429 || res.status === 503) {
            return { failure: Response.error("ZingMP3 yêu cầu giãn tần suất gửi yêu cầu", { kind: ERROR_KIND.NETWORK }) };
        }
        if (res.status !== 200) {
            return { failure: Response.error("ZingMP3 phản hồi HTTP " + res.status, { kind: res.status === 401 ? ERROR_KIND.AUTH : ERROR_KIND.NETWORK }) };
        }

        var json = safeJsonParse(res.text());
        if (!json || typeof json !== "object") {
            return { failure: Response.error("Dữ liệu ZingMP3 trả về không phải JSON hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
        }

        if (json.err === -201 && session.cached && !retried) {
            retried = true;
            session = zingSession(true, until);
            if (session.failure) return session;
            continue;
        }

        if (json.err === -104) {
            return { failure: Response.error("ZingMP3 từ chối chữ ký (signature refused): vui lòng kiểm tra apiKey/secretKey", { kind: ERROR_KIND.INVALID_RESPONSE }) };
        }

        if (json.err !== 0) {
            var errorKind = path === "/song/get/streaming" && json.err === -1150
                ? ERROR_KIND.RESTRICTED
                : ERROR_KIND.INVALID_RESPONSE;
            return { failure: Response.error((json.msg || "Lỗi từ ZingMP3") + " (code " + json.err + ")", { kind: errorKind }) };
        }

        return { data: json.data && typeof json.data === "object" ? json.data : {} };
    }
}

function extractEncodeId(input) {
    var text = trimText(input);
    if (!text) return "";

    var urlMatch = text.match(/\/([A-Za-z0-9]{6,16})\.html/i);
    if (urlMatch && urlMatch[1]) {
        return urlMatch[1];
    }

    if (/^[A-Za-z0-9]{6,16}$/.test(text)) {
        return text;
    }

    return "";
}

function upgradeArtworkUrl(url) {
    if (!url) return "";
    var str = String(url);
    return str.replace(
        /^https?:\/\/photo-resize-zmp3\.zmdcdn\.me\/w\d+_r1x1_([a-z0-9]+)\//i,
        "https://photo-resize-zmp3.zmdcdn.me/w1080_r1x1_$1/"
    );
}

function zingNames(list) {
    return (Array.isArray(list) ? list : []).map(function (a) { return (a && a.name) || ""; })
        .filter(Boolean).join(", ");
}

// Where `name` stands as a whole entry of the comma-separated `line` (not inside another
// name), skipping the positions already `taken`; -1 when it does not.
function listedAt(line, name, taken) {
    for (var at = line.indexOf(name); name && at >= 0; at = line.indexOf(name, at + 1)) {
        if (!taken[at] && /(^|,)\s*$/.test(line.slice(0, at)) && /^\s*(,|$)/.test(line.slice(at + name.length))) return at;
    }
    return -1;
}

// One entry per artist of the API's list that the `line` shown names, in the line's order (a
// "Nhiều nghệ sĩ" line names none); the line itself when there is no list.
function zingArtists(list, line) {
    var people = Array.isArray(list) ? list : [];
    if (!people.length) return line ? [{ title: line }] : [];
    var found = [];
    var taken = {};
    for (var i = 0; i < people.length; i++) {
        var name = trimText((people[i] && people[i].name) || "");
        var at = listedAt(line, name, taken);
        if (at < 0) continue;
        taken[at] = true;
        found.push({ at: at, id: people[i].alias || people[i].id || "", title: name });
    }
    found.sort(function (a, b) { return a.at - b.at; });
    return found.map(function (a) { return a.id ? { id: String(a.id), title: a.title } : { title: a.title }; });
}

function parseTrackCard(s) {
    if (!s) return null;
    var id = s.encodeId || s.id || "";
    if (!id) return null;

    var title = trimText(s.title || "");
    if (!title) return null;

    var artist = trimText(s.artistsNames || "") || zingNames(s.artists);
    if (artist.toLowerCase() === "zingmp3") artist = "";
    var artistsList = zingArtists(s.artists, artist);

    var durationMs = (typeof s.duration === "number" && s.duration > 0) ? (s.duration * 1000) : 0;
    var artworkUrl = upgradeArtworkUrl(s.thumbnailM || s.thumbnail || "");
    var webUrl = s.link ? ("https://zingmp3.vn" + s.link) : ("https://zingmp3.vn/bai-hat/" + id + ".html");
    var albumTitle = s.album && s.album.title ? trimText(s.album.title) : "";
    var albumId = s.album ? String(s.album.encodeId || s.album.id || "") : "";

    var card = {
        kind: "track",
        id: id,
        title: title,
        artists: artistsList,
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (artist) card.artist = artist;
    if (albumTitle) {
        card.album = { title: albumTitle };
        if (albumId) card.album.id = albumId;
    }
    if (durationMs > 0) card.durationMs = durationMs;
    if (s.hasLyric === true) card.hasLyrics = true;
    return card;
}

function parsePlaylistCard(p) {
    if (!p) return null;
    var id = p.encodeId || p.id || "";
    if (!id) return null;

    var title = trimText(p.title || "");
    if (!title) return null;

    var artist = trimText(p.artistsNames || "") || zingNames(p.artists);
    if (artist.toLowerCase() === "zingmp3") artist = "";
    var artworkUrl = upgradeArtworkUrl(p.thumbnailM || p.thumbnail || "");
    var webUrl = p.link ? ("https://zingmp3.vn" + p.link) : ("https://zingmp3.vn/album/" + id + ".html");
    var yearMatch = p.releaseDate ? String(p.releaseDate).match(/\b(19|20)\d{2}\b/) : null;

    var card = {
        kind: "playlist",
        id: id,
        title: title,
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    if (artist) {
        card.artist = artist;
        card.artists = zingArtists(p.artists, artist);
    }
    if (yearMatch) card.subtitle = yearMatch[0];
    return card;
}

function parseArtistCard(a) {
    if (!a) return null;
    var id = a.alias || a.id || "";
    if (!id) return null;

    var name = trimText(a.name || "");
    if (!name) return null;

    var artworkUrl = upgradeArtworkUrl(a.thumbnailM || a.thumbnail || "");
    var webUrl = a.link ? ("https://zingmp3.vn" + a.link) : ("https://zingmp3.vn/nghe-si/" + id);

    var card = {
        kind: "artist",
        id: id,
        title: name,
        artworkUrl: artworkUrl,
        webUrl: webUrl
    };
    var followers = followersText(a.totalFollow);
    if (followers) card.subtitle = followers;
    return card;
}

// Vietnamese compact count: 850, 12,4 N (nghìn), 12,4 Tr (triệu), 1,2 Tỉ. "" when unknown.
function compactCountVi(n) {
    n = Number(n);
    if (!isFinite(n) || n <= 0) return "";
    var units = [[1e9, " Tỉ"], [1e6, " Tr"], [1e3, " N"]];
    for (var i = 0; i < units.length; i++) {
        if (n < units[i][0]) continue;
        var v = Math.round(n / units[i][0] * 10) / 10;
        // Unit is chosen after rounding: 999,950 is "1 Tr", not "1000 N".
        if (v >= 1000 && i > 0) { v = 1; i--; }
        return String(v).replace(".", ",") + units[i][1];
    }
    return String(Math.floor(n));
}

// "12,4 Tr người theo dõi", or "" when the count is unknown.
function followersText(n) {
    var c = compactCountVi(n);
    return c ? (c + " người theo dõi") : "";
}
