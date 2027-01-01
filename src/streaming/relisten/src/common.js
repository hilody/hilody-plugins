var API_BASE = "https://api.relisten.net/api/v2";
var WEB_BASE = "https://relisten.net";
var USER_AGENT = "Hilody/1.0 (+https://github.com/hilody/hilody)";

var ERROR_KIND = {
    AUTH: "auth",
    UNAVAILABLE: "unavailable",
    UNSUPPORTED: "unsupported",
    NETWORK: "network",
    RATE_LIMITED: "rateLimited",
    INVALID_RESPONSE: "invalidResponse",
    SERVER: "server"
};

function trimText(str) {
    return String(str == null ? "" : str).replace(/^[\s\uFEFF\xA0]+|[\s\uFEFF\xA0]+$/g, "");
}

function decodeHtmlEntities(str) {
    if (!str || typeof str !== "string") return "";
    return str
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&nbsp;/g, " ")
        .replace(/&#(\d+);/g, function(_, dec) {
            var code = parseInt(dec, 10);
            return (code >= 32 && code <= 65533) ? String.fromCharCode(code) : "";
        })
        .replace(/&#x([0-9a-f]+);/gi, function(_, hex) {
            var code = parseInt(hex, 16);
            return (code >= 32 && code <= 65533) ? String.fromCharCode(code) : "";
        });
}

function cleanText(str) {
    if (str == null) return "";
    var s = decodeHtmlEntities(String(str));
    s = s.replace(/<[^>]*>/g, " ");
    s = s.replace(/[\x00-\x1f\x7f\u200B-\u200D\uFEFF]/g, " ");
    s = s.replace(/\s+/g, " ");
    return trimText(s);
}

function cleanDescription(str) {
    if (str == null) return "";
    var s = decodeHtmlEntities(String(str));
    s = s.replace(/<br\s*\/?>/gi, "\n");
    s = s.replace(/<\/(?:p|div|li|tr)>/gi, "\n");
    s = s.replace(/<[^>]*>/g, "");
    s = s.replace(/\r\n?/g, "\n");
    s = s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200B-\u200D\uFEFF]/g, "");
    s = s.replace(/[ \t]+\n/g, "\n");
    s = s.replace(/\n{3,}/g, "\n\n");
    s = trimText(s);
    if (s.length > 4500) {
        s = trimText(s.slice(0, 4497)) + "...";
    }
    return s;
}

function formatNumber(n) {
    var num = Math.floor(Number(n) || 0);
    if (num <= 0) return "";
    return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatRating(avg) {
    var r = Number(avg);
    if (!isFinite(r) || r <= 0) return "";
    if (r > 10) r = 10;
    return r.toFixed(1) + "/10";
}

function safeJsonParse(text) {
    try {
        return JSON.parse(String(text || ""));
    } catch (e) {
        return null;
    }
}

function sanitizeHttpsUrl(rawUrl, encodeHash) {
    if (!rawUrl || typeof rawUrl !== "string") return "";
    var u = trimText(rawUrl);
    if (!u) return "";
    if (u.indexOf("http://") === 0) {
        u = "https://" + u.slice(7);
    }
    if (u.indexOf("https://") !== 0) return "";

    var m = u.match(/^(https:\/\/[^\/?#]+)(.*)$/);
    if (!m) return "";
    var origin = m[1].replace(/:443$/i, "");
    var rest = m[2] || "";

    // Disallow userinfo or explicit port
    if (origin.indexOf("@") !== -1 || /:\d+$/.test(origin)) return "";

    var pathPart = rest;
    var queryPart = "";
    var qIdx = rest.indexOf("?");
    if (qIdx !== -1) {
        pathPart = rest.slice(0, qIdx);
        queryPart = rest.slice(qIdx);
    }

    var encodeUnsafe = function(seg, allowHash) {
        var re = allowHash
            ? /%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]/g
            : /%(?![0-9A-Fa-f]{2})|[^A-Za-z0-9\-._~:\/?\[\]@!$&'()*+,;=%]/g;
        return seg
            .replace(re, function(ch) { return encodeURIComponent(ch); })
            .replace(/\[/g, "%5B")
            .replace(/\]/g, "%5D");
    };

    var out = origin + encodeUnsafe(pathPart, !encodeHash) + (queryPart ? encodeUnsafe(queryPart, true) : "");
    if (out.length > (encodeHash ? 8000 : 2000)) return "";
    return out;
}

function extractHost(url) {
    if (!url || typeof url !== "string") return "";
    var m = url.match(/^https:\/\/([^\/:?#]+)/i);
    return m ? m[1].toLowerCase() : "";
}

function isAllowedStreamHost(url) {
    var host = extractHost(url);
    if (!host) return false;
    if (
        host === "archive.org" ||
        host === "www.archive.org" ||
        host === "phish.in" ||
        host === "audio.relisten.net" ||
        host === "relisten.net"
    ) {
        return true;
    }
    if (/^[^.]+\.archive\.org$/.test(host)) return true;
    if (/^[^.]+\.us\.archive\.org$/.test(host)) return true;
    if (/^[^.]+\.ca\.archive\.org$/.test(host)) return true;
    if (/^[^.]+\.phish\.in$/.test(host)) return true;
    return false;
}

function relistenGetJsonOnce(url) {
    var res;
    try {
        res = fetch(url, {
            method: "GET",
            headers: {
                "User-Agent": USER_AGENT,
                "Accept": "application/json"
            },
            timeout: 15000
        });
    } catch (e) {
        var errName = (e && e.name) ? String(e.name) : "";
        if (errName === "RateLimitedError") {
            return { failure: Response.error("Relisten rate limited", { kind: ERROR_KIND.RATE_LIMITED, retryAfterSec: (e && e.retryAfterSec) || 5 }) };
        }
        return {
            retryable: true,
            failure: Response.error("Relisten network error: " + (e && e.message ? e.message : String(e)), { kind: ERROR_KIND.NETWORK })
        };
    }

    if (res.status === 429) {
        return { failure: Response.error("Relisten HTTP 429", { kind: ERROR_KIND.RATE_LIMITED, retryAfterSec: 5 }) };
    }
    if (res.status === 404) {
        return { failure: Response.error("Relisten item not found", { kind: ERROR_KIND.UNAVAILABLE }) };
    }
    if (!res.ok) {
        var kind = res.status >= 500 ? ERROR_KIND.SERVER : ERROR_KIND.NETWORK;
        return {
            retryable: res.status === 0 || res.status >= 500,
            failure: Response.error("Relisten HTTP " + res.status, { kind: kind })
        };
    }

    var data = null;
    try {
        data = res.json();
    } catch (e) {
        return {
            retryable: true,
            failure: Response.error("Invalid Relisten JSON response", { kind: ERROR_KIND.INVALID_RESPONSE })
        };
    }

    if (data && typeof data === "object" && !Array.isArray(data) && data.success === false && data.error_code) {
        var errKind = data.error_code === 404 ? ERROR_KIND.UNAVAILABLE : ERROR_KIND.SERVER;
        return { failure: Response.error("Relisten API error " + data.error_code, { kind: errKind }) };
    }

    return { data: data };
}

function relistenGetJson(pathOrUrl) {
    var url = pathOrUrl.indexOf("https://") === 0 ? pathOrUrl : (API_BASE + pathOrUrl);
    var first = relistenGetJsonOnce(url);
    if (!first.failure || !first.retryable) return first;
    if (typeof sleep === "function") sleep(250);
    return relistenGetJsonOnce(url);
}

// Compact localStorage helpers (strictly under 64 KiB quota)
var META_CACHE_PREFIX = "rl_a:";
var LIST_CACHE_PREFIX = "rl_l:";

function getStorageSafe() {
    if (typeof localStorage !== "undefined" && localStorage) return localStorage;
    return null;
}

function getCompactCache(key) {
    var store = getStorageSafe();
    if (!store || !key) return null;
    try {
        var raw = store.getItem(LIST_CACHE_PREFIX + key);
        if (!raw) return null;
        var parsed = safeJsonParse(raw);
        if (!parsed || !parsed.e || parsed.e < Date.now()) {
            try { store.removeItem(LIST_CACHE_PREFIX + key); } catch (ignored) {}
            return null;
        }
        return parsed.v;
    } catch (e) {
        return null;
    }
}

function setCompactCache(key, value, ttlMs) {
    var store = getStorageSafe();
    if (!store || !key) return;
    try {
        var raw = JSON.stringify({ v: value, e: Date.now() + (ttlMs || 1800000) });
        // Keep individual entries strictly bounded (<= 22 KB) so total stays well below 64 KiB
        if (raw.length > 22000) return;
        store.setItem(LIST_CACHE_PREFIX + key, raw);
    } catch (quotaErr) {
        // Quota exceeded: silently skip caching
    }
}

function getCachedArtistMeta(slug) {
    var store = getStorageSafe();
    if (!store || !slug) return null;
    try {
        var raw = store.getItem(META_CACHE_PREFIX + slug);
        if (!raw) return null;
        var parsed = safeJsonParse(raw);
        if (!parsed || !parsed.n || (parsed.e && parsed.e < Date.now())) {
            try { store.removeItem(META_CACHE_PREFIX + slug); } catch (ignored) {}
            return null;
        }
        return parsed;
    } catch (e) {
        return null;
    }
}

function setCachedArtistMeta(slug, name, archiveId) {
    var store = getStorageSafe();
    if (!store || !slug || !name) return;
    try {
        var payload = {
            n: name,
            a: archiveId || "",
            e: Date.now() + 86400000
        };
        store.setItem(META_CACHE_PREFIX + slug, JSON.stringify(payload));
    } catch (quotaErr) {
        // Quota exceeded: silently skip caching
    }
}

function getArchiveCollectionId(artistObj) {
    if (!artistObj || !Array.isArray(artistObj.upstream_sources)) return "";
    for (var i = 0; i < artistObj.upstream_sources.length; i++) {
        var us = artistObj.upstream_sources[i];
        var src = us && us.upstream_source;
        if (src && String(src.name || "").toLowerCase() === "archive.org") {
            var uid = trimText(us.upstream_identifier);
            if (uid) return uid;
        }
    }
    return "";
}

function buildArchiveArtwork(identifier) {
    var id = trimText(identifier);
    if (!id) return "";
    return sanitizeHttpsUrl("https://archive.org/services/img/" + encodeURIComponent(id), false);
}

function fetchArtistMeta(slug) {
    var cached = getCachedArtistMeta(slug);
    if (cached) {
        return {
            slug: slug,
            name: cached.n,
            archiveId: cached.a || "",
            artworkUrl: buildArchiveArtwork(cached.a)
        };
    }
    var wrap = relistenGetJson("/artists/" + encodeURIComponent(slug));
    if (wrap.failure || !wrap.data || !wrap.data.name) {
        return {
            slug: slug,
            name: slugToDisplayName(slug),
            archiveId: "",
            artworkUrl: ""
        };
    }
    var name = cleanText(wrap.data.name) || slugToDisplayName(slug);
    var archiveId = getArchiveCollectionId(wrap.data);
    setCachedArtistMeta(slug, name, archiveId);
    return {
        slug: slug,
        name: name,
        archiveId: archiveId,
        artworkUrl: buildArchiveArtwork(archiveId),
        raw: wrap.data
    };
}

function slugToDisplayName(slug) {
    var parts = String(slug || "").split(/[-_]+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        out.push(parts[i].charAt(0).toUpperCase() + parts[i].slice(1));
    }
    return out.join(" ") || String(slug || "Unknown Artist");
}

function buildArtistWebUrl(slug) {
    return sanitizeHttpsUrl(WEB_BASE + "/" + encodeURIComponent(slug), false);
}

function parseDateParts(displayDate) {
    var m = String(displayDate || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return { year: m[1], month: m[2], day: m[3] };
}

function buildShowWebUrl(artistSlug, displayDate) {
    var dp = parseDateParts(displayDate);
    if (!dp) return buildArtistWebUrl(artistSlug);
    return sanitizeHttpsUrl(
        WEB_BASE + "/" + encodeURIComponent(artistSlug) + "/" + dp.year + "/" + dp.month + "/" + dp.day,
        false
    );
}

function buildTrackWebUrl(artistSlug, displayDate, trackSlug) {
    var base = buildShowWebUrl(artistSlug, displayDate);
    var ts = trimText(trackSlug);
    if (!ts) return base;
    return sanitizeHttpsUrl(base + "/" + encodeURIComponent(ts), false);
}

var SUBTITLE_KIND_ONLY = /^(?:nghệ sĩ|album|playlist|danh sách phát|đĩa nhạc|đĩa đơn|single|ep|bài hát|track|song|video|artist|thể loại|genre)(?:\s*\(\d+\s*(?:bài hát|bài|tracks?|songs?)\))?$/i;
var SUBTITLE_KIND_PHRASE = /^(?:nghệ sĩ|album|playlist|danh sách phát|đĩa nhạc|đĩa đơn|single|ep|bài hát|track|song|video|artist|thể loại|genre) (?:trên|của) /i;
var SUBTITLE_COUNT_ONLY = /^\d[\d.,\s]*\s*(?:bài hát|bài|đài phát sóng|đài phát|đài|tracks?|songs?|stations?)$/i;

function buildSafeSubtitle(parts, artistName, albumTitle) {
    if (!Array.isArray(parts) || !parts.length) return "";
    var blocked = {};
    blocked["relisten"] = true;

    if (artistName) {
        var an = cleanText(artistName);
        if (an) {
            blocked[an.toLowerCase()] = true;
            var aParts = an.split(/\s*(?:,|&|\band\b|\bvà\b|\bx\b|\u00d7)\s*/i);
            for (var a = 0; a < aParts.length; a++) {
                var ap = trimText(aParts[a]).toLowerCase();
                if (ap.length >= 2) blocked[ap] = true;
            }
        }
    }
    if (albumTitle) {
        var al = cleanText(albumTitle);
        if (al) blocked[al.toLowerCase()] = true;
    }

    var kept = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
        var raw = cleanText(parts[i]);
        if (!raw) continue;
        // Avoid leading ", " or "và "
        raw = raw.replace(/^(?:,\s*|và\s+)/i, "");
        raw = trimText(raw);
        if (!raw) continue;
        var low = raw.toLowerCase();
        if (blocked[low] || seen[low]) continue;
        if (SUBTITLE_KIND_ONLY.test(raw) || SUBTITLE_KIND_PHRASE.test(raw) || SUBTITLE_COUNT_ONLY.test(raw)) continue;
        seen[low] = true;
        kept.push(raw);
    }

    var out = kept.join(" · ");
    if (out.length > 260) out = trimText(out.slice(0, 257)) + "...";
    return out;
}

function buildArtistCard(artistObj) {
    if (!artistObj || !artistObj.slug) return null;
    var slug = trimText(artistObj.slug);
    var name = cleanText(artistObj.name) || slugToDisplayName(slug);
    if (!slug || !name) return null;

    var subParts = [];
    var showCount = Number(artistObj.show_count) || 0;
    var sourceCount = Number(artistObj.source_count) || 0;
    if (showCount > 0) subParts.push(formatNumber(showCount) + (showCount === 1 ? " show" : " shows"));
    if (sourceCount > 0 && sourceCount !== showCount) {
        subParts.push(formatNumber(sourceCount) + " recordings");
    }

    var archiveId = getArchiveCollectionId(artistObj);
    var artworkUrl = buildArchiveArtwork(archiveId);

    var card = {
        kind: "artist",
        id: "artist:" + slug,
        title: name,
        webUrl: buildArtistWebUrl(slug)
    };
    var sub = buildSafeSubtitle(subParts, name, "");
    if (sub) card.subtitle = sub;
    if (artworkUrl) card.artworkUrl = artworkUrl;
    return card;
}

function buildShowTitle(displayDate, venueObj) {
    var dateStr = trimText(displayDate);
    var venueName = venueObj && venueObj.name ? cleanText(venueObj.name) : "";
    if (dateStr && venueName) return dateStr + " · " + venueName;
    return dateStr || venueName || "Live Concert";
}

function buildShowCard(showObj, artistSlug, artistName, fallbackArtworkUrl) {
    if (!showObj) return null;
    var slug = trimText(artistSlug || (showObj.artist && showObj.artist.slug) || (showObj.slim_artist && showObj.slim_artist.slug) || "");
    var displayDate = trimText(showObj.display_date || "");
    if (!slug || !displayDate) return null;

    var aName = cleanText(artistName || (showObj.artist && showObj.artist.name) || (showObj.slim_artist && showObj.slim_artist.name) || "") || slugToDisplayName(slug);
    var venue = showObj.venue || null;
    var title = buildShowTitle(displayDate, venue);

    var subParts = [];
    if (venue && venue.location) subParts.push(venue.location);
    if (showObj.has_soundboard_source || showObj.is_soundboard) subParts.push("Soundboard");
    var ratingStr = formatRating(showObj.avg_rating);
    if (ratingStr) subParts.push(ratingStr);
    var sc = Number(showObj.source_count) || 0;
    if (sc > 1) subParts.push(sc + " sources");

    var artworkUrl = fallbackArtworkUrl || "";
    if (!artworkUrl && showObj.artist) {
        var cid = getArchiveCollectionId(showObj.artist);
        if (cid) artworkUrl = buildArchiveArtwork(cid);
    }

    var card = {
        kind: "album",
        id: "show:" + slug + ":" + displayDate,
        title: title,
        artist: aName,
        artists: [{ id: "artist:" + slug, title: aName }],
        webUrl: buildShowWebUrl(slug, displayDate)
    };
    var sub = buildSafeSubtitle(subParts, aName, title);
    if (sub) card.subtitle = sub;
    if (artworkUrl) card.artworkUrl = artworkUrl;
    return card;
}

function getSourcePreference() {
    if (typeof localConfig !== "undefined" && localConfig) {
        var pref = localConfig.getItem("sourcePreference");
        if (pref === "highest_rated" || pref === "soundboard") return pref;
    }
    return "soundboard";
}

function isValidMp3Url(rawUrl) {
    var u = sanitizeHttpsUrl(rawUrl, true);
    if (!u) return "";
    if (!isAllowedStreamHost(u)) return "";
    // Never return FLAC streams
    if (/\.flac(?:$|\?)/i.test(u)) return "";
    return u;
}

function isArchiveSource(source) {
    if (!source || !Array.isArray(source.sets)) return false;
    for (var i = 0; i < source.sets.length; i++) {
        var tracks = (source.sets[i] && Array.isArray(source.sets[i].tracks)) ? source.sets[i].tracks : [];
        for (var j = 0; j < tracks.length; j++) {
            var u = tracks[j] && tracks[j].mp3_url;
            if (u && /archive\.org/i.test(u)) return true;
        }
    }
    return false;
}

function getSourceArtwork(source, fallbackArtworkUrl) {
    if (source && source.upstream_identifier && isArchiveSource(source)) {
        var art = buildArchiveArtwork(source.upstream_identifier);
        if (art) return art;
    }
    return fallbackArtworkUrl || "";
}

function flattenSourceTracks(source) {
    var out = [];
    if (!source || !Array.isArray(source.sets)) return out;
    for (var i = 0; i < source.sets.length; i++) {
        var setObj = source.sets[i];
        if (!setObj || !Array.isArray(setObj.tracks)) continue;
        var setName = cleanText(setObj.name);
        if (setObj.is_encore && (!setName || setName.toLowerCase() === "set")) {
            setName = "Encore";
        }
        for (var j = 0; j < setObj.tracks.length; j++) {
            var tr = setObj.tracks[j];
            if (!tr) continue;
            var mp3 = isValidMp3Url(tr.mp3_url);
            if (!mp3) continue;
            out.push({
                track: tr,
                mp3Url: mp3,
                setName: setName
            });
        }
    }
    return out;
}

function scoreSource(source, preference) {
    var rating = Number(source.avg_rating_weighted);
    if (!isFinite(rating) || rating <= 0) rating = Number(source.avg_rating) || 0;
    var reviews = Number(source.review_count != null ? source.review_count : source.num_reviews) || 0;
    var cappedReviews = reviews > 50 ? 50 : reviews;
    var isSbd = Boolean(source.is_soundboard);
    var isRemaster = Boolean(source.is_remaster);

    if (preference === "highest_rated") {
        return rating * 20 + cappedReviews * 0.5 + (isSbd ? 5 : 0) + (isRemaster ? 2 : 0);
    }
    return (isSbd ? 1000 : 0) + (isRemaster ? 40 : 0) + rating * 10 + cappedReviews * 0.5;
}

function pickBestSource(sources, preference) {
    if (!Array.isArray(sources) || !sources.length) return null;
    var pref = preference || getSourcePreference();
    var best = null;
    var bestScore = -1;

    for (var i = 0; i < sources.length; i++) {
        var src = sources[i];
        var playable = flattenSourceTracks(src);
        if (!playable.length) continue;
        var sc = scoreSource(src, pref);
        if (!best || sc > bestScore) {
            best = { source: src, tracks: playable };
            bestScore = sc;
        }
    }
    return best;
}

function buildTrackCard(trackObj, ctx) {
    if (!trackObj || !ctx) return null;
    var artistSlug = trimText(ctx.artistSlug);
    var artistName = cleanText(ctx.artistName) || slugToDisplayName(artistSlug);
    var displayDate = trimText(ctx.displayDate);
    var sourceId = ctx.sourceId != null ? String(ctx.sourceId) : "0";
    var trackKey = trackObj.id != null ? String(trackObj.id) : (String(trackObj.track_position || 0) + "_" + trimText(trackObj.slug || "track"));

    if (!artistSlug || !displayDate) return null;

    var title = cleanText(trackObj.title) || ("Track " + (trackObj.track_position || 1));
    var showTitle = cleanText(ctx.showTitle) || displayDate;
    var id = "track:" + artistSlug + ":" + displayDate + ":" + sourceId + ":" + trackKey;

    var card = {
        kind: "track",
        id: id,
        title: title,
        artist: artistName,
        artists: [{ id: "artist:" + artistSlug, title: artistName }],
        album: showTitle,
        albums: [{ id: "show:" + artistSlug + ":" + displayDate, title: showTitle }],
        webUrl: buildTrackWebUrl(artistSlug, displayDate, trackObj.slug)
    };

    var durSec = Number(trackObj.duration);
    if (isFinite(durSec) && durSec > 0 && durSec <= 86400) {
        card.durationMs = Math.round(durSec * 1000);
    }

    var subParts = [];
    if (ctx.subtitleParts && ctx.subtitleParts.length) {
        for (var i = 0; i < ctx.subtitleParts.length; i++) {
            subParts.push(ctx.subtitleParts[i]);
        }
    } else if (ctx.setName && ctx.setName.toLowerCase() !== "set") {
        subParts.push(ctx.setName);
    }
    var sub = buildSafeSubtitle(subParts, artistName, showTitle);
    if (sub) card.subtitle = sub;

    if (ctx.artworkUrl) card.artworkUrl = ctx.artworkUrl;
    return card;
}

function paginateItems(items, page, pageSize) {
    var p = parseInt(page, 10);
    if (!isFinite(p) || p < 1) p = 1;
    var start = (p - 1) * pageSize;
    var slice = items.slice(start, start + pageSize);
    var hasMore = (start + pageSize) < items.length;
    return {
        items: slice,
        next: hasMore ? String(p + 1) : null
    };
}
