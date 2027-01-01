/**
 * Shared helpers for the Hilody TikTok streaming plugin.
 */

var TT_BASE_URL = "https://www.tiktok.com";
var TT_DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
var TT_ACCEPT_LANGUAGE = "vi-VN,vi;q=0.9,en;q=0.8,en-US;q=0.7";
var TT_PROFILE_KEY = "tiktok.profile.v1";
var TT_CACHE_PREFIX = "tiktok:item:";
var TT_CACHE_INDEX_KEY = "tiktok:item:index";
var TT_CACHE_MAX_ITEMS = 30;
var TT_CACHE_TTL_MS = 12 * 60 * 60 * 1000;

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    RATE_LIMITED: "rateLimited",
    RESTRICTED: "restricted",
    AUTH_REQUIRED: "auth",
    UNAVAILABLE: "unavailable",
    INVALID_RESPONSE: "invalidResponse"
};

var TT_EXPLORE_CATEGORIES = [
    { id: "119", title: "Singing & Dancing", viTitle: "Hát & Nhảy", group: "Music & Entertainment" },
    { id: "110", title: "Lipsync", viTitle: "Lipsync", group: "Music & Entertainment" },
    { id: "100", title: "Anime & Comics", viTitle: "Anime & Comics", group: "Music & Entertainment" },
    { id: "101", title: "Show", viTitle: "Show", group: "Music & Entertainment" },
    { id: "104", title: "Comedy", viTitle: "Hài", group: "Music & Entertainment" },
    { id: "108", title: "Drama", viTitle: "Drama", group: "Music & Entertainment" },
    { id: "103", title: "Gaming", viTitle: "Game", group: "Music & Entertainment" },
    { id: "120", title: "All Explore", viTitle: "Tất cả", group: "Explore" },
    { id: "105", title: "Daily Life", viTitle: "Đời sống", group: "Lifestyle & More" },
    { id: "112", title: "Sports", viTitle: "Thể thao", group: "Lifestyle & More" },
    { id: "102", title: "Beauty", viTitle: "Làm đẹp", group: "Lifestyle & More" },
    { id: "109", title: "Fashion", viTitle: "Thời trang", group: "Lifestyle & More" },
    { id: "111", title: "Food", viTitle: "Ẩm thực", group: "Lifestyle & More" },
    { id: "113", title: "Animals", viTitle: "Động vật", group: "Lifestyle & More" },
    { id: "107", title: "Relationships", viTitle: "Mối quan hệ", group: "Lifestyle & More" },
    { id: "106", title: "Family", viTitle: "Gia đình", group: "Lifestyle & More" },
    { id: "114", title: "Society", viTitle: "Xã hội", group: "Lifestyle & More" },
    { id: "115", title: "Vehicles", viTitle: "Xe", group: "Lifestyle & More" },
    { id: "117", title: "Fitness & Health", viTitle: "Fitness & Health", group: "Lifestyle & More" },
    { id: "116", title: "Education", viTitle: "Giáo dục", group: "Lifestyle & More" },
    { id: "118", title: "Technology", viTitle: "Công nghệ", group: "Lifestyle & More" }
];

function trimText(value) {
    if (value == null) return "";
    return String(value).replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function decodeHtml(text) {
    return String(text || "")
        .replace(/&quot;/g, '"')
        .replace(/&#34;/g, '"')
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&#39;/g, "'");
}

function normalizeUrl(url) {
    url = trimText(url);
    if (!url) return "";
    if (url.indexOf("//") === 0) return "https:" + url;
    if (url.indexOf("/") === 0) return TT_BASE_URL + url;
    return url;
}

function getConfig(key, fallback) {
    try {
        if (typeof localConfig !== "undefined" && localConfig && typeof localConfig.getItem === "function") {
            var val = localConfig.getItem(key);
            if (val != null && String(val).trim() !== "") return String(val).trim();
        }
    } catch (e) {}
    return fallback;
}

function getRegion() {
    var region = getConfig("region", "VN").toUpperCase();
    return /^[A-Z]{2}$/.test(region) ? region : "VN";
}

function getAudioSourcePref() {
    var pref = getConfig("audio_source", "music");
    return pref === "video" ? "video" : "music";
}

function getUserCookie() {
    return trimText(getConfig("cookie", ""));
}

function randomNumericId(length) {
    length = Number(length || 19);
    var out = String(6 + Math.floor(Math.random() * 3));
    while (out.length < length) {
        out += String(Math.floor(Math.random() * 10));
    }
    return out;
}

function readApiProfile() {
    var profile = null;
    try {
        if (typeof localStorage !== "undefined" && localStorage) {
            profile = safeJsonParse(localStorage.getItem(TT_PROFILE_KEY));
        }
    } catch (e) {}
    if (!profile || !profile.deviceId || !profile.odinId) {
        var now = Math.floor(Date.now() / 1000);
        profile = {
            webIdLastTime: String(now - Math.floor(Math.random() * 3600)),
            deviceId: randomNumericId(19),
            odinId: randomNumericId(19)
        };
        try {
            if (typeof localStorage !== "undefined" && localStorage) {
                localStorage.setItem(TT_PROFILE_KEY, JSON.stringify(profile));
            }
        } catch (e2) {
            if (e2.name === "QuotaExceededError") {
                localStorage.clear();
                localStorage.setItem(TT_PROFILE_KEY, JSON.stringify(profile));
            }
        }
    }
    return profile;
}

function buildQuery(params) {
    var parts = [];
    for (var i = 0; i < params.length; i++) {
        var row = params[i];
        if (!row || row.length < 2 || row[1] === undefined || row[1] === null) continue;
        parts.push(encodeURIComponent(row[0]) + "=" + encodeURIComponent(String(row[1])));
    }
    return parts.join("&");
}

function buildExploreUrl(categoryType, count, cursor) {
    var profile = readApiProfile();
    var region = getRegion();
    var lang = region === "VN" ? "vi" : (region === "JP" ? "ja" : (region === "KR" ? "ko" : "en"));
    var appLang = region === "VN" ? "vi-VN" : (region === "JP" ? "ja-JP" : (region === "KR" ? "ko-KR" : "en"));
    var params = [
        ["WebIdLastTime", profile.webIdLastTime],
        ["aid", "1988"],
        ["app_language", appLang],
        ["app_name", "tiktok_web"],
        ["browser_language", lang],
        ["browser_name", "Mozilla"],
        ["browser_online", "true"],
        ["browser_platform", "Linux x86_64"],
        ["browser_version", TT_DESKTOP_UA],
        ["categoryType", String(categoryType || "120")],
        ["channel", "tiktok_web"],
        ["cookie_enabled", "true"],
        ["count", String(count || 12)],
        ["cursor", String(cursor || 0)],
        ["device_id", profile.deviceId],
        ["device_platform", "web_pc"],
        ["focus_state", "true"],
        ["from_page", "explore"],
        ["is_fullscreen", "false"],
        ["is_page_visible", "true"],
        ["language", lang],
        ["odinId", profile.odinId],
        ["os", "linux"],
        ["priority_region", region],
        ["pullType", "1"],
        ["region", region],
        ["screen_height", "720"],
        ["screen_width", "1280"],
        ["tz_name", region === "VN" ? "Asia/Saigon" : "UTC"],
        ["webcast_language", appLang]
    ];
    return TT_BASE_URL + "/api/explore/item_list/?" + buildQuery(params);
}

function getCategoryTitle(categoryId) {
    var target = String(categoryId || "120");
    for (var i = 0; i < TT_EXPLORE_CATEGORIES.length; i++) {
        if (TT_EXPLORE_CATEGORIES[i].id === target) {
            return TT_EXPLORE_CATEGORIES[i].title;
        }
    }
    return "Explore";
}

function getResponseHeader(headers, name) {
    if (!headers) return "";
    var target = String(name || "").toLowerCase();
    try {
        if (typeof headers.get === "function") {
            var direct = headers.get(name) || headers.get(target);
            if (direct) return String(direct);
        }
    } catch (e) {}
    try {
        if (typeof headers.forEach === "function") {
            var found = "";
            headers.forEach(function (val, key) {
                if (!found && String(key).toLowerCase() === target) {
                    found = String(val || "");
                }
            });
            if (found) return found;
        }
    } catch (e2) {}
    for (var k in headers) {
        if (headers.hasOwnProperty(k) && String(k).toLowerCase() === target) {
            return String(headers[k] || "");
        }
    }
    return "";
}

function extractChainToken(setCookie) {
    var match = String(setCookie || "").match(/(?:^|[,;\s])tt_chain_token=([^;,\r\n]+)/i);
    return match && match[1] ? "tt_chain_token=" + match[1] : "";
}

function isTikTokShortUrl(url) {
    url = String(url || "");
    return /^https?:\/\/(?:vt|vm)\.tiktok\.com\/[^\/?#]+\/?/i.test(url) ||
        /^https?:\/\/(?:www\.)?tiktok\.com\/t\/[^\/?#]+\/?/i.test(url);
}

function extractVideoInfo(input) {
    input = trimText(input);
    if (!input) return null;
    if (/^\d{15,22}$/.test(input)) {
        return { id: input, uniqueId: "", url: TT_BASE_URL + "/@tiktok/video/" + input };
    }
    var m = input.match(/\/@([^\/?#]+)\/video\/(\d+)/i);
    if (m && m[1] && m[2]) {
        return { id: m[2], uniqueId: m[1], url: TT_BASE_URL + "/@" + m[1] + "/video/" + m[2] };
    }
    m = input.match(/\/video\/(\d+)/i);
    if (m && m[1]) {
        return { id: m[1], uniqueId: "", url: TT_BASE_URL + "/@tiktok/video/" + m[1] };
    }
    return null;
}

function resolveShortUrl(url) {
    if (!isTikTokShortUrl(url)) return url;
    try {
        var res = fetch(url, {
            headers: {
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "User-Agent": TT_DESKTOP_UA
            },
            timeout: 12000
        });
        var loc = getResponseHeader(res && res.headers, "location");
        if (loc) return normalizeUrl(loc);
        if (res && res.url && !isTikTokShortUrl(res.url)) return String(res.url);
        var text = res ? String(res.text() || "") : "";
        var match = text.match(/https?:\/\/(?:www\.)?tiktok\.com\/@[^"' <]+\/video\/\d+[^"' <]*/i);
        if (match && match[0]) return decodeHtml(match[0]);
    } catch (e) {}
    return url;
}

function isAllowedArtworkHost(url) {
    var m = String(url || "").match(/^https?:\/\/([^\/:?#]+)/i);
    if (!m || !m[1]) return false;
    var host = m[1].toLowerCase();
    return host === "www.tiktok.com" ||
        /^[a-z0-9-]+\.tiktokcdn\.com$/.test(host) ||
        /^[a-z0-9-]+\.tiktokcdn-us\.com$/.test(host) ||
        /^[a-z0-9-]+\.tiktokcdn-eu\.com$/.test(host) ||
        /^[a-z0-9-]+\.tiktok\.com$/.test(host) ||
        /^[a-z0-9-]+\.ttwstatic\.com$/.test(host);
}

function pickArtworkUrl(item) {
    var music = item && item.music ? item.music : {};
    var video = item && item.video ? item.video : {};
    var candidates = [
        music.coverLarge,
        music.coverMedium,
        video.cover,
        video.originCover,
        music.coverThumb
    ];
    for (var i = 0; i < candidates.length; i++) {
        var u = normalizeUrl(candidates[i]);
        if (u && isAllowedArtworkHost(u)) return u;
    }
    return "";
}

function collectMusicUrls(music) {
    var out = [];
    if (!music) return out;
    var fields = [music.playUrl, music.play_url, music.playAddr, music.play_addr];
    for (var i = 0; i < fields.length; i++) {
        var val = fields[i];
        if (!val) continue;
        if (typeof val === "string") {
            var u = normalizeUrl(val);
            if (/^https?:\/\//i.test(u) && out.indexOf(u) < 0) out.push(u);
        } else if (typeof val === "object") {
            var list = val.UrlList || val.urlList || val.url_list || [];
            for (var j = 0; j < list.length; j++) {
                var u2 = normalizeUrl(list[j]);
                if (/^https?:\/\//i.test(u2) && out.indexOf(u2) < 0) out.push(u2);
            }
        }
    }
    return out;
}

function collectVideoUrls(video) {
    var out = [];
    if (!video) return out;
    var rows = video.bitrateInfo || [];
    for (var i = 0; i < rows.length; i++) {
        var play = rows[i] && (rows[i].PlayAddr || rows[i].playAddr || rows[i].play_addr);
        if (!play) continue;
        var list = play.UrlList || play.urlList || play.url_list || [];
        for (var j = 0; j < list.length; j++) {
            var u = normalizeUrl(list[j]);
            if (/^https?:\/\//i.test(u) && out.indexOf(u) < 0) out.push(u);
        }
    }
    if (video.playAddr && typeof video.playAddr === "string") {
        var u2 = normalizeUrl(video.playAddr);
        if (/^https?:\/\//i.test(u2) && out.indexOf(u2) < 0) out.push(u2);
    }
    return out;
}

function detectAudioMimeType(url) {
    url = String(url || "");
    var m = url.match(/[?&]mime_type=([^&#]+)/i);
    if (m && m[1]) {
        var mime = decodeURIComponent(m[1]).replace(/_/g, "/").toLowerCase();
        if (mime.indexOf("audio/") === 0) return mime;
        if (mime.indexOf("video/mp4") === 0) return "video/mp4";
    }
    if (/\.m4a(?:[?#]|$)/i.test(url)) return "audio/mp4";
    if (/\.aac(?:[?#]|$)/i.test(url)) return "audio/aac";
    if (/\.mp3(?:[?#]|$)/i.test(url) || /audio_mpeg/i.test(url)) return "audio/mpeg";
    if (/tiktokcdn\.com\/[a-f0-9]+\/[a-f0-9]+\/video\/tos\//i.test(url)) return "audio/mp4";
    return "audio/mpeg";
}

function parseTikTokUrlExpiryMs(url) {
    url = String(url || "");
    var m = url.match(/[?&]x-expires=(\d{9,11})/i);
    if (m && m[1]) return Number(m[1]) * 1000;
    var hexMatch = url.match(/tiktokcdn(?:-[a-z]+)?\.com\/[a-f0-9]{16,64}\/([a-f0-9]{8})\//i);
    if (hexMatch && hexMatch[1]) {
        var sec = parseInt(hexMatch[1], 16);
        if (sec > 1700000000 && sec < 4102444800) {
            return sec * 1000;
        }
    }
    return Date.now() + 6 * 60 * 60 * 1000;
}

function sanitizeArtist(name, fallbackUniqueId) {
    var candidate = trimText(name);
    if (!candidate || candidate.toLowerCase() === "tiktok") {
        candidate = trimText(fallbackUniqueId);
    }
    if (!candidate || candidate.toLowerCase() === "tiktok") {
        return "Creator";
    }
    return candidate;
}

function buildCompactRecord(item, mediaCookie) {
    if (!item || !item.id) return null;
    var id = String(item.id);
    var author = item.author || {};
    var music = item.music || {};
    var video = item.video || {};
    var stats = item.stats || item.statsV2 || {};
    var uniqueId = trimText(author.uniqueId || author.unique_id || "");
    var authorName = sanitizeArtist(author.nickname || uniqueId, uniqueId);
    var musicTitle = trimText(music.title || "");
    var desc = trimText(item.desc || item.title || "");
    var title = desc || musicTitle || authorName;
    // The app drops a card whose title is longer than 300 characters.
    var chars = Array.from(title);
    if (chars.length > 300) title = chars.slice(0, 299).join("") + "…";
    var musicUrls = collectMusicUrls(music);
    var videoUrls = collectVideoUrls(video);
    var durationSec = Number(music.duration || video.duration || 0);
    var playCount = Number(stats.playCount || 0);
    if (!isFinite(playCount) || playCount < 0) playCount = 0;

    return {
        id: id,
        title: title,
        artist: authorName,
        uniqueId: uniqueId,
        musicTitle: musicTitle,
        musicAuthor: trimText(music.authorName || ""),
        durationSec: durationSec > 0 ? Math.round(durationSec) : 0,
        artworkUrl: pickArtworkUrl(item),
        webUrl: TT_BASE_URL + "/@" + (uniqueId || "tiktok") + "/video/" + id,
        plays: Math.floor(playCount),
        musicUrl: musicUrls.length ? musicUrls[0] : "",
        videoUrl: videoUrls.length ? videoUrls[0] : "",
        mediaCookie: trimText(mediaCookie || ""),
        savedAt: Date.now()
    };
}

// Preserve recently discovered records across app restarts within 64 KiB.
function cacheRecord(record) {
    if (!record || !record.id) return;
    var old = safeJsonParse(localStorage.getItem(TT_CACHE_INDEX_KEY));
    var next = (Array.isArray(old) ? old : []).filter(function (id) { return id && id !== record.id; });
    while (next.length >= TT_CACHE_MAX_ITEMS) localStorage.removeItem(TT_CACHE_PREFIX + next.pop());
    var json = JSON.stringify(record);
    for (;;) {
        try {
            localStorage.setItem(TT_CACHE_INDEX_KEY, JSON.stringify([record.id].concat(next)));
            localStorage.setItem(TT_CACHE_PREFIX + record.id, json);
            return;
        } catch (e) {
            // Real addresses are long: the storage can fill before the item limit.
            if (!next.length) return;
            localStorage.removeItem(TT_CACHE_PREFIX + next.pop());
        }
    }
}

function readCachedRecord(id) {
    if (!id) return null;
    var rec = safeJsonParse(localStorage.getItem(TT_CACHE_PREFIX + String(id)));
    if (!rec || !rec.id) return null;
    if (rec.savedAt && Date.now() - rec.savedAt > TT_CACHE_TTL_MS) return null;
    return rec;
}

function listCachedRecords() {
    var out = [];
    var index = safeJsonParse(localStorage.getItem(TT_CACHE_INDEX_KEY));
    if (!Array.isArray(index)) return out;
    for (var i = 0; i < index.length; i++) {
        var rec = readCachedRecord(index[i]);
        if (rec) out.push(rec);
    }
    return out;
}

function recordToTrackCard(rec) {
    if (!rec || !rec.id || !rec.title) return null;
    var card = {
        kind: "track",
        id: String(rec.id),
        title: String(rec.title),
        artist: sanitizeArtist(rec.artist, rec.uniqueId)
    };
    if (rec.durationSec > 0) card.durationMs = Math.round(rec.durationSec * 1000);
    if (rec.artworkUrl) card.artworkUrl = String(rec.artworkUrl);
    if (rec.webUrl) card.webUrl = String(rec.webUrl);
    if (rec.plays > 0) card.plays = Math.floor(rec.plays);
    return card;
}

function fetchExploreFeed(categoryType, count, cursor) {
    var url = buildExploreUrl(categoryType, count || 12, cursor || 0);
    var headers = {
        "Accept": "application/json,text/plain,*/*",
        "Accept-Language": TT_ACCEPT_LANGUAGE,
        "Origin": TT_BASE_URL,
        "Referer": TT_BASE_URL + "/explore",
        "User-Agent": TT_DESKTOP_UA
    };
    var cookie = getUserCookie();
    if (cookie) headers["Cookie"] = cookie;

    var res = fetch(url, { headers: headers, timeout: 15000 });
    if (res.status === 429) {
        return { ok: false, error: "TikTok rate limited", kind: ERROR_KIND.RATE_LIMITED };
    }
    if (!res.ok) {
        return { ok: false, error: "TikTok Explore failed (HTTP " + res.status + ")", kind: ERROR_KIND.SERVER };
    }
    var json = safeJsonParse(res.text());
    if (!json || typeof json !== "object") {
        return { ok: false, error: "Invalid JSON from TikTok Explore", kind: ERROR_KIND.INVALID_RESPONSE };
    }
    var rawItems = json.itemList || json.data || [];
    if (!Array.isArray(rawItems)) rawItems = [];
    var records = [];
    var cards = [];
    for (var i = 0; i < rawItems.length; i++) {
        var rec = buildCompactRecord(rawItems[i], "");
        if (!rec || !rec.musicUrl) continue;
        cacheRecord(rec);
        records.push(rec);
        var card = recordToTrackCard(rec);
        if (card) cards.push(card);
    }
    var hasMore = json.hasMore === true || json.hasMore === 1 || json.has_more === true || json.has_more === 1;
    var nextCursor = hasMore && rawItems.length > 0 ? String(Number(cursor || 0) + rawItems.length) : null;
    return { ok: true, records: records, cards: cards, next: nextCursor };
}

function extractUniversalData(html) {
    var m = String(html || "").match(/<script[^>]+id=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m || !m[1]) return null;
    return safeJsonParse(decodeHtml(m[1]));
}

// Answers { rec } or { rec: null, kind }. "unavailable" only when TikTok says the
// video is gone; a page without data is a passing fault, asked again.
function fetchVideoDetail(urlOrId) {
    var targetUrl = trimText(urlOrId);
    if (isTikTokShortUrl(targetUrl)) {
        targetUrl = resolveShortUrl(targetUrl);
    }
    var info = extractVideoInfo(targetUrl);
    if (!info) return { rec: null, kind: ERROR_KIND.SERVER };

    var headers = {
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": TT_ACCEPT_LANGUAGE,
        "Referer": TT_BASE_URL + "/",
        "User-Agent": TT_DESKTOP_UA
    };
    var userCookie = getUserCookie();
    if (userCookie) headers["Cookie"] = userCookie;

    for (var attempt = 0; attempt < 3; attempt++) {
        var res = fetch(info.url, { headers: headers, timeout: 15000 });
        if (res.status === 429) return { rec: null, kind: ERROR_KIND.RATE_LIMITED };
        if (res.status === 404 || res.status === 410) return { rec: null, kind: ERROR_KIND.UNAVAILABLE };
        if (res.status === 401) return { rec: null, kind: ERROR_KIND.AUTH_REQUIRED };
        if (res.status === 403) return { rec: null, kind: ERROR_KIND.RESTRICTED };
        if (!res.ok) continue;

        var data = extractUniversalData(String(res.text() || ""));
        var detail = data && data.__DEFAULT_SCOPE__ && data.__DEFAULT_SCOPE__["webapp.video-detail"];
        if (!detail) continue;
        // 10204 is "item doesn't exist"; a private video has its own code.
        if (detail.statusCode) return { rec: null, kind: ERROR_KIND.UNAVAILABLE };
        var item = detail.itemInfo && detail.itemInfo.itemStruct;
        if (!item || !item.id) continue;

        var chainCookie = extractChainToken(getResponseHeader(res.headers, "set-cookie"));
        var rec = buildCompactRecord(item, chainCookie);
        if (rec) cacheRecord(rec);
        return { rec: rec };
    }
    return { rec: null, kind: ERROR_KIND.SERVER };
}

// The cache, then the video page, then oEmbed (which answers 200 for deleted
// videos too, so it is not asked about one TikTok says is gone).
function lookupVideo(url, id) {
    var cached = readCachedRecord(id);
    if (cached) return { rec: cached };
    var detail = fetchVideoDetail(url);
    if (!detail.rec && detail.kind !== ERROR_KIND.UNAVAILABLE) {
        detail.rec = fetchOembedRecord(url);
    }
    return detail;
}

function fetchOembedRecord(url) {
    var info = extractVideoInfo(url);
    if (!info) return null;
    try {
        var res = fetch(TT_BASE_URL + "/oembed?url=" + encodeURIComponent(info.url), {
            headers: {
                "Accept": "application/json",
                "User-Agent": TT_DESKTOP_UA
            },
            timeout: 12000
        });
        if (!res || !res.ok) return null;
        var json = safeJsonParse(res.text());
        if (!json || !json.title) return null;
        var thumb = normalizeUrl(json.thumbnail_url || "");
        return {
            id: info.id,
            title: trimText(json.title),
            artist: sanitizeArtist(json.author_name || info.uniqueId, info.uniqueId),
            uniqueId: trimText(json.author_unique_id || info.uniqueId),
            durationSec: 0,
            artworkUrl: isAllowedArtworkHost(thumb) ? thumb : "",
            webUrl: info.url,
            plays: 0,
            musicUrl: "",
            videoUrl: "",
            mediaCookie: "",
            savedAt: Date.now()
        };
    } catch (e) {
        return null;
    }
}
