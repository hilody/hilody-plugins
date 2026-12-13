/**
 * Shared helpers for the Hilody Zing Audio streaming plugin (zingaudio.org).
 */

var ZA_BASE = "https://zingaudio.org";
var ZA_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36";

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    AUTH_REQUIRED: "authRequired",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

var ZA_GENRES = [
    { title: "Tiên Hiệp", input: "/tien-hiep", group: "Thể loại" },
    { title: "Kiếm Hiệp", input: "/kiem-hiep", group: "Thể loại" },
    { title: "Huyền Huyễn", input: "/huyen-huyen", group: "Thể loại" },
    { title: "Ngôn Tình", input: "/ngon-tinh", group: "Thể loại" },
    { title: "Đô Thị", input: "/do-thi", group: "Thể loại" },
    { title: "Linh Dị - Kinh Dị", input: "/truyen-ma-kinh-di", group: "Thể loại" },
    { title: "Xuyên Không", input: "/xuyen-khong", group: "Thể loại" },
    { title: "Trọng Sinh", input: "/trong-sinh", group: "Thể loại" },
    { title: "Lịch Sử - Quân Sự", input: "/lich-su", group: "Thể loại" },
    { title: "Sách Nói", input: "/sach-noi", group: "Thể loại" }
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
        .replace(/&#8211;/g, "-")
        .replace(/&#8217;/g, "'")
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
    if (/^https?:\/\//i.test(url)) return url.replace(/^http:\/\//i, "https://");
    return ZA_BASE + (url.indexOf("/") === 0 ? "" : "/") + url;
}

function isAllowedArtwork(url) {
    return /^https:\/\/(?:[a-z0-9-]+\.)?zingaudio\.org\//i.test(String(url || ""));
}

function zaRequest(url) {
    return fetch(url, {
        headers: {
            "User-Agent": ZA_UA,
            "Referer": ZA_BASE + "/"
        },
        timeout: 15000
    });
}

function extractBookSlug(urlOrId) {
    var s = trimText(urlOrId);
    if (/^[a-z0-9-]+$/i.test(s)) return s;
    var m = s.match(/zingaudio\.org\/([a-z0-9-]+)\.html/i);
    return m && m[1] ? m[1] : "";
}

function bookUrlFromSlug(slug) {
    return ZA_BASE + "/" + slug + ".html";
}

function listenPageUrl(slug) {
    return ZA_BASE + "/" + slug + ".html?act=ngheaudio&type=tkt";
}

function extractAuthorRef(html) {
    var m = String(html || "").match(/href=["'][^"']*\/tac-gia\/([^"'\/?#]+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!m || !m[1]) return null;
    var name = sanitizeArtist(m[2]);
    return { id: trimText(m[1]), title: name };
}

function sanitizeArtist(name) {
    var s = cleanHtml(name);
    if (!s || s.toLowerCase() === "zing audio") return "Tác giả";
    return s;
}

function parseBookCardsFromHtml(html) {
    var items = [];
    var seen = {};
    var re = /<article[^>]*>([\s\S]*?)<\/article>/gi;
    var match;
    while ((match = re.exec(String(html || ""))) !== null) {
        var block = match[1];
        var titleMatch = block.match(/<a[^>]+(?:itemprop=["']name["']|class=["'][^"']*(?:titlepost_right|titlefirst_post)[^"']*["'])[^>]+href=["']([^"']+\.html)["'][^>]*>([\s\S]*?)<\/a>/i)
            || block.match(/<a[^>]+href=["']([^"']+\.html)["'][^>]+(?:itemprop=["']name["']|class=["'][^"']*(?:titlepost_right|titlefirst_post)[^"']*["'])[^>]*>([\s\S]*?)<\/a>/i);
        if (!titleMatch) continue;
        var slug = extractBookSlug(titleMatch[1]);
        var title = cleanHtml(titleMatch[2]);
        if (!slug || !title || seen[slug]) continue;
        seen[slug] = true;

        var imgMatch = block.match(/<img[^>]+src=["']([^"']+)["']/i);
        var art = imgMatch ? absoluteUrl(imgMatch[1]) : "";
        var authorRef = extractAuthorRef(block);
        var authorMatch = block.match(/<a[^>]+itemprop=["']author["'][^>]*>([\s\S]*?)<\/a>/i)
            || block.match(/class=["'][^"']*author[^"']*["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
        var artist = authorRef ? authorRef.title : sanitizeArtist(authorMatch ? authorMatch[1] : "");

        var card = {
            kind: "album",
            id: slug,
            title: title,
            artist: artist,
            webUrl: bookUrlFromSlug(slug)
        };
        if (authorRef) card.artists = [authorRef];
        if (art && isAllowedArtwork(art)) card.artworkUrl = art;
        items.push(card);
    }
    var hasNext = /class=["'][^"']*next[^"']*["']|rel=["']next["']/i.test(String(html || ""));
    return { items: items, hasNext: hasNext };
}

function parseAudioPageConfig(text) {
    var ajax = String(text || "").match(/var\s+zingaudioAjax\s*=\s*\{([^}]+)\}/);
    var cfg = String(text || "").match(/var\s+audioConfig\s*=\s*\{([^}]+)\}/);
    if (!ajax || !cfg) return null;
    function field(src, key) {
        var m = src.match(new RegExp("(?:^|,)\\s*" + key + "\\s*:\\s*(\"(?:[^\"\\\\]|\\\\.)*\"|true|false|[0-9]+)"));
        return m ? safeJsonParse(m[1]) : null;
    }
    return {
        url: field(ajax[1], "url"),
        nonce: field(ajax[1], "nonce"),
        postId: field(ajax[1], "postId"),
        server: field(ajax[1], "server"),
        provider: field(ajax[1], "provider"),
        totalParts: Number(field(cfg[1], "totalParts") || 0),
        freeParts: Number(field(cfg[1], "freeParts") || 0),
        isVip: !!field(cfg[1], "isVip")
    };
}
