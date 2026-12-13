/**
 * Shared helpers for the Hilody 5sing Kugou streaming plugin.
 * Includes a self-contained pure-JS MD5 implementation for QuickJS.
 */

var FIVESING_BASE = "https://5sing.kugou.com";
var FIVESING_SEARCH = "http://search.5sing.kugou.com/home/json";
var FIVESING_STREAM_API = "https://5sapi.kugou.com/song/getSongUrl";
var FIVESING_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36";
var FIVESING_SECRET = "UqgPMZpjgRZQ7s8JAuUIP5DQdo5O5NB";

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    RATE_LIMITED: "rateLimited",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

var FIVESING_GENRES = [
    { title: "Chinese (华语)", input: "华语", group: "Languages" },
    { title: "Cantonese (粤语)", input: "粤语", group: "Languages" },
    { title: "Japanese (日语)", input: "日语", group: "Languages" },
    { title: "Korean (韩语)", input: "韩语", group: "Languages" },
    { title: "Western (欧美)", input: "欧美", group: "Languages" },
    { title: "French (法语)", input: "法语", group: "Languages" },
    { title: "Min Nan (闽南语)", input: "闽南语", group: "Languages" },
    { title: "Russian (俄语)", input: "俄语", group: "Languages" }
];

function trimText(v) {
    if (v == null) return "";
    return String(v).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

function cleanHtml(v) {
    return trimText(String(v || "")
        .replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">"));
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function absoluteUrl(url) {
    url = trimText(url);
    if (!url) return "";
    if (url.indexOf("//") === 0) return "https:" + url;
    if (/^http:\/\//i.test(url)) return url.replace(/^http:\/\//i, "https://");
    if (/^https:\/\//i.test(url)) return url;
    return FIVESING_BASE + (url.indexOf("/") === 0 ? "" : "/") + url;
}

function isAllowedArtwork(url) {
    return /^https:\/\/[a-z0-9-]+\.kugou\.com\//i.test(String(url || ""));
}

function extractSongHandle(urlOrId) {
    var s = trimText(urlOrId);
    var direct = s.match(/^(yc|fc|bz)\$([0-9]+)$/i);
    if (direct) return direct[1].toLowerCase() + "$" + direct[2];
    var m = s.match(/\/(yc|fc|bz)\/([0-9]+)\.html/i);
    return m ? (m[1].toLowerCase() + "$" + m[2]) : "";
}

function sanitizeArtist(name) {
    var s = cleanHtml(name).replace(/^音乐人[:：]\s*/, "");
    if (!s || s.toLowerCase() === "5sing" || s.toLowerCase() === "5sing kugou") return "Indie Artist";
    return s;
}

function parseListHtml(html) {
    var items = [];
    var re = /<dl[^>]*>([\s\S]*?)<\/dl>/gi;
    var match;
    while ((match = re.exec(String(html || ""))) !== null) {
        var block = match[1];
        if (block.indexOf("l_info") < 0) continue;
        var linkMatch = block.match(/<h3[^>]*>[\s\S]*?<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;
        var handle = extractSongHandle(linkMatch[1]);
        var title = cleanHtml(linkMatch[2]);
        if (!handle || !title) continue;
        var artistMatch = block.match(/class=["'][^"']*m_z[^"']*["'][^>]*>([\s\S]*?)<\/p>/i);
        var artist = sanitizeArtist(artistMatch ? artistMatch[1] : "");
        var imgMatch = block.match(/<img[^>]+src=["']([^"']+)["']/i);
        var art = imgMatch ? absoluteUrl(imgMatch[1]).replace(/_48x48\.jpg$/i, "") : "";

        var card = {
            kind: "track",
            id: handle,
            title: title,
            artist: artist,
            webUrl: absoluteUrl(linkMatch[1])
        };
        if (art && isAllowedArtwork(art)) card.artworkUrl = art;
        items.push(card);
    }
    var hasNext = /class=["'][^"']*next[^"']*["']|>下一页</i.test(String(html || ""));
    return { items: items, hasNext: hasNext };
}

function parseSearchSong(song) {
    if (!song) return null;
    var handle = extractSongHandle(song.songurl || "");
    if (!handle && song.songId && song.typeEname) {
        handle = String(song.typeEname).toLowerCase() + "$" + String(song.songId);
    }
    var title = cleanHtml(song.songName);
    if (!handle || !title) return null;
    var card = {
        kind: "track",
        id: handle,
        title: title,
        artist: sanitizeArtist(song.singer || song.nickName),
        webUrl: absoluteUrl(song.songurl || ("/" + handle.replace("$", "/") + ".html"))
    };
    var plays = Number(song.playCnt || 0);
    if (isFinite(plays) && plays > 0) card.plays = Math.floor(plays);
    return card;
}

// Pure-JS UTF-8 MD5 (RFC 1321) for QuickJS without external libraries
function md5(str) {
    function cmn(q, a, b, x, s, t) {
        a = (a + q + x + t) | 0;
        return (((a << s) | (a >>> (32 - s))) + b) | 0;
    }
    function ff(a, b, c, d, x, s, t) { return cmn((b & c) | ((~b) & d), a, b, x, s, t); }
    function gg(a, b, c, d, x, s, t) { return cmn((b & d) | (c & (~d)), a, b, x, s, t); }
    function hh(a, b, c, d, x, s, t) { return cmn(b ^ c ^ d, a, b, x, s, t); }
    function ii(a, b, c, d, x, s, t) { return cmn(c ^ (b | (~d)), a, b, x, s, t); }

    var utf8 = unescape(encodeURIComponent(String(str)));
    var n = utf8.length;
    var words = [];
    for (var i = 0; i < n; i++) {
        words[i >> 2] |= (utf8.charCodeAt(i) & 0xff) << ((i % 4) * 8);
    }
    words[n >> 2] |= 0x80 << ((n % 4) * 8);
    var totalWords = (((n + 8) >> 6) + 1) * 16;
    while (words.length < totalWords) words.push(0);
    words[totalWords - 2] = (n * 8) | 0;
    words[totalWords - 1] = Math.floor((n * 8) / 4294967296);

    var a = 1732584193, b = -271733879, c = -1732584194, d = 271733878;
    for (var k = 0; k < words.length; k += 16) {
        var oa = a, ob = b, oc = c, od = d;
        a = ff(a, b, c, d, words[k + 0], 7, -680876936);
        d = ff(d, a, b, c, words[k + 1], 12, -389564586);
        c = ff(c, d, a, b, words[k + 2], 17, 606105819);
        b = ff(b, c, d, a, words[k + 3], 22, -1044525330);
        a = ff(a, b, c, d, words[k + 4], 7, -176418897);
        d = ff(d, a, b, c, words[k + 5], 12, 1200080426);
        c = ff(c, d, a, b, words[k + 6], 17, -1473231341);
        b = ff(b, c, d, a, words[k + 7], 22, -45705983);
        a = ff(a, b, c, d, words[k + 8], 7, 1770035416);
        d = ff(d, a, b, c, words[k + 9], 12, -1958414417);
        c = ff(c, d, a, b, words[k + 10], 17, -42063);
        b = ff(b, c, d, a, words[k + 11], 22, -1990404162);
        a = ff(a, b, c, d, words[k + 12], 7, 1804603682);
        d = ff(d, a, b, c, words[k + 13], 12, -40341101);
        c = ff(c, d, a, b, words[k + 14], 17, -1502002290);
        b = ff(b, c, d, a, words[k + 15], 22, 1236535329);

        a = gg(a, b, c, d, words[k + 1], 5, -165796510);
        d = gg(d, a, b, c, words[k + 6], 9, -1069501632);
        c = gg(c, d, a, b, words[k + 11], 14, 643717713);
        b = gg(b, c, d, a, words[k + 0], 20, -373897302);
        a = gg(a, b, c, d, words[k + 5], 5, -701558691);
        d = gg(d, a, b, c, words[k + 10], 9, 38016083);
        c = gg(c, d, a, b, words[k + 15], 14, -660478335);
        b = gg(b, c, d, a, words[k + 4], 20, -405537848);
        a = gg(a, b, c, d, words[k + 9], 5, 568446438);
        d = gg(d, a, b, c, words[k + 14], 9, -1019803690);
        c = gg(c, d, a, b, words[k + 3], 14, -187363961);
        b = gg(b, c, d, a, words[k + 8], 20, 1163531501);
        a = gg(a, b, c, d, words[k + 13], 5, -1444681467);
        d = gg(d, a, b, c, words[k + 2], 9, -51403784);
        c = gg(c, d, a, b, words[k + 7], 14, 1735328473);
        b = gg(b, c, d, a, words[k + 12], 20, -1926607734);

        a = hh(a, b, c, d, words[k + 5], 4, -378558);
        d = hh(d, a, b, c, words[k + 8], 11, -2022574463);
        c = hh(c, d, a, b, words[k + 11], 16, 1839030562);
        b = hh(b, c, d, a, words[k + 14], 23, -35309556);
        a = hh(a, b, c, d, words[k + 1], 4, -1530992060);
        d = hh(d, a, b, c, words[k + 4], 11, 1272893353);
        c = hh(c, d, a, b, words[k + 7], 16, -155497632);
        b = hh(b, c, d, a, words[k + 10], 23, -1094730640);
        a = hh(a, b, c, d, words[k + 13], 4, 681279174);
        d = hh(d, a, b, c, words[k + 0], 11, -358537222);
        c = hh(c, d, a, b, words[k + 3], 16, -722521979);
        b = hh(b, c, d, a, words[k + 6], 23, 76029189);
        a = hh(a, b, c, d, words[k + 9], 4, -640364487);
        d = hh(d, a, b, c, words[k + 12], 11, -421815835);
        c = hh(c, d, a, b, words[k + 15], 16, 530742520);
        b = hh(b, c, d, a, words[k + 2], 23, -995338651);

        a = ii(a, b, c, d, words[k + 0], 6, -198630844);
        d = ii(d, a, b, c, words[k + 7], 10, 1126891415);
        c = ii(c, d, a, b, words[k + 14], 15, -1416354905);
        b = ii(b, c, d, a, words[k + 5], 21, -57434055);
        a = ii(a, b, c, d, words[k + 12], 6, 1700485571);
        d = ii(d, a, b, c, words[k + 3], 10, -1894986606);
        c = ii(c, d, a, b, words[k + 10], 15, -1051523);
        b = ii(b, c, d, a, words[k + 1], 21, -2054922799);
        a = ii(a, b, c, d, words[k + 8], 6, 1873313359);
        d = ii(d, a, b, c, words[k + 15], 10, -30611744);
        c = ii(c, d, a, b, words[k + 6], 15, -1560198380);
        b = ii(b, c, d, a, words[k + 13], 21, 1309151649);
        a = ii(a, b, c, d, words[k + 4], 6, -145523070);
        d = ii(d, a, b, c, words[k + 11], 10, -1120210379);
        c = ii(c, d, a, b, words[k + 2], 15, 718787259);
        b = ii(b, c, d, a, words[k + 9], 21, -343485551);

        a = (a + oa) | 0;
        b = (b + ob) | 0;
        c = (c + oc) | 0;
        d = (d + od) | 0;
    }
    var hex = "0123456789abcdef";
    var out = "";
    var state = [a, b, c, d];
    for (var s = 0; s < 4; s++) {
        for (var j = 0; j < 4; j++) {
            var byteVal = (state[s] >>> (j * 8)) & 0xff;
            out += hex.charAt((byteVal >> 4) & 0x0f) + hex.charAt(byteVal & 0x0f);
        }
    }
    return out;
}
