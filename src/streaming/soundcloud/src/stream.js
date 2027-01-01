load("common.js");

function getStreamCandidates(transcodings) {
    if (!transcodings || !transcodings.length) return [];

    var list = [];
    for (var i = 0; i < transcodings.length; i++) {
        var t = transcodings[i];
        if (!t || !t.url) continue;
        if (t.snipped) continue; // Skip 30s SoundCloud Go+ preview

        var protocol = String((t.format && t.format.protocol) || "").toLowerCase();
        // Support both HLS (m3u8) and progressive (MP3) streams
        if (protocol === "hls" || protocol === "progressive") {
            list.push(t);
        }
    }

    // Priority order:
    // aac_160k (HLS AAC 160k) > mp3_128k (Progressive MP3 128k) > aac_96k (HLS AAC 96k) > abr_sq
    list.sort(function(a, b) {
        var pa = String(a.preset || "").toLowerCase();
        var pb = String(b.preset || "").toLowerCase();
        function score(p) {
            if (p === "aac_160k") return 20; // HLS AAC 160k (highest quality)
            if (p === "mp3_128k") return 15; // Progressive MP3 128k
            if (p === "aac_96k") return 10;  // HLS AAC 96k
            if (p === "abr_sq") return 5;
            return 1;
        }
        return score(pb) - score(pa);
    });

    return list;
}

function execute(input) {
    startRequests();
    input = input || {};
    var isFresh = false;
    var idParam = "";
    if (typeof input === "string") {
        idParam = input;
    } else {
        idParam = input.id || input.trackId || "";
        isFresh = Boolean(input.fresh);
    }

    var trackId = extractTrackId(idParam);

    // If ID is a soundcloud URL, resolve it to numeric ID
    if (!trackId && isSoundCloudUrl(idParam)) {
        try {
            var resolveRsp = fetchWithAuth(SC_API_BASE + "/resolve?url=" + encodeURIComponent(idParam));
            if (resolveRsp.status === 401) return fail("SoundCloud rejected the client ID", ERROR_KIND.AUTH);
            if (resolveRsp.ok) {
                var resolveJson = safeJsonParse(resolveRsp.text());
                if (resolveJson && resolveJson.id) {
                    trackId = String(resolveJson.id);
                }
            }
        } catch (e) {}
    }

    var cacheKey = trackId ? ("st:" + trackId) : "";

    function fail(message, kind) {
        return Response.error(message, { kind: kind || ERROR_KIND.INVALID_RESPONSE });
    }

    if (!trackId) {
        return fail("Missing valid SoundCloud track ID", ERROR_KIND.UNAVAILABLE);
    }

    // Cache check (bypassed if fresh: true)
    var nowMs = Date.now();
    if (isFresh) {
        cacheRemove(cacheKey);
    } else {
        var cached = cacheGet(cacheKey);
        if (cached && cached.expiresAtMs) {
            if (cached.expiresAtMs - nowMs > 60000) {
                return Response.success(cached);
            }
        }
    }

    // 1. Fetch track metadata
    var trackUrl = SC_API_BASE + "/tracks/" + encodeURIComponent(trackId);
    var trackRsp = fetchWithAuth(trackUrl);

    if (trackRsp.status === 401) return fail("SoundCloud rejected the client ID", ERROR_KIND.AUTH);
    if (trackRsp.status === 404) {
        return fail("SoundCloud track does not exist or has been removed: " + trackId, ERROR_KIND.UNAVAILABLE);
    }
    if (trackRsp.status >= 500) {
        return fail("SoundCloud server error (HTTP " + trackRsp.status + ")", ERROR_KIND.NETWORK);
    }
    if (!trackRsp.ok) {
        return fail("Failed to load SoundCloud track data (HTTP " + trackRsp.status + ")", ERROR_KIND.INVALID_RESPONSE);
    }

    var trackJson = safeJsonParse(trackRsp.text());
    if (!trackJson) {
        return fail("Invalid SoundCloud track data", ERROR_KIND.INVALID_RESPONSE);
    }

    if (trackJson.policy === "BLOCK") {
        return fail("Track is geo-blocked in this region or country", ERROR_KIND.RESTRICTED);
    }
    if (trackJson.policy === "SNIP" || trackJson.snipped === true) {
        return fail("Track requires SoundCloud Go+ (30s preview only)", ERROR_KIND.RESTRICTED);
    }
    if (trackJson.streamable === false) {
        return fail("This track is not available for streaming", ERROR_KIND.UNSUPPORTED);
    }

    var trackAuth = trackJson.track_authorization || "";
    var transcodings = (trackJson.media && trackJson.media.transcodings) || [];
    if (!transcodings.length) {
        return fail("No audio transcodings found for this track", ERROR_KIND.UNSUPPORTED);
    }

    var streamCandidates = getStreamCandidates(transcodings);
    if (!streamCandidates.length && transcodings.some(function (t) { return t && t.snipped; })) {
        return fail("Track requires SoundCloud Go+ (30s preview only)", ERROR_KIND.RESTRICTED);
    }
    if (!streamCandidates.length) {
        return fail("No playable audio transcoding (HLS / Progressive) available", ERROR_KIND.UNSUPPORTED);
    }

    // 2. Try transcodings in priority order until a stream URL succeeds
    var playUrl = "";
    var chosen = null;
    for (var i = 0; i < streamCandidates.length && requestsLeft; i++) {
        var cand = streamCandidates[i];
        var streamRsp = fetchWithAuth(cand.url, {}, trackAuth);
        if (streamRsp && streamRsp.ok) {
            var streamJson = safeJsonParse(streamRsp.text());
            if (streamJson && streamJson.url) {
                playUrl = streamJson.url;
                chosen = cand;
                break;
            }
        }
    }

    if (!playUrl || !chosen) {
        if (!requestsLeft) return fail("SoundCloud request budget exhausted resolving audio", ERROR_KIND.UNAVAILABLE);
        return fail("Failed to obtain audio stream from SoundCloud", ERROR_KIND.UNAVAILABLE);
    }

    // Parse expiration from URL if present
    var expiresAtMs = nowMs + 2 * 60 * 60 * 1000; // Default: 2 hours
    var expMatch = playUrl.match(/[?&]expires=(\d+)/);
    if (expMatch && expMatch[1]) {
        expiresAtMs = parseInt(expMatch[1], 10) * 1000;
    }
    if (expiresAtMs <= nowMs + 60000) {
        return fail("SoundCloud audio stream has expired", ERROR_KIND.UNAVAILABLE);
    }

    var chosenProtocol = String((chosen.format && chosen.format.protocol) || "").toLowerCase();
    var isHls = chosenProtocol === "hls" || /\.m3u8(\?|$)/i.test(playUrl);

    var mimeType = "audio/mpeg";
    if (isHls) {
        mimeType = "application/vnd.apple.mpegurl";
    } else if (chosen.format && chosen.format.mime_type && chosen.format.mime_type.indexOf("mpeg") !== -1) {
        mimeType = chosen.format.mime_type;
    }

    var bitrate = 128000;
    var preset = String(chosen.preset || "").toLowerCase();
    if (preset === "aac_160k") {
        bitrate = 160000;
    } else if (preset === "aac_96k") {
        bitrate = 96000;
    } else if (preset === "mp3_128k" || preset === "abr_sq") {
        bitrate = 128000;
    }

    var result = {
        url: playUrl,
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Referer": SC_WEB_BASE + "/"
        },
        mimeType: mimeType,
        bitrate: bitrate,
        expiresAtMs: expiresAtMs
    };

    var ttlMs = Math.min(30 * 60 * 1000, expiresAtMs - nowMs - 60000);
    if (ttlMs > 0) {
        cacheSet(cacheKey, result, ttlMs);
    }

    return Response.success(result);
}
