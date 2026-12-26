var NCT_API = "https://graph.nhaccuatui.com/api/v1";
var NCT_APP_ID = "6";
var NCT_LRC_PREFIX = "https://lyric.nct.vn/";
var DEFAULT_DECRYPT_KEY = "Lyr1cjust4nct";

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

function buildHeaders(extra) {
    var h = {
        "x-nct-appid": NCT_APP_ID,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Referer": "https://www.nhaccuatui.com/",
        "Accept": "application/json, text/plain, */*"
    };
    if (extra) {
        for (var k in extra) {
            if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
        }
    }
    return h;
}

function nctGet(path, queries) {
    var url = NCT_API + path;
    var res = fetch(url, {
        method: "GET",
        headers: buildHeaders(),
        queries: queries || {}
    });

    if (res.status === 429 || res.status === 503) {
        var header = (res.header("retry-after") || "").trim();
        return {
            failure: Response.error("NhacCuaTui yêu cầu tạm dừng gửi request (rate limit)", {
                kind: ERROR_KIND.NETWORK,
                retryAfterSec: /^\d+$/.test(header) ? parseInt(header, 10) : 5
            })
        };
    }

    if (res.status !== 200) {
        return { failure: Response.error("NhacCuaTui HTTP " + res.status, { kind: ERROR_KIND.NETWORK }) };
    }

    var json = null;
    try {
        json = res.json();
    } catch (e) {
        return { failure: Response.error("NhacCuaTui phản hồi định dạng không hợp lệ", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    if (!json || typeof json !== "object") {
        return { failure: Response.error("Phản hồi không phải là đối tượng JSON", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    if (json.code === 224) {
        return { empty: true, data: null };
    }

    if (json.code !== 0 && json.code !== undefined) {
        var msg = json.msg ? (": " + json.msg) : "";
        return { failure: Response.error("NhacCuaTui mã lỗi " + json.code + msg, { kind: ERROR_KIND.UNAVAILABLE }) };
    }

    return { data: json.data !== undefined ? json.data : json };
}

// Storage / Cache helpers (Quota-safe < 64 KiB)
var CACHE_PREFIX = "nct:";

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
    } catch (quotaError) {
        // QuotaExceededError: safely ignore
    }
}

function cacheRemove(key) {
    var store = getStorage();
    if (!store) return;
    try {
        store.removeItem(CACHE_PREFIX + key);
    } catch (ignored) {}
}

function extractNctKey(str) {
    var text = trimText(str);
    if (!text) return "";

    // Direct key e.g. CTCrPh2Yblky or 1704876910JwGr (12-16 chars alphanumeric)
    if (/^[A-Za-z0-9]{12,16}$/.test(text)) {
        return text;
    }

    // Song URL: nhaccuatui.com/bai-hat/...key.html or /song/key
    var songMatch = text.match(/\/bai-hat\/[^\/]+\.([A-Za-z0-9]+)\.html/i);
    if (songMatch) return songMatch[1];
    var songKeyMatch = text.match(/\/song\/([A-Za-z0-9]+)/i);
    if (songKeyMatch) return songKeyMatch[1];

    // Playlist URL: nhaccuatui.com/playlist/...key.html or /playlist/key
    var plMatch = text.match(/\/playlist\/[^\/]+\.([A-Za-z0-9]+)\.html/i);
    if (plMatch) return plMatch[1];
    var plKeyMatch = text.match(/\/playlist\/([A-Za-z0-9]+)/i);
    if (plKeyMatch) return plKeyMatch[1];

    // Artist URL: nhaccuatui.com/artist/key or /nghe-si-...
    var arMatch = text.match(/\/artist\/([A-Za-z0-9]+)/i);
    if (arMatch) return arMatch[1];

    return "";
}

function upgradeArtworkUrl(url) {
    if (!url) return "";
    var str = String(url);
    if (!/^https?:\/\/image-cdn\.nct\.vn\//i.test(str)) return str;
    return str.replace(/^http:\/\//i, "https://").replace(/_\d+\.(jpg|jpeg|png|webp)(?=$|[?#])/i, "_720.$1");
}

// Where `name` stands as a whole entry of the comma-separated `line` (not inside another
// name), skipping the positions already `taken`; -1 when it does not.
function listedAt(line, name, taken) {
    for (var at = line.indexOf(name); name && at >= 0; at = line.indexOf(name, at + 1)) {
        if (!taken[at] && /(^|,)\s*$/.test(line.slice(0, at)) && /^\s*(,|$)/.test(line.slice(at + name.length))) return at;
    }
    return -1;
}

// `line` is the artist text shown; `artists` holds only listed people that line names, in its order.
function nctArtists(line, list, artistId) {
    if (!line) return [];
    if (!Array.isArray(list) || !list.length) {
        return [{ id: line.indexOf(",") < 0 ? String(artistId || "") : "", title: line }];
    }
    var found = [];
    var taken = {};
    for (var i = 0; i < list.length; i++) {
        var name = trimText((list[i] && list[i].name) || "");
        var at = listedAt(line, name, taken);
        taken[at] = true;
        if (at >= 0) found.push({ at: at, id: String(list[i].key || ""), title: name });
    }
    found.sort(function (a, b) { return a.at - b.at; });
    var out = [];
    var end = 0;
    for (var j = 0; j < found.length && out.length < 10; j++) {
        if (found[j].at < end) continue;
        out.push({ id: found[j].id, title: found[j].title });
        end = found[j].at + found[j].title.length;
    }
    return out;
}

function parseTrackCard(s) {
    if (!s || !s.key) return null;
    var title = trimText(s.name || s.title || "");
    if (!title) return null;

    var artist = trimText(s.artistName || "");
    if (!artist && Array.isArray(s.artist) && s.artist.length) {
        var names = [];
        for (var i = 0; i < s.artist.length; i++) {
            if (s.artist[i] && s.artist[i].name) names.push(s.artist[i].name);
        }
        artist = names.join(", ");
    }
    if (artist.toLowerCase() === "nhaccuatui") artist = "";

    var durationSec = typeof s.duration === "number" ? s.duration : 0;
    var artworkUrl = upgradeArtworkUrl(s.image || s.imageShare || s.avatar || "");
    var albumName = trimText(s.albumName || "");
    var albumId = String(s.albumKey || s.albumId || "");
    var genreName = trimText(s.genreName || "");

    var card = {
        kind: "track",
        id: s.key,
        title: title,
        artists: nctArtists(artist, s.artist, s.artistId),
        artworkUrl: artworkUrl,
        webUrl: "https://www.nhaccuatui.com/song/" + s.key
    };
    if (artist) card.artist = artist;
    if (albumName) {
        card.album = albumName;
        if (albumId) card.albums = [{ id: albumId, title: albumName }];
    }
    if (genreName && genreName.toLowerCase() !== artist.toLowerCase() && genreName.toLowerCase() !== albumName.toLowerCase() && genreName.toLowerCase() !== "nhaccuatui") {
        card.subtitle = genreName;
    }
    if (durationSec > 0) card.durationMs = durationSec * 1000;
    return card;
}

function parsePlaylistCard(pl) {
    if (!pl || !pl.key) return null;
    var title = trimText(pl.name || pl.title || "");
    if (!title) return null;

    var artist = trimText(pl.artistName || pl.subName || pl.singerName || "");
    if (artist.toLowerCase() === "nhaccuatui") artist = "";

    var card = {
        kind: "playlist",
        id: pl.key,
        title: title,
        artworkUrl: upgradeArtworkUrl(pl.image || pl.avatar || ""),
        webUrl: "https://www.nhaccuatui.com/playlist/" + pl.key
    };
    if (artist) {
        card.artist = artist;
        card.artists = nctArtists(artist, pl.listArtist, pl.artistId);
    }
    return card;
}

function parseArtistCard(ar) {
    if (!ar || (!ar.key && !ar.id)) return null;
    var id = String(ar.key || ar.id || "");
    var name = trimText(ar.name || ar.fullName || "");
    if (!name) return null;

    var card = {
        kind: "artist",
        id: id,
        title: name,
        artworkUrl: upgradeArtworkUrl(ar.image || ar.cover || ar.avatar || ""),
        webUrl: "https://www.nhaccuatui.com/artist/" + id
    };
    var nat = trimText(ar.national || "");
    if (nat && nat.toLowerCase() !== name.toLowerCase()) card.subtitle = nat;
    return card;
}

function decryptNctLyric(hexStr, keyStr) {
    if (typeof hexStr !== "string" || typeof keyStr !== "string") return null;
    var cleanHex = hexStr.trim();
    if (cleanHex.length === 0 || cleanHex.length % 2 !== 0) return null;

    var ciphertext = [];
    for (var r = 0; r < cleanHex.length; r += 2) {
        ciphertext.push(parseInt(cleanHex.substr(r, 2), 16));
    }
    var key = [];
    for (var k = 0; k < keyStr.length; k++) {
        key.push(keyStr.charCodeAt(k));
    }
    var s = new Array(256);
    for (var a = 0; a < 256; a++) s[a] = a;
    var j = 0;
    for (var a = 0; a < 256; a++) {
        j = (s[a] + key[a % key.length] + j) & 255;
        var tmp = s[a];
        s[a] = s[j];
        s[j] = tmp;
    }
    var i = 0;
    j = 0;
    var bytes = new Array(ciphertext.length);
    for (var o = 0; o < ciphertext.length; o++) {
        i = (i + 1) & 255;
        j = (s[i] + j) & 255;
        var tmp2 = s[i];
        s[i] = s[j];
        s[j] = tmp2;
        var t = (s[i] + s[j]) & 255;
        bytes[o] = ciphertext[o] ^ s[t];
    }
    return decodeUtf8(bytes);
}

function decodeUtf8(bytes) {
    var out = "", i = 0;
    while (i < bytes.length) {
        var c = bytes[i++];
        if (c < 0x80) {
            out += String.fromCharCode(c);
        } else if (c > 0xbf && c < 0xe0) {
            out += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
        } else if (c > 0xdf && c < 0xf0) {
            out += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
        } else {
            var cp = (((c & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)) - 0x10000;
            out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        }
    }
    return out;
}
