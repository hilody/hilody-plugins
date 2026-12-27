load("common.js");

function selectBestAudioFormat(formats, preferLowQuality) {
    var audioOnly = [];
    for (var i = 0; i < (formats || []).length; i++) {
        var f = formats[i];
        if (!f || !f.url) continue;
        var mime = String(f.mimeType || "").toLowerCase();
        if (mime.indexOf("audio/") === 0) {
            audioOnly.push(f);
        }
    }
    if (!audioOnly.length) return null;

    // Sort by bitrate descending
    audioOnly.sort(function(a, b) {
        return (b.bitrate || 0) - (a.bitrate || 0);
    });

    if (preferLowQuality) {
        // Find format around 128kbps or lowest bitrate
        for (var j = audioOnly.length - 1; j >= 0; j--) {
            if ((audioOnly[j].bitrate || 0) >= 120000) return audioOnly[j];
        }
        return audioOnly[audioOnly.length - 1];
    }

    // Default: highest bitrate
    return audioOnly[0];
}

// A new anonymous visitor; the watch page has one too, in a far larger answer.
function newVisitor() {
    var rsp = fetch(YT_BASE + "/youtubei/v1/visitor_id?prettyPrint=false", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: { client: buildPlayerClientContext(VISIONOS_CLIENT) } })
    });
    var json = safeJsonParse(rsp.text());
    var visitor = json && json.responseContext && json.responseContext.visitorData;
    if (visitor) return visitor;
    var page = fetch(YT_BASE + "/embed/jNQXAC9IVRw", { headers: buildPreferredHeaders() });
    return extractWebClientConfigFromHtml(page.text()).visitorData;
}

// Whether YouTube refuses the end of this audio.
function isRefused(found) {
    var size = Number(found.format.contentLength) || 0;
    if (size < 2) return false;
    var rsp = fetch(found.format.url, {
        headers: { "User-Agent": found.client.userAgent, "Range": "bytes=" + (size - 2) + "-" + (size - 1) }
    });
    return rsp.status === 403 || rsp.status === 410;
}

// The best audio of the first client that has one: { format, client } or { message, kind }.
function findAudio(videoId, visitor, preferLow) {
    function failure(message, kind) {
        return { message: message, kind: kind };
    }
    var clients = [VISIONOS_CLIENT, ANDROID_VR_CLIENT, ANDROID_LEGACY_CLIENT];
    var lastError = null;

    for (var c = 0; c < clients.length; c++) {
        var client = clients[c];
        var playerResult = postPlayer(videoId, { visitorData: visitor }, client);
        var playerJson = playerResult.json || {};
        var playability = playerJson.playabilityStatus || {};
        var status = playability.status || "";
        var reason = playability.reason || "";

        if (status === "LOGIN_REQUIRED") {
            if (/tuổi|age|robot|xác nhận|sign in/i.test(reason)) {
                return failure("Age-restricted or verification required: " + reason, ERROR_KIND.AUTH);
            }
            lastError = "Sign-in required: " + reason;
            continue;
        }

        if (playerJson.videoDetails && (playerJson.videoDetails.isLive || playerJson.videoDetails.isLiveContent)) {
            return failure("Livestream audio is not supported", ERROR_KIND.UNSUPPORTED);
        }

        if (status && status !== "OK") {
            if (status === "UNPLAYABLE" || status === "GEO_RESTRICTED" || /chặn|vùng|quốc gia|country/i.test(reason)) {
                return failure("Video unavailable or region-restricted: " + (reason || status), ERROR_KIND.UNAVAILABLE);
            }
            lastError = "YouTube playback error: " + (reason || status);
            continue;
        }

        var streamingData = playerJson.streamingData || {};
        var adaptive = streamingData.adaptiveFormats || [];
        var formats = streamingData.formats || [];
        var allFormats = adaptive.concat(formats);

        var best = selectBestAudioFormat(allFormats, preferLow);
        if (best && best.url) {
            return { format: best, client: client };
        }
    }

    return failure(lastError || "No playable audio stream found", ERROR_KIND.UNSUPPORTED);
}

function execute(input) {
    input = input || {};
    var isFresh = false;
    var idParam = "";
    if (typeof input === "string") {
        idParam = input;
    } else {
        idParam = input.id || input.videoId || "";
        isFresh = Boolean(input.fresh);
    }
    var videoId = extractVideoId(idParam);

    var cacheKey = videoId ? ("st:" + videoId) : "";

    function fail(message, kind) {
        if (isFresh && cacheKey) {
            cacheRemove(cacheKey);
        }
        return Response.error(message, { kind: kind || ERROR_KIND.INVALID_RESPONSE });
    }

    if (!videoId) {
        return fail("Invalid or missing YouTube video ID", ERROR_KIND.UNAVAILABLE);
    }

    // Cache check (ignored when fresh: true)
    if (!isFresh) {
        var cached = cacheGet(cacheKey);
        if (cached && cached.expiresAtMs) {
            var nowMs = Date.now();
            // If still valid for at least 60 seconds (60,000 ms)
            if (cached.expiresAtMs - nowMs > 60000) {
                return Response.success(cached);
            }
        }
    }

    var qualityPref = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig.getItem) {
            qualityPref = String(localConfig.getItem("quality") || "");
        }
    } catch (e) {}
    var preferLow = /saver|tiết kiệm|low/i.test(qualityPref);

    // YouTube refuses the audio of about one anonymous visitor in four, whatever the
    // song, only past its first bytes: check the link and go on with another visitor.
    // A visitor that works is kept.
    var found = null;
    var refused = false;
    var visitor = isFresh ? "" : cacheGet("visitor");
    var kept = Boolean(visitor);
    for (var attempt = 0; attempt < 3; attempt++) {
        try {
            if (!visitor) visitor = newVisitor();
            found = findAudio(videoId, visitor, preferLow);
            // A kept visitor that YouTube now takes for a robot gets one replacement.
            if (found.kind === ERROR_KIND.AUTH && kept) {
                kept = false;
                cacheRemove("visitor");
                visitor = "";
                continue;
            }
            if (found.message) return fail(found.message, found.kind);
            refused = isRefused(found);
        } catch (e) {
            // Out of requests: the app asks again when it is refused the last link.
            if (!found || !found.format) throw e;
            break;
        }
        if (!refused) break;
        cacheRemove("visitor");
        visitor = "";
    }
    if (!refused && visitor) cacheSet("visitor", visitor, 6 * 60 * 60 * 1000);
    var chosenFormat = found.format;
    var chosenClient = found.client;

    var expireMatch = String(chosenFormat.url || "").match(/[?&]expire=(\d+)/);
    var nowMs = Date.now();
    var expiresAtMs = 0;
    if (expireMatch && expireMatch[1]) {
        expiresAtMs = parseInt(expireMatch[1], 10) * 1000;
    } else {
        expiresAtMs = nowMs + 5 * 60 * 1000;
        console.log("No expire parameter found on stream URL, defaulting expiresAtMs to now + 5m");
    }

    var result = {
        url: chosenFormat.url,
        headers: {
            "User-Agent": chosenClient.userAgent,
            "Referer": YT_BASE + "/"
        },
        mimeType: chosenFormat.mimeType || "audio/mp4",
        bitrate: chosenFormat.bitrate || 0,
        expiresAtMs: expiresAtMs
    };

    // Cache stream: max 30 min TTL, or until 60s before expiry
    var ttlMs = 0;
    if (expiresAtMs > nowMs + 60000) {
        ttlMs = Math.min(30 * 60 * 1000, expiresAtMs - nowMs - 60000);
    }

    if (ttlMs > 0 && !refused) {
        cacheSet(cacheKey, result, ttlMs);
    } else if (isFresh) {
        // If refused, expired or expiring immediately, clear old entry
        cacheRemove(cacheKey);
    }

    return Response.success(result);
}
