load("common.js");

function execute(input) {
    input = input || {};
    var id = trimText((typeof input === "string") ? input : (input.id || ""));
    if (!/^\d+$/.test(id)) {
        return Response.error("Invalid ccMixter track ID", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var cacheKey = "stream:" + id;
    if (input.fresh) {
        cacheStorage.removeItem(CACHE_PREFIX + cacheKey);
    } else {
        var cached = cacheGet(cacheKey);
        if (cached && cached.url) {
            return Response.success(cached);
        }
    }

    var wrap = ccmixterQuery({ ids: id });
    if (wrap.failure) return wrap.failure;
    if (!wrap.data.length) {
        return Response.error("Track not found on ccMixter", { kind: ERROR_KIND.UNAVAILABLE });
    }

    var playable = pickPlayableFile(wrap.data[0]);
    if (!playable) {
        return Response.error("No playable MP3 or M4A stream available for this upload", { kind: ERROR_KIND.UNSUPPORTED });
    }

    var result = {
        url: playable.url,
        headers: {
            "Referer": SITE_REFERER,
            "User-Agent": USER_AGENT
        },
        mimeType: playable.mimeType,
        bitrate: playable.bitrate
    };

    cacheSet(cacheKey, result, 600000);
    return Response.success(result);
}
