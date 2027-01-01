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
function newVisitor(budget) {
    budget.left--;
    var rsp = fetch(YT_BASE + "/youtubei/v1/visitor_id?prettyPrint=false", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context: { client: buildPlayerClientContext(VISIONOS_CLIENT) } })
    });
    var json = safeJsonParse(rsp.text());
    var visitor = json && json.responseContext && json.responseContext.visitorData;
    if (visitor) return visitor;
    if (budget.left < 3) return null; // embed would leave no room for player and Range
    budget.left--;
    var page = fetch(YT_BASE + "/embed/jNQXAC9IVRw", { headers: buildPreferredHeaders() });
    return extractWebClientConfigFromHtml(page.text()).visitorData;
}

// Whether YouTube refuses the end of this audio.
function isRefused(found, budget) {
    var size = Number(found.format.contentLength) || 0;
    if (size < 2) return false;
    budget.left--;
    var rsp = fetch(found.format.url, {
        headers: { "User-Agent": found.client.userAgent, "Range": "bytes=" + (size - 2) + "-" + (size - 1) }
    });
    return rsp.status === 403 || rsp.status === 410;
}

// The best audio of the first client that has one: { format, client } or { message, kind }.
function findAudio(videoId, visitor, preferLow, budget) {
    function failure(message, kind) {
        return { message: message, kind: kind };
    }
    var clients = [VISIONOS_CLIENT, ANDROID_VR_CLIENT, ANDROID_LEGACY_CLIENT];
    var lastError = null;
    var loginFailure = null;
    var lastKind = ERROR_KIND.UNSUPPORTED;

    for (var c = 0; c < clients.length && budget.left >= 2; c++) {
        budget.left--; // player, reserving one more for Range
        var client = clients[c];
        var playerResult = postPlayer(videoId, { visitorData: visitor }, client);
        var playerJson = playerResult.json || {};
        var playability = playerJson.playabilityStatus || {};
        var status = playability.status || "";
        var reason = playability.reason || "";

        if (playerJson.videoDetails && playerJson.videoDetails.isLive === true) {
            return failure("Livestream audio is not supported", ERROR_KIND.LIVE);
        }
        if (/not a bot|robot|confirm you.?re not a bot/i.test(reason)) {
            return failure("Sign-in to confirm you're not a bot", ERROR_KIND.AUTH);
        }
        if (status === "GEO_RESTRICTED" || status === "AGE_CHECK_REQUIRED" || status === "AGE_VERIFICATION_REQUIRED"
            || (status !== "OK" && /\bage\b|tuổi|18\+|country|region|quốc gia|khu vực|vùng|members.only|join this channel|premium|purchase|rent or buy|trả phí|hội viên/i.test(reason))) {
            return failure("Age-restricted, paid or region-restricted video: " + (reason || status), ERROR_KIND.RESTRICTED);
        }
        if (/video is private|private video|riêng tư/i.test(reason)) {
            return failure("This video is private", ERROR_KIND.RESTRICTED);
        }
        if (status === "LOGIN_REQUIRED" && playerResult.status === 200) {
            loginFailure = failure("Sign-in required: " + reason, ERROR_KIND.AUTH);
            continue;
        }
        if (status === "LOGIN_REQUIRED" || playerResult.status === 401) {
            return failure("Sign-in required: " + reason, ERROR_KIND.AUTH);
        }
        if (status && status !== "OK") {
            if (status === "GONE" || /chặn|removed|deleted|bị xo[áa]|no longer available|^video unavailable[.!]?$/i.test(reason)) {
                return failure("Video unavailable: " + (reason || status), ERROR_KIND.UNAVAILABLE);
            }
            if (status === "UNPLAYABLE" || status === "ERROR") lastKind = ERROR_KIND.UNAVAILABLE;
            lastError = "YouTube playback error: " + (reason || status);
            continue;
        }

        var streamingData = playerJson.streamingData || {};
        var adaptive = streamingData.adaptiveFormats || [];
        var formats = streamingData.formats || [];
        var allFormats = adaptive.concat(formats);

        var now = Date.now();
        var best = selectBestAudioFormat(allFormats.filter(function (format) {
            var expiry = format && String(format.url).match(/[?&]expire=(\d+)/);
            return !expiry || Number(expiry[1]) * 1000 > now;
        }), preferLow);
        if (best && best.url) {
            return { format: best, client: client };
        }
    }

    return loginFailure || failure(lastError || "No playable audio stream found", lastKind);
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

    var qualityPref = "";
    try {
        if (typeof localConfig !== "undefined" && localConfig.getItem) {
            qualityPref = String(localConfig.getItem("quality") || "");
        }
    } catch (e) {}
    var preferLow = /saver|tiết kiệm|low/i.test(qualityPref);
    // The key names the quality the link was resolved for.
    var cacheKey = videoId ? ("st:" + videoId + (preferLow ? ":low" : ":high")) : "";

    function fail(message, kind) {
        return Response.error(message, { kind: kind || ERROR_KIND.INVALID_RESPONSE });
    }

    if (!videoId) {
        return fail("Invalid or missing YouTube video ID", ERROR_KIND.UNAVAILABLE);
    }

    // Cache check (ignored when fresh: true)
    if (isFresh) {
        cacheRemove(cacheKey);
    } else {
        var cached = cacheGet(cacheKey);
        if (cached && cached.expiresAtMs) {
            var nowMs = Date.now();
            // If still valid for at least 60 seconds (60,000 ms)
            if (cached.expiresAtMs - nowMs > 60000) {
                return Response.success(cached);
            }
        }
    }

    // An entry under the key without a quality is never read again: free its space.
    cacheRemove("st:" + videoId);

    // YouTube refuses the audio of about one anonymous visitor in four, whatever the
    // song, only past its first bytes: check the link and go on with another visitor.
    // A visitor that works is kept.
    var budget = { left: 10 };
    var found = null;
    var refused = false;
    var visitor = isFresh ? "" : readVisitor("visitor");
    // Reserve player and Range. The visitor POST may succeed without embed.
    for (var attempt = 0; attempt < 3 && budget.left >= (visitor ? 2 : 3); attempt++) {
        if (!visitor) visitor = newVisitor(budget);
        if (visitor === null) break;
        var answer = findAudio(videoId, visitor, preferLow, budget);
        if (answer.message) {
            if (/robot|not a bot/i.test(answer.message) && attempt < 2 && budget.left >= 3) {
                visitor = "";
                continue;
            }
            return fail(answer.message, answer.kind);
        }
        found = answer;
        try {
            refused = isRefused(found, budget);
        } catch (e) {
            // An inconclusive probe still leaves a usable candidate for immediate playback.
            refused = true;
            break;
        }
        if (!refused) break;
        found = null;
        visitor = "";
        if (!usingWebSession()) localStorage.removeItem(CACHE_PREFIX + "visitor");
    }
    if (!found) return fail("No playable audio stream found after refused links", ERROR_KIND.UNAVAILABLE);
    if (!refused && !usingWebSession()) saveVisitor("visitor", visitor, 6 * 60 * 60 * 1000);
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
    if (expiresAtMs <= nowMs) {
        cacheRemove(cacheKey);
        return fail("YouTube audio stream has expired", ERROR_KIND.UNAVAILABLE);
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
    }

    return Response.success(result);
}
