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
        .replace(/&nbsp;/gi, " ")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, function(m, dec) { return String.fromCharCode(parseInt(dec, 10)); })
        .replace(/&#x([0-9a-f]+);/gi, function(m, hex) { return String.fromCharCode(parseInt(hex, 16)); })
        .replace(/&amp;/g, "&")
        .trim();
}

function kuwoGet(url, headers) {
    var reqHeaders = {
        "User-Agent": USER_AGENT,
        "Referer": "https://www.kuwo.cn/",
        "Accept": "application/json, text/plain, */*"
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
        var msg = "Kuwo Music HTTP " + res.status;
        if (res.status === 429) {
            return { failure: Response.error(msg, { kind: ERROR_KIND.NETWORK, retryAfterSec: 5 }) };
        }
        return { failure: Response.error(msg, { kind: ERROR_KIND.NETWORK }) };
    }

    return { res: res };
}

// The JSON of one GET, or { failure }.
function kuwoJson(url) {
    var got = kuwoGet(url);
    if (got.failure) return got;
    try {
        var json = got.res.json();
        if (json) return { json: json };
    } catch (e) {}
    return { failure: Response.error("Invalid Kuwo Music response", { kind: ERROR_KIND.INVALID_RESPONSE }) };
}

// The song record of an ID as { song }, null when Kuwo has none, or { failure }.
function kuwoSong(id) {
    var got = kuwoJson("https://musicpay.kuwo.cn/music.pay?op=query&action=play&ids=" + encodeURIComponent(id));
    if (got.failure) return got;
    return { song: Array.isArray(got.json.songs) ? got.json.songs[0] || null : null };
}

// The card of a song link. Without its record the song can still play, under its number.
function linkedTrackCard(id) {
    return parseTrackCard(kuwoSong(id).song) || {
        kind: "track",
        id: id,
        title: "Kuwo Track #" + id,
        artists: [],
        artworkUrl: "",
        webUrl: "https://www.kuwo.cn/play_detail/" + id
    };
}

// Storage helpers (Quota-safe < 64 KiB)
var CACHE_PREFIX = "kw:";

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

function cacheRemove(key) {
    var store = getStorage();
    if (!store) return;
    try {
        store.removeItem(CACHE_PREFIX + key);
    } catch (ignored) {}
}

function extractKuwoId(str) {
    var text = trimText(str);
    if (!text) return "";

    // Pure number or MUSIC_number
    var pureMatch = text.match(/^(?:MUSIC_)?(\d+)$/i);
    if (pureMatch) return pureMatch[1];

    // Detail URLs: kuwo.cn/play_detail/123 or album_detail/123 or playlist_detail/123
    var urlMatch = text.match(/\/(?:play_detail|album_detail|playlist_detail|singer_detail)\/(\d+)/i);
    if (urlMatch) return urlMatch[1];

    // Query param ?mid=123 or ?rid=123 or ?musicId=123
    var paramMatch = text.match(/[?&](?:mid|rid|id|musicId)=(\d+)/i);
    if (paramMatch) return paramMatch[1];

    return "";
}

function upgradeArtworkUrl(url) {
    if (!url) return "";
    var str = String(url);
    if (/^https?:\/\/img\d+\.kuwo\.cn\/star\/albumcover\/\d+\//i.test(str)) {
        return str.replace(/^http:\/\//i, "https://").replace(/\/star\/albumcover\/\d+\//i, "/star/albumcover/1000/");
    }
    if (/^https?:\/\/img\d+\.(?:kwcdn\.)?kuwo\.cn\/star\/userpl\d+\/.+_\d+\.(?:jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(str)) {
        return str
            .replace(/^https?:\/\/(img\d+)\.(?:kwcdn\.)?kuwo\.cn\//i, "https://$1.kuwo.cn/")
            .replace(/_\d+\.(jpg|jpeg|png|webp)(?=$|[?#])/i, "_700.$1");
    }
    return str;
}

// Kuwo joins artists with a bare "&" ("周杰伦&费玉清"), and their IDs the same way in
// `allartistid` ("336&395"). A spaced "&" belongs to one name. When the two counts differ,
// only the first name gets an ID.
function kuwoArtists(raw, firstId, allIds) {
    var names = decodeHtml(raw).replace(/(\S)&(?=\S)/g, "$1\n").split("\n");
    var ids = allIds ? decodeHtml(String(allIds)).split("&") : [];
    if (ids.length !== names.length) ids = [String(firstId || "")];
    var list = [];
    for (var i = 0; i < names.length && list.length < 10; i++) {
        var name = trimText(names[i]);
        if (!name || name.toLowerCase() === "kuwo music") continue;
        var id = trimText(ids[i] || "");
        list.push({ id: id === "0" ? "" : id, title: name });
    }
    return list;
}

function artistLine(artists) {
    return artists.map(function (a) { return a.title; }).join(", ");
}

function parseTrackCard(item) {
    if (!item) return null;
    var rawId = String(item.DC_TARGETID || item.MUSICRID || item.musicrid || item.id || "").replace(/^MUSIC_/, "").trim();
    if (!rawId) return null;

    var title = decodeHtml(item.SONGNAME || item.FSONGNAME || item.NAME || item.name || "");
    if (!title) return null;

    var artists = kuwoArtists(item.ARTIST || item.FARTIST || item.artist || "", item.ARTISTID || item.artistid, item.allartistid);
    var artist = artistLine(artists);
    var album = decodeHtml(item.ALBUM || item.FALBUM || item.album || "");
    var durationSec = parseInt(item.DURATION || item.duration || "0", 10) || 0;

    var artworkUrl = "";
    if (item.web_albumpic_short) {
        artworkUrl = "https://img1.kuwo.cn/star/albumcover/" + item.web_albumpic_short;
    } else if (item.hts_MVPIC) {
        artworkUrl = item.hts_MVPIC;
    } else if (item.pic || item.cover || item.albumPic) {
        artworkUrl = item.pic || item.cover || item.albumPic;
    }

    artworkUrl = upgradeArtworkUrl(artworkUrl);

    var card = {
        kind: "track",
        id: rawId,
        title: title,
        artists: artists,
        artworkUrl: artworkUrl,
        webUrl: "https://www.kuwo.cn/play_detail/" + rawId
    };
    if (artist) card.artist = artist;
    if (album) {
        card.album = album;
        var albumId = item.ALBUMID || item.albumid || item.albumId;
        if (albumId) card.albums = [{ id: String(albumId), title: album }];
    }
    if (durationSec > 0) card.durationMs = durationSec * 1000;
    return card;
}

function formatLrcTime(sec) {
    var total = parseFloat(sec) || 0;
    if (total < 0) total = 0;
    var m = Math.floor(total / 60);
    var s = total % 60;
    var mStr = (m < 10 ? "0" : "") + m;
    var sStr = (s < 10 ? "0" : "") + s.toFixed(2);
    return "[" + mStr + ":" + sStr + "]";
}

var CREDIT_PREFIXES = [
    "作词", "作曲", "词", "曲", "编曲", "制作人", "合声", "和声", "混音", "母带",
    "吉他", "贝斯", "鼓", "键盘", "弦乐", "录音", "监制", "原唱", "演唱",
    "Written by", "Composed by", "Arranged by", "Produced by"
];

var COPYRIGHT_NOTICE_RE = /^[（(\[]?\s*(?:未经(?:著作权?人|许可|授权)|版权所有|本作品|All rights reserved)/i;
var TITLE_ARTIST_LINE_RE = /\S\s+[-–—]\s+\S/;

function isCredit(line) {
    var trimmed = String(line || "").trim();
    if (!trimmed) return false;
    if (COPYRIGHT_NOTICE_RE.test(trimmed)) return true;
    for (var i = 0; i < CREDIT_PREFIXES.length; i++) {
        var p = CREDIT_PREFIXES[i];
        if (trimmed.indexOf(p + "：") === 0 || trimmed.indexOf(p + ":") === 0 || trimmed.indexOf(p + " ") === 0) {
            return true;
        }
    }
    return false;
}

function isTitleArtistLine(line) {
    return TITLE_ARTIST_LINE_RE.test(String(line || "").trim());
}
