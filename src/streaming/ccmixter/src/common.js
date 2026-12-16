var USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
var API_BASE = "https://ccmixter.org/api/query";
var SITE_REFERER = "https://ccmixter.org/";
var CACHE_PREFIX = "ccm:";
var MAX_CACHE_ENTRY_BYTES = 8192;

var ERROR_KIND = {
    RATE_LIMITED: "rateLimited",
    INVALID_RESPONSE: "invalidResponse",
    SERVER: "server",
    AUTH: "auth",
    QUOTA: "quota",
    UNAVAILABLE: "unavailable",
    NETWORK: "network",
    UNSUPPORTED: "unsupported"
};

var ALLOWED_HOSTS = {
    "ccmixter.org": true,
    "dig.ccmixter.org": true
};

var SYSTEM_TAGS = {
    "media": true,
    "audio": true,
    "mp3": true,
    "flac": true,
    "wav": true,
    "ogg": true,
    "aiff": true,
    "m4a": true,
    "zip": true,
    "archive": true,
    "stereo": true,
    "mono": true,
    "cbr": true,
    "vbr": true,
    "44k": true,
    "48k": true,
    "96k": true,
    "22k": true,
    "32k": true,
    "16bit": true,
    "24bit": true,
    "ccplus": true,
    "attribution": true,
    "non_commercial": true,
    "nc_sampling_plus": true,
    "sampling_plus": true,
    "share_alike": true,
    "public_domain": true,
    "cczero": true,
    "remix": true,
    "sample": true,
    "stem": true,
    "stems": true,
    "pell": true,
    "acapella": true,
    "acappella": true,
    "trackback": true,
    "in_video": true,
    "in_podcast": true,
    "in_web": true,
    "in_remix": true,
    "in_album": true,
    "editorial_pick": true,
    "featured": true,
    "contest_entry": true,
    "winner": true,
    "preview": true,
    "multiple_formats": true,
    "tubed_by_you": true,
    "wrapping_year": true,
    "video_music": true,
    "game_music": true,
    "podcast": true,
    "free_music": true
};

function trimText(str) {
    return String(str == null ? "" : str)
        .replace(/[\x00-\x1F\x7F\uFEFF]/g, " ")
        .replace(/\u00A0/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^\s+|\s+$/g, "");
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
        .replace(/&nbsp;/g, " ")
        .replace(/&#(\d+);/g, function(m, dec) {
            var code = parseInt(dec, 10);
            return (code >= 32 && code <= 0x10FFFF) ? String.fromCharCode(code) : "";
        })
        .replace(/&#x([0-9a-f]+);/gi, function(m, hex) {
            var code = parseInt(hex, 16);
            return (code >= 32 && code <= 0x10FFFF) ? String.fromCharCode(code) : "";
        });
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
        var payload = JSON.stringify({
            v: value,
            e: Date.now() + (ttlMs || 300000)
        });
        if (payload.length > MAX_CACHE_ENTRY_BYTES) return;
        store.setItem(CACHE_PREFIX + key, payload);
    } catch (quotaError) {}
}

function encodeUrlChars(url) {
    return String(url || "").replace(/[^A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]/g, function(ch) {
        return encodeURIComponent(ch);
    });
}

function sanitizeHttpsUrl(rawUrl, requireDeclaredHost) {
    var s = String(rawUrl || "").replace(/^\s+|\s+$/g, "");
    if (!s) return "";
    s = s.replace(/^http:\/\/((?:(?:www|dig)\.)?ccmixter\.org(?:\/|$))/i, "https://$1");
    if (!/^https:\/\//i.test(s)) return "";
    var match = s.match(/^https:\/\/([a-z0-9.-]+)(\/.*)?$/i);
    if (!match) return "";
    var host = match[1].toLowerCase();
    var rest = match[2] || "";
    if (host.indexOf("@") !== -1 || host.indexOf(":") !== -1) return "";
    if (requireDeclaredHost && !ALLOWED_HOSTS[host]) return "";
    var clean = "https://" + host + encodeUrlChars(rest);
    if (clean.length > 2000) return "";
    return clean;
}

function sanitizeAvatarUrl(rawUrl) {
    var url = sanitizeHttpsUrl(rawUrl, true);
    if (!url) return "";
    if (/\/mixter-default\.gif(?:$|\?)/i.test(url)) return "";
    if (/\.(?:tiff?|bmp|ico)(?:$|\?)/i.test(url)) return "";
    return url;
}

function looksLikeBadArtist(name) {
    var s = trimText(name);
    if (!s) return true;
    if (s.toLowerCase() === "ccmixter") return true;
    if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(s)) return true;
    if (/^\d[\d.,]*\s*(?:K|M|B|T|N|Tr|Tỉ)$/i.test(s)) return true;
    if (/^\d[\d.,\s]*(?:K|M|B|T|N|Tr|Tỉ)?\s*(?:views?|plays?|subscribers?|subs?|watching|videos?|tracks?|songs?|stations?)$/i.test(s)) return true;
    if (/^(?:no\s+views?|views?|plays?|track|song|video|videos|album|single|ep|playlist|genre)$/i.test(s)) return true;
    if (/[,&]\s*$/.test(s) || /,\s{2,}|,\s*&/.test(s)) return true;
    if (/https?:\/\/|\bwww\./i.test(s)) return true;
    if (s.length > 80) return true;
    var segs = s.split(/\s*(?:,|&|\band\b|\bft\.?|\bfeat\.?)\s*/i);
    for (var i = 0; i < segs.length; i++) {
        if (segs[i].length > 55) return true;
    }
    var clean = s.replace(/\b(?:ft|feat|mr|mrs|ms|dr|jr|sr|st|vs|vol|no|inc|ltd|co|prod)\./gi, "");
    if (clean.length > 25 && (/[a-z\u00C0-\u024F]{3,}\.\s+\S/i.test(clean) || /\s\S+.*\s\S+\.$/.test(clean))) {
        return true;
    }
    return false;
}

function cleanArtistName(realName, userName) {
    var real = trimText(decodeHtml(realName || ""));
    var user = trimText(decodeHtml(userName || ""));
    if (real && !looksLikeBadArtist(real)) return real;
    if (user && !looksLikeBadArtist(user)) return user;
    var fallback = (user || real).replace(/[,&\s]+$/g, "").slice(0, 50);
    if (!fallback || looksLikeBadArtist(fallback)) return "";
    return fallback;
}

function parseDurationMs(ps) {
    var s = trimText(ps);
    if (!s) return 0;
    var parts = s.split(":");
    if (parts.length < 2 || parts.length > 3) return 0;
    var sec = 0;
    for (var i = 0; i < parts.length; i++) {
        if (!/^\d+$/.test(parts[i])) return 0;
        sec = sec * 60 + parseInt(parts[i], 10);
    }
    if (sec <= 0 || sec > 86400) return 0;
    return sec * 1000;
}

function estimateBitrate(file, durationMs) {
    var fi = (file && file.file_format_info) || {};
    var brStr = String(fi.br || "");
    var m = brStr.match(/(\d+)\s*k/i);
    if (m) {
        var kbps = parseInt(m[1], 10);
        if (kbps >= 32 && kbps <= 512) return kbps * 1000;
    }
    var rawSize = parseInt(file && file.file_rawsize, 10) || 0;
    if (rawSize > 0 && durationMs > 0) {
        var est = Math.round((rawSize * 8) / (durationMs / 1000));
        if (est >= 32000 && est <= 512000) return est;
    }
    return 192000;
}

function pickPlayableFile(upload) {
    if (!upload || !Array.isArray(upload.files) || upload.files.length === 0) {
        return null;
    }
    var bestMp3 = null;
    var bestMp3Order = 999999;
    var bestM4a = null;
    var bestM4aOrder = 999999;

    for (var i = 0; i < upload.files.length; i++) {
        var f = upload.files[i];
        if (!f || !f.download_url) continue;
        var url = sanitizeHttpsUrl(f.download_url, true);
        if (!url) continue;

        var fi = f.file_format_info || {};
        var mime = String(fi.mime_type || "").toLowerCase();
        var ext = String(fi["default-ext"] || "").toLowerCase();
        var order = typeof f.file_order === "number" ? f.file_order : i;
        var durationMs = parseDurationMs(fi.ps);

        var isMp3 = mime === "audio/mpeg" || mime === "audio/mp3" || ext === "mp3" || /\.mp3(?:$|\?)/i.test(url);
        var isM4a = mime === "audio/mp4" || mime === "audio/x-m4a" || ext === "m4a" || ext === "mp4" || /\.m4a(?:$|\?)/i.test(url);

        if (isMp3) {
            if (!bestMp3 || order < bestMp3Order) {
                bestMp3 = {
                    url: url,
                    mimeType: "audio/mpeg",
                    durationMs: durationMs,
                    bitrate: estimateBitrate(f, durationMs)
                };
                bestMp3Order = order;
            }
        } else if (isM4a) {
            if (!bestM4a || order < bestM4aOrder) {
                bestM4a = {
                    url: url,
                    mimeType: "audio/mp4",
                    durationMs: durationMs,
                    bitrate: estimateBitrate(f, durationMs)
                };
                bestM4aOrder = order;
            }
        }
    }

    return bestMp3 || bestM4a;
}

function formatLicenseShort(licenseUrl) {
    var u = String(licenseUrl || "").toLowerCase();
    if (!u) return "";
    if (u.indexOf("/by-nc-sa/") !== -1) return "CC BY-NC-SA";
    if (u.indexOf("/by-nc-nd/") !== -1) return "CC BY-NC-ND";
    if (u.indexOf("/by-nc/") !== -1) return "CC BY-NC";
    if (u.indexOf("/by-sa/") !== -1) return "CC BY-SA";
    if (u.indexOf("/by-nd/") !== -1) return "CC BY-ND";
    if (u.indexOf("/by/") !== -1) return "CC BY";
    if (u.indexOf("/nc-sampling+") !== -1) return "CC NC-Sampling+";
    if (u.indexOf("/sampling+") !== -1) return "CC Sampling+";
    if (u.indexOf("/zero/") !== -1 || u.indexOf("/publicdomain/") !== -1) return "CC0";
    return "";
}

function extractBpmLabel(upload) {
    if (upload && upload.upload_extra && upload.upload_extra.bpm) {
        var b = parseInt(upload.upload_extra.bpm, 10);
        if (b >= 40 && b <= 260) return b + " BPM";
    }
    var tags = String((upload && upload.upload_tags) || "");
    var m = tags.match(/,bpm_(\d{2,3})(?:_\d{2,3})?,/i);
    if (m) {
        var parsed = parseInt(m[1], 10);
        if (parsed >= 40 && parsed <= 260) return parsed + " BPM";
    }
    return "";
}

function extractYearLabel(upload) {
    var pub = String((upload && (upload.rss_pubdate || upload.upload_date_format)) || "");
    var m = pub.match(/\b(20\d{2}|19\d{2})\b/);
    return m ? m[1] : "";
}

function buildSubtitle(upload, artist) {
    var parts = [];
    var lic = formatLicenseShort(upload && upload.license_url);
    if (lic) parts.push(lic);
    var bpm = extractBpmLabel(upload);
    if (bpm) {
        parts.push(bpm);
    } else {
        var yr = extractYearLabel(upload);
        if (yr) parts.push(yr);
    }
    if (!parts.length) return "";

    var artistLower = String(artist || "").toLowerCase();
    var artistTokens = artistLower
        ? [artistLower].concat(artistLower.split(/\s*(?:,|&|\band\b|\bvà\b|\bx\b|\u00d7)\s*/i))
        : [];
    var filtered = [];
    for (var i = 0; i < parts.length; i++) {
        var p = parts[i];
        var pl = p.toLowerCase();
        var dup = false;
        for (var j = 0; j < artistTokens.length; j++) {
            if (artistTokens[j] && artistTokens[j] === pl) {
                dup = true;
                break;
            }
        }
        if (!dup) filtered.push(p);
    }
    return filtered.join(" · ");
}

function extractMusicalTags(upload) {
    var raw = String((upload && upload.upload_tags) || "");
    if (!raw) return [];
    var parts = raw.split(",");
    var out = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
        var t = trimText(parts[i]).toLowerCase();
        if (!t || t.length < 3 || t.length > 30) continue;
        if (!/^[a-z0-9_]+$/.test(t)) continue;
        if (/^bpm_/.test(t) || /^key_of_/.test(t) || /^in_/.test(t) || /^\d/.test(t)) continue;
        if (SYSTEM_TAGS[t]) continue;
        if (!seen[t]) {
            seen[t] = true;
            out.push(t);
        }
    }
    return out;
}

function parseUploadToCard(upload) {
    if (!upload || upload.upload_id == null) return null;
    var id = String(upload.upload_id).replace(/^\s+|\s+$/g, "");
    if (!/^\d+$/.test(id)) return null;

    var playable = pickPlayableFile(upload);
    if (!playable) return null;

    var title = trimText(decodeHtml(upload.upload_name || ""));
    if (!title) return null;
    if (title.length > 300) title = title.slice(0, 300);

    var userName = trimText(upload.user_name || "");
    var artist = cleanArtistName(upload.user_real_name, userName);
    if (!artist) return null;

    var artistEntry = { title: artist };
    if (userName && /^[A-Za-z0-9_.-]{1,180}$/.test(userName)) {
        artistEntry.id = "user:" + userName;
    }

    var card = {
        kind: "track",
        id: id,
        title: title,
        artist: artist,
        artists: [artistEntry]
    };

    var subtitle = buildSubtitle(upload, artist);
    if (subtitle) card.subtitle = subtitle;

    if (playable.durationMs > 0) {
        card.durationMs = playable.durationMs;
    }

    var artworkUrl = sanitizeAvatarUrl(upload.user_avatar_url);
    if (artworkUrl) {
        card.artworkUrl = artworkUrl;
    }

    var webUrl = sanitizeHttpsUrl(
        upload.file_page_url || (userName ? ("https://ccmixter.org/files/" + encodeURIComponent(userName) + "/" + id) : ""),
        true
    );
    if (webUrl) {
        card.webUrl = webUrl;
    }

    return card;
}

function collectPlayableCards(rawList, excludeId, maxItems) {
    var out = [];
    var seen = {};
    var limit = maxItems || 200;
    if (excludeId) seen[String(excludeId)] = true;
    if (!Array.isArray(rawList)) return out;
    for (var i = 0; i < rawList.length && out.length < limit; i++) {
        var card = parseUploadToCard(rawList[i]);
        if (card && !seen[card.id]) {
            seen[card.id] = true;
            out.push(card);
        }
    }
    return out;
}

function ccmixterQuery(params) {
    var q = ["f=js"];
    var hasDataview = false;
    if (params) {
        for (var k in params) {
            if (Object.prototype.hasOwnProperty.call(params, k) && params[k] !== undefined && params[k] !== null && params[k] !== "") {
                if (k === "dataview") hasDataview = true;
                q.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])));
            }
        }
    }
    if (!hasDataview) {
        q.push("dataview=rss_20");
    }

    var url = API_BASE + "?" + q.join("&");
    var res;
    try {
        res = fetch(url, {
            method: "GET",
            headers: {
                "User-Agent": USER_AGENT,
                "Accept": "application/json, text/plain, */*"
            },
            timeout: 15000
        });
    } catch (e) {
        var errName = (e && e.name) ? String(e.name) : "";
        if (errName === "RateLimitedError") {
            return { failure: Response.error("ccMixter rate limit exceeded", { kind: ERROR_KIND.RATE_LIMITED, retryAfterSec: (e && e.retryAfterSec) || 5 }) };
        }
        return { failure: Response.error("Network error contacting ccMixter", { kind: ERROR_KIND.NETWORK }) };
    }

    if (res.status === 429) {
        return { failure: Response.error("ccMixter rate limit exceeded (HTTP 429)", { kind: ERROR_KIND.RATE_LIMITED, retryAfterSec: 5 }) };
    }
    if (!res.ok) {
        return { failure: Response.error("ccMixter API HTTP " + res.status, { kind: res.status === 0 ? ERROR_KIND.NETWORK : ERROR_KIND.SERVER }) };
    }

    var data = null;
    try {
        data = res.json();
    } catch (parseErr) {
        return { failure: Response.error("Invalid JSON response from ccMixter", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    if (!Array.isArray(data)) {
        return { failure: Response.error("Unexpected response format from ccMixter", { kind: ERROR_KIND.INVALID_RESPONSE }) };
    }

    return { data: data };
}

function fetchPagedTracks(queryParams, offset, pageSize, inputNext, excludeId) {
    var size = pageSize || 25;
    var curOffset = offset || 0;
    var maxAttempts = 2;

    for (var attempt = 0; attempt < maxAttempts; attempt++) {
        var reqParams = {};
        for (var k in queryParams) {
            if (Object.prototype.hasOwnProperty.call(queryParams, k)) {
                reqParams[k] = queryParams[k];
            }
        }
        reqParams.limit = size;
        reqParams.offset = curOffset;

        var wrap = ccmixterQuery(reqParams);
        if (wrap.failure) return { failure: wrap.failure };

        var raw = wrap.data;
        var items = collectPlayableCards(raw, excludeId, 200);
        var nextOffset = curOffset + raw.length;
        var hasMore = raw.length >= size;

        if (items.length > 0) {
            var nextToken = hasMore ? String(nextOffset) : null;
            if (nextToken === inputNext) nextToken = null;
            return { items: items, next: nextToken, rawCount: raw.length };
        }

        if (!hasMore) {
            return { items: [], next: null, rawCount: raw.length };
        }
        curOffset = nextOffset;
    }

    return { items: [], next: null, rawCount: 0 };
}
