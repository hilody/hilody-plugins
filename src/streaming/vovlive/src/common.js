/**
 * Shared helpers for the Hilody VOV Live streaming plugin (vovlive.vn).
 */

var VOV_BASE = "https://vovlive.vn";
var VOV_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
var VOV_DEFAULT_ARTIST = "Đài Tiếng nói Việt Nam";

var ERROR_KIND = {
    NETWORK: "network",
    SERVER: "server",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
    INVALID_RESPONSE: "invalidResponse",
    RATE_LIMITED: "rateLimited"
};

var VOV_GENRES = [
    // Sách nói
    { title: "Đọc truyện đêm khuya", group: "Sách nói", input: "ch:3" },
    { title: "Truyện dài kỳ", group: "Sách nói", input: "ch:39" },
    { title: "Truyện cổ tích", group: "Sách nói", input: "ch:40" },
    { title: "Văn nghệ thiếu nhi", group: "Sách nói", input: "ch:2" },

    // Podcast & Chuyên mục
    { title: "Văn học - Nghệ thuật", group: "Podcast & Chuyên mục", input: "ch:26" },
    { title: "Cuộc sống muôn màu", group: "Podcast & Chuyên mục", input: "ch:6" },
    { title: "Kết nối tâm hồn", group: "Podcast & Chuyên mục", input: "ch:5" },
    { title: "Cửa sổ tình yêu", group: "Podcast & Chuyên mục", input: "ch:38" },
    { title: "Theo dòng sự kiện", group: "Podcast & Chuyên mục", input: "ch:62" },
    { title: "Tư vấn pháp luật", group: "Podcast & Chuyên mục", input: "ch:55" },
    { title: "Hà Nội ngày mới", group: "Podcast & Chuyên mục", input: "ch:47" },
    { title: "VOV Special", group: "Podcast & Chuyên mục", input: "ch:63" },

    // Kênh VOV
    { title: "VOV1 - Thời sự", group: "Kênh VOV", input: "ch:27" },
    { title: "VOV2 - Văn hóa Xã hội", group: "Kênh VOV", input: "ch:30" },
    { title: "VOV3 - Âm nhạc", group: "Kênh VOV", input: "ch:29" },
    { title: "VOV4 - Dân tộc", group: "Kênh VOV", input: "ch:43" },
    { title: "VOV5 - Đối ngoại", group: "Kênh VOV", input: "ch:42" },
    { title: "VOV6 - Văn học Nghệ thuật", group: "Kênh VOV", input: "ch:44" },
    { title: "VOV Giao thông", group: "Kênh VOV", input: "ch:35" },

    // Âm nhạc
    { title: "Âm nhạc Việt Nam", group: "Âm nhạc", input: "ch:14" },
    { title: "Âm nhạc Podcast", group: "Âm nhạc", input: "ch:4" },
    { title: "Âm nhạc Âu Mỹ", group: "Âm nhạc", input: "ch:15" }
];

// Audiobooks, podcasts and music are all albums here: only music declares the
// kind, so that the Album chip asks for music and the others keep their own.
var VOV_SEARCH_FILTERS = [
    { title: "Tập phát thanh", input: "files", kind: "track" },
    { title: "Sách nói", input: "book" },
    { title: "Podcast", input: "podcast" },
    { title: "Âm nhạc", input: "music", kind: "album" }
];

function trimText(v) {
    if (v == null) return "";
    return String(v).replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff]/g, " ").replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

function decodeHtmlEntities(s) {
    return String(s || "")
        .replace(/&#x([0-9a-fA-F]+);/g, function (_, hex) {
            var code = parseInt(hex, 16);
            return isFinite(code) && code > 0 ? String.fromCharCode(code) : "";
        })
        .replace(/&#(\d+);/g, function (_, dec) {
            var code = parseInt(dec, 10);
            return isFinite(code) && code > 0 ? String.fromCharCode(code) : "";
        })
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, '"')
        .replace(/&apos;|&#39;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&ldquo;/gi, "\u201c")
        .replace(/&rdquo;/gi, "\u201d")
        .replace(/&lsquo;/gi, "\u2018")
        .replace(/&rsquo;/gi, "\u2019")
        .replace(/&ndash;/gi, "\u2013")
        .replace(/&mdash;/gi, "\u2014")
        .replace(/&hellip;/gi, "...");
}

function cleanHtml(v) {
    return trimText(decodeHtmlEntities(String(v || "").replace(/<[^>]+>/g, " ")));
}

function cleanPlainDescription(v) {
    var text = String(v || "")
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(?:p|div|li|h[1-6])>/gi, "\n")
        .replace(/<[^>]+>/g, "");
    text = decodeHtmlEntities(text)
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\ufeff]/g, "")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n[ \t]+/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/^\s+|\s+$/g, "");
    if (text.length > 4800) {
        text = text.slice(0, 4800).replace(/\s+$/, "");
    }
    return text;
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function encodeUrlUnsafeChars(url) {
    var s = String(url || "");
    var out = "";
    for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        var code = s.charCodeAt(i);
        if (code <= 0x20 || code >= 0x7f || ch === '"' || ch === "<" || ch === ">" || ch === "\\" || ch === "^" || ch === "`" || ch === "{" || ch === "|" || ch === "}") {
            out += encodeURIComponent(ch);
        } else {
            out += ch;
        }
    }
    return out;
}

function normalizeHttpsUrl(raw) {
    var s = trimText(raw);
    if (!s) return "";
    if (s.indexOf("//") === 0) {
        s = "https:" + s;
    } else if (/^http:\/\//i.test(s)) {
        s = "https://" + s.slice(7);
    } else if (!/^https:\/\//i.test(s)) {
        s = VOV_BASE + (s.indexOf("/") === 0 ? "" : "/") + s;
    }
    // Strip explicit :443 port if present
    s = s.replace(/^(https:\/\/[^\/:?#]+):443(?=[\/?#]|$)/i, "$1");
    // Refuse URLs with userinfo or other explicit ports
    if (/^https:\/\/[^\/?#]*@/i.test(s) || /^https:\/\/[^\/:?#]+:\d+/i.test(s)) {
        return "";
    }
    s = encodeUrlUnsafeChars(s);
    if (s.length > 2000) return "";
    return /^https:\/\/[a-z0-9.-]+/i.test(s) ? s : "";
}

function isAllowedVovHost(url) {
    return /^https:\/\/(?:[a-z0-9-]+\.)?vovlive\.vn(?:\/|$)/i.test(String(url || ""));
}

function normalizeArtworkUrl(raw) {
    var url = normalizeHttpsUrl(raw);
    if (!url || !isAllowedVovHost(url)) return "";
    if (/placeholder-image|\/Assets\/images\/icons\//i.test(url)) return "";
    return url;
}

function normalizeOwner(owner) {
    var s = trimText(owner);
    if (!s) return "";
    var low = s.toLowerCase().replace(/\s+/g, " ");
    if (low === "vov live" || low === "vovlive" || low === "vov") return VOV_DEFAULT_ARTIST;
    if (/^vov\s*([1-6])$/.test(low)) return "VOV" + low.match(/^vov\s*([1-6])$/)[1];
    if (low === "vovgt" || low === "vov gt" || low === "vov giao thông") return "VOV Giao thông";
    return s;
}

function isBadArtistValue(s) {
    if (!s) return true;
    var low = s.toLowerCase();
    if (low === "vov live" || low === "vovlive") return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;
    if (/^\d[\d.,\s]*(?:k|m|b|t|n|tr|tỉ)?(?:\s*(?:bài hát|bài|tracks?|songs?|views?|plays?|lượt xem|lượt nghe))?$/i.test(s)) return true;
    if (/^(?:bài hát|track|song|video|videos|album|single|ep|playlist|thể loại|genre)$/i.test(s)) return true;
    if (/https?:\/\/|\bwww\./i.test(s)) return true;
    if (s.length > 90) return true;
    var segs = s.split(/\s*(?:,|&|\band\b|\bvà\b|\bft\.?|\bfeat\.?)\s*/i);
    for (var i = 0; i < segs.length; i++) {
        if (trimText(segs[i]).length > 55) return true;
    }
    var clean = s.replace(/\b(?:ft|feat|mr|mrs|ms|dr|jr|sr|st|vs|vol|no|inc|ltd|co|prod)\./gi, "");
    if (clean.length > 25 && (/[a-z\u00C0-\u024F]{3,}\.\s+\S/i.test(clean) || /\s\S+.*\s\S+\.$/.test(clean))) {
        return true;
    }
    return false;
}

function sanitizeArtist(primary, fallbackOwner, fallbackDefault) {
    var candidates = [primary, normalizeOwner(fallbackOwner), fallbackDefault, VOV_DEFAULT_ARTIST];
    for (var i = 0; i < candidates.length; i++) {
        var s = cleanHtml(candidates[i]);
        // Remove trailing separators like "," or "&"
        s = s.replace(/[,&;:\-]+\s*$/, "").replace(/,\s*&/g, ", ").replace(/,\s{2,}/g, ", ");
        s = trimText(s);
        if (s && !isBadArtistValue(s)) return s;
    }
    return VOV_DEFAULT_ARTIST;
}

function formatDotNetDate(raw) {
    var m = String(raw || "").match(/\/Date\((-?\d+)\)\//);
    if (!m) return "";
    var ms = parseInt(m[1], 10);
    if (!isFinite(ms) || ms <= 0) return "";
    var d = new Date(ms);
    if (isNaN(d.getTime())) return "";
    var day = d.getUTCDate();
    var month = d.getUTCMonth() + 1;
    var year = d.getUTCFullYear();
    if (year < 2000 || year > 2100) return "";
    return (day < 10 ? "0" : "") + day + "/" + (month < 10 ? "0" : "") + month + "/" + year;
}

function parseDurationMs(seconds) {
    var sec = Number(seconds);
    if (!isFinite(sec) || sec <= 0 || sec >= 86400) return 0;
    return Math.round(sec) * 1000;
}

function vovGet(url) {
    return fetch(url, {
        headers: {
            "User-Agent": VOV_UA,
            "Referer": VOV_BASE + "/",
            "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8"
        },
        timeout: 15000
    });
}

function encodeFormBody(obj) {
    var parts = [];
    for (var k in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
        if (obj[k] === undefined || obj[k] === null) continue;
        parts.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(obj[k])));
    }
    return parts.join("&");
}

function vovPostJson(path, params) {
    var res = fetch(VOV_BASE + path, {
        method: "POST",
        headers: {
            "User-Agent": VOV_UA,
            "Referer": VOV_BASE + "/",
            "Origin": VOV_BASE,
            "X-Requested-With": "XMLHttpRequest",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "Accept": "application/json, text/javascript, */*; q=0.01"
        },
        body: encodeFormBody(params || {}),
        timeout: 15000
    });
    if (res.status === 429) {
        return { error: "VOV Live giới hạn tần suất (HTTP 429)", kind: ERROR_KIND.RATE_LIMITED };
    }
    if (!res.ok) {
        return { error: "VOV Live HTTP " + res.status, kind: ERROR_KIND.SERVER };
    }
    var data = safeJsonParse(res.text());
    if (!Array.isArray(data)) {
        return { error: "Phản hồi API VOV Live không hợp lệ", kind: ERROR_KIND.INVALID_RESPONSE };
    }
    return { ok: true, data: data };
}

function buildAlbumCard(item) {
    if (!item || !item.AlbumId) return null;
    var albumId = String(item.AlbumId).replace(/[^\d]/g, "");
    var title = cleanHtml(item.Title);
    if (!albumId || !title) return null;

    var artist = sanitizeArtist(item.Author, item.Owner, VOV_DEFAULT_ARTIST);
    var art = normalizeArtworkUrl(item.Thumbnail_360 || item.Thumbnail_546 || item.Thumbnail || item.Thumbnail_182);
    var webUrl = normalizeHttpsUrl(item.LinktoMe) || (VOV_BASE + "/a-p" + albumId + ".html");

    var card = {
        kind: "album",
        id: "p" + albumId,
        title: title,
        artist: artist,
        webUrl: webUrl
    };
    if (art) card.artworkUrl = art;
    return card;
}

function buildTrackCardFromApi(item, albumContext) {
    if (!item || !item.FileId) return null;
    var fileId = String(item.FileId).replace(/[^\d]/g, "");
    var title = cleanHtml(item.Name);
    if (!fileId || !title) return null;

    // Skip entries whose audio URL is empty or an HLS livestream
    var rawUrl = trimText(item.Url || "");
    if (rawUrl && /\.m3u8(?:$|\?)/i.test(rawUrl)) return null;

    var ctx = albumContext || {};
    var artist = sanitizeArtist(item.Artist || item.Author, "", ctx.artist || VOV_DEFAULT_ARTIST);
    var durationMs = parseDurationMs(item.Length);
    var webUrl = normalizeHttpsUrl(item.LinktoMe) || (VOV_BASE + "/a-f" + fileId + ".html");
    var pubDate = formatDotNetDate(item.PublishedTime);

    var card = {
        kind: "track",
        id: "f" + fileId,
        title: title,
        artist: artist,
        webUrl: webUrl
    };
    if (ctx.albumId && ctx.albumTitle) {
        card.album = ctx.albumTitle;
        card.albums = [{ id: "p" + ctx.albumId, title: ctx.albumTitle }];
    }
    if (ctx.artworkUrl) card.artworkUrl = ctx.artworkUrl;
    if (durationMs > 0) card.durationMs = durationMs;
    if (pubDate) card.subtitle = pubDate;
    return card;
}

function fetchChannelAlbums(channelId, lastAlbumId) {
    var cid = parseInt(String(channelId || "").replace(/^ch:/, ""), 10);
    if (!isFinite(cid) || cid <= 0) {
        return { error: "Mã chuyên mục VOV Live không hợp lệ", kind: ERROR_KIND.UNAVAILABLE };
    }
    var cursor = lastAlbumId ? parseInt(String(lastAlbumId), 10) : 0;
    if (!isFinite(cursor) || cursor < 0) cursor = 0;

    var resp = vovPostJson("/api/mediaAlbumPaging", { ChannelId: cid, AlbumId: cursor });
    if (!resp.ok) return resp;

    var raw = resp.data;
    // API returns pageSize + 1 (17) when more items exist; 17th item is start of next page.
    var hasMore = raw.length > 16;
    var slice = hasMore ? raw.slice(0, 16) : raw;
    var items = [];
    var seen = {};
    var lastId = "";
    for (var i = 0; i < slice.length; i++) {
        var card = buildAlbumCard(slice[i]);
        if (!card || seen[card.id]) continue;
        seen[card.id] = true;
        items.push(card);
        lastId = String(slice[i].AlbumId);
    }

    var next = (hasMore && lastId && lastId !== String(cursor)) ? lastId : null;
    return { ok: true, items: items, next: next };
}

function sliceBeforeChapterList(html) {
    var s = String(html || "");
    var idx = s.indexOf("alfAjax");
    if (idx > 0) return s.slice(0, idx);
    return s.length > 60000 ? s.slice(0, 60000) : s;
}

function extractAttr(tag, name) {
    var re = new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i");
    var m = String(tag || "").match(re);
    return m ? decodeHtmlEntities(m[1] != null ? m[1] : m[2]) : "";
}

function parseAlbumHeaderHtml(html, albumId) {
    var head = sliceBeforeChapterList(html);
    var h1 = head.match(/<h1[^>]*class=["'][^"']*b-grid__title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)
        || head.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    var title = h1 ? cleanHtml(h1[1]) : "";
    if (!title) {
        var ogTitle = head.match(/<meta[^>]*property=["']og:title["'][^>]*content=["']([^"']+)["']/i);
        if (ogTitle) title = cleanHtml(ogTitle[1]).replace(/^Nghe\s+(?:podcast|sách nói)\s*\|\s*/i, "");
    }

    var h2 = head.match(/<h2[^>]*class=["'][^"']*b-grid__tiny[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
    var artist = sanitizeArtist(h2 ? h2[1] : "", "", VOV_DEFAULT_ARTIST);

    var descMatch = head.match(/<div[^>]*class=["'][^"']*b-grid__desc[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    var description = descMatch ? cleanPlainDescription(descMatch[1]) : "";

    var art = "";
    var gridImg = head.match(/<div[^>]*class=["'][^"']*b-grid__img[^"']*["'][^>]*>[\s\S]*?<img[^>]+>/i);
    if (gridImg) {
        art = normalizeArtworkUrl(extractAttr(gridImg[0], "data-src") || extractAttr(gridImg[0], "src"));
    }
    if (!art) {
        var ogImg = head.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
        if (ogImg) art = normalizeArtworkUrl(ogImg[1]);
    }

    var canonMatch = head.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
    var webUrl = normalizeHttpsUrl(canonMatch ? canonMatch[1] : "") || (VOV_BASE + "/a-p" + albumId + ".html");

    return {
        title: title,
        artist: artist,
        description: description,
        artworkUrl: art,
        webUrl: webUrl
    };
}

function parseFileHeaderHtml(html, fileId) {
    var head = sliceBeforeChapterList(html);
    var pcIdx = head.indexOf("c-postcard-list");
    var scope = pcIdx >= 0 ? head.slice(pcIdx) : head;

    var audioTagMatch = scope.match(/<a\b[^>]*class=["'][^"']*\baudio-file\b[^"']*["'][^>]*>/i)
        || head.match(/<a\b[^>]*class=["'][^"']*\baudio-file\b[^"']*["'][^>]*>/i);
    var audioUrl = audioTagMatch ? normalizeHttpsUrl(extractAttr(audioTagMatch[0], "data-source")) : "";
    var channelName = audioTagMatch ? cleanHtml(extractAttr(audioTagMatch[0], "data-channel")) : "";

    var h1 = scope.match(/<h1[^>]*class=["'][^"']*b-grid__title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i)
        || head.match(/<h1[^>]*class=["'][^"']*b-grid__title[^"']*["'][^>]*>([\s\S]*?)<\/h1>/i);
    var title = h1 ? cleanHtml(h1[1]) : (audioTagMatch ? cleanHtml(extractAttr(audioTagMatch[0], "data-title")) : "");

    var h2 = scope.match(/<h2[^>]*class=["'][^"']*b-grid__tiny[^"']*["'][^>]*>([\s\S]*?)<\/h2>/i);
    var artist = sanitizeArtist(h2 ? h2[1] : "", "", VOV_DEFAULT_ARTIST);

    var art = "";
    var gridImg = scope.match(/<div[^>]*class=["'][^"']*b-grid__img[^"']*["'][^>]*>[\s\S]*?<img[^>]+>/i);
    if (gridImg) {
        art = normalizeArtworkUrl(extractAttr(gridImg[0], "data-src") || extractAttr(gridImg[0], "src"));
    }
    if (!art) {
        var ogImg = head.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
        if (ogImg) art = normalizeArtworkUrl(ogImg[1]);
    }

    var albumId = "";
    var albumTitle = channelName;
    var parentLink = scope.match(/<div[^>]*class=["'][^"']*c-chap-label[^"']*["'][^>]*>[\s\S]*?<a[^>]*href=["']([^"']+-p(\d+)\.html)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (parentLink) {
        albumId = parentLink[2];
        albumTitle = cleanHtml(parentLink[3]) || albumTitle;
    }

    var canonMatch = head.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
    var webUrl = normalizeHttpsUrl(canonMatch ? canonMatch[1] : "") || (VOV_BASE + "/a-f" + fileId + ".html");

    return {
        title: title,
        artist: artist,
        artworkUrl: art,
        audioUrl: audioUrl,
        albumId: albumId,
        albumTitle: albumTitle,
        webUrl: webUrl
    };
}

function detectMimeType(url) {
    var clean = String(url || "").split("?")[0].toLowerCase();
    if (/\.mp3$/.test(clean)) return "audio/mpeg";
    if (/\.m4a$|\.mp4$/.test(clean)) return "audio/mp4";
    if (/\.webm$/.test(clean)) return "audio/webm";
    return "audio/mpeg";
}

function parseNumericId(raw, prefix) {
    var s = trimText(raw);
    if (!s) return "";
    if (prefix) {
        var re = new RegExp("^" + prefix + "(\\d+)$", "i");
        var m = s.match(re);
        if (m) return m[1];
    }
    if (/^\d+$/.test(s)) return s;
    return "";
}
