load("common.js");

function extractPathname(url) {
    var m = String(url || "").match(/^https?:\/\/[^\/?#]+(\/[^?#]*)/i);
    return m ? m[1] : "";
}

function replaceBitrateSuffix(pathname, bitrate) {
    if (/_\d+\.(mp4|m4a)$/i.test(pathname)) {
        return pathname.replace(/_\d+\.(mp4|m4a)$/i, "_" + bitrate + ".$1");
    }
    return pathname;
}

function probeAudioUrl(url) {
    try {
        var res = fetch(url, {
            method: "GET",
            headers: {
                "User-Agent": JIO_UA,
                "Range": "bytes=0-0"
            }
        });
        if (res.status === 200 || res.status === 206) {
            var ct = String(res.header("content-type") || "").toLowerCase();
            if (!ct || ct.indexOf("audio/") === 0 || ct.indexOf("video/mp4") === 0 || ct.indexOf("application/octet-stream") === 0) {
                return true;
            }
        }
    } catch (e) {}
    return false;
}

function isAllowedStreamHost(url) {
    var m = String(url || "").match(/^https:\/\/([^\/?#]+)/i);
    if (!m) return false;
    var host = m[1].toLowerCase();
    if (host === "aac.saavncdn.com" || host === "web.saavncdn.com") return true;
    if (host.length > 13 && host.slice(-13) === ".saavncdn.com") {
        var sub = host.slice(0, host.length - 13);
        if (sub.length > 0 && sub.indexOf(".") === -1) return true;
    }
    return false;
}

function execute(input) {
    input = input || {};
    var isFresh = false;
    var idParam = "";
    if (typeof input === "string") {
        idParam = input;
    } else {
        idParam = input.id || "";
        isFresh = Boolean(input.fresh);
    }

    var rawId = stripIdPrefix(idParam, "song");
    var preferred = getPreferredBitrate();
    var cacheKey = rawId ? ("st:" + rawId + ":" + preferred) : "";

    function fail(message, kind) {
        if (isFresh && cacheKey) cacheRemove(cacheKey);
        return Response.error(message, { kind: kind || ERROR_KIND.UNAVAILABLE });
    }

    if (!rawId) {
        return fail("Invalid JioSaavn track ID", ERROR_KIND.INVALID_RESPONSE);
    }

    var nowMs = Date.now();
    if (isFresh) {
        cacheRemove(cacheKey);
    } else {
        var cached = cacheGet(cacheKey);
        if (cached && cached.url && cached.expiresAtMs && cached.expiresAtMs - nowMs > 60000) {
            return Response.success(cached);
        }
    }

    // 1. Fetch song details for encrypted_media_url
    var detailRes = jioGet("song.getDetails", { pids: rawId });
    if (detailRes.failure) return detailRes.failure;

    var song = (detailRes.data && Array.isArray(detailRes.data.songs) && detailRes.data.songs[0])
        ? detailRes.data.songs[0]
        : null;
    if (!song || !song.more_info || !song.more_info.encrypted_media_url) {
        return fail("Track is unavailable on JioSaavn", ERROR_KIND.UNAVAILABLE);
    }

    var encUrl = String(song.more_info.encrypted_media_url);
    var has320 = song.more_info["320kbps"] === "true" || song.more_info["320kbps"] === true;

    var candidates;
    if (preferred === 96) {
        candidates = [96];
    } else if (preferred === 160) {
        candidates = [160, 96];
    } else {
        candidates = has320 ? [320, 160, 96] : [160, 96];
    }

    // 2. Resolve signed URL via song.generateAuthToken
    var requestBitrate = candidates[0] === 320 ? "320" : "96";
    var tokenRes = jioGet("song.generateAuthToken", {
        url: encUrl,
        bitrate: requestBitrate
    });
    if (tokenRes.failure) return tokenRes.failure;

    var authUrl = safeHttpsUrl(tokenRes.data && tokenRes.data.auth_url);
    if (!authUrl) {
        return fail("JioSaavn did not return a playable stream URL", ERROR_KIND.UNAVAILABLE);
    }

    var pathname = extractPathname(authUrl);
    var chosenUrl = "";
    var chosenBitrate = candidates[0];

    // 3. Prefer aac.saavncdn.com (clean direct AAC CDN) with Range probe and bitrate fallback
    if (pathname) {
        for (var i = 0; i < candidates.length; i++) {
            var br = candidates[i];
            var candidatePath = replaceBitrateSuffix(pathname, br);
            var aacUrl = safeHttpsUrl(AAC_CDN_ORIGIN + candidatePath);
            if (aacUrl && probeAudioUrl(aacUrl)) {
                chosenUrl = aacUrl;
                chosenBitrate = br;
                break;
            }
        }
    }

    // 4. Fallback to original signed auth_url if aac.saavncdn.com was unreachable
    if (!chosenUrl && isAllowedStreamHost(authUrl) && probeAudioUrl(authUrl)) {
        chosenUrl = authUrl;
        var brMatch = pathname.match(/_(\d+)\.(?:mp4|m4a)$/i);
        chosenBitrate = brMatch ? (parseInt(brMatch[1], 10) || candidates[0]) : candidates[0];
    }

    if (!chosenUrl) {
        return fail("No playable audio stream available for this track", ERROR_KIND.UNAVAILABLE);
    }

    var expiresAtMs = nowMs + 6 * 60 * 60 * 1000;
    var expMatch = chosenUrl.match(/[?&]Expires=(\d+)/i);
    if (expMatch) {
        var parsedExp = parseInt(expMatch[1], 10) * 1000;
        if (parsedExp > nowMs) expiresAtMs = parsedExp;
    }

    var result = {
        url: chosenUrl,
        headers: {
            "User-Agent": JIO_UA
        },
        mimeType: "audio/mp4",
        bitrate: chosenBitrate * 1000,
        expiresAtMs: expiresAtMs
    };

    var ttlMs = Math.min(30 * 60 * 1000, Math.max(0, expiresAtMs - nowMs - 60000));
    if (ttlMs > 0) {
        cacheSet(cacheKey, result, ttlMs);
    } else if (isFresh) {
        cacheRemove(cacheKey);
    }

    return Response.success(result);
}
