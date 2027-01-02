load("common.js");

function execute(input) {
    input = input || {};
    var isFresh = false;
    var idParam = "";
    if (typeof input === "string") {
        idParam = input;
    } else {
        idParam = input.id || input.bvid || "";
        isFresh = Boolean(input.fresh);
    }

    var bvid = extractBvid(idParam);
    var pageMatch = String(idParam).match(/[?&]p=(\d+)/);
    var page = pageMatch ? Math.max(1, parseInt(pageMatch[1], 10)) : 1;
    var qualityPref = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig.getItem) {
            qualityPref = String(localConfig.getItem("quality") || "");
        }
    } catch (e) {}
    var preferLow = /data_saver|saver|low/i.test(qualityPref);
    // Each part of a video has its own audio, so its own cache entry,
    // and so does each quality.
    var oldKey = "st:" + bvid + (page > 1 ? "?p=" + page : "");
    var cacheKey = bvid ? (oldKey + (preferLow ? ":low" : ":high")) : "";

    function fail(message, kind) {
        if (isFresh && cacheKey) {
            cacheRemove(cacheKey);
        }
        return Response.error(message, { kind: kind || ERROR_KIND.INVALID_RESPONSE });
    }

    if (!bvid) {
        return fail("Missing valid Bilibili BV ID or video URL", ERROR_KIND.UNAVAILABLE);
    }

    // Cache check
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

    // An entry under the key without a quality is never read again: free its space.
    cacheRemove(oldKey);

    // 1. Get video details & cid
    var viewUrl = BILI_API_BASE + "/x/web-interface/view?" + videoParam(bvid);
    var viewRsp = fetch(viewUrl, {
        headers: {
            "User-Agent": "Hilody/1.0 (+https://github.com/hilody/hilody)"
        }
    });

    if (viewRsp.status === 404) {
        return fail("Bilibili video does not exist or has been removed: " + bvid, ERROR_KIND.UNAVAILABLE);
    }
    if (!viewRsp.ok) {
        return fail("Failed to load Bilibili video data (HTTP " + viewRsp.status + ")", ERROR_KIND.NETWORK);
    }

    var viewJson = safeJsonParse(viewRsp.text());
    if (!viewJson || viewJson.code !== 0 || !viewJson.data) {
        var viewErr = biliApiError(viewJson, "Failed to load Bilibili video info");
        return fail(viewErr.message, viewErr.kind);
    }

    var pages = Array.isArray(viewJson.data.pages) ? viewJson.data.pages : [];
    var part = pages[page - 1];
    // data.cid is the first part's.
    var cid = part ? part.cid : (page === 1 ? viewJson.data.cid : 0);
    if (!cid) {
        return fail("No playable stream ID (cid) found for this video", ERROR_KIND.UNSUPPORTED);
    }

    // 2. Fetch DASH audio stream via playurl (fnval=16 requests DASH)
    var playUrl = BILI_API_BASE + "/x/player/playurl?" + videoParam(viewJson.data.bvid || bvid)
        + "&cid=" + encodeURIComponent(cid)
        + "&fnval=16";

    var playRsp = fetch(playUrl, {
        headers: {
            "User-Agent": "Hilody/1.0 (+https://github.com/hilody/hilody)",
            "Referer": BILI_WEB_BASE + "/"
        }
    });

    if (!playRsp.ok) {
        return fail("Failed to load stream from Bilibili (HTTP " + playRsp.status + ")", ERROR_KIND.NETWORK);
    }

    var playJson = safeJsonParse(playRsp.text());
    if (!playJson || playJson.code !== 0 || !playJson.data) {
        var playErr = biliApiError(playJson, "Failed to load Bilibili video stream");
        return fail(playErr.message, playErr.kind);
    }

    var dash = playJson.data.dash;
    var audioStreams = (dash && Array.isArray(dash.audio)) ? dash.audio : [];
    if (!audioStreams.length) {
        return fail("This video has no separate audio stream", ERROR_KIND.UNSUPPORTED);
    }

    // Sort by bandwidth descending
    audioStreams.sort(function(a, b) {
        return (b.bandwidth || 0) - (a.bandwidth || 0);
    });

    var chosenAudio = preferLow ? audioStreams[audioStreams.length - 1] : audioStreams[0];
    var streamAudioUrl = chosenAudio.baseUrl || (Array.isArray(chosenAudio.backupUrl) && chosenAudio.backupUrl[0]);

    if (!streamAudioUrl) {
        return fail("No playable audio URL found", ERROR_KIND.UNSUPPORTED);
    }

    var bitrate = chosenAudio.bandwidth || 128000;
    var mimeType = chosenAudio.mimeType || "audio/mp4";
    var expiresAtMs = nowMs + 2 * 60 * 60 * 1000; // 2 hours

    var result = {
        url: streamAudioUrl,
        headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "Referer": BILI_WEB_BASE + "/"
        },
        mimeType: mimeType,
        bitrate: bitrate,
        expiresAtMs: expiresAtMs
    };

    var ttlMs = Math.min(30 * 60 * 1000, expiresAtMs - nowMs - 60000);
    if (ttlMs > 0) {
        cacheSet(cacheKey, result, ttlMs);
    } else if (isFresh) {
        cacheRemove(cacheKey);
    }

    return Response.success(result);
}
