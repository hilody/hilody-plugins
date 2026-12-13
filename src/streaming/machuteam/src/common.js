/**
 * Shared helpers for the Hilody Machu Team streaming plugin (machuteam.vn).
 */

var MT_BASE = "https://machuteam.vn";
var MT_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36";

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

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
    if (/^https?:\/\//i.test(url)) return url.replace(/^http:\/\//i, "https://");
    return MT_BASE + (url.indexOf("/") === 0 ? "" : "/") + url;
}

function isAllowedArtwork(url) {
    return /^https:\/\/(?:[a-z0-9-]+\.)?machuteam\.vn\//i.test(String(url || ""));
}

function extractSlug(urlOrId) {
    var s = trimText(urlOrId);
    if (!s) return "";
    if (s.indexOf("://") < 0 && s.indexOf("/") < 0) return s;
    var m = s.match(/machuteam\.vn\/([^?#\/]+)/i) || s.match(/^\/([^?#\/]+)/);
    return m && m[1] ? m[1] : "";
}

function parsePodcastCards(html, keyword) {
    var term = trimText(keyword || "").toLowerCase();
    var items = [];
    var seen = {};
    var re = /<div[^>]+class=["'][^"']*\bcard\b[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(?=<div[^>]+class=["'][^"']*\bcard\b|<\/div>|<\/section>)/gi;
    var match;
    while ((match = re.exec(String(html || ""))) !== null) {
        var block = match[1];
        var linkMatch = block.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;
        var href = absoluteUrl(linkMatch[1]);
        var slug = extractSlug(href);
        if (!slug || slug === "podcast" || seen[slug]) continue;
        var h3 = linkMatch[2].match(/<h3[^>]*>([\s\S]*?)<\/h3>/i);
        var title = cleanHtml(h3 ? h3[1] : "");
        if (!title) continue;
        if (term && title.toLowerCase().indexOf(term) < 0) continue;
        seen[slug] = true;

        var imgMatch = linkMatch[2].match(/<img[^>]+src=["']([^"']+)["']/i);
        var art = imgMatch ? absoluteUrl(imgMatch[1]) : "";
        var card = {
            kind: "album",
            id: slug,
            title: title,
            artist: "Machu Studio",
            webUrl: href
        };
        if (art && isAllowedArtwork(art)) card.artworkUrl = art;
        items.push(card);
    }
    return items;
}

function extractChapters(html) {
    var m = String(html || "").match(/data-chapters=(?:"([^"]*)"|'([^']*)')/i);
    if (!m) return [];
    var raw = (m[1] || m[2] || "").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    var parsed = safeJsonParse(raw);
    return Array.isArray(parsed) ? parsed : [];
}

function extractSingleAudio(html) {
    var m = String(html || "").match(/src:\s*["']([^"']+\.(?:mp3|m4a|aac|ogg|opus)(?:\?[^"']*)?)["']/i);
    return m && m[1] ? absoluteUrl(m[1]) : "";
}
